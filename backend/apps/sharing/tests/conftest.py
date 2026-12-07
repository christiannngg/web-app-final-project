import pytest
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.decks.models import Card, Deck
from conftest import PASSWORD


def client_for(user=None):
    client = APIClient()
    if user is not None:
        client.force_authenticate(user)
    return client


@pytest.fixture
def client(user):
    return client_for(user)


@pytest.fixture
def anon():
    return client_for()


@pytest.fixture
def other(db):
    return User.objects.create_user("other@example.com", PASSWORD)


@pytest.fixture
def admin(db):
    return User.objects.create_user("admin@example.com", PASSWORD, is_staff=True)


def make_deck(owner, title="Spanish", cards=(("hello", "hola"), ("water", "agua")), **extra):
    deck = Deck.objects.create(owner=owner, title=title, **extra)
    for n, (front, back) in enumerate(cards, start=1):
        Card.objects.create(deck=deck, front=front, back=back, position=n)
    return deck


def share(client, deck):
    res = client.post(f"/api/decks/{deck.pk}/share/")
    assert res.status_code == 200, res.content
    return res.json()["share_slug"]


@pytest.fixture
def shared(user, client):
    """A public deck owned by `user`, and its slug."""
    deck = make_deck(user, description="Everyday words")
    return deck, share(client, deck)
