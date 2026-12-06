"""What the progress dashboard shows, worked out from the review log.

Everything is counted in the person's own days (their profile timezone), so a review at 11 pm
belongs to that evening, not to tomorrow in UTC. The log is never edited and survives card
deletion, so totals and streaks never shrink when a deck is deleted.
"""

from dataclasses import dataclass
from datetime import date, datetime, timedelta

from django.db.models import Count, Q
from django.db.models.functions import TruncDate

from apps.accounts.models import profile_for
from apps.decks.models import Card

from .clock import user_zone
from .models import CardState, ReviewLog

# Good (4) and Easy (5) mean the card was known. Hard (3) is still a pass for scheduling, but the
# person had to struggle, so it does not count as "correct" here.
CORRECT_QUALITY = 4
# The Anki convention: a card whose next gap is three weeks or more is mature.
MATURE_INTERVAL_DAYS = 21

DEFAULT_DAYS = 30
MIN_DAYS = 7
MAX_DAYS = 365


@dataclass
class Streak:
    current: int
    longest: int
    studied_today: bool


def accuracy(correct: int, reviews: int) -> float | None:
    """The share of answers that were Good or Easy, or None when there are no answers yet."""
    return round(correct / reviews, 4) if reviews else None


def streaks(days_studied: set[date], today: date) -> Streak:
    """Consecutive days with at least one review.

    The current streak is still alive if the person has not studied yet today but did yesterday:
    they have until the end of today to keep it.
    """
    studied_today = today in days_studied
    cursor = today if studied_today else today - timedelta(days=1)
    current = 0
    while cursor in days_studied:
        current += 1
        cursor -= timedelta(days=1)

    longest = run = 0
    previous = None
    for day in sorted(days_studied):
        run = run + 1 if previous is not None and day - previous == timedelta(days=1) else 1
        longest = max(longest, run)
        previous = day
    return Streak(current=current, longest=longest, studied_today=studied_today)


def maturity(user) -> dict[str, int]:
    """The person's cards by how well they are known: new, learning or mature."""
    total = Card.objects.filter(deck__owner=user).count()
    states = CardState.objects.filter(user=user, card__deck__owner=user)
    counts = states.aggregate(
        mature=Count("id", filter=Q(interval_days__gte=MATURE_INTERVAL_DAYS)),
        seen=Count("id"),
    )
    return {
        "new": total - counts["seen"],
        "learning": counts["seen"] - counts["mature"],
        "mature": counts["mature"],
        "total": total,
    }


def build_stats(user, now: datetime, days: int = DEFAULT_DAYS) -> dict:
    tz = user_zone(user)
    today = now.astimezone(tz).date()

    per_day = {
        row["day"]: row
        for row in ReviewLog.objects.filter(user=user)
        .annotate(day=TruncDate("reviewed_at", tzinfo=tz))
        .values("day")
        .annotate(
            reviews=Count("id"),
            correct=Count("id", filter=Q(quality__gte=CORRECT_QUALITY)),
        )
        .order_by("day")
    }

    series = []
    for offset in range(days - 1, -1, -1):
        day = today - timedelta(days=offset)
        row = per_day.get(day)
        series.append(
            {
                "date": day.isoformat(),
                "reviews": row["reviews"] if row else 0,
                "correct": row["correct"] if row else 0,
            }
        )

    window_reviews = sum(d["reviews"] for d in series)
    window_correct = sum(d["correct"] for d in series)
    all_reviews = sum(row["reviews"] for row in per_day.values())
    all_correct = sum(row["correct"] for row in per_day.values())
    streak = streaks(set(per_day), today)
    reviewed_today = series[-1]["reviews"]
    daily_goal = profile_for(user).daily_goal

    return {
        "timezone": str(tz),
        "today": today.isoformat(),
        "days": series,
        "window": {
            "days": days,
            "reviews": window_reviews,
            "correct": window_correct,
            "accuracy": accuracy(window_correct, window_reviews),
            "days_studied": sum(1 for d in series if d["reviews"]),
        },
        "all_time": {
            "reviews": all_reviews,
            "correct": all_correct,
            "accuracy": accuracy(all_correct, all_reviews),
            "days_studied": len(per_day),
        },
        "streak": {
            "current": streak.current,
            "longest": streak.longest,
            "studied_today": streak.studied_today,
        },
        "maturity": maturity(user),
        "goal": {
            "daily_goal": daily_goal,
            "reviewed_today": reviewed_today,
            "met": reviewed_today >= daily_goal,
        },
        "has_reviews": all_reviews > 0,
    }
