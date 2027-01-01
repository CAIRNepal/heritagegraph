"""Aids drawn from other records and past decisions. Read-only.

``internal_note`` is never selected into any payload here. Decisions pass
through ``review_support``'s blind-review filter, so a second reviewer never
learns a first verdict from these aids.
"""

from __future__ import annotations

from apps.cidoc_data.list_visibility import (
    apply_assertion_read_visibility,
    apply_datasource_visibility,
)
from apps.cidoc_data.models import DataSource, HeritageAssertion
from apps.review_support.services.blind import hide_blind_decisions
from apps.review_support.services.interest import exclude_declared
from django.contrib.contenttypes.models import ContentType
from django.db.models import Count, Q

from .dual_review import ACCEPT_VERDICTS
from .models import CulturalEntity, ReviewDecision
from .permissions import scope_entities_for_user
from .review_aids_common import AidContext, data_of, visible_objects
from .review_aids_record import (
    IDENTITY_PREFIX,
    assertion_rows,
    cited_source_ids,
    typed_citation,
)

# A session is a suggestion: about five minutes a record makes six.
SESSION_SIZE = 6
MIN_SESSION = 2
MIN_AGREEMENT_SAMPLE = 10


def _visible_entities(ctx: AidContext):
    return scope_entities_for_user(CulturalEntity.objects.all(), ctx.user)


def _slots(data: dict) -> set:
    return {ln.get("slot") for ln in data.get("_links") or [] if isinstance(ln, dict)}


# ── 6. Precedents ────────────────────────────────────────────────────────


def precedents(ctx: AidContext) -> dict:
    ct_id = ctx.entity.cidoc_content_type_id
    if ct_id is None:
        return {"show": False}
    decisions = list(
        hide_blind_decisions(
            ReviewDecision.objects.filter(
                entity__in=_visible_entities(ctx).filter(cidoc_content_type_id=ct_id)
            ),
            ctx.user,
        )
        .exclude(entity=ctx.entity)
        .select_related("entity", "reviewer", "revision_reviewed")
        .defer("internal_note")
        .order_by("-created_at")[:200]
    )
    if not decisions:
        return {"show": False}
    kind = str(ctx.data.get("_source_kind") or "")
    slots = _slots(ctx.data)
    citation = typed_citation(ctx)

    scored, seen = [], set()
    tally: dict[str, int] = {}
    for d in decisions:
        tally[d.verdict] = tally.get(d.verdict, 0) + 1
        if d.entity_id in seen:
            continue
        seen.add(d.entity_id)
        data = data_of(d.revision_reviewed)
        shared = ["type"]
        if citation and str(data.get("source_citation") or "").strip() == citation:
            shared.append("citation")
        if kind and data.get("_source_kind") == kind:
            shared.append("source_kind")
        if slots & _slots(data):
            shared.append("links")
        scored.append((len(shared), d, shared))
    scored.sort(key=lambda row: (-row[0], -row[1].created_at.timestamp()))
    return {
        "show": True,
        "record_type": ctx.record_type,
        "tally": tally,
        "total": len(decisions),
        "decisions": [
            {
                "id": str(d.pk),
                "entity_id": str(d.entity_id),
                "name": d.entity.name,
                "verdict": d.verdict,
                "reviewer": d.reviewer.username,
                "feedback": d.feedback[:400],
                "reconciliation_note": d.reconciliation_note[:400],
                "verification_method": d.verification_method or "",
                "decided_at": d.created_at,
                "shared": shared,
            }
            for _, d, shared in scored[:5]
        ],
    }


# ── 8. Source dossier ────────────────────────────────────────────────────


def _same_source_entities(ctx: AidContext, source_ids: list):
    """Other contributions that cite one of these sources or the same words."""
    match = Q()
    for pk in source_ids:
        match |= Q(current_revision__data__source=str(pk))
    citation = typed_citation(ctx)
    if citation:
        match |= Q(current_revision__data__source_citation=citation)
    if not match:
        return CulturalEntity.objects.none()
    return _visible_entities(ctx).filter(match).exclude(pk=ctx.entity.pk)


def dossier(ctx: AidContext) -> dict:
    source_ids = list(
        apply_datasource_visibility(
            DataSource.objects.filter(pk__in=cited_source_ids(ctx)), ctx.user
        ).values_list("pk", flat=True)
    )
    entities = _same_source_entities(ctx, source_ids)
    statuses = {
        row["status"]: row["n"]
        for row in entities.values("status").annotate(n=Count("pk"))
    }
    records = [
        {"entity_id": str(pk), "name": name, "status": status}
        for pk, name, status in entities.order_by("-updated_at").values_list(
            "entity_id", "name", "status"
        )[:6]
    ]

    claims, claim_statuses = [], {}
    if source_ids:
        qs = HeritageAssertion.objects.filter(
            Q(source_id__in=source_ids)
            | Q(
                pk__in=HeritageAssertion.supporting_sources.through.objects.filter(
                    datasource_id__in=source_ids
                ).values("heritageassertion_id")
            )
        ).exclude(asserted_property__startswith=IDENTITY_PREFIX)
        if ctx.record is not None:
            ct = ContentType.objects.get_for_model(ctx.record, for_concrete_model=True)
            qs = qs.exclude(content_type=ct, object_id=ctx.record.pk)
        qs = apply_assertion_read_visibility(qs, ctx.user)
        claim_statuses = {
            row["reconciliation_status"]: row["n"]
            for row in qs.values("reconciliation_status").annotate(n=Count("pk"))
        }
        rows = assertion_rows(qs.order_by("-created_at")[:8], ctx.user)
        wanted: dict[int, set] = {}
        for a, _ in rows:
            if a.content_type_id and a.object_id:
                wanted.setdefault(a.content_type_id, set()).add(a.object_id)
        subjects = {}
        for ct_id, ids in wanted.items():
            model = ContentType.objects.get_for_id(ct_id).model_class()
            if model is not None:
                for pk, obj in visible_objects(model, ids, ctx.user).items():
                    subjects[(ct_id, pk)] = getattr(obj, "name", None) or str(obj)
        claims = [
            {
                "id": str(a.pk),
                "subject": subjects.get((a.content_type_id, a.object_id), ""),
                "label": ctx.field_label(a.asserted_property),
                "value": value,
                "status": a.reconciliation_status,
            }
            for a, value in rows
        ]
    return {
        "show": bool(records or claims),
        "record_counts": statuses,
        "records": records,
        "claim_counts": claim_statuses,
        "claims": claims,
    }


# ── 20. Session ──────────────────────────────────────────────────────────


def session(ctx: AidContext) -> dict:
    """A batch of open records from the same source, else of the same type."""
    from . import review_queue

    base = (
        exclude_declared(
            scope_entities_for_user(review_queue.pending_entities(), ctx.user),
            ctx.user,
        )
        .exclude(pk=ctx.entity.pk)
        .select_related("current_revision")
        .prefetch_related("activities", "review_decisions")
        .order_by("created_at")
    )

    def open_rows(qs):
        out = []
        for entity in qs[:60]:
            if review_queue.is_open_to(entity, ctx.user):
                out.append(entity)
                if len(out) == SESSION_SIZE:
                    break
        return out

    citation = typed_citation(ctx)
    basis, rows = "", []
    if citation:
        rows = open_rows(base.filter(current_revision__data__source_citation=citation))
        basis = "source"
    ct_id = ctx.entity.cidoc_content_type_id
    if len(rows) < MIN_SESSION and ct_id is not None:
        rows = open_rows(base.filter(cidoc_content_type_id=ct_id))
        basis = "type"
    if len(rows) < MIN_SESSION:
        return {"show": False}
    return {
        "show": True,
        "basis": basis,
        "record_type": ctx.record_type,
        "citation": citation if basis == "source" else "",
        "records": [
            {
                "entity_id": str(e.entity_id),
                "name": e.name,
                "days_waiting": review_queue.days_in_review(e),
                "state": review_queue.review_state(e),
            }
            for e in rows
        ],
    }


# ── 14. Agreement ────────────────────────────────────────────────────────


def _outcome(verdict: str) -> str:
    return "accept" if verdict in ACCEPT_VERDICTS else verdict


def agreement(ctx: AidContext) -> dict:
    """How often two reviewers of the same text reached the same outcome."""
    rows = (
        hide_blind_decisions(
            ReviewDecision.objects.filter(
                entity__in=_visible_entities(ctx), revision_reviewed__isnull=False
            ),
            ctx.user,
        )
        .exclude(verdict="escalate")
        .order_by("-created_at")
        .values_list(
            "revision_reviewed_id", "reviewer_id", "verdict", "entity__contributor_id"
        )[:2000]
    )
    by_text: dict = {}
    for revision_id, reviewer_id, verdict, contributor_id in rows:
        if reviewer_id == contributor_id:
            continue
        # Newest first, so the first one seen is each reviewer's last word.
        by_text.setdefault(revision_id, {}).setdefault(reviewer_id, _outcome(verdict))
    pairs = [list(v.values())[:2] for v in by_text.values() if len(v) >= 2]
    if len(pairs) < MIN_AGREEMENT_SAMPLE:
        return {"show": False}
    agreed = sum(1 for a, b in pairs if a == b)
    return {
        "show": True,
        "sample": len(pairs),
        "agreed": agreed,
        "percent": round(agreed * 100 / len(pairs)),
    }
