"""Sprint 4 "done when", end to end on the seeded demo data:
the dashboard shows real numbers from reviews, an exported deck re-imports to an identical deck,
and a malicious CSV is rejected or neutralized."""

import csv
import io
import uuid
from datetime import datetime
from datetime import timezone as dt_timezone

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.decks.models import Card, Deck

from .conftest import deck_snapshot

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


def upload(client, data: bytes, commit=False):
    url = "/api/import/decks/" if commit else "/api/import/decks/preview/"
    return client.post(
        url, {"file": SimpleUploadedFile("f.csv", data, "text/csv")}, format="multipart"
    )


def test_the_dashboard_counts_real_reviews(demo, monkeypatch):
    user, client = demo
    monkeypatch.setattr(timezone, "now", lambda: datetime(2026, 12, 7, 12, 0, tzinfo=UTC))
    deck = Deck.objects.get(owner=user, title="Spanish basics")
    cards = client.get("/api/study/due/", {"deck": deck.pk}).json()["cards"][:5]
    for card, quality in zip(cards, (1, 4, 5, 3, 4), strict=True):
        res = client.post(
            "/api/study/review/",
            {"card": card["id"], "quality": quality, "client_id": str(uuid.uuid4())},
            format="json",
        )
        assert res.status_code == 201

    stats = client.get("/api/study/stats/").json()

    assert stats["today"] == "2026-12-07"
    assert stats["days"][-1] == {"date": "2026-12-07", "reviews": 5, "correct": 3}
    assert stats["all_time"]["reviews"] == 5 and stats["all_time"]["accuracy"] == 0.6
    assert stats["streak"] == {"current": 1, "longest": 1, "studied_today": True}
    assert stats["maturity"]["total"] == Card.objects.filter(deck__owner=user).count()
    assert stats["maturity"]["learning"] == 5
    assert stats["goal"]["reviewed_today"] == 5 and stats["has_reviews"] is True


def test_an_exported_deck_comes_back_identical(demo):
    user, client = demo
    deck = Deck.objects.get(owner=user, title="Spanish basics")
    before = deck_snapshot(deck)
    data = b"".join(client.get("/api/export/decks/", {"deck": deck.pk}).streaming_content)
    friend = User.objects.create_user("friend@example.com", "correct-horse-battery-staple")
    other = APIClient()
    other.force_authenticate(friend)

    assert upload(other, data, commit=True).json()["ok"] is True

    assert deck_snapshot(Deck.objects.get(owner=friend)) == before


def test_a_malicious_csv_is_neutralized_and_stays_so(demo):
    user, client = demo
    rows = [
        ["deck", "front", "back"],
        ["=cmd|' /C calc'!A0", "@SUM(1+1)", '+HYPERLINK("http://evil.example")'],
    ]
    buffer = io.StringIO()
    csv.writer(buffer, lineterminator="\r\n").writerows(rows)

    assert upload(client, buffer.getvalue().encode(), commit=True).json()["ok"] is True
    out = b"".join(client.get("/api/export/decks/").streaming_content).decode("utf-8-sig")

    for row in list(csv.reader(io.StringIO(out, newline="")))[1:]:
        assert all(not c or c[0] not in "=+-@\t\r" for c in row)
    # ...and a file that is not CSV at all is rejected outright.
    assert upload(client, b"PK\x03\x04binary").json()["ok"] is False
