#!/usr/bin/env python3
"""Assemble the MkDocs source tree in .docs-src/ from documentation/ and docs/.

documentation/ holds the topic guides; docs/ holds design notes, specs and ADRs.
MkDocs wants a single docs_dir, so this merges them. Run it before `mkdocs build`
(`make docs-build` and the CI workflow both do). Nothing in .docs-src/ is committed.
"""
from __future__ import annotations

import os
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / ".docs-src"
GITHUB = "https://github.com/CAIRNepal/heritagegraph"
BRANCH = "main"

# documentation/ is copied whole, minus legacy Sphinx files and internal notes.
SKIP_DIRS = {"internal"}
SKIP_FILES = {
    "README.md",  # superseded by index.md
    "ARCHIVED.md",
    "conf.py", "Makefile", "make.bat", "requirements.txt",
    "index.rst", "introduction.rst", "contributing.rst", "my_module.rst",
}

# (source under docs/, destination under the site). Files or directories.
DOCS_MAP = [
    ("en/guides", "guides"),
    ("en/wireframes", "design/wireframes"),
    ("en/plan.md", "design/contribution-workflow.md"),
    ("en/IMPLEMENTATION_PLAN.md", "design/implementation-plan.md"),
    ("en/yaml-driven-schema.md", "design/yaml-driven-schema.md"),
    ("en/backend-schema-registry.md", "design/backend-schema-registry.md"),
    ("ui-audit.md", "design/landing-ui-audit.md"),
    ("specs", "specs"),
    ("adr", "decisions"),
]
# docs/agents/ is tooling config for coding agents, not reader documentation.

# Pages kept in the top-level guides/ directory, published beside docs/en/guides.
ROOT_GUIDES = ["command-line.md"]


# original repo file -> assembled file, used to rewrite links afterwards
MAPPING: dict[Path, Path] = {}


def copy_tree(src: Path, dst: Path, skip_dirs=(), skip_files=()) -> None:
    for path in sorted(src.rglob("*")):
        rel = path.relative_to(src)
        if path.is_dir() or any(p in skip_dirs for p in rel.parts):
            continue
        if path.name in skip_files:
            continue
        target = dst / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(path, target)
        MAPPING[path.resolve()] = target.resolve()


def rewrite_links() -> None:
    """Point links at the assembled location, or at GitHub if the target is not a page."""
    # plain targets, or <angle-bracketed> targets (used when the path contains parentheses)
    link = re.compile(r"(\]\()(?:<([^>]+?)>|((?:[^()\s#]|\([^()\s]*\))+))((?:#[^)\s]*)?)(\))")
    for orig, new in MAPPING.items():
        if new.suffix != ".md":
            continue
        text = new.read_text(encoding="utf-8")

        def fix(m: re.Match) -> str:
            target, anchor = m.group(2) or m.group(3), m.group(4)
            if re.match(r"^([a-z]+:|#|/)", target) or not target:
                return m.group(0)
            resolved = (orig.parent / target).resolve()
            if resolved in MAPPING:
                rel = os.path.relpath(MAPPING[resolved], new.parent).replace(os.sep, "/")
                return f"{m.group(1)}{rel}{anchor}{m.group(5)}"
            if resolved.exists() and ROOT in resolved.parents:
                kind = "tree" if resolved.is_dir() else "blob"
                repo_path = resolved.relative_to(ROOT).as_posix().replace(" ", "%20")
                return f"{m.group(1)}{GITHUB}/{kind}/{BRANCH}/{repo_path}{anchor}{m.group(5)}"
            return m.group(0)

        new_text = link.sub(fix, text)
        if new_text != text:
            new.write_text(new_text, encoding="utf-8")


def main() -> int:
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir()

    copy_tree(ROOT / "documentation", OUT, SKIP_DIRS, SKIP_FILES)

    for src_rel, dst_rel in DOCS_MAP:
        src = ROOT / "docs" / src_rel
        if not src.exists():
            print(f"missing: docs/{src_rel}", file=sys.stderr)
            return 1
        dst = OUT / dst_rel
        if src.is_dir():
            copy_tree(src, dst)
        else:
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)
            MAPPING[src.resolve()] = dst.resolve()

    for name in ROOT_GUIDES:
        src = ROOT / "guides" / name
        dst = OUT / "guides" / name
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
        MAPPING[src.resolve()] = dst.resolve()

    rewrite_links()

    # wireframes/README.md becomes the section landing page
    readme = OUT / "design/wireframes/README.md"
    if readme.exists():
        readme.rename(readme.with_name("index.md"))

    print(f"assembled {sum(1 for _ in OUT.rglob('*.md'))} pages in {OUT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
