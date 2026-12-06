"""The SM-2 table, written before the algorithm.

Every row is a card in a known state, one rating, and the state SM-2 must give back. The rules:
- Quality 3 to 5 is a pass. The first pass gives 1 day, the second 6 days, then the last interval
  times the ease (using the ease the card had *before* this review), rounded half up.
- Quality 0 to 2 is a fail: back to the start (0 passes, 1 day). The ease is left alone.
- On a pass the ease moves by 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02) and never drops below 1.3.
"""

from datetime import datetime, timezone
from zoneinfo import ZoneInfo

import pytest

from apps.study import sm2
from apps.study.sm2 import NEW, Schedule

UTC = timezone.utc  # noqa: UP017 (the project supports Python 3.10)
LA = ZoneInfo("America/Los_Angeles")


def S(ease, interval, reps):
    return Schedule(ease=ease, interval_days=interval, repetitions=reps)


# (state before, quality, state after)
KNOWN_OUTCOMES = [
    # A brand new card: every pass starts at one day, every fail stays at the start.
    (NEW, 5, S(2.6, 1, 1)),
    (NEW, 4, S(2.5, 1, 1)),
    (NEW, 3, S(2.36, 1, 1)),
    (NEW, 2, S(2.5, 1, 0)),
    (NEW, 1, S(2.5, 1, 0)),
    (NEW, 0, S(2.5, 1, 0)),
    # The second pass is always 6 days.
    (S(2.5, 1, 1), 5, S(2.6, 6, 2)),
    (S(2.5, 1, 1), 4, S(2.5, 6, 2)),
    (S(2.5, 1, 1), 3, S(2.36, 6, 2)),
    # From the third pass on: interval * ease, with the ease from before this review.
    (S(2.5, 6, 2), 4, S(2.5, 15, 3)),
    (S(2.5, 6, 2), 5, S(2.6, 15, 3)),
    (S(2.5, 6, 2), 3, S(2.36, 15, 3)),
    (S(2.7, 6, 2), 5, S(2.8, 16, 3)),  # 6 * 2.7 = 16.2
    (S(2.8, 16, 3), 5, S(2.9, 45, 4)),  # 16 * 2.8 = 44.8
    (S(2.5, 15, 3), 4, S(2.5, 38, 4)),  # 37.5
    (S(2.5, 5, 2), 4, S(2.5, 13, 3)),  # 12.5 rounds up to 13 (Python's round() would say 12)
    # Failing a mature card sends it back to the start and keeps its ease.
    (S(2.5, 15, 3), 2, S(2.5, 1, 0)),
    (S(2.1, 90, 6), 0, S(2.1, 1, 0)),
    (S(1.3, 40, 5), 1, S(1.3, 1, 0)),
    # The ease never goes below 1.3.
    (S(1.3, 6, 2), 3, S(1.3, 8, 3)),  # 6 * 1.3 = 7.8
    (S(1.4, 10, 3), 3, S(1.3, 14, 4)),  # 1.4 - 0.14 = 1.26, held at 1.3
    # Recovering from a fail: one day, then six.
    (S(2.5, 1, 0), 4, S(2.5, 1, 1)),
]


@pytest.mark.parametrize(("before", "quality", "after"), KNOWN_OUTCOMES)
def test_known_outcomes(before, quality, after):
    assert sm2.review(before, quality) == after


def test_four_perfect_answers_in_a_row():
    state, intervals, eases = NEW, [], []
    for _ in range(4):
        state = sm2.review(state, 5)
        intervals.append(state.interval_days)
        eases.append(state.ease)
    assert intervals == [1, 6, 16, 45]
    assert eases == [2.6, 2.7, 2.8, 2.9]


def test_steady_good_answers_keep_the_ease_and_grow_the_interval():
    state, intervals = NEW, []
    for _ in range(4):
        state = sm2.review(state, 4)
        intervals.append(state.interval_days)
    assert intervals == [1, 6, 15, 38]
    assert state.ease == 2.5


def test_a_fail_in_the_middle_starts_the_climb_again():
    state = NEW
    for quality in (4, 4, 4):
        state = sm2.review(state, quality)
    assert state.interval_days == 15
    state = sm2.review(state, 1)
    assert state == S(2.5, 1, 0)
    first_pass = sm2.review(state, 4)
    assert first_pass.interval_days == 1
    assert sm2.review(first_pass, 4).interval_days == 6


def test_the_ease_does_not_drift_with_float_noise():
    state = NEW
    for _ in range(30):
        state = sm2.review(state, 3)
    assert state.ease == 1.3
    state = NEW
    for _ in range(7):
        state = sm2.review(state, 5)
    assert state.ease == 3.2  # exactly, not 3.1999999999999997


@pytest.mark.parametrize("bad", [-1, 6, 3.5, "4", None, True, False])
def test_quality_must_be_a_whole_number_from_0_to_5(bad):
    with pytest.raises(ValueError, match="quality"):
        sm2.review(NEW, bad)


def test_passing_is_3_or_more():
    assert [sm2.is_pass(q) for q in range(6)] == [False, False, False, True, True, True]


def test_review_does_not_change_the_state_it_was_given():
    before = S(2.5, 6, 2)
    sm2.review(before, 5)
    assert before == S(2.5, 6, 2)


# --- Due dates: whole days, counted in the person's own calendar ----------------------------------


def test_due_dates_are_the_start_of_a_local_day_in_utc():
    late_evening = datetime(2026, 12, 7, 7, 30, tzinfo=UTC)  # 23:30 on Dec 6 in Los Angeles
    # Reviewed on Dec 6 (local), so 1 day later is local midnight starting Dec 7: 08:00 UTC.
    assert sm2.next_due(late_evening, 1, LA) == datetime(2026, 12, 7, 8, 0, tzinfo=UTC)
    assert sm2.next_due(late_evening, 6, LA) == datetime(2026, 12, 12, 8, 0, tzinfo=UTC)


def test_the_same_moment_is_a_different_day_elsewhere():
    moment = datetime(2026, 12, 7, 7, 30, tzinfo=UTC)
    assert sm2.next_due(moment, 1, ZoneInfo("UTC")) == datetime(2026, 12, 8, 0, 0, tzinfo=UTC)
    # It is already Dec 7 in Tokyo, so "tomorrow" there is Dec 8 local = Dec 7, 15:00 UTC.
    assert sm2.next_due(moment, 1, ZoneInfo("Asia/Tokyo")) == datetime(
        2026, 12, 7, 15, 0, tzinfo=UTC
    )


def test_a_daylight_saving_change_keeps_the_card_due_at_local_midnight():
    noon = datetime(2026, 3, 7, 20, 0, tzinfo=UTC)  # noon in Los Angeles, before the clocks change
    assert sm2.next_due(noon, 1, LA) == datetime(2026, 3, 8, 8, 0, tzinfo=UTC)  # still PST
    assert sm2.next_due(noon, 2, LA) == datetime(2026, 3, 9, 7, 0, tzinfo=UTC)  # now PDT


def test_next_due_needs_a_timezone_aware_moment():
    with pytest.raises(ValueError, match="aware"):
        sm2.next_due(datetime(2026, 12, 7, 7, 30), 1, LA)
