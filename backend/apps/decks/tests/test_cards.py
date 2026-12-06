import pytest
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.decks import views
from apps.decks.models import HINT_MAX_LENGTH, SIDE_MAX_LENGTH, Card, Deck
from conftest import PASSWORD

pytestmark = pytest.mark.django_db

SCRIPT = "<script>alert('xss')</script>"


def client_for(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.fixture
def client(user):
    return client_for(user)


@pytest.fixture
def deck(user):
    return Deck.objects.create(owner=user, title="Biology")


@pytest.fixture
def intruder():
    return User.objects.create_user("other@example.com", PASSWORD)


def cards_url(deck, suffix=""):
    return f"/api/decks/{deck.pk}/cards/{suffix}"


def card_url(deck, card):
    return cards_url(deck, f"{card.pk}/")


def make_cards(deck, *fronts):
    return [
        Card.objects.create(deck=deck, front=front, back="b", position=position)
        for position, front in enumerate(fronts, start=1)
    ]


def fronts(client, deck):
    return [card["front"] for card in client.get(cards_url(deck)).json()]


def errors(response):
    return response.json()["error"]["fields"]


def test_a_new_deck_has_no_cards(client, deck):
    res = client.get(cards_url(deck))

    assert res.status_code == 200
    assert res.json() == []


def test_new_cards_go_to_the_end(client, deck):
    for front in ("one", "two", "three"):
        res = client.post(cards_url(deck), {"front": front, "back": "b"}, format="json")
        assert res.status_code == 201

    assert set(res.json()) == {"id", "front", "back", "hint", "created_at", "updated_at"}
    assert fronts(client, deck) == ["one", "two", "three"]


def test_the_caller_cannot_choose_the_deck_or_position(client, deck, user):
    elsewhere = Deck.objects.create(owner=user, title="Other")

    client.post(
        cards_url(deck),
        {"front": "f", "back": "b", "deck": elsewhere.pk, "position": 99},
        format="json",
    )

    card = Card.objects.get()
    assert (card.deck, card.position) == (deck, 1)


@pytest.mark.parametrize(
    ("body", "field"),
    [
        ({"back": "b"}, "front"),
        ({"front": "f"}, "back"),
        ({"front": "  \n ", "back": "b"}, "front"),
        ({"front": "‮", "back": "b"}, "front"),
        ({"front": "f", "back": None}, "back"),
        ({"front": "x" * (SIDE_MAX_LENGTH + 1), "back": "b"}, "front"),
        ({"front": "f", "back": "x" * (SIDE_MAX_LENGTH + 1)}, "back"),
        ({"front": "f", "back": "b", "hint": "x" * (HINT_MAX_LENGTH + 1)}, "hint"),
        ({"front": "a\x00b", "back": "b"}, "front"),
    ],
)
def test_bad_cards_are_refused(client, deck, body, field):
    res = client.post(cards_url(deck), body, format="json")

    assert res.status_code == 400
    assert field in errors(res)
    assert not Card.objects.exists()


def test_script_tags_are_stored_as_text_and_only_sent_as_json(client, deck):
    res = client.post(cards_url(deck), {"front": SCRIPT, "back": "<b>x</b>"}, format="json")
    assert res.status_code == 201

    listed = client.get(cards_url(deck), HTTP_ACCEPT="text/html")
    assert listed.status_code in (200, 406)
    assert "text/html" not in listed["Content-Type"]

    listed = client.get(cards_url(deck))
    assert listed["Content-Type"] == "application/json"
    assert listed["X-Content-Type-Options"] == "nosniff"
    assert listed.json()[0]["front"] == SCRIPT
    assert listed.json()[0]["back"] == "<b>x</b>"


def test_line_breaks_are_kept_and_the_hint_is_one_line(client, deck):
    body = {"front": " a\r\nb \x07", "back": "c\n\nd", "hint": " two \n words "}

    res = client.post(cards_url(deck), body, format="json")

    assert (res.json()["front"], res.json()["back"], res.json()["hint"]) == (
        "a\nb",
        "c\n\nd",
        "two words",
    )


def test_edit_and_delete_a_card(client, deck):
    first, second = make_cards(deck, "one", "two")

    res = client.patch(card_url(deck, first), {"hint": "h"}, format="json")
    assert res.status_code == 200
    assert (res.json()["front"], res.json()["hint"]) == ("one", "h")
    assert client.patch(card_url(deck, first), {"front": ""}, format="json").status_code == 400

    assert client.delete(card_url(deck, second)).status_code == 204
    assert fronts(client, deck) == ["one"]


def test_there_is_a_limit_on_cards(client, deck, monkeypatch):
    monkeypatch.setattr(views, "MAX_CARDS_PER_DECK", 2)
    make_cards(deck, "one")
    row = {"front": "f", "back": "b"}

    assert (
        client.post(cards_url(deck, "bulk/"), {"cards": [row, row]}, format="json").status_code
        == 400
    )
    assert Card.objects.count() == 1
    assert client.post(cards_url(deck), row, format="json").status_code == 201
    assert client.post(cards_url(deck), row, format="json").status_code == 400


def test_bulk_add_appends_in_order(client, deck):
    make_cards(deck, "existing")
    rows = [{"front": "a", "back": "1"}, {"front": "b", "back": "2", "hint": "h"}]

    res = client.post(cards_url(deck, "bulk/"), {"cards": rows}, format="json")

    assert res.status_code == 201
    assert [card["front"] for card in res.json()] == ["a", "b"]
    assert all(card["id"] for card in res.json())
    assert fronts(client, deck) == ["existing", "a", "b"]


def test_bulk_add_saves_nothing_if_any_card_is_bad(client, deck):
    rows = [{"front": "ok", "back": "1"}, {"front": "", "back": "2"}, "nonsense"]

    res = client.post(cards_url(deck, "bulk/"), {"cards": rows}, format="json")

    assert res.status_code == 400
    messages = errors(res)["cards"]
    assert messages[0].startswith("Card 2:")
    assert messages[1].startswith("Card 3:")
    assert not Card.objects.exists()


@pytest.mark.parametrize("body", [{}, {"cards": []}, {"cards": "a|b"}, [], "x"])
def test_bulk_add_needs_a_list_of_cards(client, deck, body):
    assert client.post(cards_url(deck, "bulk/"), body, format="json").status_code == 400


def test_reorder(client, deck):
    a, b, c = make_cards(deck, "a", "b", "c")

    res = client.put(cards_url(deck, "order/"), {"ids": [c.pk, a.pk, b.pk]}, format="json")

    assert res.status_code == 204
    assert fronts(client, deck) == ["c", "a", "b"]


def test_reorder_must_name_exactly_the_decks_cards(client, deck, user):
    a, b = make_cards(deck, "a", "b")
    (foreign,) = make_cards(Deck.objects.create(owner=user, title="Other"), "z")

    for ids in ([a.pk], [a.pk, a.pk], [a.pk, b.pk, b.pk], [a.pk, foreign.pk], [], "ab"):
        res = client.put(cards_url(deck, "order/"), {"ids": ids}, format="json")
        assert res.status_code == 400, ids

    assert fronts(client, deck) == ["a", "b"]
    foreign.refresh_from_db()
    assert foreign.position == 1


@pytest.mark.parametrize("admin", [False, True])
def test_other_peoples_cards_are_not_found(deck, intruder, admin):
    (card,) = make_cards(deck, "secret")
    intruder.is_staff = admin
    intruder.save()
    other = client_for(intruder)
    row = {"front": "f", "back": "b"}

    for response in (
        other.get(cards_url(deck)),
        other.post(cards_url(deck), row, format="json"),
        other.post(cards_url(deck, "bulk/"), {"cards": [row]}, format="json"),
        other.put(cards_url(deck, "order/"), {"ids": [card.pk]}, format="json"),
        other.patch(card_url(deck, card), {"front": "mine"}, format="json"),
        other.delete(card_url(deck, card)),
    ):
        assert response.status_code == 404
        assert "secret" not in response.content.decode()

    assert Card.objects.get().front == "secret"


def test_a_card_cannot_be_reached_through_another_deck(deck, intruder):
    (card,) = make_cards(deck, "secret")
    own = Deck.objects.create(owner=intruder, title="Mine")

    other = client_for(intruder)

    assert other.patch(card_url(own, card), {"front": "x"}, format="json").status_code == 404
    assert other.delete(card_url(own, card)).status_code == 404
    assert Card.objects.get().front == "secret"


def test_anonymous_requests_are_refused(deck):
    assert APIClient().get(cards_url(deck)).status_code == 401


def test_deck_responses_count_their_cards(client, deck):
    make_cards(deck, "a", "b")

    assert client.get("/api/decks/").json()[0]["card_count"] == 2
    assert client.get(f"/api/decks/{deck.pk}/").json()["card_count"] == 2
    res = client.patch(f"/api/decks/{deck.pk}/", {"title": "New"}, format="json")
    assert res.json()["card_count"] == 2


def test_changing_cards_moves_the_deck_to_the_top(client, user, deck):
    Deck.objects.create(owner=user, title="Newer")

    client.post(cards_url(deck), {"front": "f", "back": "b"}, format="json")

    assert client.get("/api/decks/").json()[0]["id"] == deck.pk


def test_query_counts_do_not_grow_with_the_data(client, user, django_assert_num_queries):
    for number in range(5):
        deck = Deck.objects.create(owner=user, title=f"Deck {number}")
        make_cards(deck, *[str(i) for i in range(20)])

    with django_assert_num_queries(2):  # decks with card counts, then their tags
        assert [d["card_count"] for d in client.get("/api/decks/").json()] == [20] * 5
    with django_assert_num_queries(2):  # the deck (is it yours?), then its cards
        assert len(client.get(cards_url(deck)).json()) == 20


def test_deleting_a_deck_deletes_its_cards(client, deck):
    make_cards(deck, "a", "b")

    assert client.delete(f"/api/decks/{deck.pk}/").status_code == 204
    assert not Card.objects.exists()
