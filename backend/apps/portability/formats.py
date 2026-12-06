"""What a deck CSV file looks like, and how big one may be."""

from apps.decks.models import MAX_CARDS_PER_DECK

# One row per card. The deck's own details repeat on each of its rows, so any spreadsheet can
# filter or sort the file without breaking it.
COLUMNS = ("deck", "description", "folder", "tags", "front", "back", "hint")
REQUIRED_COLUMNS = ("deck", "front", "back")

MAX_FILE_BYTES = 2 * 1024 * 1024
MAX_ROWS = 5000
# Anything beyond this many problems is counted, not listed.
MAX_ERRORS_SHOWN = 50
MAX_CARDS = MAX_CARDS_PER_DECK
TAG_SEPARATOR = ";"


def join_tags(names: list[str]) -> str:
    """Tags in one cell, separated by semicolons. A semicolon or backslash in a name is escaped."""
    return TAG_SEPARATOR.join(n.replace("\\", "\\\\").replace(";", "\\;") for n in names)


def split_tags(cell: str) -> list[str]:
    """The inverse of join_tags."""
    names, current, escaped = [], [], False
    for char in cell:
        if escaped:
            current.append(char)
            escaped = False
        elif char == "\\":
            escaped = True
        elif char == TAG_SEPARATOR:
            names.append("".join(current))
            current = []
        else:
            current.append(char)
    if escaped:
        current.append("\\")
    names.append("".join(current))
    return names
