import csv
import io

import pytest

from apps.decks.models import Card

from .conftest import HEADER, client_for, make_deck

pytestmark = pytest.mark.django_db
URL = "/api/export/decks/"


def body(res):
    return b"".join(res.streaming_content).decode("utf-8")


def rows(res):
    text = body(res)
    assert text.startswith("﻿")
    return list(csv.reader(io.StringIO(text[1:], newline="")))


def test_all_the_callers_decks_are_exported_one_card_per_row(client, user):
    make_deck(
        user,
        "Spanish",
        [("hello", "hola", "greeting"), ("water", "agua")],
        description="Basics",
        folder="Languages",
        tags=["beginner", "vocab"],
    )
    make_deck(user, "Capitals", [("France", "Paris")])

    res = client.get(URL)

    assert res.status_code == 200
    assert res["Content-Type"] == "text/csv; charset=utf-8"
    assert res["Content-Disposition"].startswith('attachment; filename="flashcards-')
    assert res["Cache-Control"] == "private, no-store"
    assert rows(res) == [
        HEADER.split(","),
        ["Capitals", "", "", "", "France", "Paris", ""],
        ["Spanish", "Basics", "Languages", "beginner;vocab", "hello", "hola", "greeting"],
        ["Spanish", "Basics", "Languages", "beginner;vocab", "water", "agua", ""],
    ]


def test_one_deck_can_be_exported_by_itself(client, user):
    deck = make_deck(user, "Spanish Basics!", [("a", "b")])
    make_deck(user, "Other", [("c", "d")])

    res = client.get(URL, {"deck": deck.pk})

    assert res["Content-Disposition"] == 'attachment; filename="spanish-basics.csv"'
    assert [r[0] for r in rows(res)[1:]] == ["Spanish Basics!"]


def test_the_file_starts_with_a_byte_order_mark_so_excel_reads_utf8(client, user):
    make_deck(user, "Français", [("café", "☕")])

    raw = b"".join(client.get(URL).streaming_content)

    assert raw.startswith(b"\xef\xbb\xbf")
    assert "café".encode() in raw


def test_cards_come_out_in_their_order_not_creation_order(client, user):
    deck = make_deck(user, "Deck", [("one", "1"), ("two", "2"), ("three", "3")])
    first, _, last = deck.cards.order_by("position")
    first.position, last.position = 30, 5
    first.save()
    last.save()

    assert [r[4] for r in rows(client.get(URL))[1:]] == ["two", "three", "one"]


def test_a_deck_with_no_cards_still_comes_out(client, user):
    make_deck(user, "Empty", [], description="Nothing yet", tags=["x"])

    assert rows(client.get(URL))[1:] == [["Empty", "Nothing yet", "", "x", "", "", ""]]


def test_newlines_and_commas_and_quotes_survive(client, user):
    make_deck(user, "Deck", [('say "hi", ok', "line one\nline two")])

    assert rows(client.get(URL))[1][4:6] == ['say "hi", ok', "line one\nline two"]


@pytest.mark.parametrize(
    "payload",
    ["=1+1", '=HYPERLINK("http://evil.example","x")', "+1", "-1", "@SUM(A1)", "=cmd|' /C calc'!A0"],
)
def test_formulas_in_any_column_are_defused(client, user, payload):
    make_deck(
        user, payload, [(payload, payload, payload)], description=payload, tags=[payload[:30]]
    )

    out = rows(client.get(URL))[1]

    assert all(cell == "" or cell[0] == "'" for cell in out), out
    assert out[4] == "'" + payload


def test_you_only_get_your_own_decks(client, user, intruder):
    make_deck(user, "Mine", [("a", "b")])
    make_deck(intruder, "Theirs", [("secret", "stuff")])

    text = body(client.get(URL))

    assert "Mine" in text and "Theirs" not in text and "secret" not in text


def test_someone_elses_deck_is_not_found(client, user, intruder):
    theirs = make_deck(intruder, "Theirs", [("a", "b")])

    assert client.get(URL, {"deck": theirs.pk}).status_code == 404
    assert client.get(URL, {"deck": 999999}).status_code == 404


@pytest.mark.parametrize("deck", ["abc", "0", "-1", "1.5"])
def test_a_bad_deck_id_is_a_400(client, deck):
    assert client.get(URL, {"deck": deck}).status_code == 400


def test_a_browser_asking_for_csv_is_not_refused(client, user):
    make_deck(user, "Deck", [("a", "b")])

    res = client.get(URL, HTTP_ACCEPT="text/csv,*/*;q=0.1")

    assert res.status_code == 200


def test_the_query_count_does_not_grow_with_the_number_of_decks(
    client, user, django_assert_max_num_queries
):
    make_deck(user, "One", [("a", "b")], folder="F", tags=["t"])
    body(client.get(URL))  # warm up (the profile is created on first use)
    small = None
    from django.db import connection
    from django.test.utils import CaptureQueriesContext

    with CaptureQueriesContext(connection) as ctx:
        body(client.get(URL))
    small = len(ctx)
    for n in range(10):
        make_deck(user, f"Deck {n}", [("a", "b"), ("c", "d")], folder=f"Folder {n}", tags=[f"t{n}"])
    with CaptureQueriesContext(connection) as ctx:
        body(client.get(URL))

    assert len(ctx) <= small + 11  # one query for each deck's cards, never one per card or tag


def test_card_count_matches(client, user):
    deck = make_deck(user, "Big", [(f"q{n}", f"a{n}") for n in range(120)])

    assert len(rows(client.get(URL, {"deck": deck.pk}))) == 121
    assert Card.objects.filter(deck=deck).count() == 120


def test_the_other_user_gets_their_own_export(intruder, user):
    make_deck(user, "Mine", [("a", "b")])
    make_deck(intruder, "Theirs", [("c", "d")])

    text = body(client_for(intruder).get(URL))

    assert "Theirs" in text and "Mine" not in text
