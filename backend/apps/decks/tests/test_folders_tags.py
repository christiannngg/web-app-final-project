import pytest
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.decks import serializers as ser
from apps.decks.models import FOLDER_NAME_MAX_LENGTH, TAG_NAME_MAX_LENGTH, Deck, Folder, Tag
from conftest import PASSWORD

pytestmark = pytest.mark.django_db

FOLDERS = "/api/folders/"
DECKS = "/api/decks/"


def client_for(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.fixture
def client(user):
    return client_for(user)


@pytest.fixture
def other():
    return User.objects.create_user("other@example.com", PASSWORD)


def errors(response):
    return response.json()["error"]["fields"]


def folder_url(folder):
    return f"{FOLDERS}{folder.pk}/"


def deck_url(deck):
    return f"{DECKS}{deck.pk}/"


def names(model, owner):
    return sorted(model.objects.filter(owner=owner).values_list("name", flat=True))


# --- folders -----------------------------------------------------------------------------------


def test_folder_crud_and_deck_counts(client, user):
    assert client.get(FOLDERS).json() == []

    res = client.post(FOLDERS, {"name": "  Languages "}, format="json")
    assert res.status_code == 201
    assert set(res.json()) == {"id", "name", "deck_count", "created_at"}
    folder = Folder.objects.get()
    assert (folder.name, folder.owner) == ("Languages", user)

    Deck.objects.create(owner=user, title="Spanish", folder=folder)
    assert client.get(FOLDERS).json()[0]["deck_count"] == 1

    res = client.patch(folder_url(folder), {"name": "Tongues"}, format="json")
    assert (res.status_code, res.json()["name"], res.json()["deck_count"]) == (200, "Tongues", 1)


def test_folders_are_listed_alphabetically_ignoring_case(client, user):
    for name in ("banana", "Apple", "cherry"):
        Folder.objects.create(owner=user, name=name)

    assert [f["name"] for f in client.get(FOLDERS).json()] == ["Apple", "banana", "cherry"]


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"name": ""},
        {"name": "  "},
        {"name": "‮"},
        {"name": None},
        {"name": "x" * (FOLDER_NAME_MAX_LENGTH + 1)},
    ],
)
def test_bad_folder_names_are_refused(client, body):
    res = client.post(FOLDERS, body, format="json")

    assert res.status_code == 400
    assert "name" in errors(res)
    assert not Folder.objects.exists()


def test_folder_names_are_unique_per_person_ignoring_case(client, user, other):
    Folder.objects.create(owner=user, name="School")

    res = client.post(FOLDERS, {"name": " school "}, format="json")
    assert res.status_code == 400
    assert errors(res)["name"] == [ser.FOLDER_TAKEN]
    assert client.post(FOLDERS, {"name": "SCHOOL"}, format="json").status_code == 400
    assert client_for(other).post(FOLDERS, {"name": "School"}, format="json").status_code == 201

    mine = Folder.objects.create(owner=user, name="Work")
    assert client.patch(folder_url(mine), {"name": "WORK"}, format="json").status_code == 200
    assert client.patch(folder_url(mine), {"name": "school"}, format="json").status_code == 400


def test_there_is_a_limit_on_folders(client, user, monkeypatch):
    monkeypatch.setattr(ser, "MAX_FOLDERS_PER_USER", 1)
    Folder.objects.create(owner=user, name="One")

    res = client.post(FOLDERS, {"name": "Two"}, format="json")

    assert res.status_code == 400
    assert "non_field_errors" in errors(res)


def test_deleting_a_folder_keeps_its_decks_as_unfiled(client, user):
    folder = Folder.objects.create(owner=user, name="Temp")
    deck = Deck.objects.create(owner=user, title="Keep me", folder=folder)

    assert client.delete(folder_url(folder)).status_code == 204

    deck.refresh_from_db()
    assert deck.folder is None
    assert client.get(deck_url(deck)).json()["folder"] is None


def test_other_peoples_folders_are_not_found(user, other):
    folder = Folder.objects.create(owner=user, name="Private")
    intruder = client_for(other)
    missing = intruder.get(f"{FOLDERS}{folder.pk + 1000}/").json()

    for response in (
        intruder.patch(folder_url(folder), {"name": "Mine"}, format="json"),
        intruder.delete(folder_url(folder)),
        intruder.get(folder_url(folder)),
    ):
        assert response.status_code == 404
        assert response.json() == missing

    assert intruder.get(FOLDERS).json() == []
    assert Folder.objects.get().name == "Private"


def test_anonymous_requests_are_refused(user):
    assert APIClient().get(FOLDERS).status_code == 401
    assert APIClient().post(FOLDERS, {"name": "x"}, format="json").status_code == 401


def test_deleting_an_account_deletes_its_folders_and_tags(user):
    deck = Deck.objects.create(
        owner=user, title="D", folder=Folder.objects.create(owner=user, name="F")
    )
    deck.tags.add(Tag.objects.create(owner=user, name="t"))

    user.delete()

    assert not Folder.objects.exists()
    assert not Tag.objects.exists()


# --- a deck's folder ---------------------------------------------------------------------------


def test_a_deck_can_be_filed_moved_and_unfiled(client, user):
    first = Folder.objects.create(owner=user, name="First")
    second = Folder.objects.create(owner=user, name="Second")

    res = client.post(DECKS, {"title": "D", "folder": first.pk}, format="json")
    assert (res.status_code, res.json()["folder"]) == (201, first.pk)
    deck = Deck.objects.get()

    assert (
        client.patch(deck_url(deck), {"folder": second.pk}, format="json").json()["folder"]
        == second.pk
    )
    assert (
        client.patch(deck_url(deck), {"title": "Renamed"}, format="json").json()["folder"]
        == second.pk
    )
    assert client.patch(deck_url(deck), {"folder": None}, format="json").json()["folder"] is None


@pytest.mark.parametrize("value", ["abc", 0, -1, 10**12, [1], {}])
def test_a_missing_folder_is_refused(client, value):
    res = client.post(DECKS, {"title": "D", "folder": value}, format="json")

    assert res.status_code == 400
    assert errors(res)["folder"] == [ser.FOLDER_MISSING]
    assert not Deck.objects.exists()


def test_someone_elses_folder_looks_like_a_missing_one(client, other):
    theirs = Folder.objects.create(owner=other, name="Theirs")

    res = client.post(DECKS, {"title": "D", "folder": theirs.pk}, format="json")
    missing = client.post(DECKS, {"title": "D", "folder": theirs.pk + 999}, format="json")

    assert res.status_code == 400
    assert res.json() == missing.json()
    assert not Deck.objects.exists()


# --- tags --------------------------------------------------------------------------------------


def test_tags_are_created_from_names_and_listed_alphabetically(client, user):
    res = client.post(DECKS, {"title": "D", "tags": ["zebra", "Apple", "mango"]}, format="json")

    assert res.status_code == 201
    assert res.json()["tags"] == ["Apple", "mango", "zebra"]
    assert names(Tag, user) == ["Apple", "mango", "zebra"]


def test_tag_names_are_cleaned_and_merged_ignoring_case(client, user):
    body = {"title": "D", "tags": [" Exam  prep ", "exam prep", "", "  ", "‮", "ok\x07"]}

    res = client.post(DECKS, body, format="json")

    assert res.json()["tags"] == ["Exam prep", "ok"]


def test_tags_are_reused_whatever_the_capitalisation(client, user):
    client.post(DECKS, {"title": "A", "tags": ["Biology"]}, format="json")

    res = client.post(DECKS, {"title": "B", "tags": ["biology"]}, format="json")

    assert res.json()["tags"] == ["Biology"]
    assert Tag.objects.count() == 1


def test_tag_limits(client):
    too_long = ["x" * (TAG_NAME_MAX_LENGTH + 1)]
    for tags in (too_long, [str(n) for n in range(11)], "a,b", [None], [["a"]]):
        res = client.post(DECKS, {"title": "D", "tags": tags}, format="json")
        assert res.status_code == 400, tags
        assert "tags" in errors(res)
    assert not Deck.objects.exists()
    assert not Tag.objects.exists()

    ten = [str(n) for n in range(10)]
    assert client.post(DECKS, {"title": "D", "tags": ten}, format="json").status_code == 201


def test_a_failed_save_leaves_no_stray_tags(client, user):
    Deck.objects.create(owner=user, title="Taken")

    res = client.post(DECKS, {"title": "taken", "tags": ["orphan"]}, format="json")

    assert res.status_code == 400
    assert not Tag.objects.exists()


def test_patching_without_tags_keeps_them_and_an_empty_list_removes_them(client, user):
    deck = Deck.objects.create(owner=user, title="D")
    client.patch(deck_url(deck), {"tags": ["a", "b"]}, format="json")

    assert client.patch(deck_url(deck), {"title": "E"}, format="json").json()["tags"] == ["a", "b"]
    assert client.patch(deck_url(deck), {"tags": ["b"]}, format="json").json()["tags"] == ["b"]
    assert client.patch(deck_url(deck), {"tags": []}, format="json").json()["tags"] == []


def test_a_tag_disappears_when_no_deck_uses_it(client, user):
    one = Deck.objects.create(owner=user, title="One")
    two = Deck.objects.create(owner=user, title="Two")
    client.patch(deck_url(one), {"tags": ["shared", "solo"]}, format="json")
    client.patch(deck_url(two), {"tags": ["shared"]}, format="json")

    client.patch(deck_url(one), {"tags": ["shared"]}, format="json")
    assert names(Tag, user) == ["shared"]  # "solo" is gone, "shared" is still on Two

    client.delete(deck_url(one))
    assert names(Tag, user) == ["shared"]
    client.delete(deck_url(two))
    assert not Tag.objects.exists()


def test_tags_are_private_to_each_person(client, user, other):
    mine = client.post(DECKS, {"title": "A", "tags": ["Shared name"]}, format="json")
    theirs = client_for(other).post(DECKS, {"title": "A", "tags": ["shared name"]}, format="json")

    assert (mine.json()["tags"], theirs.json()["tags"]) == (["Shared name"], ["shared name"])
    assert Tag.objects.count() == 2
    # Pruning one person's tags never touches the other's.
    client.delete(deck_url(Deck.objects.get(owner=user)))
    assert names(Tag, other) == ["shared name"]


def test_markup_in_tags_and_folders_is_stored_as_text(client):
    script = "<script>alert(1)</script>"

    deck = client.post(DECKS, {"title": "D", "tags": [script]}, format="json")
    folder = client.post(FOLDERS, {"name": script}, format="json")

    assert deck.json()["tags"] == [script]
    assert folder.json()["name"] == script
    assert deck["Content-Type"] == "application/json"


def test_lists_take_a_fixed_number_of_queries(client, user, django_assert_num_queries):
    folder = Folder.objects.create(owner=user, name="F")
    for n in range(8):
        deck = Deck.objects.create(owner=user, title=f"Deck {n}", folder=folder)
        deck.tags.set([Tag.objects.get_or_create(owner=user, name=f"tag{n % 3}")[0]])

    with django_assert_num_queries(2):
        decks = client.get(DECKS).json()
    with django_assert_num_queries(1):
        assert client.get(FOLDERS).json()[0]["deck_count"] == 8

    assert all(len(d["tags"]) == 1 for d in decks)
