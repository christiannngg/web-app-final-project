import pytest

from apps.portability.csvsafe import guard_cell, starts_like_formula, unguard_cell
from apps.portability.formats import join_tags, split_tags

FORMULAS = [
    "=1+1",
    '=HYPERLINK("http://evil.example","click")',
    "+1+1",
    "-2+3",
    "@SUM(1+1)",
    "=cmd|' /C calc'!A0",
    "\t=1+1",
    "\r=1+1",
    "=1+1\n=2+2",
]


@pytest.mark.parametrize("value", FORMULAS)
def test_dangerous_cells_get_an_apostrophe(value):
    assert guard_cell(value) == "'" + value
    assert not starts_like_formula(guard_cell(value))


@pytest.mark.parametrize("value", ["", "hello", "1+1", "a=b", "x-y", "me@example.com", "'quoted"])
def test_ordinary_cells_are_left_alone(value):
    assert guard_cell(value) == value
    assert unguard_cell(value) == value


@pytest.mark.parametrize("value", [*FORMULAS, "'=1", "''=1", "'-5", "'@home", "'", "'x"])
def test_guarding_then_unguarding_gives_back_exactly_what_went_in(value):
    assert unguard_cell(guard_cell(value)) == value


def test_an_apostrophe_before_a_trigger_is_not_mistaken_for_our_guard():
    # "'=1" is a real card text; it must not come back as "=1".
    assert guard_cell("'=1") == "''=1"
    assert unguard_cell("''=1") == "'=1"


def test_a_spreadsheet_style_escaped_formula_is_read_as_text():
    assert unguard_cell("'=SUM(1,2)") == "=SUM(1,2)"


@pytest.mark.parametrize(
    "names",
    [[], ["a"], ["a", "b"], ["a;b", "c"], ["back\\slash", "x"], ["trailing\\"], ["\\;"], ["a", ""]],
)
def test_tags_survive_being_joined_and_split(names):
    cell = join_tags(names)
    assert split_tags(cell) == (names or [""])
