"""Sprint 3 "done when", end to end on the demo data the `seed` command creates:
study a seeded deck, watch ratings move the next due dates, and find a card by text and by tag."""

import uuid
from datetime import datetime
from datetime import timezone as dt_timezone

import pytest
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.decks.models import Deck
from apps.study.models import CardState

UTC = dt_timezone.utc  # noqa: UP017 (the project supports Python 3.10)


@pytest.fixture
def demo(db, settings, monkeypatch):
    settings.DEBUG = True
    monkeypatch.setenv("SEED_DEMO_PASSWORD", "correct-horse-battery-staple")
    call_command("seed", verbosity=0)
    user = User.objects.get(email="demo@example.com")
    client = APIClient()
    client.force_authenticate(user)
    return user, client


def rate(client, card_id, quality):
    return client.post(
        "/api/study/review/",
        {"card": card_id, "quality": quality, "client_id": str(uuid.uuid4())},
        format="json",
    )


def test_study_a_seeded_deck_and_find_its_cards(demo, monkeypatch):
    user, client = demo
    now = datetime(2026, 12, 7, 12, 0, tzinfo=UTC)
    monkeypatch.setattr(timezone, "now", lambda: now)
    deck = Deck.objects.get(owner=user, title="Spanish basics")

    # A fresh deck: every card is new, and only the daily cap of them is offered.
    due = client.get("/api/study/due/", {"deck": deck.pk}).json()
    assert due["counts"]["new"] == 14
    cards = due["cards"]
    assert len(cards) == 14

    # Rate three cards differently; each lands on the SM-2 interval for its first review.
    again, good, easy = cards[0], cards[1], cards[2]
    for card, quality in ((again, 1), (good, 4), (easy, 5)):
        assert rate(client, card["id"], quality).status_code == 201

    def state(card):
        return CardState.objects.get(user=user, card_id=card["id"])

    assert state(again).repetitions == 0 and state(again).interval_days == 1
    assert state(good).repetitions == 1 and state(good).interval_days == 1
    assert state(easy).interval_days == 1 and float(state(easy).ease) > 2.5
    assert float(state(again).ease) == 2.5  # a failed review leaves ease alone

    # All three come back tomorrow, not today; the other eleven are still new.
    after = client.get("/api/study/due/", {"deck": deck.pk}).json()
    assert {c["id"] for c in after["cards"]}.isdisjoint({c["id"] for c in (again, good, easy)})
    assert after["counts"]["due"] == 0 and after["counts"]["new"] == 11

    # A day later the "good" card is due; a second Good moves it to 6 days, Easy more than that.
    now = datetime(2026, 12, 8, 12, 0, tzinfo=UTC)
    day2 = client.get("/api/study/due/", {"deck": deck.pk}).json()
    assert {c["id"] for c in (again, good, easy)} <= {c["id"] for c in day2["cards"]}
    assert rate(client, good["id"], 4).status_code == 201
    assert rate(client, easy["id"], 5).status_code == 201
    assert state(good).interval_days == 6
    assert state(easy).interval_days == 6
    assert state(good).due_at.date() == datetime(2026, 12, 14).date()

    # Search finds a card by its text, and cards by their deck's tag.
    by_text = client.get("/api/search/cards/", {"q": "gracias"}).json()
    assert [c["back"] for c in by_text["results"]] == ["gracias"]
    by_tag = client.get("/api/search/cards/", {"tag": "vocabulary"}).json()
    assert by_tag["count"] == 14
    assert {c["deck_title"] for c in by_tag["results"]} == {"Spanish basics"}
    decks = client.get("/api/search/decks/", {"tag": "beginner"}).json()
    assert decks["count"] == 3
