import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.decks.models import Card, Deck, Folder, Tag
from conftest import PASSWORD

HEADER = "deck,description,folder,tags,front,back,hint"


@pytest.fixture
def client(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.fixture
def intruder(db):
    return User.objects.create_user("other@example.com", PASSWORD)


def client_for(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


def make_deck(owner, title, cards=(), *, description="", folder=None, tags=()):
    """`cards` are (front, back) or (front, back, hint) tuples."""
    folder_obj = Folder.objects.get_or_create(owner=owner, name=folder)[0] if folder else None
    deck = Deck.objects.create(owner=owner, title=title, description=description, folder=folder_obj)
    for name in tags:
        deck.tags.add(Tag.objects.get_or_create(owner=owner, name=name)[0])
    for position, card in enumerate(cards, start=1):
        front, back, *rest = card
        Card.objects.create(
            deck=deck, front=front, back=back, hint=rest[0] if rest else "", position=position
        )
    return deck


def csv_file(text, name="decks.csv"):
    data = text.encode("utf-8") if isinstance(text, str) else text
    return SimpleUploadedFile(name, data, content_type="text/csv")


def csv_text(*rows, header=HEADER):
    return "\r\n".join([header, *rows]) + "\r\n"


def upload(client, text, *, commit=False, name="decks.csv"):
    url = "/api/import/decks/" if commit else "/api/import/decks/preview/"
    return client.post(url, {"file": csv_file(text, name)}, format="multipart")


def deck_snapshot(deck):
    """Everything about a deck that an import is supposed to reproduce."""
    return {
        "title": deck.title,
        "description": deck.description,
        "folder": deck.folder.name if deck.folder else None,
        "tags": sorted(t.name for t in deck.tags.all()),
        "cards": list(deck.cards.order_by("position", "id").values_list("front", "back", "hint")),
    }
