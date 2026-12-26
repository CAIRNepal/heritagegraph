"""Year conversion between Nepal Sambat, Bikram Sambat, Shaka and CE.

An era's year starts part-way through a CE year, so one year covers two. The
answer is that span, never a single invented year.
"""

from __future__ import annotations

import re

import typer

from ..client.http import Client
from ..core import errors
from ..core.output import emit

# CE year in which year 0 of the era begins: year N spans CE N+offset .. N+offset+1.
OFFSETS = {"NS": 879, "BS": -57, "SS": 78}
NAMES = {"NS": "Nepal Sambat", "BS": "Bikram Sambat", "SS": "Shaka Sambat", "CE": "Common Era"}
_ERAS = {"NS": "NS", "BS": "BS", "VS": "BS", "SS": "SS", "ŚS": "SS", "SHAKA": "SS", "CE": "CE", "AD": "CE"}


def read_year(text: str) -> tuple[str, int]:
    words = text.replace(".", "").upper().split()
    match = re.fullmatch(r"(?:([A-ZŚ]+)\s*)?(\d{1,4})(?:\s*([A-ZŚ]+))?", " ".join(words))
    era = match and _ERAS.get(match.group(1) or match.group(3) or "")
    if not era:
        raise errors.usage(f"Say which era {text!r} is in: NS, BS, SS or CE.", code="date_without_era")
    return era, int(match.group(2))


def convert(era: str, year: int) -> dict:
    ce = (year, year) if era == "CE" else (year + OFFSETS[era], year + OFFSETS[era] + 1)
    result = {"CE": list(ce)}
    for name, offset in OFFSETS.items():
        result[name] = [year, year] if name == era else [ce[0] - offset - 1, ce[1] - offset]
    return result


def date(
    value: list[str] = typer.Argument(..., help="For example: NS 822, or 2026-03-03 with --to bs."),
    to: str = typer.Option("", "--to", help="ce, ns, bs or ss. Default: all."),
):
    """Convert a year between eras, or a full AD/BS date on the server."""
    text = " ".join(value)
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", text):
        direction = "bs_to_ad" if to.lower() in ("ad", "ce") else "ad_to_bs"
        data = Client().get("data/api/i18n/convert-date/", params={"date": text, "direction": direction})
        emit("date", data)
        return
    era, year = read_year(text)
    spans = convert(era, year)
    if to:
        wanted = _ERAS.get(to.upper())
        if not wanted:
            raise errors.usage(f"Unknown era {to!r}.")
        spans = {wanted: spans[wanted]}

    def human(console):
        console.print(f"As written: {NAMES[era]} {year}")
        for name, (first, last) in spans.items():
            span = str(first) if first == last else f"{first} or {last}"
            console.print(f"{NAMES[name]}: {span}")

    emit("date", {"written": {"era": era, "year": year}, "spans": spans}, human=human)


COMMANDS = {"date": date}
COVERS = ["GET data/api/i18n/convert-date/"]
