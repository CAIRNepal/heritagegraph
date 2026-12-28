"""Read and check the case files in ``content/`` (spec 012).

A case file is curated text about how well a historical event is known. It is
kept out of the knowledge graph on purpose: an accepted assertion is projected
into ``graph/public`` as a fact, and these claims contradict each other.

The checks are strict because the page's whole promise is that every claim can
be traced. A case that breaks a rule raises ``CaseError`` and is not served.
"""

from __future__ import annotations

import datetime
from functools import lru_cache
from pathlib import Path
from typing import Any

import yaml

CONTENT_DIR = Path(__file__).resolve().parent / "content"

IN_REVIEW = "in_review"
PUBLISHED = "published"
STATUSES = {IN_REVIEW, PUBLISHED}
SIDES = {"supports", "contradicts"}
#: ``open``: the source addresses the claim but does not settle it.
STANCES = SIDES | {"open"}
#: ``direct``: the editors read it. ``reported``: known only through another source.
ACCESS = {"direct", "reported"}
#: How well a claim stands once every account is laid side by side.
AGREED, CONTESTED, WEAK = "agreed", "contested", "weak"
ASSESSMENTS = {AGREED, CONTESTED, WEAK}


class CaseError(ValueError):
    """A case file breaks a rule."""


def _need(row: dict, keys: tuple[str, ...], where: str) -> None:
    for key in keys:
        if not row.get(key):
            raise CaseError(f"{where}: '{key}' is missing")


def _ids(rows: list[dict], where: str) -> set[str]:
    ids = [r.get("id") for r in rows]
    if not all(ids) or len(ids) != len(set(ids)):
        raise CaseError(f"{where}: every entry needs its own id")
    return set(ids)


def _check_citations(rows: list[dict], sources: set[str], where: str) -> None:
    if not rows:
        raise CaseError(f"{where}: at least one source is required")
    for row in rows:
        _need(row, ("source", "locator"), where)
        if row["source"] not in sources:
            raise CaseError(f"{where}: unknown source '{row['source']}'")


def validate(case: dict[str, Any]) -> dict[str, Any]:
    """Return ``case`` when it keeps every rule, else raise :class:`CaseError`."""
    slug = case.get("slug") or "?"
    _need(
        case,
        ("slug", "status", "title", "date_label", "place", "summary", "question"),
        slug,
    )
    _need(case, ("sources", "people", "sequence", "claims", "conclusion"), slug)
    if case["status"] not in STATUSES:
        raise CaseError(f"{slug}: unknown status '{case['status']}'")
    if case["status"] == PUBLISHED:
        # A published case names the person who checked it.
        _need(case.get("review") or {}, ("reviewed_by", "reviewed_on"), slug)

    sources = _ids(case["sources"], f"{slug} sources")
    for src in case["sources"]:
        where = f"{slug} source {src['id']}"
        _need(
            src, ("title", "author", "year", "standpoint", "caution", "access"), where
        )
        if src["access"] not in ACCESS:
            raise CaseError(f"{where}: unknown access '{src['access']}'")
        if src["access"] == "reported" and src.get("via") not in sources - {src["id"]}:
            raise CaseError(f"{where}: name the source it is reported in ('via')")

    _ids(case["people"], f"{slug} people")
    for person in case["people"]:
        where = f"{slug} person {person['id']}"
        _need(person, ("name", "role", "outcome"), where)
        _check_citations(person.get("citations") or [], sources, where)

    for i, step in enumerate(case["sequence"], 1):
        where = f"{slug} step {i}"
        _need(step, ("when", "text"), where)
        _check_citations(step.get("citations") or [], sources, where)

    _ids(case["claims"], f"{slug} claims")
    for claim in case["claims"]:
        where = f"{slug} claim {claim['id']}"
        _need(claim, ("text", "assessment", "reason"), where)
        if claim["assessment"] not in ASSESSMENTS:
            raise CaseError(f"{where}: unknown assessment '{claim['assessment']}'")
        accounts = claim.get("accounts") or []
        _check_citations(accounts, sources, where)
        for account in accounts:
            _need(account, ("says",), where)
            if account.get("stance") not in STANCES:
                raise CaseError(f"{where}: unknown stance '{account.get('stance')}'")
        stances = {a["stance"] for a in accounts}
        if claim["assessment"] == AGREED and (
            stances != {"supports"} or len({a["source"] for a in accounts}) < 2
        ):
            raise CaseError(f"{where}: 'agreed' needs two sources and none against")
        if claim["assessment"] == CONTESTED and not SIDES <= stances:
            raise CaseError(f"{where}: 'contested' needs an account on each side")

    for i, line in enumerate(case["conclusion"], 1):
        where = f"{slug} conclusion {i}"
        _need(line, ("text",), where)
        _check_citations(line.get("citations") or [], sources, where)
    return case


def _plain(value: Any) -> Any:
    """YAML turns bare dates into ``date`` objects; the API sends text."""
    if isinstance(value, dict):
        return {k: _plain(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_plain(v) for v in value]
    if isinstance(value, datetime.date):
        return value.isoformat()
    return value.strip() if isinstance(value, str) else value


@lru_cache(maxsize=1)
def all_cases() -> dict[str, dict[str, Any]]:
    """Every case by slug. Files ship with the code, so one read per process."""
    out: dict[str, dict[str, Any]] = {}
    for path in sorted(CONTENT_DIR.glob("*.yaml")):
        case = validate(_plain(yaml.safe_load(path.read_text(encoding="utf-8"))))
        if case["slug"] != path.stem:
            raise CaseError(f"{path.name}: the slug must match the file name")
        out[case["slug"]] = case
    return out
