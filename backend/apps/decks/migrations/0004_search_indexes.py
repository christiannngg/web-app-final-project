"""Trigram indexes that make the text search (Sprint 3) fast on Postgres.

Searching uses Django's `icontains`, which Postgres runs as `UPPER(column::text) LIKE UPPER('%word%')`.
An ordinary index can't help with a pattern that starts with `%`, but a trigram GIN index on that
same expression can. They are created here, not in the models, because:
- they only exist on Postgres (the test suite may run on another database), and
- they are an optimisation, never a requirement. If the database refuses (no permission to add the
  `pg_trgm` extension, say), the migration logs it and carries on, and search still works, just
  with a scan instead of an index.

To check one is used on a big table:
    EXPLAIN SELECT id FROM decks_card WHERE UPPER(front::text) LIKE UPPER('%hello%');
"""

import logging

from django.db import migrations

logger = logging.getLogger(__name__)

INDEXES = [
    ("decks_card_front_trgm", "decks_card", "front"),
    ("decks_card_back_trgm", "decks_card", "back"),
    ("decks_card_hint_trgm", "decks_card", "hint"),
    ("decks_deck_title_trgm", "decks_deck", "title"),
    ("decks_deck_description_trgm", "decks_deck", "description"),
]


def create_indexes(apps, schema_editor):
    connection = schema_editor.connection
    if connection.vendor != "postgresql":
        return
    with connection.cursor() as cursor:
        cursor.execute("SAVEPOINT search_indexes")
        try:
            cursor.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
            for name, table, column in INDEXES:
                cursor.execute(
                    f"CREATE INDEX IF NOT EXISTS {name} ON {table} "
                    f"USING gin (UPPER({column}::text) gin_trgm_ops)"
                )
        except Exception:
            cursor.execute("ROLLBACK TO SAVEPOINT search_indexes")
            logger.warning("Could not create the search indexes; search will still work.", exc_info=True)
        else:
            cursor.execute("RELEASE SAVEPOINT search_indexes")


def drop_indexes(apps, schema_editor):
    if schema_editor.connection.vendor != "postgresql":
        return
    with schema_editor.connection.cursor() as cursor:
        for name, _, _ in INDEXES:
            cursor.execute(f"DROP INDEX IF EXISTS {name}")


class Migration(migrations.Migration):
    dependencies = [("decks", "0003_folders_tags")]

    operations = [migrations.RunPython(create_indexes, drop_indexes)]
