"""Which cards to study now: what is due, then new cards up to the daily cap."""

from dataclasses import dataclass, field
from datetime import datetime

from django.db.models import Count, Exists, Min, OuterRef

from apps.decks.models import Card, Deck

from .clock import day_bounds, user_zone
from .models import CardState, ReviewLog

NEW_CARDS_PER_DAY = 20
DEFAULT_LIMIT = 50
MAX_LIMIT = 200


@dataclass
class Queue:
    reviews: list[CardState]  # cards already learned that are due, most overdue first
    new: list[Card]  # never reviewed, in deck order
    due_count: int  # every due card, not only those within the limit
    new_count: int  # new cards that may be studied today (after the cap)
    total_cards: int
    new_introduced_today: int
    next_due_at: datetime | None
    timezone: str
    day_end: datetime = field(repr=False, default=None)


def unseen_cards(user):
    """The person's cards that have never been reviewed."""
    seen = CardState.objects.filter(user=user, card=OuterRef("pk"))
    return Card.objects.filter(deck__owner=user).filter(~Exists(seen))


def new_cards_left_today(user, start: datetime, end: datetime) -> tuple[int, int]:
    """(new cards first reviewed today, how many more may be started today)."""
    introduced = ReviewLog.objects.filter(
        user=user, was_new=True, reviewed_at__gte=start, reviewed_at__lt=end
    ).count()
    return introduced, max(0, NEW_CARDS_PER_DAY - introduced)


def study_queue(user, now: datetime, *, deck: Deck | None = None, limit: int = DEFAULT_LIMIT):
    tz = user_zone(user)
    start, end = day_bounds(now, tz)

    states = CardState.objects.filter(user=user, card__deck__owner=user)
    cards = Card.objects.filter(deck__owner=user)
    unseen = unseen_cards(user)
    if deck is not None:
        states = states.filter(card__deck=deck)
        cards = cards.filter(deck=deck)
        unseen = unseen.filter(deck=deck)

    due = states.filter(due_at__lt=end)
    introduced, allowed = new_cards_left_today(user, start, end)

    due_count = due.count()
    unseen_count = unseen.count()
    new_count = min(unseen_count, allowed)

    reviews = list(due.select_related("card__deck").order_by("due_at", "id")[:limit])
    room = min(limit - len(reviews), allowed)
    new = (
        list(unseen.select_related("deck").order_by("deck_id", "position", "id")[:room])
        if room > 0
        else []
    )

    next_due_at = None
    if not reviews and not new:
        # Nothing to do now. When is there something? The next card to come due, or tomorrow if
        # new cards are only waiting for the daily cap to reset.
        upcoming = states.filter(due_at__gte=end).aggregate(first=Min("due_at"))["first"]
        candidates = [upcoming] if upcoming else []
        if unseen_count > 0 and allowed == 0:
            candidates.append(end)
        next_due_at = min(candidates) if candidates else None

    return Queue(
        reviews=reviews,
        new=new,
        due_count=due_count,
        new_count=new_count,
        total_cards=cards.count(),
        new_introduced_today=introduced,
        next_due_at=next_due_at,
        timezone=str(tz),
        day_end=end,
    )


def deck_counts(user, now: datetime) -> dict[int, dict[str, int]]:
    """Per deck: cards due today and cards never reviewed (before the daily cap)."""
    _, end = day_bounds(now, user_zone(user))
    counts: dict[int, dict[str, int]] = {}
    due = (
        CardState.objects.filter(user=user, card__deck__owner=user, due_at__lt=end)
        .values("card__deck")
        .annotate(n=Count("id"))
    )
    for row in due:
        counts.setdefault(row["card__deck"], {"due": 0, "new": 0})["due"] = row["n"]
    unseen = unseen_cards(user).values("deck").annotate(n=Count("id"))
    for row in unseen:
        counts.setdefault(row["deck"], {"due": 0, "new": 0})["new"] = row["n"]
    return counts
