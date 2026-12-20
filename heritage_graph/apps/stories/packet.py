"""The fact packet (spec 010 D4): what a story may say, and nothing else.

Built only from the anonymous, published-only catalog view
(``apps.cidoc_data.public_catalog``): rows that are not published, relations to
unpublished records and assertions that are not accepted never reach it. The
packet is compact (short ids, labels, no paragraph over 400 characters) and its
hash is the basis of the cache key.
"""

from __future__ import annotations

import hashlib
import json
from typing import Any

from apps.cidoc_data import public_catalog as pc
from apps.stories import grammar

MAX_PARAGRAPH = 400
MAX_FACTS = 60

DATE_LABELS = frozenset(pc._DATE_FACT_LABELS)  # noqa: SLF001

# Predicates that name one thing: two accepted claims with different targets are
# a disagreement between sources, and the packet says so (spec 010 D5).
SINGLE_VALUED = frozenset({"commissioned_by", "P55_has_current_location"})


def _clip(text: str, limit: int = MAX_PARAGRAPH) -> str:
    text = " ".join(text.split())
    if len(text) <= limit:
        return text
    cut = text[:limit].rsplit(" ", 1)[0].rstrip(",;:")
    return cut + "..."


def build_packet(kind: pc.Kind, obj: Any, ref: str) -> dict[str, Any]:
    card = pc.card(kind, obj, pc.qids_for(kind.model, [obj.pk]).get(str(obj.pk)))
    subject = {
        "ref": ref,
        "label": card["name"],
        "class": kind.class_label,
        "category": kind.category,
        "image": card.get("image") or "",
    }

    sources: list[dict[str, Any]] = []

    def source_id(entry: dict[str, Any]) -> str:
        key = (entry.get("title") or entry.get("citation") or "").strip()
        for s in sources:
            if s["title"] == key:
                return s["id"]
        sid = f"s{len(sources) + 1}"
        sources.append({"id": sid, "title": key, "removed": False})
        return sid

    record_sources = [source_id(e) for e in pc.sources_for(obj)]

    facts: list[dict[str, Any]] = []

    def add(**fact: Any) -> None:
        if len(facts) < MAX_FACTS:
            facts.append({"id": f"f{len(facts) + 1}", "s": ref, **fact})

    for paragraph in pc.long_text(kind, obj)[:1]:
        add(
            p="description",
            value=_clip(paragraph),
            confidence="certain",
            sources=record_sources,
        )
    for f in pc.facts(kind, obj):
        add(
            p="attribute",
            label=f["label"],
            value=f["value"],
            when=f["value"] if f["label"] in DATE_LABELS else "",
            confidence="certain",
            sources=record_sources,
        )

    relations = [
        r
        for r in pc.relations_for(kind, obj, detail=True)
        if grammar.is_narrative(r["predicate"]) and r["target"]["name"]
    ]
    relations.sort(
        key=lambda r: (
            grammar.relation(r["predicate"])["order"],
            r["direction"],
            r["target"]["name"],
        )
    )
    for r in relations:
        t = r["target"]
        cite = r.get("source_citation") or ""
        add(
            p=grammar.canonical(r["predicate"]),
            dir=r["direction"],
            o=t["id"] if t["linkable"] and t["id"] else "",
            o_label=t["name"],
            o_class=t.get("class_label") or "",
            when=t.get("date") or "",
            confidence=r.get("confidence", "certain"),
            tradition=bool(r.get("tradition")),
            attributed=bool(r.get("attributed")),
            sources=[source_id({"citation": cite})] if cite else record_sources,
        )

    _mark_disagreements(facts)
    return {"subject": subject, "facts": facts, "sources": sources}


def _mark_disagreements(facts: list[dict[str, Any]]) -> None:
    """Give each of two or more conflicting claims the ids of the others.

    Both stay in the packet; narration must say that the sources differ.
    """
    groups: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for f in facts:
        if f["p"] in SINGLE_VALUED:
            groups.setdefault((f["p"], f["dir"]), []).append(f)
    for group in groups.values():
        targets = {f["o"] or f["o_label"] for f in group}
        if len(targets) < 2:
            continue
        for f in group:
            f["differs_from"] = [
                g["id"]
                for g in group
                if (g["o"] or g["o_label"]) != (f["o"] or f["o_label"])
            ]


def facts_hash(packet: dict[str, Any]) -> str:
    """SHA-256 of the packet's content, independent of key order."""
    canonical = {
        "subject": {k: packet["subject"][k] for k in ("ref", "label", "class")},
        "facts": packet["facts"],
        "sources": packet["sources"],
    }
    blob = json.dumps(
        canonical, sort_keys=True, ensure_ascii=False, separators=(",", ":")
    )
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()
