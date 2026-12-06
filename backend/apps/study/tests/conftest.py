from dataclasses import dataclass
from datetime import datetime
from datetime import timezone as dt_timezone

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User, profile_for
from apps.decks.models import Card, Deck
from conftest import PASSWORD

UTC = dt_timezone.utc  # noqa: UP017 (the project supports Python 3.10)


@dataclass
class Clock:
    now: datetime


@pytest.fixture
def clock(monkeypatch):
    """A clock the test controls. Noon UTC on Mon 7 Dec 2026 unless it is moved."""
    clock = Clock(datetime(2026, 12, 7, 12, 0, tzinfo=UTC))
    monkeypatch.setattr(timezone, "now", lambda: clock.now)
    return clock


def client_for(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.fixture
def client(user):
    return client_for(user)


@pytest.fixture
def intruder(db):
    return User.objects.create_user("other@example.com", PASSWORD)


def set_timezone(user, name):
    profile = profile_for(user)
    profile.timezone = name
    profile.save(update_fields=["timezone"])


def make_deck(owner, title="Biology", cards=3):
    deck = Deck.objects.create(owner=owner, title=title)
    made = [
        Card.objects.create(deck=deck, front=f"{title} front {n}", back=f"back {n}", position=n)
        for n in range(1, cards + 1)
    ]
    return deck, made


def review(client, card, quality, client_id=None):
    import uuid

    return client.post(
        "/api/study/review/",
        {"card": card.pk, "quality": quality, "client_id": str(client_id or uuid.uuid4())},
        format="json",
    )
