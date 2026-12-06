"""The answer to a preview or an import: what is (or would be) saved, and what is wrong."""

from .formats import MAX_ERRORS_SHOWN
from .importer import Plan

SAMPLE_CARDS = 3


def build_report(plan: Plan, *, committed: bool) -> dict:
    parsed = plan.parsed
    decks = [
        {
            "title": draft.title,
            "final_title": final,
            "renamed": final != draft.title,
            "description": draft.description,
            "folder": draft.folder,
            "tags": draft.tags,
            "card_count": len(draft.cards),
            "sample": draft.cards[:SAMPLE_CARDS],
        }
        for draft, final in zip(parsed.decks, plan.final_titles, strict=True)
    ]
    warnings = []
    renamed = sum(1 for d in decks if d["renamed"])
    if renamed:
        warnings.append(
            f"{renamed} deck{'s' if renamed != 1 else ''} share a title with a deck you already "
            "have, so they will be added with a number after the title. Nothing is overwritten."
        )
    if parsed.formula_cells:
        n = parsed.formula_cells
        warnings.append(
            f"{n} cell{'s' if n != 1 else ''} start{'s' if n == 1 else ''} with = + - or @. "
            "They are kept as plain text, and protected again whenever you export."
        )
    return {
        "ok": not plan.issues,
        "committed": committed,
        "rows": parsed.rows,
        "totals": {
            "decks": len(decks),
            "cards": sum(d["card_count"] for d in decks),
            "new_folders": plan.new_folders,
        },
        "decks": decks,
        "errors": [
            {"row": i.row, "column": i.column, "message": i.message}
            for i in plan.issues[:MAX_ERRORS_SHOWN]
        ],
        "error_count": len(plan.issues),
        "warnings": warnings,
    }
