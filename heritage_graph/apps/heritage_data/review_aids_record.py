"""Aids about the record under review: changes, sources, claims, duplicates,
dates and sensitivity. Read-only.
"""

from __future__ import annotations

import os
import re
from datetime import date
from urllib.parse import urlparse

from apps.cidoc_data.list_visibility import (
    apply_assertion_read_visibility,
    apply_datasource_visibility,
)
from apps.cidoc_data.models import (
    SOURCE_CATEGORY_CHOICES,
    DataSource,
    HeritageAssertion,
)
from django.contrib.contenttypes.models import ContentType
from django.utils import timezone

from .review_aids_common import (
    INTERNAL_KEYS,
    AidContext,
    claim_value,
    data_of,
    is_empty,
    label_of,
    visible_objects,
)

SOURCE_KIND_LABELS = dict(SOURCE_CATEGORY_CHOICES)
_KEPT_PRIVATE_KEYS = ("_links", "_values", "_source_kind", "_confidence")
IDENTITY_PREFIX = "identity."
MAX_CLAIMS = 200


# ── 3. What changed ──────────────────────────────────────────────────────


def _baseline(ctx: AidContext):
    """The newest decision made on an earlier text, and that text."""
    current = ctx.revision
    if current is None:
        return None, None
    from apps.review_support.services.blind import hide_blind_decisions

    decisions = (
        hide_blind_decisions(ctx.entity.review_decisions.all(), ctx.user)
        .select_related("reviewer", "revision_reviewed")
        .order_by("-created_at")[:20]
    )
    for decision in decisions:
        revision = decision.revision_reviewed
        if revision is None:
            # Older rows name no revision: the newest one that existed then.
            revision = (
                ctx.entity.revisions.filter(created_at__lte=decision.created_at)
                .order_by("-revision_number")
                .first()
            )
        if revision is not None and revision.revision_number < current.revision_number:
            return decision, revision
    return None, None


def _link_keys(data: dict) -> dict[tuple, dict]:
    out = {}
    for link in data.get("_links") or []:
        if isinstance(link, dict) and link.get("slot") and link.get("target"):
            out[(link["slot"], link["target"], str(link.get("id")))] = link
    return out


def _link_names(links: list[dict], user) -> list[str]:
    from django.apps import apps

    wanted: dict[str, set] = {}
    for link in links:
        wanted.setdefault(link["target"], set()).add(link.get("id"))
    names: dict[tuple[str, str], str] = {}
    for target, ids in wanted.items():
        try:
            model = apps.get_model(target)
            rows = visible_objects(model, ids, user)
        except (LookupError, ValueError, TypeError):
            continue
        for pk, row in rows.items():
            names[(target, str(pk))] = label_of(row)
    return [
        names.get((ln["target"], str(ln.get("id")))) or f"#{ln.get('id')}"
        for ln in links
    ]


def _field_changes(ctx: AidContext, before: dict, after: dict):
    def flat(data):
        out = {
            k: v
            for k, v in data.items()
            if not k.startswith("_") and k not in INTERNAL_KEYS
        }
        out.update(data.get("_values") or {})
        for key in ("_source_kind", "_confidence"):
            if key in data:
                out[key] = data[key]
        return out

    old, new = flat(before), flat(after)
    changes, unchanged = [], 0
    for key in sorted(set(old) | set(new)):
        a, b = old.get(key), new.get(key)
        if is_empty(a) and is_empty(b):
            continue
        if a == b:
            unchanged += 1
            continue
        changes.append(
            {
                "key": key,
                "label": ctx.field_label(key),
                "kind": "added"
                if is_empty(a)
                else "removed"
                if is_empty(b)
                else "changed",
                "before": None if is_empty(a) else claim_value(a),
                "after": None if is_empty(b) else claim_value(b),
            }
        )

    old_links, new_links = _link_keys(before), _link_keys(after)
    added = [new_links[k] for k in new_links if k not in old_links]
    removed = [old_links[k] for k in old_links if k not in new_links]
    unchanged += len(set(old_links) & set(new_links))
    for kind, links in (("added", added), ("removed", removed)):
        for link, name in zip(links, _link_names(links, ctx.user)):
            changes.append(
                {
                    "key": f"link:{link['slot']}:{link.get('id')}",
                    "label": ctx.field_label(link["slot"]),
                    "kind": kind,
                    "before": name if kind == "removed" else None,
                    "after": name if kind == "added" else None,
                }
            )
    return changes, unchanged


def changes(ctx: AidContext) -> dict:
    decision, baseline = _baseline(ctx)
    if baseline is None:
        return {"show": False}
    diff, unchanged = _field_changes(ctx, data_of(baseline), ctx.data)
    return {
        "show": True,
        "from_revision": baseline.revision_number,
        "to_revision": ctx.revision.revision_number,
        "verdict": decision.verdict,
        "reviewer": decision.reviewer.username,
        "decided_at": decision.created_at,
        "feedback": decision.feedback,
        "changes": diff,
        "unchanged": unchanged,
    }


# ── 1. Sources ───────────────────────────────────────────────────────────


def web_url(value: str) -> str:
    """The URL only when it is a plain web address (never ``javascript:``)."""
    value = (value or "").strip()
    return value if urlparse(value).scheme in ("http", "https") else ""


def _as_uuid(value):
    import uuid

    if isinstance(value, dict):
        value = value.get("id")
    try:
        return uuid.UUID(str(value))
    except (ValueError, TypeError):
        return None


def record_assertions(ctx: AidContext):
    """Assertions about the record under review that this viewer may read."""
    if ctx.record is None:
        return HeritageAssertion.objects.none()
    ct = ContentType.objects.get_for_model(ctx.record, for_concrete_model=True)
    qs = HeritageAssertion.objects.filter(
        content_type=ct, object_id=ctx.record.pk
    ).exclude(asserted_property__startswith=IDENTITY_PREFIX)
    return apply_assertion_read_visibility(qs, ctx.user)


def cited_source_ids(ctx: AidContext) -> list:
    """Ids of every registered source this record cites, readable or not."""
    ids = []
    for raw in (ctx.data.get("source"), getattr(ctx.record, "source_id", None)):
        pk = _as_uuid(raw)
        if pk is not None:
            ids.append(pk)
    rows = list(record_assertions(ctx).values_list("pk", "source_id")[:MAX_CLAIMS])
    ids += [source_id for _, source_id in rows if source_id]
    through = HeritageAssertion.supporting_sources.through
    ids += list(
        through.objects.filter(
            heritageassertion_id__in=[pk for pk, _ in rows]
        ).values_list("datasource_id", flat=True)
    )
    for link in ctx.data.get("_links") or []:
        if str(link.get("target", "")).endswith(".datasource"):
            pk = _as_uuid(link.get("id"))
            if pk is not None:
                ids.append(pk)
    return list(dict.fromkeys(ids))[:10]


def typed_citation(ctx: AidContext) -> str:
    return str(
        ctx.data.get("source_citation")
        or getattr(ctx.record, "source_citation", "")
        or ""
    ).strip()


def sources(ctx: AidContext) -> dict:
    ids = cited_source_ids(ctx)
    visible = {
        s.pk: s
        for s in apply_datasource_visibility(
            DataSource.objects.filter(pk__in=ids), ctx.user
        )
    }
    rows = []
    for pk in ids:
        source = visible.get(pk)
        if source is None:
            continue
        rows.append(
            {
                "id": str(source.pk),
                "name": source.name,
                "kind": source.source_type,
                "kind_label": SOURCE_KIND_LABELS.get(source.source_type, ""),
                "citation": source.citation,
                "author": source.author,
                "year": source.publication_year,
                "language": source.language,
                "access_tier": source.access_tier,
                "url": web_url(source.url),
                "iiif_manifest_url": web_url(source.iiif_manifest_url),
                # No route serves source uploads, so only the name can be shown.
                "file_name": os.path.basename(source.uploaded_file.name)
                if source.uploaded_file
                else "",
            }
        )
    kind = str(ctx.data.get("_source_kind") or "")
    citation = typed_citation(ctx)
    claim_values = []
    for key, value in (ctx.data.get("_values") or {}).items():
        claim_values.append(
            {"label": ctx.field_label(key), "value": claim_value(value)}
        )
    return {
        "show": True,
        "claim": {
            "name": ctx.entity.name,
            "record_type": ctx.record_type,
            "confidence": str(ctx.data.get("_confidence") or ""),
            "values": claim_values[:8],
            "description": ctx.entity.description[:400],
        },
        "citation": citation,
        "citation_kind": kind if kind in SOURCE_KIND_LABELS else "",
        "citation_url": web_url(citation),
        "sources": rows,
        "restricted": len([pk for pk in ids if pk not in visible]),
    }


# ── 4. Conflicting claims ────────────────────────────────────────────────


def _normalised(value: str) -> str:
    return " ".join(value.split()).casefold()


def _object_labels(assertions, user) -> dict:
    wanted: dict[int, set] = {}
    for a in assertions:
        if a.object_content_type_id and a.object_object_id:
            wanted.setdefault(a.object_content_type_id, set()).add(a.object_object_id)
    labels = {}
    for ct_id, ids in wanted.items():
        model = ContentType.objects.get_for_id(ct_id).model_class()
        if model is None:
            continue
        for pk, row in visible_objects(model, ids, user).items():
            labels[(ct_id, pk)] = label_of(row)
    return labels


def assertion_value(a, labels: dict) -> str:
    if a.object_object_id:
        return labels.get((a.object_content_type_id, a.object_object_id), "")
    return a.asserted_value or a.assertion_content


def assertion_rows(assertions, user) -> list[tuple]:
    """``(assertion, shown value)``; an unreadable linked record shows as ""."""
    assertions = list(assertions)
    labels = _object_labels(assertions, user)
    return [(a, assertion_value(a, labels)) for a in assertions]


def _tier_order() -> list[str]:
    from .services.triage_scoring import get_active_triage_policy_dict

    return list(get_active_triage_policy_dict().get("tier_rank_json") or [])


def _bare_property(prop: str) -> str:
    return prop.removeprefix("relationship.")


def conflicts(ctx: AidContext) -> dict:
    qs = (
        record_assertions(ctx)
        .exclude(asserted_property="")
        .exclude(reconciliation_status="superseded")
        .select_related("source")
        .order_by("asserted_property", "created_at")[:MAX_CLAIMS]
    )
    rows = assertion_rows(qs, ctx.user)
    if not rows:
        return {"show": False}
    readable = set(
        apply_datasource_visibility(
            DataSource.objects.filter(
                pk__in=[a.source_id for a, _ in rows if a.source_id]
            ),
            ctx.user,
        ).values_list("pk", flat=True)
    )
    order = _tier_order()
    groups: dict[str, list[dict]] = {}
    for a, value in rows:
        source = a.source if a.source_id in readable else None
        kind = source.source_type if source else ""
        groups.setdefault(_bare_property(a.asserted_property), []).append(
            {
                "id": str(a.pk),
                "value": value,
                "source": source.name if source else a.source_citation,
                "source_kind": SOURCE_KIND_LABELS.get(kind, ""),
                "tier": order.index(kind) + 1 if kind in order else None,
                "confidence": a.confidence,
                "status": a.reconciliation_status,
                "proposed": False,
            }
        )

    proposed = {k: claim_value(v) for k, v in (ctx.data.get("_values") or {}).items()}
    for key, value in ctx.data.items():
        if not key.startswith("_") and key not in INTERNAL_KEYS and not is_empty(value):
            proposed.setdefault(key, claim_value(value))
    links = ctx.data.get("_links") or []
    link_names = _link_names(
        [ln for ln in links if isinstance(ln, dict) and ln.get("target")], ctx.user
    )
    for link, name in zip(links, link_names):
        proposed.setdefault(link["slot"], name)

    kind = str(ctx.data.get("_source_kind") or "")
    cited = _as_uuid(ctx.data.get("source"))
    if not kind and cited is not None:
        kind = (
            apply_datasource_visibility(DataSource.objects.filter(pk=cited), ctx.user)
            .values_list("source_type", flat=True)
            .first()
            or ""
        )
    out = []
    for prop, claims in groups.items():
        value = proposed.get(prop)
        if value and _normalised(value) not in {
            _normalised(c["value"]) for c in claims
        }:
            claims = claims + [
                {
                    "id": f"proposed:{prop}",
                    "value": value,
                    "source": typed_citation(ctx),
                    "source_kind": SOURCE_KIND_LABELS.get(kind, ""),
                    "tier": order.index(kind) + 1 if kind in order else None,
                    "confidence": str(ctx.data.get("_confidence") or ""),
                    "status": "",
                    "proposed": True,
                }
            ]
        if len({_normalised(c["value"]) for c in claims if c["value"]}) < 2:
            continue
        out.append(
            {"property": prop, "label": ctx.field_label(prop), "claims": claims[:12]}
        )
    return {"show": bool(out), "groups": out[:10]}


# ── 7. Duplicate check ───────────────────────────────────────────────────


def _published_matches(ctx: AidContext, name: str) -> list[dict]:
    from apps.cidoc_data import public_catalog as cat
    from apps.search.match import match

    kind = cat.KIND_BY_MODEL.get(type(ctx.record)) if ctx.record is not None else None
    query = {"name": name, "kind": kind.key if kind else ""}
    if kind is not None:
        if kind.location_field:
            query["place"] = str(ctx.data.get(kind.location_field) or "")
        point = cat.coordinates(ctx.record)
        if point:
            query["lat"], query["lon"] = point["lat"], point["lng"]
    own = f"hg-{kind.key}-{ctx.record.pk}" if kind else ""
    found = match([query])[0]["candidates"]
    return [
        {
            "ref": c["ref"],
            "name": c["name"],
            "kind": c["kind"],
            "href": c["url"].replace(
                f"/knowledge/{c['kind']}/", f"/knowledge/{c['kind']}/view/"
            ),
            "published": True,
            "score": c["score"],
            "reasons": c["reasons"],
        }
        for c in found
        if c["ref"] != own
    ]


def _pending_matches(ctx: AidContext, name: str) -> list[dict]:
    from apps.cidoc_data.identity_validation import label_match_tier

    from .permissions import scope_entities_for_user
    from .review_queue import pending_entities

    rows = (
        scope_entities_for_user(pending_entities(), ctx.user)
        .exclude(pk=ctx.entity.pk)
        .order_by("-created_at")
        .values_list("entity_id", "name", "cidoc_content_type_id")[:2000]
    )
    out = []
    for entity_id, other, ct_id in rows:
        tier = label_match_tier(name, other)
        if tier is None:
            continue
        same_type = ct_id is not None and ct_id == ctx.entity.cidoc_content_type_id
        out.append(
            {
                "ref": str(entity_id),
                "name": other,
                "kind": "",
                "href": f"/curation/review/{entity_id}",
                "published": False,
                "score": (0.9 if tier == "exact" else 0.6) + (0.05 if same_type else 0),
                "reasons": [
                    "same name" if tier == "exact" else "one name contains the other"
                ]
                + (["same type"] if same_type else []),
            }
        )
    out.sort(key=lambda c: -c["score"])
    return out[:5]


def duplicates(ctx: AidContext) -> dict:
    name = str(ctx.data.get("name") or ctx.entity.name or "").strip()
    if not name:
        return {"show": False}
    found = _published_matches(ctx, name) + _pending_matches(ctx, name)
    found.sort(key=lambda c: -c["score"])
    return {"show": bool(found), "candidates": found[:6]}


# ── 5. Calendar cross-check ──────────────────────────────────────────────

# Gregorian year = stored year + offset; each calendar's new year falls inside
# the Gregorian year, so one stored year covers two Gregorian years.
_OFFSETS = {"ad": (0, 0), "bs": (-57, -56), "ns": (879, 880)}
_DEVANAGARI = str.maketrans("०१२३४५६७८९", "0123456789")
_CALENDAR_MARKS = (
    ("ns", re.compile(r"nepal\s*sam[bv]at|\bn\.?\s?s\.?(?![a-z])|ने\.\s?सं", re.I)),
    ("bs", re.compile(r"bikram|vikram|\b[bv]\.?\s?s\.?(?![a-z])|वि\.\s?सं", re.I)),
    ("ad", re.compile(r"\b(?:a\.?d\.?|c\.?e\.?)(?![a-z])", re.I)),
)
_BCE = re.compile(r"\bb\.?\s?c\.?(?:e\.?)?(?![a-z])", re.I)
_YEAR = re.compile(r"(?<![\dX])(\d{3,4}|\d{3}X|\d{2}XX)(?![\dX])", re.I)


def parse_year(text: str) -> dict | None:
    """The years a date could mean, in Gregorian, or ``None`` if unreadable."""
    plain = str(text).translate(_DEVANAGARI).strip()
    calendar = next((c for c, rx in _CALENDAR_MARKS if rx.search(plain)), "")
    years = _YEAR.findall(plain)
    if not years or re.search(r"century|शताब्दी", plain, re.I):
        return None
    low = min(int(y.upper().replace("X", "0")) for y in years)
    high = max(int(y.upper().replace("X", "9")) for y in years)
    if _BCE.search(plain):
        low, high, calendar = -high, -low, "ad"
    assumed = not calendar
    calendar = calendar or "ad"
    offset_low, offset_high = _OFFSETS[calendar]
    return {
        "calendar": calendar,
        "assumed": assumed,
        "approximate": bool(re.search(r"[~?%X]|circa|\bc\.", plain, re.I)),
        "ad": [low + offset_low, high + offset_high],
        "stated": [low, high],
    }


def _equivalents(ad: list[int]) -> dict:
    low, high = ad
    return {
        "ad": [low, high],
        "bs": [low + 56, high + 57],
        "ns": [low - 880, high - 879],
    }


_DATE_KEY = re.compile(r"(^|_)(date|year)($|_)")
_ORDER_PAIRS = (
    ("birth_date", "death_date", "death_before_birth"),
    ("start_date", "end_date", "end_before_start"),
    ("start_year", "end_year", "end_before_start"),
)


def date_fields(ctx: AidContext) -> dict[str, str]:
    out = {}
    merged = {**ctx.data, **(ctx.data.get("_values") or {})}
    for key, value in merged.items():
        if key.startswith("_") or not _DATE_KEY.search(key):
            continue
        if isinstance(value, (str, int)) and str(value).strip():
            out[key] = str(value).strip()
    return out


def calendar(ctx: AidContext) -> dict:
    fields = date_fields(ctx)
    if not fields:
        return {"show": False}
    parsed = {key: parse_year(value) for key, value in fields.items()}
    rows = []
    for key, value in fields.items():
        reading = parsed[key]
        rows.append(
            {
                "key": key,
                "label": ctx.field_label(key),
                "original": value,
                "calendar": reading["calendar"] if reading else "",
                "assumed": reading["assumed"] if reading else False,
                "approximate": reading["approximate"] if reading else False,
                # The written calendar keeps the written year: converting it to
                # AD and back would widen what the source states.
                "equivalents": {
                    **_equivalents(reading["ad"]),
                    reading["calendar"]: reading["stated"],
                }
                if reading
                else None,
            }
        )
    warnings = []
    for first, second, code in _ORDER_PAIRS:
        a, b = parsed.get(first), parsed.get(second)
        if not a or not b:
            continue
        # Only when no reading of the two dates puts them in order.
        if b["ad"][1] < a["ad"][0]:
            warnings.append({"code": code})
        elif code == "death_before_birth" and b["ad"][0] - a["ad"][1] > 120:
            warnings.append({"code": "lifespan_over_120"})
    this_year = date.today().year
    for key, reading in parsed.items():
        if reading and reading["ad"][0] > this_year:
            warnings.append({"code": "future_date", "field": ctx.field_label(key)})
    return {"show": True, "dates": rows, "warnings": warnings}


# ── 11. Sensitivity ──────────────────────────────────────────────────────


def sensitivity(ctx: AidContext) -> dict:
    from .dual_review import SENSITIVE_LINK_SLOTS, SENSITIVE_RECORD_TYPES, reasons

    signals = []
    record = ctx.record
    name = type(record).__name__ if record is not None else ""
    if name in SENSITIVE_RECORD_TYPES:
        signals.append({"code": "record_type", "detail": ctx.record_type or name})
    tier = getattr(record, "access_tier", None) or ctx.data.get("access_tier")
    if tier and tier != "public":
        signals.append({"code": "access_tier", "detail": str(tier).replace("_", " ")})
    labels = getattr(record, "care_labels", None) or ctx.data.get("care_labels")
    if labels:
        signals.append({"code": "care_labels", "detail": claim_value(labels)})
    slots = {ln.get("slot") for ln in ctx.data.get("_links") or []}
    if slots & SENSITIVE_LINK_SLOTS:
        signals.append({"code": "membership", "detail": ""})
    if (
        name == "Person"
        and not str(
            ctx.data.get("death_date") or getattr(record, "death_date", "") or ""
        ).strip()
    ):
        born = parse_year(
            ctx.data.get("birth_date") or getattr(record, "birth_date", "") or ""
        )
        if born is None or born["ad"][1] > timezone.now().year - 120:
            signals.append({"code": "possibly_living", "detail": ""})
    restricted = (
        DataSource.objects.filter(pk__in=cited_source_ids(ctx))
        .exclude(access_tier="public")
        .exists()
    )
    if restricted:
        signals.append({"code": "source_tier", "detail": ""})
    if ctx.entity.review_flags.filter(
        flag_type="sensitive_content", is_resolved=False
    ).exists():
        signals.append({"code": "flagged", "detail": ""})
    return {
        "show": bool(signals),
        "signals": signals,
        "two_reviewers": bool(reasons(record, ctx.data)),
    }
