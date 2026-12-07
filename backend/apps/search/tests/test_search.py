from datetime import datetime
from datetime import timezone as dt_timezone

import pytest

from .conftest import fronts, make_deck, make_folder, study, titles

pytestmark = pytest.mark.django_db
UTC = dt_timezone.utc  # noqa: UP017
DECKS = "/api/search/decks/"
CARDS = "/api/search/cards/"


@pytest.fixture
def library(user):
    """A small library: two decks in two folders, with tags, and one deck of its own kind."""
    spanish_folder = make_folder(user, "Languages")
    geo_folder = make_folder(user, "Geography")
    spanish, spanish_cards = make_deck(
        user,
        "Spanish basics",
        [
            ("hello", "hola"),
            ("goodbye", "adiós", "the first one is for people you will see again"),
            ("water", "agua"),
        ],
        tags=["beginner", "vocabulary"],
        folder=spanish_folder,
        description="Everyday words",
    )
    capitals, capital_cards = make_deck(
        user,
        "World capitals",
        [("Capital of Australia", "Canberra", "Not Sydney"), ("Capital of Canada", "Ottawa")],
        tags=["beginner", "geography"],
        folder=geo_folder,
    )
    python, python_cards = make_deck(
        user, "Python basics", [("What does len() do?", "Counts items")], tags=["programming"]
    )
    return {
        "spanish": spanish,
        "capitals": capitals,
        "python": python,
        "spanish_cards": spanish_cards,
        "capital_cards": capital_cards,
        "python_cards": python_cards,
        "spanish_folder": spanish_folder,
        "geo_folder": geo_folder,
    }


# --- Finding things ------------------------------------------------------------------------------


def test_a_card_is_found_by_its_text(client, library):
    assert fronts(client.get(CARDS, {"q": "hello"})) == ["hello"]
    assert fronts(client.get(CARDS, {"q": "Canberra"})) == ["Capital of Australia"]  # the back
    assert fronts(client.get(CARDS, {"q": "sydney"})) == ["Capital of Australia"]  # the hint


def test_matching_ignores_case_and_finds_part_of_a_word(client, library):
    assert fronts(client.get(CARDS, {"q": "HELL"})) == ["hello"]
    assert fronts(client.get(CARDS, {"q": "aust"})) == ["Capital of Australia"]


def test_every_word_must_match_but_not_in_the_same_place(client, library):
    assert fronts(client.get(CARDS, {"q": "capital ottawa"})) == ["Capital of Canada"]
    assert fronts(client.get(CARDS, {"q": "capital hello"})) == []


def test_a_card_is_found_by_its_decks_tag(client, library):
    res = client.get(CARDS, {"tag": "vocabulary"})
    assert fronts(res) == ["hello", "goodbye", "water"]

    both = client.get(CARDS, {"tag": "beginner"})
    assert len(fronts(both)) == 5  # two decks share it


def test_text_and_tag_together_narrow_the_search(client, library):
    assert fronts(client.get(CARDS, {"q": "capital", "tag": "beginner"})) == [
        "Capital of Australia",
        "Capital of Canada",
    ]
    assert fronts(client.get(CARDS, {"q": "capital", "tag": "vocabulary"})) == []


def test_tags_match_without_regard_to_case_but_only_whole_names(client, library):
    assert len(fronts(client.get(CARDS, {"tag": "VOCABULARY"}))) == 3
    assert fronts(client.get(CARDS, {"tag": "vocab"})) == []  # a filter, not a search


def test_decks_are_found_by_title_description_and_tag_name(client, library):
    assert titles(client.get(DECKS, {"q": "capitals"})) == ["World capitals"]
    assert titles(client.get(DECKS, {"q": "everyday"})) == ["Spanish basics"]
    assert sorted(titles(client.get(DECKS, {"q": "geograph"}))) == ["World capitals"]  # a tag
    assert sorted(titles(client.get(DECKS, {"q": "basics"}))) == [
        "Python basics",
        "Spanish basics",
    ]


def test_deck_search_does_not_look_inside_cards(client, library):
    assert titles(client.get(DECKS, {"q": "Canberra"})) == []


def test_decks_filter_by_tag_and_folder(client, library):
    assert sorted(titles(client.get(DECKS, {"tag": "beginner"}))) == [
        "Spanish basics",
        "World capitals",
    ]
    assert titles(client.get(DECKS, {"folder": library["geo_folder"].pk})) == ["World capitals"]
    assert titles(client.get(DECKS, {"folder": "none"})) == ["Python basics"]
    assert titles(client.get(DECKS, {"tag": "beginner", "folder": library["geo_folder"].pk})) == [
        "World capitals"
    ]


def test_cards_filter_by_folder_and_deck(client, library):
    assert len(fronts(client.get(CARDS, {"folder": library["spanish_folder"].pk}))) == 3
    assert fronts(client.get(CARDS, {"folder": "none"})) == ["What does len() do?"]
    assert len(fronts(client.get(CARDS, {"deck": library["capitals"].pk}))) == 2


def test_no_search_at_all_lists_everything(client, library):
    assert len(titles(client.get(DECKS))) == 3
    assert len(fronts(client.get(CARDS))) == 6


def test_a_deck_result_looks_like_a_deck_in_the_list(client, library):
    deck = client.get(DECKS, {"q": "spanish"}).json()["results"][0]
    assert deck == {
        "id": library["spanish"].pk,
        "title": "Spanish basics",
        "description": "Everyday words",
        "folder": library["spanish_folder"].pk,
        "tags": ["beginner", "vocabulary"],
        "card_count": 3,
        "is_public": False,
        "share_slug": None,
        "sharing_locked": False,
        "sharing_note": "",
        "attribution": "",
        "created_at": deck["created_at"],
        "updated_at": deck["updated_at"],
    }


def test_a_card_result_names_its_deck_and_status(client, library):
    hit = client.get(CARDS, {"q": "hello"}).json()["results"][0]
    assert hit == {
        "id": library["spanish_cards"][0].pk,
        "deck": library["spanish"].pk,
        "deck_title": "Spanish basics",
        "front": "hello",
        "back": "hola",
        "hint": "",
        "status": "new",
        "due_at": None,
    }


# --- Due status ----------------------------------------------------------------------------------


def test_cards_filter_by_due_status(client, user, library):
    hello, goodbye, water = library["spanish_cards"]
    study(user, hello, datetime(2026, 12, 5, tzinfo=UTC))  # overdue
    study(user, goodbye, datetime(2026, 12, 7, 0, 0, tzinfo=UTC))  # due today
    study(user, water, datetime(2026, 12, 8, 0, 0, tzinfo=UTC))  # tomorrow

    assert sorted(fronts(client.get(CARDS, {"due": "due", "deck": library["spanish"].pk}))) == [
        "goodbye",
        "hello",
    ]
    assert fronts(client.get(CARDS, {"due": "later"})) == ["water"]
    assert len(fronts(client.get(CARDS, {"due": "new"}))) == 3  # the other two decks' cards

    statuses = {
        h["front"]: h["status"]
        for h in client.get(CARDS, {"deck": library["spanish"].pk}).json()["results"]
    }
    assert statuses == {"hello": "due", "goodbye": "due", "water": "later"}


def test_decks_filter_by_whether_they_have_cards_in_a_status(client, user, library):
    study(user, library["spanish_cards"][0], datetime(2026, 12, 5, tzinfo=UTC))
    study(user, library["python_cards"][0], datetime(2026, 12, 20, tzinfo=UTC))

    assert titles(client.get(DECKS, {"due": "due"})) == ["Spanish basics"]
    assert titles(client.get(DECKS, {"due": "later"})) == ["Python basics"]
    assert sorted(titles(client.get(DECKS, {"due": "new"}))) == ["Spanish basics", "World capitals"]
    # Python basics has only its one card, which has been studied, so it has nothing new.


def test_other_peoples_study_progress_does_not_count(client, intruder, library):
    study(intruder, library["spanish_cards"][0], datetime(2026, 12, 5, tzinfo=UTC))
    # This card is the caller's own, but the intruder's state for it must not change its status.
    assert client.get(CARDS, {"q": "hello"}).json()["results"][0]["status"] == "new"
    assert titles(client.get(DECKS, {"due": "due"})) == []


# --- Owner scoping -------------------------------------------------------------------------------


def test_other_peoples_decks_and_cards_never_show_up(client, intruder, library):
    make_deck(
        intruder,
        "Spanish secrets",
        [("hello secret", "hola secreto")],
        tags=["beginner"],
    )

    assert "Spanish secrets" not in titles(client.get(DECKS, {"q": "spanish"}))
    assert "hello secret" not in fronts(client.get(CARDS, {"q": "hello"}))
    assert len(fronts(client.get(CARDS, {"tag": "beginner"}))) == 5
    assert client.get(CARDS).json()["count"] == 6


def test_someone_elses_folder_or_deck_id_finds_nothing(client, intruder, library):
    folder = make_folder(intruder, "Theirs")
    deck, _ = make_deck(intruder, "Theirs", [("a", "b")], folder=folder)

    assert titles(client.get(DECKS, {"folder": folder.pk})) == []
    assert fronts(client.get(CARDS, {"folder": folder.pk})) == []
    assert fronts(client.get(CARDS, {"deck": deck.pk})) == []


def test_an_admin_searches_only_their_own_library(intruder, library):
    from rest_framework.test import APIClient

    intruder.is_staff = True
    intruder.save()
    admin = APIClient()
    admin.force_authenticate(intruder)

    assert admin.get(DECKS).json()["count"] == 0
    assert admin.get(CARDS).json()["count"] == 0


# --- Special characters and hostile input ---------------------------------------------------------


@pytest.fixture
def awkward(user):
    return make_deck(
        user,
        "Awkward",
        [
            ("100% sure", "a"),
            ("100 percent", "b"),
            ("snake_case", "c"),
            ("snakeXcase", "d"),
            ("C:\\temp\\new", "e"),
            ("it's", "f"),
            ('say "hi"', "g"),
            ("<script>alert(1)</script>", "h"),
            ("a+b=c (d) [e] {f} ^$ .* ?", "i"),
            ("adiós", "bye"),
        ],
    )


@pytest.mark.parametrize(
    ("query", "expected"),
    [
        ("100%", ["100% sure"]),  # % is not a wildcard
        ("%", ["100% sure"]),
        ("snake_case", ["snake_case"]),  # nor is _
        ("_", ["snake_case"]),
        ("temp\\new", ["C:\\temp\\new"]),  # a backslash is just a backslash
        ("\\", ["C:\\temp\\new"]),
        ("it's", ["it's"]),
        ('"hi"', ['say "hi"']),
        ("<script>", ["<script>alert(1)</script>"]),
        (".*", ["a+b=c (d) [e] {f} ^$ .* ?"]),  # not a regular expression
        ("[e]", ["a+b=c (d) [e] {f} ^$ .* ?"]),
        ("adiós", ["adiós"]),
        ("zzzz", []),
    ],
)
def test_special_characters_match_only_themselves(client, awkward, query, expected):
    res = client.get(CARDS, {"q": query})
    assert res.status_code == 200
    assert fronts(res) == expected


INJECTIONS = [
    "' OR 1=1 --",
    "'; DROP TABLE decks_card; --",
    '" OR ""="',
    "%' OR '1'='1",
    "1; SELECT pg_sleep(5)",
    "') UNION SELECT id, email, password, '', '' FROM accounts_user --",
    "\\'; --",
]


@pytest.mark.parametrize("payload", INJECTIONS)
def test_sql_injection_strings_are_just_text(client, awkward, payload):
    from apps.accounts.models import User
    from apps.decks.models import Card

    cards_before = Card.objects.count()
    users_before = User.objects.count()

    for url in (CARDS, DECKS):
        for field in ("q", "tag"):
            res = client.get(url, {field: payload})
            assert res.status_code in (200, 400)
            assert res.json().get("results", []) == []  # it matches nothing: it is only text

    assert res.status_code in (200, 400)
    assert Card.objects.count() == cards_before and User.objects.count() == users_before
    # And the database still answers normally afterwards.
    assert client.get(CARDS, {"q": "100%"}).json()["count"] == 1


def test_a_hostile_folder_or_deck_value_is_a_400_not_an_error(client, awkward):
    for params in (
        {"folder": "1 OR 1=1"},
        {"folder": "1; DROP TABLE decks_deck"},
        {"folder": "-1"},
        {"folder": "9" * 40},
        {"deck": "1 OR 1=1"},
        {"deck": "0"},
    ):
        assert client.get(CARDS, params).status_code == 400, params


def test_a_nul_character_is_refused_before_it_can_reach_the_database(client, awkward):
    # Postgres can't store or compare NUL, so it would be an error there. It never gets that far.
    for url in (CARDS, DECKS):
        res = client.get(url, {"q": "sure\x00"})
        assert res.status_code == 400
        assert "q" in res.json()["error"]["fields"]


def test_other_invisible_control_characters_are_dropped(client, awkward):
    assert fronts(client.get(CARDS, {"q": "sure\x07"})) == ["100% sure"]
    assert fronts(client.get(CARDS, {"q": "\u202esure"})) == [
        "100% sure"
    ]  # a text-direction override


def test_cards_are_returned_as_text_never_changed(client, awkward):
    hit = client.get(CARDS, {"q": "<script>"}).json()["results"][0]
    assert hit["front"] == "<script>alert(1)</script>"  # stored as typed, rendered as text


# --- Bad parameters -----------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("params", "field"),
    [
        ({"q": "x" * 101}, "q"),
        ({"q": "a b c d e f g h i"}, "q"),  # 9 words
        ({"due": "yesterday"}, "due"),
        ({"folder": "abc"}, "folder"),
        ({"page_size": "0"}, "page_size"),
        ({"page_size": "51"}, "page_size"),
        ({"page_size": "many"}, "page_size"),
        ({"page": "0"}, "page"),
        ({"page": "-2"}, "page"),
        ({"tag": "t" * 31}, "tag"),
    ],
)
def test_bad_parameters_are_a_400_naming_the_field(client, library, params, field):
    for url in (DECKS, CARDS):
        res = client.get(url, params)
        assert res.status_code == 400
        assert field in res.json()["error"]["fields"]


def test_blank_filters_mean_no_filter(client, library):
    res = client.get(CARDS, {"q": "", "tag": "", "folder": "", "due": ""})
    assert res.json()["count"] == 6


def test_extra_spaces_in_the_search_are_ignored(client, library):
    assert fronts(client.get(CARDS, {"q": "   capital    ottawa  "})) == ["Capital of Canada"]


# --- Pagination -------------------------------------------------------------------------------


@pytest.fixture
def many(user):
    return make_deck(user, "Many", [(f"card {n:02d}", f"answer {n}") for n in range(1, 46)])


def test_results_come_in_pages(client, many):
    first = client.get(CARDS, {"q": "card"}).json()
    assert (first["count"], first["page"], first["pages"], first["page_size"]) == (45, 1, 3, 20)
    assert len(first["results"]) == 20

    second = client.get(CARDS, {"q": "card", "page": 2}).json()
    third = client.get(CARDS, {"q": "card", "page": 3}).json()
    assert [len(second["results"]), len(third["results"])] == [20, 5]
    everything = [h["front"] for page in (first, second, third) for h in page["results"]]
    assert everything == [f"card {n:02d}" for n in range(1, 46)]  # in order, none twice


def test_the_page_size_can_be_changed_up_to_a_limit(client, many):
    res = client.get(CARDS, {"q": "card", "page_size": 50}).json()
    assert (len(res["results"]), res["pages"]) == (45, 1)
    assert client.get(CARDS, {"q": "card", "page_size": 10}).json()["pages"] == 5


def test_an_empty_search_is_one_empty_page_not_an_error(client, many):
    res = client.get(CARDS, {"q": "nothing like this"})
    assert res.status_code == 200
    assert res.json() == {"count": 0, "page": 1, "pages": 1, "page_size": 20, "results": []}


def test_a_page_past_the_end_is_a_404(client, many):
    assert client.get(CARDS, {"q": "card", "page": 4}).status_code == 404


def test_decks_are_paginated_too(client, user):
    for n in range(25):
        make_deck(user, f"Deck {n:02d}", [("a", "b")])
    page = client.get(DECKS, {"page_size": 10, "page": 3}).json()
    assert (page["count"], page["pages"], len(page["results"])) == (25, 3, 5)


# --- Cost -------------------------------------------------------------------------------------


def test_the_number_of_queries_does_not_depend_on_the_number_of_results(
    client, user, django_assert_max_num_queries
):
    from django.db import connection
    from django.test.utils import CaptureQueriesContext

    from apps.study.tests.conftest import set_timezone

    set_timezone(user, "UTC")  # make the profile now, so that one-off isn't counted

    def count(url, **params):
        with CaptureQueriesContext(connection) as queries:
            assert client.get(url, params).status_code == 200
        return len(queries)

    make_deck(user, "One", [("a", "b")], tags=["x"])
    decks_small, cards_small = count(DECKS), count(CARDS)

    for n in range(15):
        make_deck(user, f"Deck {n}", [(f"card {m}", "b") for m in range(10)], tags=["x", f"t{n}"])
    assert count(DECKS) == decks_small
    assert count(CARDS) == cards_small
    assert count(CARDS, q="card", due="new", tag="x") <= cards_small + 1
