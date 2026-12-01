"""Compile tools/ui-pagemap.yaml (CRM-code path rules) through the step map.

Pure functions, no Django setup needed: the generator calls this at build time.

Vocabulary
- *pagemap*: per-domain sections; carousel paths are written in CRM codes
  (``P108i/E12/P7/E53``), alternating property code and class code.
- *step map* (``steps:`` in tools/ui-classmap.yaml): one row per hop, CRM property ->
  CRM class bound to a per-class table and ORM relation.
- Compilation turns each path into ``select_related`` / ``prefetch_related`` chains
  with a fixed upper bound on queries, so request-time code never walks per row.

Every problem is collected and raised together as :class:`PagemapError`.
"""

from __future__ import annotations

from typing import Any

PAGEMAP_VERSION = 1
MEDIA_KINDS = {"image", "audio", "video", "model3d", "document"}
SECTIONS = {"header", "facts", "carousels", "media", "story", "sources"}


class PagemapError(ValueError):
    """The pagemap or step map is inconsistent with the class map or ontology."""

    def __init__(self, errors: list[str]):
        self.errors = errors
        super().__init__("\n".join(errors))


def _model_name_for_key(key: str) -> str | None:
    from apps.cidoc_data.cidoc_registry_keys import DJANGO_MODEL_TO_REGISTRY_CLASS_KEY

    for model_name, reg_key in DJANGO_MODEL_TO_REGISTRY_CLASS_KEY.items():
        if reg_key == key:
            return model_name
    return None


def _induced_slots(schema: dict[str, Any], class_name: str) -> set[str]:
    from apps.cidoc_data.ontology_builder import _induced_slot_names

    return set(_induced_slot_names(schema, class_name))


def validate_step_map(
    steps: list[dict[str, Any]],
    classes: dict[str, str],
    schema: dict[str, Any],
) -> list[str]:
    """Check each step-map row against the class map and the ontology.

    ``classes`` maps class-map key -> LinkML class name.
    """
    errors: list[str] = []
    seen: set[tuple[str, str, str]] = set()
    for i, row in enumerate(steps):
        where = f"step map row {i}"
        for field in ("from", "crm", "toCrm", "to", "property", "relation", "direction", "table"):
            if not row.get(field):
                errors.append(f"{where}: missing '{field}'")
        if errors and any(e.startswith(where) for e in errors):
            continue
        for end in ("from", "to"):
            if row[end] not in classes:
                errors.append(f"{where}: unknown class '{row[end]}' (not in class map)")
        if row["direction"] not in ("forward", "reverse"):
            errors.append(f"{where}: direction must be forward or reverse, got '{row['direction']}'")
        ident = (row["from"], row["crm"], row["toCrm"])
        if ident in seen:
            errors.append(f"{where}: duplicate step {row['from']} -{row['crm']}-> {row['toCrm']}")
        seen.add(ident)
        if row["from"] in classes and row["to"] in classes:
            slots = _induced_slots(schema, classes[row["from"]]) | _induced_slots(
                schema, classes[row["to"]]
            )
            if row["property"] not in slots:
                errors.append(
                    f"{where}: unknown property '{row['property']}' "
                    f"(not a slot of {classes[row['from']]} or {classes[row['to']]})"
                )
            for end in ("from", "to"):
                if _model_name_for_key(row[end]) is None:
                    errors.append(f"{where}: class '{row[end]}' has no Django model mapping")
    return errors


def _compile_path(
    domain: str,
    path: str,
    steps: list[dict[str, Any]],
    known_props: set[str],
    known_classes: set[str],
    errors: list[str],
    where: str,
) -> dict[str, Any] | None:
    parts = [p.strip() for p in str(path).split("/") if p.strip()]
    if not parts or len(parts) % 2:
        errors.append(f"{where}: malformed path '{path}' (expected PROPERTY/CLASS pairs)")
        return None
    current = domain
    hops: list[dict[str, Any]] = []
    ok = True
    for prop, cls in zip(parts[::2], parts[1::2]):
        if prop not in known_props:
            errors.append(f"{where}: unknown property '{prop}' in path '{path}'")
            ok = False
            continue
        if cls not in known_classes:
            errors.append(f"{where}: unknown class '{cls}' in path '{path}'")
            ok = False
            continue
        row = next(
            (s for s in steps if s["from"] == current and s["crm"] == prop and s["toCrm"] == cls),
            None,
        )
        if row is None:
            errors.append(
                f"{where}: unmapped CRM step {current} -{prop}-> {cls} in path '{path}' "
                "(add it to `steps:` in tools/ui-classmap.yaml)"
            )
            ok = False
            continue
        hops.append(row)
        current = row["to"]
    if not ok:
        return None

    # Leading single-valued hops become joins; from the first multi-valued hop on, the
    # remaining chain is one prefetch lookup (one query per level, never per row).
    relations = [h["relation"] for h in hops]
    lead = 0
    while lead < len(hops) and hops[lead]["direction"] == "forward":
        lead += 1
    if lead == len(hops):
        select_related, prefetch_related, max_queries = ["__".join(relations)], [], 1
    else:
        select_related = ["__".join(relations[:lead])] if lead else []
        prefetch_related = ["__".join(relations)]
        max_queries = 1 + (len(hops) - lead)
    return {
        "path": path,
        "target": current,
        "steps": [
            {
                "from": h["from"],
                "crm": h["crm"],
                "to": h["to"],
                "toCrm": h["toCrm"],
                "relation": h["relation"],
                "direction": h["direction"],
                "table": h["table"],
                "model": _model_name_for_key(h["to"]),
            }
            for h in hops
        ],
        "select_related": select_related,
        "prefetch_related": prefetch_related,
        "max_queries": max_queries,
    }


def compile_pagemap(
    pagemap: dict[str, Any],
    steps: list[dict[str, Any]],
    classes: dict[str, str],
    schema: dict[str, Any],
) -> dict[str, Any]:
    """Return the compiled pagemap payload, or raise :class:`PagemapError`.

    ``classes``: class-map key -> LinkML class name.
    """
    errors = validate_step_map(steps, classes, schema)
    if errors:
        raise PagemapError(errors)

    if pagemap.get("version") != PAGEMAP_VERSION:
        raise PagemapError([f"pagemap: version must be {PAGEMAP_VERSION}"])
    known_props = {s["crm"] for s in steps}
    known_classes = {s["toCrm"] for s in steps}
    out_domains: dict[str, Any] = {}

    for domain, spec in (pagemap.get("domains") or {}).items():
        if domain not in classes:
            errors.append(f"pagemap: unknown domain '{domain}' (not a key in the class map)")
            continue
        spec = spec or {}
        domain_slots = _induced_slots(schema, classes[domain])

        def check_field(field: str, where: str) -> str:
            if field not in domain_slots:
                errors.append(
                    f"{where}: unknown property '{field}' (not a slot of {classes[domain]})"
                )
            return field

        for extra in set(spec) - SECTIONS:
            errors.append(f"pagemap {domain}: unknown section '{extra}'")

        header = spec.get("header") or {}
        compiled: dict[str, Any] = {
            "header": {
                "title": check_field(header.get("title", "name"), f"pagemap {domain}.header.title"),
                "chips": [
                    check_field(c, f"pagemap {domain}.header.chips") for c in header.get("chips") or []
                ],
            },
            "facts": [
                {
                    "label": f["label"],
                    "field": check_field(f["field"], f"pagemap {domain}.facts"),
                }
                for f in spec.get("facts") or []
            ],
            "carousels": [],
            "media": {"kinds": []},
            "story": None,
            "sources": None,
        }
        for kind in (spec.get("media") or {}).get("kinds") or []:
            if kind not in MEDIA_KINDS:
                errors.append(f"pagemap {domain}.media: unknown media kind '{kind}'")
            compiled["media"]["kinds"].append(kind)
        if spec.get("story"):
            compiled["story"] = {
                "field": check_field(spec["story"]["field"], f"pagemap {domain}.story")
            }
        if spec.get("sources"):
            compiled["sources"] = {
                "field": check_field(spec["sources"]["field"], f"pagemap {domain}.sources")
            }
        keys: set[str] = set()
        for c in spec.get("carousels") or []:
            where = f"pagemap {domain}.carousels[{c.get('key')}]"
            if c.get("key") in keys:
                errors.append(f"{where}: duplicate carousel key")
            keys.add(c.get("key"))
            path = _compile_path(
                domain, c.get("path", ""), steps, known_props, known_classes, errors, where
            )
            if path:
                entry = {"key": c["key"], "title": c["title"], "role": c["role"]}
                if c.get("limit"):
                    entry["limit"] = int(c["limit"])
                entry.update(path)
                compiled["carousels"].append(entry)
        out_domains[domain] = compiled

    if errors:
        raise PagemapError(errors)
    return {"version": PAGEMAP_VERSION, "domains": out_domains}
