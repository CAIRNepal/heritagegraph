#!/usr/bin/env python3
"""Emit the structure subtype tree from ontology/HeritageGraph.yaml.

The tree is every ``is_a`` descendant of ``ArchitecturalStructure``, parents
before children, in ontology order. The public catalog's type filter uses it.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
SCHEMA = ROOT / "ontology" / "HeritageGraph.yaml"
OUT = ROOT / "heritage_graph/apps/cidoc_data/structure_types.generated.json"
TOP = "ArchitecturalStructure"


def label_of(name: str, spec: dict, has_children: bool) -> str:
    """The ontology's title, else the class name in words.

    A grouping reads as a phrase ("Religious structure"); a type of structure
    keeps the capitals of its name ("Dhunge Dhara").
    """
    if spec.get("title"):
        return spec["title"]
    words = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", name)
    return words.capitalize() if has_children else words


def build(schema: dict) -> list[dict[str, str]]:
    classes = schema["classes"]
    children: dict[str, list[str]] = {}
    for name, spec in classes.items():
        parent = (spec or {}).get("is_a")
        if parent:
            children.setdefault(parent, []).append(name)

    out: list[dict[str, str]] = []

    def walk(name: str, parent: str) -> None:
        out.append(
            {
                "type": name,
                "label": label_of(name, classes[name] or {}, name in children),
                "parent": parent,
            }
        )
        for child in children.get(name, []):
            walk(child, name)

    for name in children.get(TOP, []):
        walk(name, "")
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Exit 1 if stale")
    args = parser.parse_args()
    schema = yaml.safe_load(SCHEMA.read_text(encoding="utf-8"))
    text = json.dumps({"types": build(schema)}, indent=2) + "\n"
    if args.check:
        current = OUT.read_text(encoding="utf-8") if OUT.is_file() else ""
        if current != text:
            print(f"{OUT.relative_to(ROOT)} is out of date; run make generate")
            sys.exit(1)
        return
    OUT.write_text(text, encoding="utf-8", newline="\n")
    print(f"Wrote {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
