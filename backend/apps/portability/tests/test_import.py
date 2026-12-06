import pytest

from apps.decks.models import Card, Deck, Folder, Tag
from apps.study.models import CardState  # noqa: F401  (imported to be sure nothing else is touched)

from .conftest import HEADER, client_for, csv_text, deck_snapshot, make_deck, upload

pytestmark = pytest.mark.django_db
PREVIEW = "/api/import/decks/preview/"
IMPORT = "/api/import/decks/"

GOOD = csv_text(
    "Spanish,Everyday words,Languages,beginner;vocab,hello,hola,greeting",
    "Spanish,,,,water,agua,",
    "Capitals,,Geography,,France,Paris,",
)


def report(res):
    assert res.status_code == 200, res.content
    return res.json()


def messages(rep):
    return [(e["row"], e["column"], e["message"]) for e in rep["errors"]]


def test_a_preview_describes_the_file_and_saves_nothing(client, user):
    rep = report(upload(client, GOOD))

    assert rep["ok"] is True and rep["committed"] is False
    assert rep["rows"] == 3
    assert rep["totals"] == {"decks": 2, "cards": 3, "new_folders": ["Languages", "Geography"]}
    spanish, capitals = rep["decks"]
    assert (spanish["title"], spanish["card_count"], spanish["folder"]) == (
        "Spanish",
        2,
        "Languages",
    )
    assert spanish["tags"] == ["beginner", "vocab"]
    assert spanish["sample"][0] == {"front": "hello", "back": "hola", "hint": "greeting"}
    assert capitals["card_count"] == 1
    assert Deck.objects.count() == Card.objects.count() == Folder.objects.count() == 0


def test_importing_creates_decks_cards_folders_and_tags(client, user):
    rep = report(upload(client, GOOD, commit=True))

    assert rep["ok"] is True and rep["committed"] is True
    spanish = Deck.objects.get(owner=user, title="Spanish")
    assert deck_snapshot(spanish) == {
        "title": "Spanish",
        "description": "Everyday words",
        "folder": "Languages",
        "tags": ["beginner", "vocab"],
        "cards": [("hello", "hola", "greeting"), ("water", "agua", "")],
    }
    assert Deck.objects.filter(owner=user).count() == 2
    assert Folder.objects.filter(owner=user).count() == 2
    assert [c.position for c in spanish.cards.order_by("position")] == [1, 2]


def test_imported_cards_start_as_new_cards(client, user):
    upload(client, GOOD, commit=True)

    assert CardState.objects.count() == 0


def test_an_existing_folder_and_tag_are_reused_not_duplicated(client, user):
    make_deck(user, "Old", [("a", "b")], folder="languages", tags=["Beginner"])

    upload(client, GOOD, commit=True)

    assert Folder.objects.filter(owner=user, name__iexact="languages").count() == 1
    assert Tag.objects.filter(owner=user, name__iexact="beginner").count() == 1
    assert Deck.objects.get(title="Spanish").folder.name == "languages"


def test_a_title_you_already_have_gets_a_number_and_nothing_is_overwritten(client, user):
    old = make_deck(user, "Spanish", [("keep", "me")])
    rep = report(upload(client, GOOD))

    assert [d["final_title"] for d in rep["decks"]] == ["Spanish (2)", "Capitals"]
    assert rep["decks"][0]["renamed"] is True
    assert any("share a title" in w for w in rep["warnings"])

    upload(client, GOOD, commit=True)
    upload(client, GOOD, commit=True)

    titles = sorted(Deck.objects.filter(owner=user).values_list("title", flat=True))
    assert titles == ["Capitals", "Capitals (2)", "Spanish", "Spanish (2)", "Spanish (3)"]
    assert list(old.cards.values_list("front", flat=True)) == ["keep"]


def test_titles_compare_ignoring_case(client, user):
    make_deck(user, "SPANISH", [("a", "b")])

    rep = report(upload(client, GOOD))

    assert rep["decks"][0]["final_title"] == "Spanish (2)"


def test_a_long_title_still_fits_after_the_number(client, user):
    title = "T" * 100
    make_deck(user, title)

    rep = report(upload(client, csv_text(f"{title},,,,a,b,")))

    assert len(rep["decks"][0]["final_title"]) <= 100
    assert rep["decks"][0]["final_title"].endswith(" (2)")


def test_column_order_does_not_matter_and_optional_columns_may_be_left_out(client, user):
    text = "back,front,deck\r\nhola,hello,Spanish\r\n"

    report(upload(client, text, commit=True, name="x.CSV"))

    assert deck_snapshot(Deck.objects.get())["cards"] == [("hello", "hola", "")]


def test_header_names_are_not_case_sensitive_and_spaces_are_ignored(client, user):
    rep = report(upload(client, " Deck , FRONT ,Back\r\nS,a,b\r\n"))

    assert rep["ok"] is True


def test_a_utf8_byte_order_mark_is_fine(client, user):
    rep = report(upload(client, ("﻿" + GOOD).encode("utf-8")))

    assert rep["ok"] is True


def test_cards_with_commas_quotes_and_line_breaks(client, user):
    text = csv_text('Deck,,,,"say ""hi"", ok","line one\nline two",')

    report(upload(client, text, commit=True))

    assert deck_snapshot(Deck.objects.get())["cards"] == [
        ('say "hi", ok', "line one\nline two", "")
    ]


def test_a_deck_with_no_cards_can_be_imported(client, user):
    rep = report(upload(client, csv_text("Empty,About nothing,,x,,,"), commit=True))

    assert rep["ok"] is True
    assert deck_snapshot(Deck.objects.get()) == {
        "title": "Empty",
        "description": "About nothing",
        "folder": None,
        "tags": ["x"],
        "cards": [],
    }


def test_blank_lines_are_skipped(client, user):
    rep = report(upload(client, HEADER + "\r\n\r\nA,,,,q,a,\r\n,,,,,,\r\n\r\n"))

    assert rep["rows"] == 1 and rep["ok"]


def test_later_rows_may_leave_the_decks_details_blank_or_repeat_them(client, user):
    text = csv_text("D,About,F,t1;t2,a,b,", "D,About,F,t1;t2,c,d,", "D,,,,e,f,", "d,,,,g,h,")

    report(upload(client, text, commit=True))

    deck = Deck.objects.get()
    assert deck.description == "About" and deck.cards.count() == 4


def test_text_is_cleaned_the_same_way_as_in_the_app(client, user):
    text = csv_text('"  Spaced   Out  ",,," a ;  ;B ","  front\x07 ", back  ,"  hint  here "')

    report(upload(client, text, commit=True))

    snap = deck_snapshot(Deck.objects.get())
    assert snap["title"] == "Spaced Out"
    assert snap["tags"] == ["B", "a"]
    assert snap["cards"] == [("front", "back", "hint here")]


# ---- problems are reported row by row, and nothing is saved ---------------------------------


def test_every_problem_is_listed_with_its_row_and_column_and_nothing_is_saved(client, user):
    text = csv_text(
        "Good,,,,a,b,",
        ",,,,a,b,",  # no deck
        "Two,,,,,b,",  # no front
        "Three,,,,a,,",  # no back
        f"Four,,,,{'x' * 1001},b,",  # front too long
        "Five,,,,,,just a hint",
    )

    rep = report(upload(client, text, commit=True))

    assert rep["ok"] is False and rep["committed"] is False
    assert messages(rep) == [
        (3, "deck", "Write the deck's title."),
        (4, "front", "Write the front of the card."),
        (5, "back", "Write the back of the card."),
        (6, "front", "The front is longer than 1000 characters."),
        (7, "hint", "A hint needs a front and a back."),
    ]
    assert rep["error_count"] == 5
    assert Deck.objects.count() == 0  # not even the good row


@pytest.mark.parametrize(
    ("header", "expected"),
    [
        ("deck,front", "Missing column: back"),
        ("front,back", "Missing column: deck"),
        ("deck,front,back,colour", "Unknown column: “colour”"),
        ("deck,front,back,front", "Repeated column: front"),
        ("name,question,answer", "Missing column: deck, front, back"),
    ],
)
def test_a_wrong_header_is_explained(client, header, expected):
    rep = report(upload(client, header + "\r\nA,b,c\r\n"))

    assert rep["ok"] is False
    assert expected in rep["errors"][0]["message"]
    assert rep["errors"][0]["row"] == 1
    assert "The first row must name the columns" in rep["errors"][0]["message"]


def test_a_row_with_extra_cells_is_an_error(client):
    rep = report(upload(client, csv_text("A,,,,q,a,,surprise")))

    assert messages(rep) == [(2, None, "This row has 8 columns but the header has 7.")]


def test_short_rows_are_padded_not_rejected(client):
    assert report(upload(client, "deck,front,back,hint\r\nA,q,a\r\n"))["ok"] is True


def test_a_decks_details_must_agree_between_its_rows(client):
    text = csv_text("D,One,F,t,a,b,", "D,Two,G,u,c,d,")

    rep = report(upload(client, text))

    assert [(r, c) for r, c, _ in messages(rep)] == [(3, "description"), (3, "folder"), (3, "tags")]
    assert "row 2" in messages(rep)[0][2]


def test_too_many_tags_or_a_long_tag(client):
    many = ";".join(f"t{n}" for n in range(11))
    rep = report(upload(client, csv_text(f"A,,,{many},q,a,", f"B,,,{'x' * 31},q,a,")))

    assert [m for _, _, m in messages(rep)] == [
        "A deck can have up to 10 tags.",
        "A tag is longer than 30 characters.",
    ]


def test_too_many_cards_in_one_deck(client):
    rows = [f"Big,,,,q{n},a{n}," for n in range(501)]

    rep = report(upload(client, csv_text(*rows)))

    assert any("501 cards" in m for _, _, m in messages(rep))


def test_the_error_list_is_capped_but_the_count_is_honest(client):
    rows = [f"D{n},,,,,b," for n in range(80)]

    rep = report(upload(client, csv_text(*rows)))

    assert len(rep["errors"]) == 50 and rep["error_count"] == 80


def test_too_many_rows(client):
    rows = [f"D{n},,,,q,a," for n in range(5001)]

    rep = report(upload(client, csv_text(*rows)))

    assert any("more than 5,000 rows" in m for _, _, m in messages(rep))
    assert Deck.objects.count() == 0


def test_a_file_that_is_only_a_header(client):
    rep = report(upload(client, HEADER + "\r\n"))

    assert messages(rep) == [(None, None, "The file has a header but no cards.")]


def test_too_many_folders_or_decks_for_this_person(client, user):
    for n in range(50):
        Folder.objects.create(owner=user, name=f"F{n}")
    rep = report(upload(client, csv_text("A,,Brand new folder,,q,a,")))
    assert any("over 50 folders" in m for _, _, m in messages(rep))

    Folder.objects.all().delete()
    Deck.objects.bulk_create(Deck(owner=user, title=f"D{n}") for n in range(200))
    rep = report(upload(client, csv_text("A,,,,q,a,")))
    assert any("over 200 decks" in m for _, _, m in messages(rep))


# ---- it is yours alone ----------------------------------------------------------------------


def test_import_only_ever_touches_the_callers_library(client, user, intruder):
    make_deck(intruder, "Spanish", [("theirs", "x")], folder="Languages", tags=["beginner"])

    upload(client, GOOD, commit=True)

    assert Deck.objects.filter(owner=intruder).count() == 1
    assert Deck.objects.get(owner=user, title="Spanish").title == "Spanish"  # no "(2)": not a clash
    assert Folder.objects.filter(owner=intruder).count() == 1
    assert Tag.objects.filter(owner=intruder).count() == 1


def test_two_people_can_import_the_same_file(client, user, intruder):
    upload(client, GOOD, commit=True)
    upload(client_for(intruder), GOOD, commit=True)

    assert (
        Deck.objects.filter(owner=user).count() == Deck.objects.filter(owner=intruder).count() == 2
    )


def test_a_preview_and_an_import_agree(client, user):
    make_deck(user, "Spanish", [("a", "b")])

    preview = report(upload(client, GOOD))
    done = report(upload(client, GOOD, commit=True))

    assert preview["decks"] == done["decks"] and preview["totals"] == done["totals"]
    assert done["committed"] is True


def test_nothing_is_left_behind_when_saving_fails_part_way(client, user, monkeypatch):
    from apps.portability import importer

    calls = {"n": 0}
    real = importer.Card.objects.bulk_create

    def explode(*args, **kwargs):
        calls["n"] += 1
        if calls["n"] == 2:
            raise RuntimeError("disk on fire")
        return real(*args, **kwargs)

    monkeypatch.setattr(importer.Card.objects, "bulk_create", explode)

    with pytest.raises(RuntimeError):
        upload(client, GOOD, commit=True)

    assert (
        Deck.objects.count()
        == Folder.objects.count()
        == Tag.objects.count()
        == Card.objects.count()
        == 0
    )
