"""Writes decks as CSV, one row per card, a row at a time so a big library never sits in memory."""

import csv
import re
from collections.abc import Iterator

from django.db.models.functions import Lower

from apps.decks.models import Deck

from .csvsafe import guard_cell
from .formats import COLUMNS, join_tags

BOM = "﻿"  # so Excel opens the file as UTF-8 and keeps accents and emoji
CHUNK = 500


class _Echo:
    """csv.writer wants something to write to; this hands each piece straight back."""

    def write(self, value):
        return value


def deck_rows(deck: Deck) -> Iterator[list[str]]:
    base = [deck.title, deck.description, deck.folder.name if deck.folder else ""]
    tags = join_tags([tag.name for tag in deck.tags.all()])
    cards = deck.cards.order_by("position", "id").values_list("front", "back", "hint")
    empty = True
    for front, back, hint in cards.iterator(chunk_size=CHUNK):
        empty = False
        yield [*base, tags, front, back, hint]
    if empty:
        yield [*base, tags, "", "", ""]  # a deck with no cards still has to come back


def stream_csv(decks) -> Iterator[str]:
    writer = csv.writer(_Echo(), lineterminator="\r\n")
    yield BOM + writer.writerow(COLUMNS)
    for deck in decks:
        for row in deck_rows(deck):
            yield writer.writerow([guard_cell(cell) for cell in row])


def decks_for(user, deck_id: int | None = None):
    decks = Deck.objects.filter(owner=user).select_related("folder").prefetch_related("tags")
    if deck_id is not None:
        return decks.filter(pk=deck_id)
    return decks.order_by(Lower("title"), "id")


def file_name(deck: Deck | None, today) -> str:
    """A plain ASCII name that is safe in a header and on any file system."""
    if deck is None:
        return f"flashcards-{today.isoformat()}.csv"
    slug = re.sub(r"[^a-z0-9]+", "-", deck.title.lower()).strip("-")[:60]
    return f"{slug or 'deck'}.csv"
