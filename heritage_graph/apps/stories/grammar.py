"""Lookups over the generated story grammar and lenses (spec 010 D3)."""

from __future__ import annotations

from apps.stories.grammar_generated import GRAMMAR

RELATIONS: dict[str, dict] = GRAMMAR["relations"]
BEATS: dict[str, dict] = GRAMMAR["beats"]
LENGTHS: dict[str, int] = GRAMMAR["lengths"]
DEFAULT_LENGTH = "standard"

_BEAT_OF_PREDICATE = {p: name for name, b in BEATS.items() for p in b["predicates"]}


def canonical(predicate: str) -> str:
    """The grammar key for a stored relationship code or a graph predicate name."""
    return GRAMMAR["aliases"].get(predicate, predicate)


def relation(predicate: str) -> dict | None:
    return RELATIONS.get(canonical(predicate))


def is_narrative(predicate: str) -> bool:
    return predicate not in GRAMMAR["non_narrative"] and relation(predicate) is not None


def beat_of(predicate: str) -> str | None:
    return _BEAT_OF_PREDICATE.get(canonical(predicate))


def class_name(class_label: str) -> str:
    """'Architectural structure' -> 'ArchitecturalStructure'."""
    return "".join(part.capitalize() for part in class_label.split())


def arc_for(class_label: str, lens: str = "default") -> tuple[str, list[str]]:
    """``(lens used, beats)``: walk up the class hierarchy, ending at Entity."""
    cls = class_name(class_label)
    seen: set[str] = set()
    while cls and cls not in seen:
        seen.add(cls)
        arcs = GRAMMAR["lenses"].get(cls)
        if arcs:
            use = lens if lens in arcs else "default"
            return use, list(arcs[use])
        cls = GRAMMAR["parents"].get(cls, "Entity" if cls != "Entity" else "")
    arcs = GRAMMAR["lenses"]["Entity"]
    return "default", list(arcs["default"])


def valid_lens(class_label: str, lens: str) -> bool:
    cls = class_name(class_label)
    while cls:
        arcs = GRAMMAR["lenses"].get(cls)
        if arcs:
            return lens in arcs
        cls = GRAMMAR["parents"].get(cls, "Entity" if cls != "Entity" else "")
    return lens == "default"


def chapter_limit(length: str) -> int:
    return LENGTHS.get(length, LENGTHS[DEFAULT_LENGTH])
