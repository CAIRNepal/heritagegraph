"""Public entity page assembler (spec: GitHub issue #121).

``build_entity_page`` turns one already-authorised entity into an ordered list of
sections. A section is a :class:`SectionSpec` in the registry below: a key, the
domains it applies to, a ``build(entity, ctx)`` function and the minimum viewer
tier. Adding a section is registering a spec; the ``page`` action, the response
shape and the frontend section map need no new code path.

Visibility is not decided here. The viewset resolves the entity through the one
access-tier resolver (``list_visibility``) before the assembler runs, so a viewer
who cannot see an entity never reaches ``build_entity_page``. Section builders that
add related records must call the resolver as well, never filter inline.
"""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path
from typing import Any, Callable, Iterable

import languages
from apps.cidoc_data.cidoc_registry_keys import registry_class_key_for_model
from apps.cidoc_data.entity_page_config import (
    SECTION_TIERS,
    SIGNAL_FIELDS,
)
from django.conf import settings
from django.http import Http404

logger = logging.getLogger(__name__)


@dataclass
class PageContext:
    """What a section builder may know about the request."""

    request: Any
    registry_key: str | None
    pagemap: dict = field(default_factory=dict)  # compiled pagemap domain, or {}

    @property
    def viewer_tier(self) -> str:
        user = getattr(self.request, "user", None)
        if user is not None and getattr(user, "is_authenticated", False):
            if user.is_staff or user.is_superuser:
                return "staff"
            return "authenticated"
        return "public"


@dataclass(frozen=True)
class SectionSpec:
    """One page section: ``build`` returns a JSON-safe payload, or ``None`` to omit."""

    key: str
    build: Callable[[Any, PageContext], Any]
    domains: Iterable[str] | None = None  # registry keys; None = every domain
    min_tier: str = "public"  # lowest viewer clearance that may see the section

    def __post_init__(self):
        if self.min_tier not in SECTION_TIERS:
            raise ValueError(f"unknown section tier {self.min_tier!r}")

    def applies_to(self, registry_key: str | None) -> bool:
        return self.domains is None or registry_key in set(self.domains)


_REGISTRY: dict[str, SectionSpec] = {}


def register_section(spec: SectionSpec) -> SectionSpec:
    """Add (or replace) a section. Order of registration is the page order."""
    _REGISTRY[spec.key] = spec
    return spec


def unregister_section(key: str) -> None:
    _REGISTRY.pop(key, None)


def registered_sections() -> list[SectionSpec]:
    return list(_REGISTRY.values())


# ---------------------------------------------------------------------------
# Pagemap access (compiled by tools/linkml_generate_registry.py)
# ---------------------------------------------------------------------------


@lru_cache(maxsize=1)
def _compiled_pagemap() -> dict:
    configured = getattr(settings, "HERITAGEGRAPH_REGISTRY_JSON", "") or ""
    path = (
        Path(configured)
        if configured
        else Path(settings.BASE_DIR).parent
        / "heritage_graph_ui"
        / "src"
        / "lib"
        / "ontology"
        / "registry.generated.json"
    )
    try:
        return json.loads(path.read_text(encoding="utf-8")).get("pagemap") or {}
    except (OSError, ValueError):
        logger.warning("Compiled pagemap not readable at %s; pages use defaults", path)
        return {}


def pagemap_for(registry_key: str | None) -> dict:
    return (_compiled_pagemap().get("domains") or {}).get(registry_key or "") or {}


# ---------------------------------------------------------------------------
# Slot -> value helpers
# ---------------------------------------------------------------------------


def _slot_candidates(slot: str) -> list[str]:
    out = [slot]
    if slot.startswith("has_"):
        out.append(slot[4:])
    return out


def _display(entity, attr: str, value):
    getter = getattr(entity, f"get_{attr}_display", None)
    if callable(getter):
        try:
            return getter()
        except Exception:  # noqa: BLE001 - display is cosmetic
            return value
    return value


def slot_value(entity, slot: str):
    """``(value, display)`` of a registry slot on the record, or ``None``.

    ``None`` when the record has no column for the slot, the value is empty, or
    the slot is a link to another record (not a scalar fact). The raw choice value
    is ``value``; ``display`` is the human label.
    """
    for attr in _slot_candidates(slot):
        if not hasattr(entity, attr):
            continue
        value = getattr(entity, attr)
        if value in (None, "", [], {}):
            return None
        if hasattr(value, "pk"):
            return None
        return value, _display(entity, attr, value)
    return None


def _json_safe(value):
    if isinstance(value, (str, int, float, bool)) or value is None:
        return value
    if isinstance(value, (list, tuple)):
        return [_json_safe(v) for v in value]
    return str(value)


# ---------------------------------------------------------------------------
# Built-in sections
# ---------------------------------------------------------------------------


def _preferred_name(entity, ctx: PageContext) -> str:
    slot = (ctx.pagemap.get("header") or {}).get("title") or "name"
    found = slot_value(entity, slot)
    if found:
        return str(found[1])
    return str(
        getattr(entity, "name", None) or getattr(entity, "title", None) or entity
    )


def build_header(entity, ctx: PageContext):
    """Name, alternate names and chips. Alternate names are every registered
    content language the record has a label in, in registry order, each with its
    text direction so right-to-left names render correctly (ADR 0003)."""
    name = _preferred_name(entity, ctx)
    labels = languages.clean_map(getattr(entity, "labels", None))
    alternates = [
        {"lang": lang.code, "dir": lang.dir, "value": labels[lang.code]}
        for lang in languages.all_languages()
        if lang.content and labels.get(lang.code) and labels[lang.code] != name
    ]
    chips = []
    for slot in (ctx.pagemap.get("header") or {}).get("chips") or []:
        found = slot_value(entity, slot)
        if found:
            chips.append(
                {"field": slot, "value": _json_safe(found[0]), "label": str(found[1])}
            )
    return {
        "name": name,
        "alternate_names": alternates,
        "domain": ctx.registry_key,
        "chips": chips,
    }


def build_signals(entity, ctx: PageContext):
    items = []
    for key, slot in SIGNAL_FIELDS:
        found = slot_value(entity, slot)
        if found:
            items.append(
                {"key": key, "value": _json_safe(found[0]), "label": str(found[1])}
            )
    return {"items": items} if items else None


#: Kinds whose columns are not ontology slots, so no pagemap can list them: their
#: facts are the ones the public catalog shows.
CATALOG_FACT_DOMAINS = ("object", "manuscript", "document")


def _catalog_facts(entity, domain: str):
    from apps.cidoc_data import public_catalog as cat

    kind = cat.KIND_BY_KEY[domain]
    field_of = {label: field for field, label in kind.facts}
    items = [
        {
            "field": field_of[fact["label"]],
            "label": fact["label"],
            "value": fact["value"],
            "display": fact["value"],
        }
        for fact in cat.facts(kind, entity)
    ]
    return {"items": items} if items else None


def build_facts(entity, ctx: PageContext):
    if ctx.registry_key in CATALOG_FACT_DOMAINS and not ctx.pagemap.get("facts"):
        return _catalog_facts(entity, ctx.registry_key)
    items = []
    for fact in ctx.pagemap.get("facts") or []:
        found = slot_value(entity, fact["field"])
        if found:
            items.append(
                {
                    "field": fact["field"],
                    "label": fact["label"],
                    "value": _json_safe(found[0]),
                    "display": str(found[1]),
                }
            )
    return {"items": items} if items else None


register_section(SectionSpec(key="header", build=build_header))
register_section(SectionSpec(key="signals", build=build_signals))
register_section(SectionSpec(key="facts", build=build_facts))


# ---------------------------------------------------------------------------
# Assembler
# ---------------------------------------------------------------------------


def build_entity_page(entity, request) -> dict:
    """Assemble the page for an entity the viewer is already allowed to see."""
    registry_key = registry_class_key_for_model(type(entity))
    ctx = PageContext(
        request=request, registry_key=registry_key, pagemap=pagemap_for(registry_key)
    )
    clearance = SECTION_TIERS.index(ctx.viewer_tier)
    sections = []
    for spec in registered_sections():
        if not spec.applies_to(registry_key):
            continue
        if SECTION_TIERS.index(spec.min_tier) > clearance:
            continue
        data = spec.build(entity, ctx)
        if data is None:
            continue
        sections.append({"key": spec.key, "type": spec.key, "data": data})
    if not sections:
        raise Http404()
    return {"id": entity.pk, "domain": registry_key, "sections": sections}
