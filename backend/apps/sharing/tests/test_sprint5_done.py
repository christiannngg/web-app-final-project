"""Sprint 5 "done when": pasted notes become a reviewed set of accepted cards, a public link works
while logged out, a clone appears in your library, and only an admin can act on a report."""

import json

import pytest

from apps.ai import service
from apps.decks.models import Deck
from apps.sharing.models import Report

from .conftest import client_for

pytestmark = pytest.mark.django_db


class Model:
    def generate(self, notes, count):
        return json.dumps(
            {
                "cards": [
                    {"front": "What makes energy?", "back": "Mitochondria", "hint": ""},
                    {"front": "Where is DNA?", "back": "The nucleus", "hint": ""},
                    {"front": "Junk", "back": "Rejected by the reviewer", "hint": ""},
                ]
            }
        )


def test_notes_to_reviewed_cards_to_public_link_to_clone_to_report(
    user, other, admin, settings, monkeypatch, django_capture_on_commit_callbacks
):
    settings.AI_API_KEY = "sk-test"
    monkeypatch.setattr(service, "get_provider", lambda: Model())
    author, classmate, anonymous = client_for(user), client_for(other), client_for()

    # 1. Paste notes, get suggestions, edit one, reject one, save the rest into a new deck.
    notes = "Mitochondria make most of the cell's energy. The nucleus holds the DNA."
    suggested = author.post("/api/ai/cards/", {"notes": notes, "count": 3}).json()["cards"]
    assert len(suggested) == 3
    accepted = [dict(suggested[0], back="The mitochondria"), suggested[1]]  # the third is rejected
    deck_id = author.post("/api/decks/", {"title": "Cells"}, format="json").json()["id"]
    res = author.post(f"/api/decks/{deck_id}/cards/bulk/", {"cards": accepted}, format="json")
    assert res.status_code == 201
    assert list(Deck.objects.get(pk=deck_id).cards.values_list("front", "back")) == [
        ("What makes energy?", "The mitochondria"),
        ("Where is DNA?", "The nucleus"),
    ]

    # 2. Share it; a visitor who is logged out can read it.
    slug = author.post(f"/api/decks/{deck_id}/share/").json()["share_slug"]
    seen = anonymous.get(f"/api/decks/shared/{slug}/")
    assert seen.status_code == 200 and seen.json()["card_count"] == 2
    assert user.email not in seen.content.decode()

    # 3. A classmate clones it: it is in their library, with their own cards.
    assert anonymous.post(f"/api/decks/shared/{slug}/clone/").status_code == 401
    cloned = classmate.post(f"/api/decks/shared/{slug}/clone/")
    assert cloned.status_code == 201
    mine = [d["title"] for d in classmate.get("/api/decks/").json()]
    assert mine == ["Cells"] and Deck.objects.get(owner=other).cards.count() == 2

    # 4. They report it. Only an admin can see or act on the report.
    assert (
        classmate.post(f"/api/decks/shared/{slug}/report/", {"reason": "spam"}).status_code == 201
    )
    report = Report.objects.get()
    for who in (author, classmate, anonymous):
        assert who.get("/api/moderation/reports/").status_code in (401, 403)
        assert who.post(
            f"/api/moderation/reports/{report.pk}/unpublish/", {"note": "x"}
        ).status_code in (
            401,
            403,
        )
    assert anonymous.get(f"/api/decks/shared/{slug}/").status_code == 200  # nothing changed

    admin_client = client_for(admin)
    assert admin_client.get("/api/moderation/reports/").json()["total"] == 1
    with django_capture_on_commit_callbacks(execute=True):
        res = admin_client.post(f"/api/moderation/reports/{report.pk}/unpublish/", {"note": "Spam"})
    assert res.status_code == 200
    assert anonymous.get(f"/api/decks/shared/{slug}/").status_code == 404
    assert Deck.objects.filter(owner=other).count() == 1  # the classmate keeps their copy
    assert author.get("/api/notices/").json()[0]["kind"] == "deck_unpublished"
