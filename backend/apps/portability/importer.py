"""Reads a deck CSV, checks every row, and (only if all of it is good) saves it in one go.

Three steps, so a preview and the real import cannot disagree:
  parse   - the file's text into drafts, with a list of everything wrong (needs no database)
  plan    - the drafts against this person's library: title clashes, folder and deck limits
  commit  - one transaction that creates the decks, folders, tags and cards
"""

import csv
import io
from dataclasses import dataclass, field

from django.db import IntegrityError, transaction

from apps.accounts.models import User
from apps.core.text import clean_line, clean_multiline
from apps.decks.models import (
    DESCRIPTION_MAX_LENGTH,
    FOLDER_NAME_MAX_LENGTH,
    HINT_MAX_LENGTH,
    MAX_DECKS_PER_USER,
    MAX_FOLDERS_PER_USER,
    MAX_TAGS_PER_DECK,
    SIDE_MAX_LENGTH,
    TAG_NAME_MAX_LENGTH,
    TITLE_MAX_LENGTH,
    Card,
    Deck,
    Folder,
    prune_tags,
)
from apps.decks.serializers import tag_named

from .csvsafe import starts_like_formula, unguard_cell
from .formats import COLUMNS, MAX_CARDS, MAX_ROWS, REQUIRED_COLUMNS, split_tags


@dataclass
class Issue:
    message: str
    row: int | None = None  # 1 is the header; the first card is row 2
    column: str | None = None


@dataclass
class DeckDraft:
    title: str
    first_row: int
    description: str = ""
    folder: str = ""
    tags: list[str] = field(default_factory=list)
    cards: list[dict] = field(default_factory=list)


@dataclass
class Parsed:
    decks: list[DeckDraft] = field(default_factory=list)
    issues: list[Issue] = field(default_factory=list)
    rows: int = 0  # data rows read, blank ones not counted
    formula_cells: int = 0


@dataclass
class Plan:
    parsed: Parsed
    final_titles: list[str]
    new_folders: list[str]
    issues: list[Issue]


def _text_problem(data: bytes) -> str | None:
    if not data.strip():
        return "The file is empty."
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):  # Excel's "Unicode text" is UTF-16
        return "The file isn't UTF-8 text. Save it as CSV (UTF-8) and try again."
    if data.startswith(b"PK\x03\x04") or b"\x00" in data:
        return (
            "This doesn't look like a CSV text file. If it came from Excel or Sheets, use "
            "File > Save As > CSV (UTF-8)."
        )
    return None


def _fit(issues: list[Issue], row: int, column: str, value: str, maximum: int, label: str) -> str:
    if len(value) > maximum:
        issues.append(Issue(f"{label} is longer than {maximum} characters.", row, column))
    return value


def parse(data: bytes) -> Parsed:
    result = Parsed()
    problem = _text_problem(data)
    if problem:
        result.issues.append(Issue(problem))
        return result
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        result.issues.append(
            Issue("The file isn't UTF-8 text. Save it as CSV (UTF-8) and try again.")
        )
        return result

    reader = csv.reader(io.StringIO(text, newline=""), strict=True)
    records = _records(reader, result)
    if records is None:
        return result
    header = _header(records, result)
    if header is None:
        return result

    by_title: dict[str, DeckDraft] = {}
    for number, record in records:
        if all(not cell.strip() for cell in record):
            continue
        result.rows += 1
        if result.rows > MAX_ROWS:
            result.issues.append(
                Issue(f"The file has more than {MAX_ROWS:,} rows. Split it into smaller files.")
            )
            break
        _read_row(number, record, header, by_title, result)

    result.decks = list(by_title.values())
    for draft in result.decks:
        if len(draft.cards) > MAX_CARDS:
            result.issues.append(
                Issue(
                    f"“{draft.title}” has {len(draft.cards)} cards. A deck can hold "
                    f"up to {MAX_CARDS}.",
                    draft.first_row,
                    "deck",
                )
            )
    if not result.decks and not result.issues:
        result.issues.append(Issue("The file has a header but no cards."))
    return result


def _records(reader, result: Parsed):
    """Every record with its number (the header is 1), or None if the file can't be read."""
    records = []
    try:
        for number, record in enumerate(reader, start=1):
            records.append((number, record))
            if number > MAX_ROWS + 50:  # blank lines and all; the row count is checked later
                break
    except csv.Error as exc:
        line = reader.line_num
        result.issues.append(Issue(f"The file is not valid CSV near line {line}: {exc}."))
        return None
    return records


def _header(records, result: Parsed) -> list[str] | None:
    while records and all(not cell.strip() for cell in records[0][1]):
        records.pop(0)
    if not records:
        result.issues.append(Issue("The file is empty."))
        return None
    _, raw = records.pop(0)
    header = [cell.strip().lower() for cell in raw]
    problems = []
    unknown = [c for c in header if c and c not in COLUMNS]
    if unknown:
        problems.append("Unknown column: " + ", ".join(f"“{c[:40]}”" for c in unknown[:5]))
    repeated = sorted({c for c in header if c and header.count(c) > 1})
    if repeated:
        problems.append("Repeated column: " + ", ".join(repeated))
    missing = [c for c in REQUIRED_COLUMNS if c not in header]
    if missing:
        problems.append("Missing column: " + ", ".join(missing))
    if problems:
        expected = ", ".join(COLUMNS)
        result.issues.append(
            Issue(f"{'. '.join(problems)}. The first row must name the columns: {expected}.", 1)
        )
        return None
    return header


def _read_row(number, record, header, by_title, result: Parsed) -> None:
    issues = result.issues
    if len(record) > len(header) and any(cell.strip() for cell in record[len(header) :]):
        issues.append(
            Issue(f"This row has {len(record)} columns but the header has {len(header)}.", number)
        )
        return
    cells = {}
    for column, raw in zip(header, record + [""] * (len(header) - len(record)), strict=False):
        if not column:
            continue
        cell = unguard_cell(raw)
        if starts_like_formula(cell.lstrip()) or starts_like_formula(cell):
            result.formula_cells += 1
        cells[column] = cell

    title = clean_line(cells.get("deck", ""))
    description = clean_multiline(cells.get("description", ""))
    folder = clean_line(cells.get("folder", ""))
    tags = _tags(cells.get("tags", ""), number, issues)
    front = clean_multiline(cells.get("front", ""))
    back = clean_multiline(cells.get("back", ""))
    hint = clean_line(cells.get("hint", ""))

    before = len(issues)
    if not title:
        issues.append(Issue("Write the deck's title.", number, "deck"))
    _fit(issues, number, "deck", title, TITLE_MAX_LENGTH, "The deck title")
    _fit(issues, number, "description", description, DESCRIPTION_MAX_LENGTH, "The description")
    _fit(issues, number, "folder", folder, FOLDER_NAME_MAX_LENGTH, "The folder name")
    _fit(issues, number, "front", front, SIDE_MAX_LENGTH, "The front")
    _fit(issues, number, "back", back, SIDE_MAX_LENGTH, "The back")
    _fit(issues, number, "hint", hint, HINT_MAX_LENGTH, "The hint")

    deck_only = not front and not back
    if deck_only and hint:
        issues.append(Issue("A hint needs a front and a back.", number, "hint"))
    elif not deck_only:
        if not front:
            issues.append(Issue("Write the front of the card.", number, "front"))
        if not back:
            issues.append(Issue("Write the back of the card.", number, "back"))
    if not title or len(issues) > before:
        return

    draft = by_title.get(title.lower())
    if draft is None:
        draft = by_title[title.lower()] = DeckDraft(
            title=title, first_row=number, description=description, folder=folder, tags=tags
        )
    else:
        for column, mine, theirs in (
            ("description", description, draft.description),
            ("folder", folder, draft.folder),
            ("tags", tags, draft.tags),
        ):
            if mine and mine != theirs:
                issues.append(
                    Issue(
                        f"This differs from row {draft.first_row}, the first row of "
                        f"“{draft.title}”. Leave it blank or make it the same.",
                        number,
                        column,
                    )
                )
    if not deck_only:
        draft.cards.append({"front": front, "back": back, "hint": hint})


def _tags(cell: str, row: int, issues: list[Issue]) -> list[str]:
    seen: dict[str, str] = {}
    for name in split_tags(cell):
        name = clean_line(name)
        if not name:
            continue
        if len(name) > TAG_NAME_MAX_LENGTH:
            issues.append(
                Issue(f"A tag is longer than {TAG_NAME_MAX_LENGTH} characters.", row, "tags")
            )
        seen.setdefault(name.lower(), name)
    if len(seen) > MAX_TAGS_PER_DECK:
        issues.append(Issue(f"A deck can have up to {MAX_TAGS_PER_DECK} tags.", row, "tags"))
    return list(seen.values())


def free_title(title: str, taken: set[str]) -> str:
    """`title`, or `title (2)`, `title (3)` ... the first that this person doesn't have yet."""
    if title.lower() not in taken:
        return title
    n = 2
    while True:
        suffix = f" ({n})"
        candidate = title[: TITLE_MAX_LENGTH - len(suffix)].rstrip() + suffix
        if candidate.lower() not in taken:
            return candidate
        n += 1


def make_plan(user: User, parsed: Parsed) -> Plan:
    issues = list(parsed.issues)
    taken = {t.lower() for t in Deck.objects.filter(owner=user).values_list("title", flat=True)}
    final_titles = []
    for draft in parsed.decks:
        title = free_title(draft.title, taken)
        taken.add(title.lower())
        final_titles.append(title)

    existing = {n.lower() for n in Folder.objects.filter(owner=user).values_list("name", flat=True)}
    new_folders: dict[str, str] = {}
    for draft in parsed.decks:
        if draft.folder and draft.folder.lower() not in existing:
            new_folders.setdefault(draft.folder.lower(), draft.folder)
    if len(existing) + len(new_folders) > MAX_FOLDERS_PER_USER:
        issues.append(
            Issue(
                f"This would take you over {MAX_FOLDERS_PER_USER} folders. "
                "Use fewer new folders, or delete some first."
            )
        )
    if Deck.objects.filter(owner=user).count() + len(parsed.decks) > MAX_DECKS_PER_USER:
        issues.append(
            Issue(
                f"This would take you over {MAX_DECKS_PER_USER} decks. Delete some decks "
                "or import fewer."
            )
        )
    return Plan(parsed, final_titles, list(new_folders.values()), issues)


class ImportConflict(Exception):
    """Another request changed the library while this one was saving."""


def commit(user: User, parsed: Parsed) -> tuple[Plan, list[Deck]]:
    """Plan and save in one transaction. Raises ImportConflict, and saves nothing, on a clash."""
    try:
        with transaction.atomic():
            User.objects.select_for_update().get(pk=user.pk)  # one import at a time per person
            plan = make_plan(user, parsed)
            if plan.issues:
                return plan, []
            return plan, _save(user, plan)
    except IntegrityError as exc:
        raise ImportConflict from exc


def _save(user: User, plan: Plan) -> list[Deck]:
    folders = {f.name.lower(): f for f in Folder.objects.filter(owner=user)}
    decks = []
    for draft, title in zip(plan.parsed.decks, plan.final_titles, strict=True):
        folder = None
        if draft.folder:
            folder = folders.get(draft.folder.lower())
            if folder is None:
                folder = folders[draft.folder.lower()] = Folder.objects.create(
                    owner=user, name=draft.folder
                )
        deck = Deck.objects.create(
            owner=user, title=title, description=draft.description, folder=folder
        )
        deck.tags.set([tag_named(user, name) for name in draft.tags])
        Card.objects.bulk_create(
            Card(deck=deck, position=position, **card)
            for position, card in enumerate(draft.cards, start=1)
        )
        decks.append(deck)
    prune_tags(user)
    return decks
