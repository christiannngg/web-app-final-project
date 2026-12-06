"""Sprint 4 "done when": an exported deck re-imports to an identical deck."""

import pytest
from django.core.management import call_command

from apps.accounts.models import User
from apps.decks.models import Deck

from .conftest import client_for, deck_snapshot, make_deck

pytestmark = pytest.mark.django_db
EXPORT = "/api/export/decks/"
IMPORT = "/api/import/decks/"


def exported(client, **params) -> bytes:
    return b"".join(client.get(EXPORT, params).streaming_content)


def import_bytes(client, data: bytes):
    from django.core.files.uploadedfile import SimpleUploadedFile

    return client.post(
        IMPORT, {"file": SimpleUploadedFile("back.csv", data, "text/csv")}, format="multipart"
    )


def snapshots(user):
    return {d.title: deck_snapshot(d) for d in Deck.objects.filter(owner=user)}


NASTY = [
    ("=1+1", "+2"),
    ("-3", "@home"),
    ("'=1", "''-2"),
    ("'", "plain"),
    ('say "hi", then; leave', "line one\nline two\n\nline four"),
    ("tab\there", "trailing   spaces inside"),
    ("emoji 🎉 café ñ 日本語", "← → ✓"),
    ("<script>alert(1)</script>", "<img src=x onerror=alert(2)>"),
    ("a,b,c", "d;e;f"),
]


def test_a_deck_exports_and_comes_back_identical_for_someone_else(user):
    original = make_deck(
        user,
        "Spanish basics",
        [(f, b, "hint") if i % 2 else (f, b) for i, (f, b) in enumerate(NASTY)],
        description="Words for a week.\nSecond line, with a comma.",
        folder="Languages",
        tags=["beginner", "vocab;ulary", "back\\slash"],
    )
    data = exported(client_for(user), deck=original.pk)
    other = User.objects.create_user("friend@example.com", "correct-horse-battery-staple")

    res = import_bytes(client_for(other), data)

    assert res.json()["ok"] is True
    assert snapshots(other) == {"Spanish basics": deck_snapshot(original)}


def test_a_whole_library_round_trips(user):
    make_deck(user, "A", [("1", "2")], folder="F1", tags=["x"])
    make_deck(user, "B", [("=3", "4", "h")], description="d", tags=["x", "y"])
    make_deck(user, "Empty", [], description="nothing", folder="F2")
    before = snapshots(user)
    data = exported(client_for(user))
    other = User.objects.create_user("friend@example.com", "correct-horse-battery-staple")

    assert import_bytes(client_for(other), data).json()["ok"] is True

    assert snapshots(other) == before


def test_importing_your_own_export_makes_an_identical_copy_with_a_new_number(user):
    original = make_deck(user, "Deck", NASTY, description="d", folder="F", tags=["t"])
    data = exported(client_for(user), deck=original.pk)

    import_bytes(client_for(user), data)

    copy = Deck.objects.get(owner=user, title="Deck (2)")
    assert deck_snapshot(copy) | {"title": "Deck"} == deck_snapshot(original)


def test_export_import_export_gives_the_same_file(user):
    make_deck(user, "Deck", NASTY, description="d\ne", folder="F", tags=["t", "u"])
    first = exported(client_for(user))
    other = User.objects.create_user("friend@example.com", "correct-horse-battery-staple")
    import_bytes(client_for(other), first)

    assert exported(client_for(other)) == first


def test_the_seeded_demo_library_round_trips(db, settings, monkeypatch):
    settings.DEBUG = True
    monkeypatch.setenv("SEED_DEMO_PASSWORD", "correct-horse-battery-staple")
    call_command("seed", verbosity=0)
    demo = User.objects.get(email="demo@example.com")
    before = snapshots(demo)
    assert len(before) == 3 and sum(len(s["cards"]) for s in before.values()) == 40
    data = exported(client_for(demo))
    other = User.objects.create_user("friend@example.com", "correct-horse-battery-staple")

    res = import_bytes(client_for(other), data)

    assert res.json()["totals"]["cards"] == 40
    assert snapshots(other) == before


def test_a_file_edited_in_excel_style_still_imports(user):
    """Excel writes a BOM, CRLF line endings and may quote every cell."""
    text = '﻿"deck","front","back"\r\n"Deck","q1","a1"\r\n"Deck","q2","a2"\r\n'

    res = import_bytes(client_for(user), text.encode("utf-8"))

    assert res.json()["ok"] is True
    assert deck_snapshot(Deck.objects.get())["cards"] == [("q1", "a1", ""), ("q2", "a2", "")]


def test_unix_line_endings_work_too(user):
    res = import_bytes(client_for(user), b"deck,front,back\nD,q,a\nD,q2,a2\n")

    assert res.json()["totals"] == {"decks": 1, "cards": 2, "new_folders": []}
