import uuid
from datetime import datetime, timedelta
from datetime import timezone as dt_timezone

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from apps.accounts.models import profile_for
from apps.decks.models import Card
from apps.study.models import CardState, ReviewLog
from apps.study.stats import streaks

from .conftest import client_for, make_deck, review, set_timezone

pytestmark = pytest.mark.django_db
UTC = dt_timezone.utc  # noqa: UP017
URL = "/api/study/stats/"
NOON = datetime(2026, 12, 7, 12, 0, tzinfo=UTC)  # Monday; "today" for every test here


def log(user, card, when, quality=4):
    return ReviewLog.objects.create(
        user=user,
        card=card,
        quality=quality,
        was_new=False,
        interval_before=0,
        ease_after=2.5,
        interval_after=1,
        repetitions_after=1,
        due_at=when,
        reviewed_at=when,
        client_id=uuid.uuid4(),
    )


def days_ago(n, hour=12):
    return (NOON - timedelta(days=n)).replace(hour=hour)


@pytest.fixture
def card(user):
    return make_deck(user, "Deck", 3)[1][0]


def get(client, **params):
    res = client.get(URL, params)
    assert res.status_code == 200, res.content
    return res.json()


def test_a_new_person_has_nothing_yet_but_still_gets_a_full_set_of_days(client, user, clock):
    body = get(client)

    assert body["has_reviews"] is False
    assert len(body["days"]) == 30
    assert body["days"][-1] == {"date": "2026-12-07", "reviews": 0, "correct": 0}
    assert body["days"][0]["date"] == "2026-11-08"
    assert body["window"]["accuracy"] is None and body["all_time"]["accuracy"] is None
    assert body["streak"] == {"current": 0, "longest": 0, "studied_today": False}
    assert body["maturity"] == {"new": 0, "learning": 0, "mature": 0, "total": 0}
    assert body["goal"] == {
        "daily_goal": profile_for(user).daily_goal,
        "reviewed_today": 0,
        "met": False,
    }


def test_reviews_are_counted_per_day_and_accuracy_counts_good_and_easy(client, user, card, clock):
    for quality in (1, 3, 4, 5):  # today: one wrong, one hard, two known
        log(user, card, NOON, quality)
    log(user, card, days_ago(1), 5)

    body = get(client)

    assert body["days"][-1] == {"date": "2026-12-07", "reviews": 4, "correct": 2}
    assert body["days"][-2] == {"date": "2026-12-06", "reviews": 1, "correct": 1}
    assert body["window"]["reviews"] == 5 and body["window"]["correct"] == 3
    assert body["window"]["accuracy"] == 0.6
    assert body["window"]["days_studied"] == 2
    assert body["has_reviews"] is True


def test_days_belong_to_the_persons_own_timezone(client, user, card, clock):
    set_timezone(user, "America/Los_Angeles")
    # 06:30 UTC on the 7th is 22:30 on the 6th in Los Angeles; 08:30 UTC is 00:30 on the 7th.
    log(user, card, datetime(2026, 12, 7, 6, 30, tzinfo=UTC))
    log(user, card, datetime(2026, 12, 7, 8, 30, tzinfo=UTC))

    body = get(client)

    assert body["today"] == "2026-12-07"
    by_day = {d["date"]: d["reviews"] for d in body["days"]}
    assert by_day["2026-12-06"] == 1
    assert by_day["2026-12-07"] == 1
    assert body["timezone"] == "America/Los_Angeles"


def test_the_window_can_be_longer_and_older_reviews_still_count_in_all_time(
    client, user, card, clock
):
    log(user, card, days_ago(100))
    log(user, card, NOON)

    short = get(client)
    longer = get(client, days=120)

    assert short["window"]["reviews"] == 1 and short["all_time"]["reviews"] == 2
    assert len(longer["days"]) == 120 and longer["window"]["reviews"] == 2


@pytest.mark.parametrize("days", ["6", "366", "0", "-3", "abc"])
def test_a_silly_window_is_a_clear_400(client, days):
    res = client.get(URL, {"days": days})
    assert res.status_code == 400
    assert "between 7 and 365" in str(res.json())


def test_the_streak_counts_consecutive_days_up_to_today(client, user, card, clock):
    for n in (0, 1, 2):
        log(user, card, days_ago(n))
    log(user, card, days_ago(5))  # a gap, then an older two-day run
    log(user, card, days_ago(6))

    body = get(client)

    assert body["streak"] == {"current": 3, "longest": 3, "studied_today": True}


def test_the_streak_survives_until_the_end_of_today_but_not_longer(client, user, card, clock):
    log(user, card, days_ago(1))
    log(user, card, days_ago(2))
    assert get(client)["streak"] == {"current": 2, "longest": 2, "studied_today": False}

    clock.now = NOON + timedelta(days=1)  # a whole day was missed
    assert get(client)["streak"] == {"current": 0, "longest": 2, "studied_today": False}


def test_the_longest_streak_remembers_a_better_past(client, user, card, clock):
    for n in range(20, 14, -1):  # six days in a row, long ago
        log(user, card, days_ago(n))
    log(user, card, days_ago(1))

    assert get(client)["streak"] == {"current": 1, "longest": 6, "studied_today": False}


def test_streak_arithmetic_across_a_daylight_saving_change(client, user, card, clock):
    set_timezone(user, "America/New_York")  # clocks go back on 1 Nov 2026, a 25-hour day
    for day in (30, 31):
        log(user, card, datetime(2026, 10, day, 15, tzinfo=UTC))
    log(user, card, datetime(2026, 11, 1, 15, tzinfo=UTC))
    log(user, card, datetime(2026, 11, 2, 15, tzinfo=UTC))
    clock.now = datetime(2026, 11, 2, 18, tzinfo=UTC)

    assert get(client)["streak"]["current"] == 4


def test_streaks_function_edge_cases():
    today = datetime(2026, 12, 7).date()
    assert streaks(set(), today).current == 0
    assert streaks({today}, today) == streaks({today}, today)
    one = streaks({today - timedelta(days=2)}, today)
    assert (one.current, one.longest) == (0, 1)


def test_cards_by_maturity(client, user, clock):
    _, cards = make_deck(user, "Deck", 5)
    for card, interval in zip(cards[:3], (1, 20, 21), strict=True):
        CardState.objects.create(
            user=user, card=card, interval_days=interval, due_at=NOON, last_reviewed_at=NOON
        )

    assert get(client)["maturity"] == {"new": 2, "learning": 2, "mature": 1, "total": 5}


def test_history_survives_deleting_the_card_and_its_deck(client, user, card, clock):
    log(user, card, NOON)
    log(user, card, days_ago(1))
    card.deck.delete()

    body = get(client)

    assert Card.objects.count() == 0
    assert body["all_time"]["reviews"] == 2
    assert body["streak"]["current"] == 2
    assert body["maturity"]["total"] == 0


def test_the_goal_is_met_by_counting_every_answer_today(client, user, card, clock):
    profile = profile_for(user)
    profile.daily_goal = 3
    profile.save(update_fields=["daily_goal"])
    log(user, card, NOON, 1)
    log(user, card, NOON, 4)
    assert get(client)["goal"] == {"daily_goal": 3, "reviewed_today": 2, "met": False}

    log(user, card, NOON, 4)
    assert get(client)["goal"] == {"daily_goal": 3, "reviewed_today": 3, "met": True}


def test_real_reviews_show_up(client, user, card, clock):
    review(client, card, 4)
    review(client, card, 1)

    body = get(client)

    assert body["days"][-1]["reviews"] == 2 and body["days"][-1]["correct"] == 1
    assert body["streak"]["current"] == 1


def test_nobody_sees_anybody_elses_numbers(client, user, intruder, card, clock):
    log(user, card, NOON)
    other = make_deck(intruder, "Theirs", 2)[1][0]
    log(intruder, other, NOON)
    log(intruder, other, days_ago(1))

    mine = get(client)
    theirs = get(client_for(intruder))

    assert mine["all_time"]["reviews"] == 1 and mine["maturity"]["total"] == 3
    assert theirs["all_time"]["reviews"] == 2 and theirs["maturity"]["total"] == 2


def test_it_needs_a_login(db):
    from rest_framework.test import APIClient

    assert APIClient().get(URL).status_code == 401


def test_the_number_of_queries_does_not_grow_with_the_history(client, user, card, clock):
    log(user, card, NOON)
    get(client)  # the first request also creates the profile; don't count that
    with CaptureQueriesContext(connection) as small:
        get(client)
    for n in range(1, 60):
        log(user, card, days_ago(n % 25))
    with CaptureQueriesContext(connection) as big:
        get(client)

    assert len(big) == len(small)
