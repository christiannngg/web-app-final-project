from datetime import datetime
from datetime import timezone as dt_timezone

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.decks.models import Card, Deck, Folder, Tag
from apps.study.models import CardState
from conftest import PASSWORD

UTC = dt_timezone.utc  # noqa: UP017 (the project supports Python 3.10)


@pytest.fixture(autouse=True)
def clock(monkeypatch):
    """Noon UTC on Mon 7 Dec 2026, so "due today" means before Dec 8 00:00 UTC."""
    now = datetime(2026, 12, 7, 12, 0, tzinfo=UTC)
    monkeypatch.setattr(timezone, "now", lambda: now)
    return now


@pytest.fixture
def client(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.fixture
def intruder(db):
    return User.objects.create_user("other@example.com", PASSWORD)


def make_deck(owner, title, cards=(), *, tags=(), folder=None, description=""):
    """`cards` are (front, back) or (front, back, hint) tuples."""
    deck = Deck.objects.create(owner=owner, title=title, description=description, folder=folder)
    for name in tags:
        tag, _ = Tag.objects.get_or_create(owner=owner, name=name)
        deck.tags.add(tag)
    made = []
    for position, (front, back, *hint) in enumerate(cards, start=1):
        made.append(
            Card.objects.create(
                deck=deck, front=front, back=back, hint=hint[0] if hint else "", position=position
            )
        )
    return deck, made


def make_folder(owner, name):
    return Folder.objects.create(owner=owner, name=name)


def study(user, card, due_at):
    return CardState.objects.create(
        user=user,
        card=card,
        interval_days=6,
        repetitions=2,
        due_at=due_at,
        last_reviewed_at=due_at,
    )


def fronts(res):
    return [hit["front"] for hit in res.json()["results"]]


def titles(res):
    return [deck["title"] for deck in res.json()["results"]]
