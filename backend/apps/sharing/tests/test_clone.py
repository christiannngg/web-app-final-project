import pytest
from django.utils import timezone

from apps.accounts.models import profile_for
from apps.decks.models import Card, Deck, Tag
from apps.study.models import CardState, ReviewLog

from .conftest import client_for, make_deck

pytestmark = pytest.mark.django_db


def clone_url(slug):
    return f"/api/decks/shared/{slug}/clone/"


def test_a_visitor_must_log_in_to_clone(anon, shared):
    _, slug = shared

    assert anon.post(clone_url(slug)).status_code == 401
    assert Deck.objects.count() == 1


def test_cloning_copies_the_cards_into_my_library(shared, other):
    deck, slug = shared
    deck.tags.add(Tag.objects.create(owner=deck.owner, name="beginner"))
    profile = profile_for(deck.owner)
    profile.display_name = "Ana"
    profile.save()

    res = client_for(other).post(clone_url(slug))

    assert res.status_code == 201
    body = res.json()
    assert body["already_cloned"] is False
    mine = Deck.objects.get(owner=other)
    assert body["deck"]["id"] == mine.pk
    assert [(c.front, c.back, c.position) for c in mine.cards.all()] == [
        ("hello", "hola", 1),
        ("water", "agua", 2),
    ]
    assert mine.description == "Everyday words"
    assert [t.name for t in mine.tags.all()] == ["beginner"]
    assert mine.tags.get().owner == other  # my own tag, not the original's
    assert mine.attribution == "Spanish by Ana"
    assert mine.cloned_from == deck
    assert (mine.is_public, mine.share_slug) == (False, None)
    assert Card.objects.filter(deck=deck).count() == 2  # the original is untouched


def test_review_history_is_not_copied(shared, other, user):
    deck, slug = shared
    card = deck.cards.first()
    CardState.objects.create(
        user=user, card=card, due_at=timezone.now(), last_reviewed_at=timezone.now()
    )
    ReviewLog.objects.create(
        user=user,
        card=card,
        quality=5,
        was_new=True,
        interval_before=0,
        ease_after=2.5,
        interval_after=1,
        repetitions_after=1,
        due_at=timezone.now(),
    )

    client_for(other).post(clone_url(slug))

    assert CardState.objects.filter(user=other).count() == 0
    assert ReviewLog.objects.filter(user=other).count() == 0
    assert CardState.objects.count() == 1


def test_cloning_twice_returns_the_first_copy(shared, other):
    _, slug = shared
    client = client_for(other)
    first = client.post(clone_url(slug)).json()["deck"]["id"]

    res = client.post(clone_url(slug))

    assert res.status_code == 200
    assert res.json()["already_cloned"] is True and res.json()["deck"]["id"] == first
    assert Deck.objects.filter(owner=other).count() == 1


def test_the_database_itself_refuses_a_second_clone(shared, other):
    from django.db import IntegrityError, transaction

    deck, _ = shared
    Deck.objects.create(owner=other, title="One", cloned_from=deck)

    with pytest.raises(IntegrityError), transaction.atomic():
        Deck.objects.create(owner=other, title="Two", cloned_from=deck)


def test_a_title_i_already_use_gets_a_number(shared, other):
    _, slug = shared
    make_deck(other, "Spanish", cards=[("mine", "mine")])

    client_for(other).post(clone_url(slug))

    assert sorted(Deck.objects.filter(owner=other).values_list("title", flat=True)) == [
        "Spanish",
        "Spanish (2)",
    ]
    assert Deck.objects.get(owner=other, title="Spanish").cards.get().front == "mine"


def test_you_cannot_clone_your_own_deck(client, shared):
    _, slug = shared

    assert client.post(clone_url(slug)).status_code == 400


def test_a_revoked_or_unknown_link_cannot_be_cloned(client, other, shared):
    deck, slug = shared
    client.delete(f"/api/decks/{deck.pk}/share/")

    assert client_for(other).post(clone_url(slug)).status_code == 404
    assert client_for(other).post(clone_url("nope")).status_code == 404


def test_my_copy_is_mine_to_edit_and_survives_the_original(client, shared, other):
    deck, slug = shared
    mine_client = client_for(other)
    mine_id = mine_client.post(clone_url(slug)).json()["deck"]["id"]
    card = Deck.objects.get(pk=mine_id).cards.first()

    assert (
        mine_client.patch(
            f"/api/decks/{mine_id}/cards/{card.pk}/", {"front": "edited"}, format="json"
        ).status_code
        == 200
    )
    client.delete(f"/api/decks/{deck.pk}/")

    mine = Deck.objects.get(pk=mine_id)
    assert mine.cloned_from is None and mine.attribution == "Spanish by A learner"
    assert mine.cards.count() == 2
    assert deck.cards.model.objects.filter(front="edited").count() == 1


def test_the_original_owner_does_not_see_my_edits(client, shared, other):
    deck, slug = shared
    client_for(other).post(clone_url(slug))
    mine = Deck.objects.get(owner=other)
    mine.cards.update(front="changed")

    assert set(deck.cards.values_list("front", flat=True)) == {"hello", "water"}


def test_the_public_page_tells_me_if_i_already_have_a_copy(shared, other):
    _, slug = shared
    client = client_for(other)
    copy_id = client.post(clone_url(slug)).json()["deck"]["id"]

    assert client.get(f"/api/decks/shared/{slug}/").json()["viewer"]["clone_id"] == copy_id


def test_cloning_is_rate_limited(client, user, other):
    slugs = []
    for n in range(32):
        deck = make_deck(user, f"D{n}", cards=[("a", "b")])
        deck.is_public, deck.share_slug = True, f"slug-{n:02d}"
        deck.save()
        slugs.append(deck.share_slug)
    me = client_for(other)

    codes = [me.post(clone_url(s)).status_code for s in slugs]

    assert 429 in codes and codes[:30] == [201] * 30


def test_the_deck_limit_applies_to_clones(shared, other):
    _, slug = shared
    Deck.objects.bulk_create(Deck(owner=other, title=f"D{n}") for n in range(200))

    assert client_for(other).post(clone_url(slug)).status_code == 400
