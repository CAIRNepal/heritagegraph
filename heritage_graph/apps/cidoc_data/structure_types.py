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


def type_label(value: str) -> str:
    """A stored type value in words: ``DhungeDhara`` is "Dhunge Dhara"."""
    words = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", value)
    words = words.replace("_", " ").replace("-", " ").strip()
    return words[:1].upper() + words[1:]


def expand(value: str) -> list[str]:
    """``value`` and every type under it; an unknown value stands for itself."""
    wanted = value.casefold()
    name = next((t["type"] for t in TYPES if t["type"].casefold() == wanted), None)
    if name is None:
        return [value]
    found = {name}
    for row in TYPES:  # parents come first
        if row["parent"] in found:
            found.add(row["type"])
    return [row["type"] for row in TYPES if row["type"] in found]


def tree_counts(counts: dict[str, int]) -> list[dict[str, object]]:
    """The tree nodes that hold records, a parent's count including its children's."""
    by_value: dict[str, int] = {}
    for value, n in counts.items():
        by_value[value.casefold()] = by_value.get(value.casefold(), 0) + n
    out = []
    for row in TYPES:
        total = sum(by_value.get(t.casefold(), 0) for t in expand(row["type"]))
        if total:
            out.append({**row, "count": total})
    return out
