"""The structure subtype tree, generated from the ontology's ``is_a`` hierarchy
by ``tools/gen_structure_types.py`` (``make generate``).

A record's type is a class name ("Temple"), so choosing a class also finds the
records typed as any class under it.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

#: ``{type, label, parent}`` for each class, parents before children.
TYPES: tuple[dict[str, str], ...] = tuple(
    json.loads(
        Path(__file__)
        .with_name("structure_types.generated.json")
        .read_text(encoding="utf-8")
    )["types"]
)


def _key(value: str) -> str:
    """``value`` with case, spaces, hyphens and underscores set aside."""
    return re.sub(r"[\s_-]+", "", value).casefold()


_BY_KEY = {_key(row["type"]): row for row in TYPES}


def _words(value: str) -> str:
    """Camel case split into words, whatever the alphabet."""
    return "".join(
        f" {c}" if i and c.isupper() and value[i - 1].islower() else c
        for i, c in enumerate(value)
    )


def type_label(value: str) -> str:
    """A stored type value in words. A class of the ontology reads as it does in
    the tree, however it was spelt: ``REST_HOUSE`` is "Rest house".
    """
    node = _BY_KEY.get(_key(value))
    if node:
        return node["label"]
    words = _words(value).replace("_", " ").replace("-", " ").strip()
    if words.isupper():
        words = words.replace("\u0130", "i").lower()
    return words[:1].upper() + words[1:]


def node_of(value: str) -> str | None:
    """The class ``value`` spells, if it spells one."""
    node = _BY_KEY.get(_key(value))
    return node["type"] if node else None


def pattern(name: str) -> str:
    """A regular expression for the spellings of a class name."""
    words = _words(name).split()
    return "^" + "[ _-]?".join(re.escape(w) for w in words) + "$"


def expand(value: str) -> list[str]:
    """``value`` and every type under it; an unknown value stands for itself."""
    name = node_of(value)
    if name is None:
        return [value]
    found = {name}
    for row in TYPES:  # parents come first
        if row["parent"] in found:
            found.add(row["type"])
    return [row["type"] for row in TYPES if row["type"] in found]


def tree_counts(counts: dict[str, int]) -> list[dict[str, object]]:
    """The tree nodes that hold records, a parent's count including its children's."""
    by_key: dict[str, int] = {}
    for value, n in counts.items():
        by_key[_key(value)] = by_key.get(_key(value), 0) + n
    out = []
    for row in TYPES:
        total = sum(by_key.get(_key(t), 0) for t in expand(row["type"]))
        if total:
            out.append({**row, "count": total})
    return out
