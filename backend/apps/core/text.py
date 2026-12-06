"""Server-side clean-up for text people type.

Text is stored as written: HTML is *not* stripped, so a card about `<div>` keeps its meaning. It is
safe because the API only ever returns JSON and the frontend renders it as text, never as markup.
What is removed here are characters nobody can see: control characters (including NUL, which
Postgres refuses) and the "bidirectional override" marks that can make text read differently from
what it says.
"""

import re

# C0 and C1 controls except tab and newline, plus bidirectional embedding/override/isolate marks.
_INVISIBLE = re.compile(r"[\x00-\x08\x0b-\x1f\x7f-\x9f‪-‮⁦-⁩]")


def clean_line(value: str) -> str:
    """For one-line values such as titles: runs of whitespace become a single space."""
    return _INVISIBLE.sub("", " ".join(value.split()))


def clean_multiline(value: str) -> str:
    """For longer text: line breaks are kept, surrounding blank space is trimmed."""
    value = value.replace("\r\n", "\n").replace("\r", "\n")
    return _INVISIBLE.sub("", value).strip()
