"""The story plan (spec 010 D2): a lens applied to a packet, no model involved."""

from __future__ import annotations

import re
from typing import Any

from apps.stories import grammar
from apps.stories.packet import DATE_LABELS
from apps.stories.template import UNDATED_LINE  # said by template, never a model

EVENT_CLASSES = frozenset({"Festival", "Ritual"})
_DATE_RE = re.compile(r"^\s*(-?\d{1,4})(?:-(\d{2}))?(?:-(\d{2}))?(\s*BCE)?")

GAP_TEXT = {
    "belief": "No record we hold says who or what it is for.",
    "making": "No record we hold names who made it.",
    "place": "No record we hold says where it is.",
    "parts": "No record we hold lists what it holds.",
    "time": UNDATED_LINE,
    "people": "No record we hold names the people who keep it.",
    "life_today": "No record we hold says how it is kept today.",
}


def date_key(value: str) -> float | None:
    """A sortable number for an EDTF or plain-year date, or ``None``.

    ``"1702"``, ``"1702-03"``, ``"1702-03-04"``, ``"1702?"`` and ``"325 BCE"``
    all parse; an interval sorts by its start; anything else is undated.
    """
    m = _DATE_RE.match((value or "").split("/", 1)[0])
    if not m:
        return None
    year = int(m.group(1))
    if m.group(4):
        year = -abs(year)
    month = int(m.group(2) or 1)
    day = int(m.group(3) or 1)
    if not (1 <= month <= 12 and 1 <= day <= 31):
        return None
    return year + (month - 1) / 12 + (day - 1) / 372


def is_event(fact: dict[str, Any], beat_kind: str) -> bool:
    """A fact that tells something happening: a dated, orderable event."""
    if fact["p"] == "description":
        return False
    if fact["p"] == "attribute":
        return beat_kind == "time"
    return beat_kind == "time" or fact.get("o_class") in EVENT_CLASSES


def order_events(facts: list[dict[str, Any]], beat_kind: str):
    """``(ordered facts, undated event ids)``.

    Event facts are told by CIDOC date, earliest first, and undated ones last.
    Other facts keep their place ahead of them.
    """
    events = [f for f in facts if is_event(f, beat_kind)]
    rest = [f for f in facts if not is_event(f, beat_kind)]
    dated = sorted(
        (f for f in events if date_key(f.get("when", "")) is not None),
        key=lambda f: date_key(f["when"]),
    )
    undated = [f for f in events if date_key(f.get("when", "")) is None]
    # A date-labelled attribute with no parsable value is still undated.
    return rest + dated + undated, [f["id"] for f in undated]


def _beat_facts(beat: str, packet: dict[str, Any], arc: list[str]) -> list[dict]:
    facts = packet["facts"]
    if beat == "identity":
        out = [f for f in facts if f["p"] == "description"]
        dated_elsewhere = "time" in arc
        out += [
            f
            for f in facts
            if f["p"] == "attribute"
            and not (dated_elsewhere and f.get("label") in DATE_LABELS)
        ]
        return out
    out = [
        f
        for f in facts
        if f["p"] not in ("description", "attribute")
        and grammar.beat_of(f["p"]) == beat
    ]
    if beat == "time":
        out = [
            f for f in facts if f["p"] == "attribute" and f.get("label") in DATE_LABELS
        ] + out
    return out


def build_plan(packet: dict[str, Any], lens: str, length: str) -> dict[str, Any]:
    used_lens, arc = grammar.arc_for(packet["subject"]["class"], lens)
    length = length if length in grammar.LENGTHS else grammar.DEFAULT_LENGTH
    limit = grammar.chapter_limit(length)
    beats: list[dict[str, Any]] = []
    gaps: list[dict[str, str]] = []
    for name in arc:
        kind = grammar.BEATS[name]["kind"]
        facts, undated = order_events(_beat_facts(name, packet, arc), kind)
        ids = [f["id"] for f in facts]
        if ids:
            if len(beats) < limit:
                beat = {
                    "beat": name,
                    "title": grammar.BEATS[name]["title"],
                    "kind": kind,
                    "facts": ids,
                }
                if undated:
                    beat["undated"] = undated
                beats.append(beat)
        elif name in GAP_TEXT and len(beats) < limit:
            gaps.append({"beat": name, "missing": GAP_TEXT[name]})
    return {"lens": used_lens, "length": length, "beats": beats, "gaps": gaps}
