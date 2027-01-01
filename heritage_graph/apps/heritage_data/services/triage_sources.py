"""Infer worst source_type for CulturalEntity queue triage (spec 006 / research R-002)."""

from __future__ import annotations

import json
from typing import Any

from apps.heritage_data.models import CulturalEntity


def _collect_source_types_from_json(obj: Any, out: set[str]) -> None:
    if isinstance(obj, dict):
        for k, v in obj.items():
            lk = str(k).lower()
            if lk in ("source_type", "sourcetype") and isinstance(v, str) and v.strip():
                out.add(v.strip().lower())
            elif lk == "assertions" and isinstance(v, list):
                for item in v:
                    _collect_source_types_from_json(item, out)
            else:
                _collect_source_types_from_json(v, out)
    elif isinstance(obj, list):
        for item in obj:
            _collect_source_types_from_json(item, out)


def _declared_source_type(data: dict[str, Any], tiers: list[str]) -> str | None:
    """The kind of source the contributor chose, when it has a trust tier.

    The form stores it as ``_source_kind``; a cited DataSource carries its own.
    Both use the same vocabulary as the tiers. "image" and "pdf" describe a file
    format, not how far to trust it, so they stay unranked.
    """
    kind = str(data.get("_source_kind") or "").strip().lower()
    if not kind and data.get("source"):
        from apps.cidoc_data.models import DataSource
        from django.core.exceptions import ValidationError

        raw = data["source"]
        pk = raw.get("id") if isinstance(raw, dict) else raw
        try:
            kind = (
                DataSource.objects.filter(pk=pk)
                .values_list("source_type", flat=True)
                .first()
                or ""
            )
        except (ValueError, TypeError, ValidationError):
            return None
    return kind if kind in tiers else None


def worst_source_type_for_entity(
    entity: CulturalEntity, *, policy: dict[str, Any] | None = None
) -> str | None:
    """
    Best-effort: read the contributor's source kind from latest/current revision JSON.
    HeritageAssertion GFK uses integer object_id and does not attach UUID CulturalEntity rows.
    """
    rev = entity.current_revision or entity.get_latest_revision()
    if not rev or not rev.data:
        return None
    data = rev.data
    if isinstance(data, str):
        try:
            data = json.loads(data)
        except json.JSONDecodeError:
            return None
    from apps.heritage_data.services.triage_scoring import (
        DEFAULT_TIER_ORDER_BEST_TO_WORST,
        get_active_triage_policy_dict,
    )

    policy = policy or get_active_triage_policy_dict()
    order = [
        str(x).strip().lower()
        for x in (policy.get("tier_rank_json") or [])
        if str(x).strip()
    ]
    if not order:
        order = list(DEFAULT_TIER_ORDER_BEST_TO_WORST)
    found: set[str] = set()
    _collect_source_types_from_json(data, found)
    declared = _declared_source_type(data, order) if isinstance(data, dict) else None
    if declared:
        found.add(declared)
    if not found:
        return None
    worst = None
    worst_idx = -1
    for st in found:
        try:
            idx = order.index(st)
        except ValueError:
            idx = len(order)  # unknown types treated as worst
        if idx > worst_idx:
            worst_idx = idx
            worst = st
    return worst
