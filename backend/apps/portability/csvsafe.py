"""Keeps spreadsheet programs from running text as a formula.

Excel, Sheets and LibreOffice treat a cell that starts with `=`, `+`, `-` or `@` (and, in some
versions, a tab or carriage return) as a formula. A card that says `=HYPERLINK("http://evil",...)`
could then run when someone opens an exported file. So every exported cell that starts that way
gets a single apostrophe in front, which spreadsheets show as plain text.

Importing undoes exactly that, so a deck survives a round trip unchanged. To make the undoing
unambiguous, a cell that already starts with apostrophes and then a trigger character gets one
more on export, and loses one on import.
"""

import re

TRIGGERS = "=+-@\t\r"
# Zero or more apostrophes, then a trigger: the cells that need (or already carry) the guard.
_GUARDED = re.compile(rf"^'*[{re.escape(TRIGGERS)}]")
_HAS_GUARD = re.compile(rf"^'+[{re.escape(TRIGGERS)}]")


def guard_cell(value: str) -> str:
    """Make a cell safe to put in a CSV file that a spreadsheet may open."""
    return f"'{value}" if _GUARDED.match(value) else value


def unguard_cell(value: str) -> str:
    """The cell as it was before `guard_cell` (and as a spreadsheet would show it)."""
    return value[1:] if _HAS_GUARD.match(value) else value


def starts_like_formula(value: str) -> bool:
    return bool(value) and value[0] in TRIGGERS
