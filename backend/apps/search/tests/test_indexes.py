"""Postgres only: the trigram indexes from decks migration 0004 exist and fit the search's SQL."""

import pytest
from django.db import connection

from apps.decks.models import Card, Deck

pytestmark = [
    pytest.mark.django_db,
    pytest.mark.skipif(
        connection.vendor != "postgresql", reason="trigram indexes are Postgres-only"
    ),
]

EXPECTED = {
    "decks_card_front_trgm",
    "decks_card_back_trgm",
    "decks_card_hint_trgm",
    "decks_deck_title_trgm",
    "decks_deck_description_trgm",
    "study_cardstate_user_due",
    "study_reviewlog_user_time",
}


def test_the_search_and_study_indexes_exist():
    with connection.cursor() as cursor:
        cursor.execute("SELECT indexname FROM pg_indexes WHERE schemaname = current_schema()")
        names = {row[0] for row in cursor.fetchall()}
    assert EXPECTED <= names


@pytest.mark.parametrize(
    ("queryset", "index"),
    [
        (Card.objects.filter(front__icontains="hello"), "decks_card_front_trgm"),
        (Card.objects.filter(back__icontains="hola"), "decks_card_back_trgm"),
        (Card.objects.filter(hint__icontains="sydney"), "decks_card_hint_trgm"),
        (Deck.objects.filter(title__icontains="basics"), "decks_deck_title_trgm"),
        (Deck.objects.filter(description__icontains="everyday"), "decks_deck_description_trgm"),
    ],
)
def test_the_searches_can_use_them(queryset, index):
    with connection.cursor() as cursor:
        cursor.execute("SET LOCAL enable_seqscan = off")  # tables here are tiny: ask for the index
    assert index in queryset.explain()
