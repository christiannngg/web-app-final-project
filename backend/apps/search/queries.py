"""The searches. Every word must match (in any of the places that search looks), and everything is
limited to the caller's own decks and cards first.

Matching uses Django's `icontains`: the text is sent to the database as a bound parameter, and
`%`, `_` and `\\` in it are escaped, so they only ever match themselves.
"""

from datetime import datetime

from django.db.models import Exists, OuterRef, Q, Subquery

from apps.decks.models import Card, Deck
from apps.study.models import CardState
from apps.study.queue import unseen_cards


def words(q: str) -> list[str]:
    return q.split()


def _card_status_filter(user, due: str, day_end: datetime) -> Q:
    state = CardState.objects.filter(user=user, card=OuterRef("pk"))
    if due == "new":
        return ~Exists(state)
    if due == "due":
        return Q(Exists(state.filter(due_at__lt=day_end)))
    return Q(Exists(state.filter(due_at__gte=day_end)))  # "later": studied, not due today


def _deck_status_filter(user, due: str, day_end: datetime) -> Q:
    states = CardState.objects.filter(user=user, card__deck=OuterRef("pk"))
    if due == "new":
        return Q(Exists(unseen_cards(user).filter(deck=OuterRef("pk"))))
    if due == "due":
        return Q(Exists(states.filter(due_at__lt=day_end)))
    return Q(Exists(states.filter(due_at__gte=day_end)))


def search_decks(user, params: dict, day_end: datetime):
    """Decks whose title, description or a tag name contains every word."""
    decks = Deck.objects.filter(owner=user)
    through = Deck.tags.through

    for word in words(params.get("q", "")):
        tag_match = Exists(
            through.objects.filter(deck_id=OuterRef("pk"), tag__name__icontains=word)
        )
        decks = decks.filter(
            Q(title__icontains=word) | Q(description__icontains=word) | Q(tag_match)
        )

    if tag := params.get("tag"):
        decks = decks.filter(
            Exists(through.objects.filter(deck_id=OuterRef("pk"), tag__name__iexact=tag))
        )
    if folder := params.get("folder"):
        decks = (
            decks.filter(folder__isnull=True)
            if folder == "none"
            else decks.filter(folder_id=int(folder))
        )
    if due := params.get("due"):
        decks = decks.filter(_deck_status_filter(user, due, day_end))
    return decks


def search_cards(user, params: dict, day_end: datetime):
    """Cards whose front, back or hint contains every word."""
    cards = Card.objects.filter(deck__owner=user)

    for word in words(params.get("q", "")):
        cards = cards.filter(
            Q(front__icontains=word) | Q(back__icontains=word) | Q(hint__icontains=word)
        )

    if tag := params.get("tag"):
        through = Deck.tags.through
        cards = cards.filter(
            Exists(through.objects.filter(deck_id=OuterRef("deck_id"), tag__name__iexact=tag))
        )
    if folder := params.get("folder"):
        cards = (
            cards.filter(deck__folder__isnull=True)
            if folder == "none"
            else cards.filter(deck__folder_id=int(folder))
        )
    if deck := params.get("deck"):
        cards = cards.filter(deck_id=deck)
    if due := params.get("due"):
        cards = cards.filter(_card_status_filter(user, due, day_end))

    state_due = CardState.objects.filter(user=user, card=OuterRef("pk")).values("due_at")[:1]
    return (
        cards.select_related("deck")
        .annotate(state_due_at=Subquery(state_due))
        .order_by("-deck__updated_at", "deck_id", "position", "id")
    )
