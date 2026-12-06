"""The SM-2 spaced-repetition algorithm, as pure functions (no Django, no database, no clock).

Each review of a card is rated 0 to 5 (the "quality" of the answer):
    0 total blackout   1 wrong, and it felt unfamiliar   2 wrong, but it felt close
    3 right, with effort   4 right after a pause   5 right, instantly

From the card's schedule before the review (ease, interval, passes in a row) and that rating, SM-2
gives the schedule after it:
- A pass (3 to 5): the first one makes the interval 1 day, the second 6 days, and from then on the
  last interval times the ease. The interval uses the ease the card had *before* this review.
  The ease then moves by 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02), and never drops below 1.3.
- A fail (0 to 2): the card starts over (0 passes, 1 day) and its ease is left as it was.

Two small choices, made so results are exact and repeatable:
- Intervals round half up (12.5 gives 13). Python's own round() goes to the nearest even number.
- The ease is kept to 2 decimal places, so it cannot pick up float noise such as 3.1999999999999997.

Due dates are whole days in the person's own calendar: a card due "in 1 day" is due from local
midnight tomorrow, whatever time of day it was reviewed.
"""

import math
from dataclasses import dataclass
from datetime import datetime, time, timedelta, tzinfo
from datetime import timezone as dt_timezone

INITIAL_EASE = 2.5
MIN_EASE = 1.3
PASS_QUALITY = 3
FIRST_INTERVAL = 1
SECOND_INTERVAL = 6


@dataclass(frozen=True)
class Schedule:
    """Where a card stands: how easy it is, how many days to the next review, passes in a row."""

    ease: float
    interval_days: int
    repetitions: int


# A card that has never been reviewed.
NEW = Schedule(ease=INITIAL_EASE, interval_days=0, repetitions=0)


def is_pass(quality: int) -> bool:
    return quality >= PASS_QUALITY


def _check_quality(quality) -> int:
    # bool is a kind of int in Python, and True is not a rating.
    if isinstance(quality, bool) or not isinstance(quality, int) or not 0 <= quality <= 5:
        raise ValueError(f"quality must be a whole number from 0 to 5, not {quality!r}")
    return quality


def _round_half_up(value: float) -> int:
    return math.floor(value + 0.5)


def review(current: Schedule, quality: int) -> Schedule:
    """The schedule after answering with this quality."""
    quality = _check_quality(quality)

    if not is_pass(quality):
        return Schedule(ease=current.ease, interval_days=FIRST_INTERVAL, repetitions=0)

    if current.repetitions == 0:
        interval = FIRST_INTERVAL
    elif current.repetitions == 1:
        interval = SECOND_INTERVAL
    else:
        interval = max(FIRST_INTERVAL, _round_half_up(current.interval_days * current.ease))

    miss = 5 - quality
    ease = current.ease + (0.1 - miss * (0.08 + miss * 0.02))
    ease = round(max(MIN_EASE, ease), 2)
    return Schedule(ease=ease, interval_days=interval, repetitions=current.repetitions + 1)


def next_due(reviewed_at: datetime, interval_days: int, tz: tzinfo) -> datetime:
    """When a card reviewed at `reviewed_at` is due again: the start of a day in `tz`, in UTC."""
    if reviewed_at.tzinfo is None or reviewed_at.utcoffset() is None:
        raise ValueError("reviewed_at must be timezone-aware")
    local_day = reviewed_at.astimezone(tz).date() + timedelta(days=interval_days)
    return datetime.combine(local_day, time.min, tzinfo=tz).astimezone(dt_timezone.utc)
