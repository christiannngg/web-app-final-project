import pytest
from django.db import IntegrityError
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.decks import serializers as deck_serializers
from apps.decks.models import DESCRIPTION_MAX_LENGTH, TITLE_MAX_LENGTH, Deck
from conftest import PASSWORD

pytestmark = pytest.mark.django_db

LIST = "/api/decks/"


def detail(deck_id):
    return f"/api/decks/{deck_id}/"


def client_for(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.fixture
def client(user):
    return client_for(user)


@pytest.fixture
def other_user():
    return User.objects.create_user("other@example.com", PASSWORD)


def fields(response):
    return response.json()["error"]["fields"]


def test_a_new_account_has_an_empty_list(client):
    res = client.get(LIST)

    assert res.status_code == 200
    assert res.json() == []


def test_create_a_deck(client, user):
    res = client.post(LIST, {"title": "Biology", "description": "Cells"}, format="json")

    assert res.status_code == 201
    assert set(res.json()) == {
        "id",
        "title",
        "description",
        "folder",
        "tags",
        "card_count",
        "is_public",
        "share_slug",
        "sharing_locked",
        "sharing_note",
        "attribution",
        "created_at",
        "updated_at",
    }
    assert Deck.objects.get().owner == user


def test_the_owner_cannot_be_chosen_by_the_caller(client, user, other_user):
    res = client.post(LIST, {"title": "Mine", "owner": other_user.pk}, format="json")

    assert res.status_code == 201
    assert Deck.objects.get().owner == user


def test_list_shows_only_my_decks_most_recently_changed_first(client, user, other_user):
    older = Deck.objects.create(owner=user, title="Older")
    Deck.objects.create(owner=user, title="Newer")
    Deck.objects.create(owner=other_user, title="Not mine")

    assert [d["title"] for d in client.get(LIST).json()] == ["Newer", "Older"]

    client.patch(detail(older.pk), {"description": "edited"}, format="json")
    assert [d["title"] for d in client.get(LIST).json()] == ["Older", "Newer"]


def test_listing_takes_one_query_however_many_decks(client, user, django_assert_num_queries):
    Deck.objects.bulk_create(Deck(owner=user, title=f"Deck {i}") for i in range(10))

    with django_assert_num_queries(2):  # the decks, then all their tags together
        assert len(client.get(LIST).json()) == 10


def test_rename_and_delete(client, user):
    deck = Deck.objects.create(owner=user, title="Old", description="kept")

    res = client.patch(detail(deck.pk), {"title": "New"}, format="json")
    assert res.status_code == 200
    assert (res.json()["title"], res.json()["description"]) == ("New", "kept")

    assert client.delete(detail(deck.pk)).status_code == 204
    assert not Deck.objects.exists()


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"title": ""},
        {"title": "   "},
        {"title": "‮⁦"},  # only invisible characters
        {"title": "x" * (TITLE_MAX_LENGTH + 1)},
        {"title": None},
        {"title": ["a"]},
    ],
)
def test_bad_titles_are_refused(client, body):
    res = client.post(LIST, body, format="json")

    assert res.status_code == 400
    assert "title" in fields(res)
    assert not Deck.objects.exists()


def test_a_long_description_is_refused(client):
    body = {"title": "A", "description": "x" * (DESCRIPTION_MAX_LENGTH + 1)}

    res = client.post(LIST, body, format="json")

    assert res.status_code == 400
    assert "description" in fields(res)


@pytest.mark.parametrize("body", [[], "text", 7])
def test_a_body_that_is_not_an_object_is_refused(client, body):
    assert client.post(LIST, body, format="json").status_code == 400


def test_titles_are_unique_per_person_ignoring_case_and_spacing(client, user, other_user):
    Deck.objects.create(owner=user, title="World History")

    res = client.post(LIST, {"title": "  world   HISTORY "}, format="json")
    assert res.status_code == 400
    assert fields(res)["title"] == [deck_serializers.TITLE_TAKEN]

    # Someone else may use the same title.
    res = client_for(other_user).post(LIST, {"title": "World History"}, format="json")
    assert res.status_code == 201


def test_the_database_also_enforces_unique_titles(user):
    Deck.objects.create(owner=user, title="Maths")

    with pytest.raises(IntegrityError):
        Deck.objects.create(owner=user, title="MATHS")


def test_a_deck_may_keep_or_recase_its_own_title_but_not_take_anothers(client, user):
    deck = Deck.objects.create(owner=user, title="Maths")
    Deck.objects.create(owner=user, title="Physics")

    assert client.patch(detail(deck.pk), {"title": "MATHS"}, format="json").status_code == 200
    assert client.patch(detail(deck.pk), {"title": "physics"}, format="json").status_code == 400
    assert client.patch(detail(deck.pk), {"title": ""}, format="json").status_code == 400


def test_there_is_a_limit_on_decks(client, user, monkeypatch):
    monkeypatch.setattr(deck_serializers, "MAX_DECKS_PER_USER", 2)
    first = Deck.objects.create(owner=user, title="One")
    Deck.objects.create(owner=user, title="Two")

    res = client.post(LIST, {"title": "Three"}, format="json")

    assert res.status_code == 400
    assert "non_field_errors" in fields(res)
    # Editing still works at the limit.
    assert client.patch(detail(first.pk), {"title": "Uno"}, format="json").status_code == 200


def test_text_is_stored_as_typed_apart_from_invisible_characters(client):
    body = {
        "title": "  <script>alert(1)</script>\t‮ok ",
        "description": "\r\n line one\r\n\r\n<b>two</b>\x07 \r\n",
    }

    res = client.post(LIST, body, format="json")

    assert res.status_code == 201
    assert res["Content-Type"] == "application/json"
    assert res.json()["title"] == "<script>alert(1)</script> ok"
    assert res.json()["description"] == "line one\n\n<b>two</b>"


def test_null_characters_are_refused_rather_than_crashing(client):
    res = client.post(LIST, {"title": "a\x00b"}, format="json")

    assert res.status_code == 400


@pytest.mark.parametrize("who", ["learner", "admin"])
def test_other_peoples_decks_are_not_found(user, other_user, who):
    deck = Deck.objects.create(owner=user, title="Private")
    if who == "admin":
        other_user.is_staff = True
        other_user.save()
    intruder = client_for(other_user)
    missing = intruder.get(detail(deck.pk + 1000)).json()

    for response in (
        intruder.get(detail(deck.pk)),
        intruder.patch(detail(deck.pk), {"title": "Taken over"}, format="json"),
        intruder.delete(detail(deck.pk)),
    ):
        assert response.status_code == 404
        assert response.json() == missing  # indistinguishable from a deck that isn't there

    deck.refresh_from_db()
    assert deck.title == "Private"


def test_an_absurdly_large_id_is_just_not_found(client):
    assert client.get(detail("9" * 30)).status_code == 404


def test_anonymous_requests_are_refused(user):
    deck = Deck.objects.create(owner=user, title="Private")

    assert APIClient().get(LIST).status_code == 401
    assert APIClient().delete(detail(deck.pk)).status_code == 401
    assert Deck.objects.exists()


def test_replacing_a_whole_deck_is_not_offered(client, user):
    deck = Deck.objects.create(owner=user, title="Maths")

    assert client.put(detail(deck.pk), {"title": "x"}, format="json").status_code == 405


def test_deleting_an_account_deletes_its_decks(user):
    Deck.objects.create(owner=user, title="Gone")

    user.delete()

    assert not Deck.objects.exists()
