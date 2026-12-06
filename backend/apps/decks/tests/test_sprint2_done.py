"""Sprint 2's "done when", through the API: one person builds a folder, a tagged deck and 10
cards; another person can neither read nor change any of it; markup in a card stays text."""

import pytest
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.decks.models import Card, Deck, Folder, Tag
from conftest import PASSWORD

pytestmark = pytest.mark.django_db

SCRIPT = "<script>alert(1)</script>"


def client_for(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


def test_build_a_folder_a_tagged_deck_and_ten_cards_that_nobody_else_can_touch(user):
    owner = client_for(user)
    folder = owner.post("/api/folders/", {"name": "Exams"}, format="json").json()
    deck = owner.post(
        "/api/decks/",
        {"title": "Chemistry", "folder": folder["id"], "tags": ["science", "exam"]},
        format="json",
    ).json()
    cards = [{"front": SCRIPT if n == 0 else f"Q{n}", "back": f"A{n}\nline two"} for n in range(10)]
    assert (
        owner.post(
            f"/api/decks/{deck['id']}/cards/bulk/", {"cards": cards}, format="json"
        ).status_code
        == 201
    )

    shown = owner.get(f"/api/decks/{deck['id']}/").json()
    assert (shown["folder"], shown["tags"], shown["card_count"]) == (
        folder["id"],
        ["exam", "science"],
        10,
    )
    listed = owner.get(f"/api/decks/{deck['id']}/cards/").json()
    assert listed[0]["front"] == SCRIPT  # stored as typed, only ever shown as text
    card_id = listed[1]["id"]

    intruder = client_for(User.objects.create_user("intruder@example.com", PASSWORD))
    deck_url, folder_url = f"/api/decks/{deck['id']}/", f"/api/folders/{folder['id']}/"
    card_url = f"{deck_url}cards/{card_id}/"
    for response in (
        intruder.get(deck_url),
        intruder.patch(deck_url, {"title": "Mine"}, format="json"),
        intruder.delete(deck_url),
        intruder.get(f"{deck_url}cards/"),
        intruder.post(f"{deck_url}cards/", {"front": "x", "back": "y"}, format="json"),
        intruder.patch(card_url, {"front": "x"}, format="json"),
        intruder.delete(card_url),
        intruder.get(folder_url),
        intruder.patch(folder_url, {"name": "Mine"}, format="json"),
        intruder.delete(folder_url),
    ):
        assert response.status_code == 404
    assert intruder.get("/api/decks/").json() == []
    assert intruder.get("/api/folders/").json() == []
    # ...and cannot attach their own deck to the owner's folder.
    mine = intruder.post("/api/decks/", {"title": "Mine", "folder": folder["id"]}, format="json")
    assert mine.status_code == 400

    # Nothing of the owner's changed.
    assert Deck.objects.get(pk=deck["id"]).title == "Chemistry"
    assert Card.objects.filter(deck_id=deck["id"]).count() == 10
    assert Folder.objects.get(pk=folder["id"]).name == "Exams"
    assert Tag.objects.filter(owner=user).count() == 2
