"""Read views behind the admin workspace pages under /platform-admin/.

Each view reuses an existing permission class and is at least as strict as the
data it shows: data that only Django admin exposes (the graph outbox, the
search log, the assistant switch) is staff only; the rest is open to the same
people as the user directory (staff or expert curators). Record rows go through
the CIDOC visibility resolver.

Nothing here adds a model. The only writes are a retry of a failed graph
projection and a change to the assistant switch, both staff only.
"""

from __future__ import annotations

import logging
from datetime import timedelta

from apps.assistant import guard
from apps.cidoc_data.list_visibility import (
    apply_assertion_visibility,
    apply_datasource_visibility,
    published_metadata_q,
    visible_rows_q,
)
from apps.cidoc_data.management.commands.audit_provenance import _record_models
from apps.cidoc_data.models import DataSource, HeritageAssertion
from apps.cidoc_data.publication_policy import (
    is_private_model,
    is_published_for_rdf,
)
from apps.dataset_submissions.models import DatasetSubmission
from apps.dataset_submissions.permissions import IsModerator
from apps.graph.models import RDFSyncOutbox
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Case, Count, IntegerField, Max, Q, Value, When
from django.db.models.functions import TruncDate
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from . import review_queue
from .contributor_terms import TERMS_VERSION
from .models import (
    CulturalEntity,
    RelationshipProposal,
    ReviewDecision,
    ReviewerRole,
    ReviewFlag,
    UserProfile,
)
from .permissions import IsEditor, IsStaffOrExpertCurator, scope_entities_for_user

logger = logging.getLogger(__name__)
User = get_user_model()

INACTIVE_AFTER_DAYS = 90
BOTTLENECK_SCAN_LIMIT = 500
SEARCH_WINDOW_DAYS = 90
SEARCH_MIN_COUNT = 5
SEARCH_MIN_DAYS = 2

#: CIDOC model class name to the curator app's /knowledge/<domain> segment.
KNOWLEDGE_DOMAINS = {
    "Person": "person",
    "Location": "location",
    "Event": "event",
    "HistoricalPeriod": "period",
    "Tradition": "tradition",
    "Source": "source",
    "Deity": "deity",
    "Guthi": "guthi",
    "ArchitecturalStructure": "structure",
    "RitualEvent": "ritual",
    "Festival": "festival",
    "IconographicObject": "iconography",
    "Monument": "monument",
    "Document": "document",
    "Manuscript": "manuscript",
    "HeritageObject": "object",
}

# Most urgent first: content a community may not want shown.
FLAG_PRIORITY = [
    "sensitive_content",
    "contradiction",
    "questionable_source",
    "suspected_duplicate",
    "low_confidence",
    "stale_review",
    "other",
]

ADMIN = [IsAuthenticated, IsStaffOrExpertCurator]
STAFF = [IsAuthenticated, IsEditor]


# ── helpers ──────────────────────────────────────────────────────────────


def _int_param(request, name: str, default: int, maximum: int | None = None) -> int:
    try:
        value = int(request.query_params.get(name, default))
    except (TypeError, ValueError):
        return default
    value = max(0, value)
    return min(value, maximum) if maximum is not None else value


def _window(request) -> tuple[int, int]:
    return _int_param(request, "offset", 0), _int_param(request, "limit", 20, 100) or 20


def _person(user) -> dict | None:
    """Who, without an email address."""
    if user is None:
        return None
    return {
        "id": user.pk,
        "username": user.username,
        "name": f"{user.first_name} {user.last_name}".strip() or user.username,
    }


def _record_url(model_name: str, pk) -> str | None:
    domain = KNOWLEDGE_DOMAINS.get(model_name)
    return f"/knowledge/{domain}/view/{pk}" if domain else None


def _record_row(obj, **extra) -> dict:
    model_name = type(obj).__name__
    name = (
        getattr(obj, "name", "")
        or getattr(obj, "title", "")
        or f"{model_name} {obj.pk}"
    )
    return {
        "id": str(obj.pk),
        "name": str(name),
        "kind": str(type(obj)._meta.verbose_name),
        "url": _record_url(model_name, obj.pk),
        **extra,
    }


def _slice_across(querysets, offset: int, limit: int) -> tuple[int, list]:
    """One page over several querysets laid end to end, one count query each."""
    total, rows = 0, []
    for qs in querysets:
        n = qs.count()
        total += n
        if offset >= n:
            offset -= n
            continue
        if len(rows) < limit:
            rows.extend(qs[offset : offset + limit - len(rows)])
        offset = 0
    return total, rows


# ── 5. flag inbox ────────────────────────────────────────────────────────


class FlagInboxView(APIView):
    """Review flags, sensitive content first. Resolving stays on review-flags/."""

    permission_classes = ADMIN

    def get(self, request):
        offset, limit = _window(request)
        visible = scope_entities_for_user(CulturalEntity.objects.all(), request.user)
        flags = ReviewFlag.objects.filter(entity__in=visible)
        resolved = request.query_params.get("state") == "resolved"
        flags = flags.filter(is_resolved=resolved)
        by_type = dict(
            flags.values_list("flag_type").annotate(n=Count("pk")).order_by()
        )
        kind = request.query_params.get("type")
        if kind:
            flags = flags.filter(flag_type=kind)
        priority = Case(
            *[
                When(flag_type=name, then=Value(rank))
                for rank, name in enumerate(FLAG_PRIORITY)
            ],
            default=Value(len(FLAG_PRIORITY)),
            output_field=IntegerField(),
        )
        order = (
            ("-resolved_at", "-created_at") if resolved else (priority, "created_at")
        )
        page = flags.select_related("entity", "flagged_by", "resolved_by").order_by(
            *order
        )[offset : offset + limit]
        return Response(
            {
                "count": flags.count(),
                "by_type": {name: by_type.get(name, 0) for name in FLAG_PRIORITY},
                "results": [
                    {
                        "id": str(f.pk),
                        "flag_type": f.flag_type,
                        "reason": f.reason,
                        "entity": {
                            "id": str(f.entity_id),
                            "name": f.entity.name,
                            "category": f.entity.category,
                            "status": f.entity.status,
                        },
                        "flagged_by": _person(f.flagged_by),
                        "created_at": f.created_at,
                        "resolved_by": _person(f.resolved_by),
                        "resolved_at": f.resolved_at,
                    }
                    for f in page
                ],
            }
        )


# ── 7. source and licence gaps ───────────────────────────────────────────


def _public_models():
    """Record types that can be published; private ones never are."""
    return [m for m in _record_models() if not is_private_model(m)]


def _published_unsourced(request):
    for model in _public_models():
        yield model.objects.filter(
            published_metadata_q(),
            visible_rows_q(request, model),
            source__isnull=True,
            source_citation="",
        ).order_by("pk")


def _unlicensed_sources(request):
    return apply_datasource_visibility(
        DataSource.objects.filter(license_iri="", removed_at__isnull=True), request
    ).order_by("name", "pk")


def _unlicensed_images(request, offset: int, limit: int) -> tuple[int, int, list]:
    """``(images, records, page of records)``; the media list is JSON, so scanned."""
    images, records, rows = 0, 0, []
    for model in _public_models():
        qs = (
            model.objects.filter(published_metadata_q(), visible_rows_q(request, model))
            .exclude(media=[])
            .order_by("pk")
        )
        label = "title" if model.__name__ == "Source" else "name"
        for pk, name, media in qs.values_list("pk", label, "media").iterator():
            missing = sum(
                1
                for item in media or []
                if isinstance(item, dict)
                and not (item.get("license") or item.get("licenseUrl"))
            )
            if not missing:
                continue
            images += missing
            if offset <= records < offset + limit:
                rows.append(
                    {
                        "id": str(pk),
                        "name": name or f"{model.__name__} {pk}",
                        "kind": str(model._meta.verbose_name),
                        "url": _record_url(model.__name__, pk),
                        "missing_images": missing,
                    }
                )
            records += 1
    return images, records, rows


class SourceGapsView(APIView):
    """Published records with no source; sources and images with no licence.

    ``?kind=records`` (default), ``sources`` or ``images``. The other two counts
    come back too, so the filter chips can show them.
    """

    permission_classes = ADMIN

    def get(self, request):
        offset, limit = _window(request)
        kind = request.query_params.get("kind") or "records"
        if kind not in ("records", "sources", "images"):
            raise ValidationError({"kind": "Use records, sources or images."})

        record_sets = list(_published_unsourced(request))
        sources = _unlicensed_sources(request)
        images, image_records, image_rows = _unlicensed_images(request, offset, limit)

        if kind == "records":
            count, objs = _slice_across(record_sets, offset, limit)
            rows = [_record_row(o) for o in objs]
            records_total = count
        else:
            records_total = sum(qs.count() for qs in record_sets)
        sources_total = sources.count()
        if kind == "sources":
            count = sources_total
            rows = [
                {
                    "id": str(s.pk),
                    "name": s.name,
                    "source_type": s.get_source_type_display(),
                    "url": None,
                }
                for s in sources[offset : offset + limit]
            ]
        if kind == "images":
            count, rows = image_records, image_rows
        return Response(
            {
                "kind": kind,
                "count": count,
                "totals": {
                    "records": records_total,
                    "sources": sources_total,
                    "images": images,
                },
                "results": rows,
            }
        )


# ── 6. publication health ────────────────────────────────────────────────


def _outbox_row(row) -> dict:
    return {
        "id": str(row.pk),
        "subject_uri": row.subject_uri,
        "operation": row.operation,
        "operation_label": row.get_operation_display(),
        "attempts": row.attempts,
        "last_error": row.last_error[:600],
        "created_at": row.created_at,
        "processed_at": row.processed_at,
    }


class PublicationHealthView(APIView):
    """Graph writes that have not landed (``RDFSyncOutbox``). Staff only.

    Every outbox row is a write that did not happen at publication time.
    ``waiting`` has never been retried; ``failed`` was retried and failed.
    """

    permission_classes = STAFF

    def get(self, request):
        offset, limit = _window(request)
        open_rows = RDFSyncOutbox.objects.filter(processed_at__isnull=True)
        counts = open_rows.aggregate(
            failed=Count("pk", filter=Q(attempts__gt=0)),
            waiting=Count("pk", filter=Q(attempts=0)),
        )
        state = request.query_params.get("state")
        if state == "failed":
            open_rows = open_rows.filter(attempts__gt=0)
        elif state == "waiting":
            open_rows = open_rows.filter(attempts=0)
        done = RDFSyncOutbox.objects.filter(processed_at__isnull=False).aggregate(
            last=Max("processed_at")
        )
        return Response(
            {
                "count": open_rows.count(),
                "counts": counts,
                "last_processed_at": done["last"],
                "results": [
                    _outbox_row(r)
                    for r in open_rows.order_by("created_at")[offset : offset + limit]
                ],
            }
        )


class PublicationRetryView(APIView):
    """Retry one outbox row, the same way ``rdf_drain_outbox`` does. Staff only."""

    permission_classes = STAFF

    def post(self, request, pk):
        from apps.graph.kg_engine.engine import get_kg_engine
        from apps.graph.kg_engine.outbox import _process_row

        with transaction.atomic():
            row = get_object_or_404(
                RDFSyncOutbox.objects.select_for_update(),
                pk=pk,
                processed_at__isnull=True,
            )
            row.attempts += 1
            try:
                ok = bool(_process_row(get_kg_engine(), row))
                if not ok:
                    row.last_error = "The graph store did not accept the write."
            except Exception as exc:
                logger.exception("Retry of RDF outbox row %s failed", row.pk)
                ok = False
                row.last_error = str(exc)[:8000]
            if ok:
                row.processed_at = timezone.now()
            row.save(update_fields=["attempts", "processed_at", "last_error"])
        logger.info(
            "RDF outbox row %s retried by user %s: ok=%s", row.pk, request.user.pk, ok
        )
        return Response({"ok": ok, "row": _outbox_row(row)})


# ── 12. dataset ledger ───────────────────────────────────────────────────


class DatasetLedgerView(APIView):
    """Every dataset submission with its licence, uploader, graph and rows.

    Submissions are moderator data, so a curator must also be a moderator.
    """

    permission_classes = [IsAuthenticated, IsStaffOrExpertCurator, IsModerator]

    def get(self, request):
        offset, limit = _window(request)
        qs = DatasetSubmission.objects.all()
        by_status = dict(qs.values_list("status").annotate(n=Count("pk")).order_by())
        status = request.query_params.get("status")
        if status:
            qs = qs.filter(status=status)
        page = (
            qs.select_related("contributor")
            .annotate(
                rows_created=Count("created_rows", distinct=True),
                rows_supported=Count(
                    "row_supports",
                    filter=Q(row_supports__withdrawn_at__isnull=True),
                    distinct=True,
                ),
            )
            .prefetch_related("events__actor")
            .order_by("-created_at")[offset : offset + limit]
        )
        return Response(
            {
                "count": qs.count(),
                "by_status": by_status,
                "results": [
                    {
                        "id": str(s.pk),
                        "title": s.title,
                        "institution": s.institution,
                        "licence": s.licence,
                        "uploader": _person(s.contributor),
                        "status": s.status,
                        "status_label": s.get_status_display(),
                        "graph_iri": s.graph_iri,
                        "triple_count": s.triple_count,
                        "subject_count": s.subject_count,
                        "rows_created": s.rows_created,
                        "rows_supported": s.rows_supported,
                        "country": s.country,
                        "contains_sensitive": s.contains_sensitive,
                        "created_at": s.created_at,
                        "events": [
                            {
                                "to_status": e.to_status,
                                "to_label": e.get_to_status_display(),
                                "actor": _person(e.actor),
                                "note": e.note,
                                "created_at": e.created_at,
                            }
                            for e in s.events.all()
                        ],
                    }
                    for s in page
                ],
            }
        )


# ── 8. source removal preview ────────────────────────────────────────────


def _citation_counts(ids: list) -> dict:
    """How many records and claims cite each source, one query per model."""
    counts = {pk: 0 for pk in ids}
    querysets = [m.objects.filter(source_id__in=ids) for m in _record_models()]
    querysets.append(HeritageAssertion.objects.filter(source_id__in=ids))
    for qs in querysets:
        for pk, n in qs.values_list("source_id").annotate(n=Count("pk")).order_by():
            counts[pk] += n
    return counts


def _source_summary(source, cited_by: int) -> dict:
    return {
        "id": str(source.pk),
        "name": source.name,
        "author": source.author,
        "publication_year": source.publication_year,
        "source_type": source.get_source_type_display(),
        "license_iri": source.license_iri,
        "removed_at": source.removed_at,
        "removal_reason": source.removal_reason,
        "cited_by": cited_by,
    }


class SourceListView(APIView):
    """Registered sources, with how often each is cited. ``?search=``."""

    permission_classes = ADMIN

    def get(self, request):
        offset, limit = _window(request)
        qs = apply_datasource_visibility(DataSource.objects.all(), request)
        search = (request.query_params.get("search") or "").strip()
        if search:
            qs = qs.filter(
                Q(name__icontains=search)
                | Q(author__icontains=search)
                | Q(citation__icontains=search)
            )
        page = list(qs.order_by("name", "pk")[offset : offset + limit])
        counts = _citation_counts([s.pk for s in page])
        return Response(
            {
                "count": qs.count(),
                "results": [_source_summary(s, counts[s.pk]) for s in page],
            }
        )


class SourceCitationsView(APIView):
    """What would be affected if this source were marked removed. Read only.

    Removal itself stays in Django admin (``DataSource.mark_removed``).
    """

    permission_classes = ADMIN

    def get(self, request, pk):
        source = get_object_or_404(
            apply_datasource_visibility(DataSource.objects.all(), request), pk=pk
        )
        offset, limit = _window(request)
        record_sets = [
            m.objects.filter(visible_rows_q(request, m), source=source).order_by("pk")
            for m in _record_models()
        ]
        count, objs = _slice_across(record_sets, offset, limit)
        claims = apply_assertion_visibility(
            HeritageAssertion.objects.filter(
                Q(source=source) | Q(supporting_sources=source)
            ),
            request,
        ).distinct()
        return Response(
            {
                "source": _source_summary(
                    source, _citation_counts([source.pk])[source.pk]
                ),
                "count": count,
                "records": [
                    _record_row(o, published=is_published_for_rdf(o)) for o in objs
                ],
                "claim_count": claims.count(),
                "claims": [
                    {
                        "id": str(c.pk),
                        "property": c.asserted_property,
                        "value": str(c.asserted_value or "")[:200],
                        "primary": c.source_id == source.pk,
                    }
                    for c in claims.order_by("-created_at")[:20]
                ],
                "proposal_count": RelationshipProposal.objects.filter(
                    primary_source=source
                ).count(),
            }
        )


# ── 13. review bottlenecks ───────────────────────────────────────────────


def _active_reviewer_ids() -> set:
    """Who the review endpoints accept: staff or an active reviewer role."""
    return set(
        User.objects.filter(
            Q(is_staff=True) | Q(reviewer_role__is_active=True), is_active=True
        ).values_list("pk", flat=True)
    )


class ReviewBottlenecksView(APIView):
    """Contributions waiting on reviewers: oldest first, and those nobody can take.

    ``?only=ageing`` or ``no_reviewer``. A reviewer cannot take their own
    contribution, or one whose current text they have already decided.
    """

    permission_classes = ADMIN

    def get(self, request):
        from apps.review_support.services.interest import declared_reviewer_ids

        offset, limit = _window(request)
        pending = (
            scope_entities_for_user(review_queue.pending_entities(), request.user)
            .select_related("current_revision", "contributor")
            .prefetch_related("activities", "review_decisions")
            .order_by("created_at")[:BOTTLENECK_SCAN_LIMIT]
        )
        reviewers = _active_reviewer_ids()
        waiting = []
        for entity in pending:
            if review_queue.review_state(entity) in (
                None,
                review_queue.WAITING_ON_CONTRIBUTOR,
            ):
                continue
            revision = entity.current_revision or entity.get_latest_revision()
            authors = {entity.contributor_id, revision and revision.created_by_id}
            decided = {
                d.reviewer_id
                for d in review_queue._decisions_on_current_revision(entity)
            }
            declared = set(declared_reviewer_ids(entity))
            waiting.append(
                {
                    "id": str(entity.pk),
                    "name": entity.name,
                    "category": entity.category,
                    "contributor": _person(entity.contributor),
                    "submitted_at": review_queue.submitted_at(entity),
                    "days_waiting": review_queue.days_in_review(entity),
                    "eligible_reviewers": len(
                        reviewers - authors - decided - declared
                    ),
                    "second_review": review_queue.awaiting_second_review(entity),
                }
            )
        waiting.sort(key=lambda r: r["submitted_at"])
        ageing = [r for r in waiting if r["days_waiting"] > review_queue.LONG_WAIT_DAYS]
        stuck = [r for r in waiting if not r["eligible_reviewers"]]
        only = request.query_params.get("only")
        rows = {"ageing": ageing, "no_reviewer": stuck}.get(only, waiting)
        return Response(
            {
                "count": len(rows),
                "totals": {
                    "waiting": len(waiting),
                    "ageing": len(ageing),
                    "no_reviewer": len(stuck),
                },
                "long_wait_days": review_queue.LONG_WAIT_DAYS,
                "truncated": review_queue.pending_entities().count()
                > BOTTLENECK_SCAN_LIMIT,
                "results": rows[offset : offset + limit],
            }
        )


# ── 14. reviewer coverage ────────────────────────────────────────────────


class ReviewerCoverageView(APIView):
    """Quiet reviewers, and record categories with no reviewer who lists them."""

    permission_classes = ADMIN

    def get(self, request):
        cutoff = timezone.now() - timedelta(days=INACTIVE_AFTER_DAYS)
        roles = list(
            ReviewerRole.objects.filter(is_active=True, user__is_active=True)
            .select_related("user")
            .annotate(last_decision=Max("user__review_decisions__created_at"))
            .order_by("user__username")
        )
        pending = dict(
            review_queue.pending_entities()
            .values_list("category")
            .annotate(n=Count("pk"))
            .order_by()
        )
        areas = []
        for category, _label in CulturalEntity.CATEGORY_CHOICES:
            people = [r for r in roles if category in (r.expertise_areas or [])]
            areas.append(
                {
                    "category": category,
                    "pending": pending.get(category, 0),
                    "reviewers": [_person(r.user) for r in people],
                }
            )
        # Worst first: nobody covers it, then the longest queue.
        areas.sort(key=lambda a: (bool(a["reviewers"]), -a["pending"]))
        quiet = [
            {
                "person": _person(r.user),
                "role": r.role,
                "last_decision": r.last_decision,
                "since": r.created_at,
            }
            for r in roles
            # A role younger than the window has not had the chance yet.
            if (r.last_decision or r.created_at) < cutoff
        ]
        return Response(
            {
                "active_reviewers": len(roles),
                "inactive_after_days": INACTIVE_AFTER_DAYS,
                "inactive": quiet,
                "no_areas": [_person(r.user) for r in roles if not r.expertise_areas],
                "areas": areas,
            }
        )


# ── 15. contributor history ──────────────────────────────────────────────


class ContributorHistoryView(APIView):
    """One person's record as a contributor, for the user page."""

    permission_classes = ADMIN

    def get(self, request, pk):
        user = get_object_or_404(User, pk=pk)
        profile = UserProfile.objects.filter(user=user).first()
        entities = CulturalEntity.objects.filter(contributor=user)
        flags_on = ReviewFlag.objects.filter(entity__contributor=user)
        data = {
            "terms": {
                "current_version": TERMS_VERSION,
                "accepted_version": getattr(profile, "contributor_terms_version", "")
                or "",
                "accepted_at": getattr(profile, "contributor_terms_accepted_at", None),
            },
            "contributions": dict(
                entities.values_list("status").annotate(n=Count("pk")).order_by()
            ),
            "decisions_received": dict(
                ReviewDecision.objects.filter(entity__contributor=user)
                .values_list("verdict")
                .annotate(n=Count("pk"))
                .order_by()
            ),
            "flags": {
                **flags_on.aggregate(
                    on_their_work=Count("pk"),
                    open_on_their_work=Count("pk", filter=Q(is_resolved=False)),
                ),
                "raised_by_them": ReviewFlag.objects.filter(flagged_by=user).count(),
            },
            "datasets": None,
        }
        # Datasets are moderator data (dataset_submissions).
        if IsModerator().has_permission(request, self):
            data["datasets"] = dict(
                DatasetSubmission.objects.filter(contributor=user)
                .values_list("status")
                .annotate(n=Count("pk"))
                .order_by()
            )
        return Response(data)


# ── 19. search demand gaps ───────────────────────────────────────────────


class SearchDemandView(APIView):
    """Searches that found nothing. Aggregates only; staff only.

    The log stores no user or address, so distinct people cannot be counted. A
    query is listed only once it was made ``SEARCH_MIN_COUNT`` times on at
    least ``SEARCH_MIN_DAYS`` different days, which keeps out one person's
    burst of typing.
    """

    permission_classes = STAFF

    def get(self, request):
        from apps.search.models import SearchQueryLog

        offset, limit = _window(request)
        since = timezone.now() - timedelta(days=SEARCH_WINDOW_DAYS)
        log = SearchQueryLog.objects.filter(created_at__gte=since)
        gaps = (
            log.filter(result_count=0)
            .exclude(query="")
            .values("query")
            .annotate(
                searches=Count("pk"),
                days=Count(TruncDate("created_at"), distinct=True),
                last=Max("created_at"),
            )
            .filter(searches__gte=SEARCH_MIN_COUNT, days__gte=SEARCH_MIN_DAYS)
            .order_by("-searches", "query")
        )
        return Response(
            {
                "count": gaps.count(),
                "window_days": SEARCH_WINDOW_DAYS,
                "min_searches": SEARCH_MIN_COUNT,
                "min_days": SEARCH_MIN_DAYS,
                "results": [
                    {
                        "query": r["query"],
                        "searches": r["searches"],
                        "days": r["days"],
                        "last_searched": r["last"],
                    }
                    for r in gaps[offset : offset + limit]
                ],
            }
        )


# ── 18. AI controls ──────────────────────────────────────────────────────


def _ai_state() -> dict:
    from apps.assistant.models import AssistantSwitch
    from apps.stories import budget

    state = guard.get_switch()
    row = AssistantSwitch.objects.first()
    # The environment can force the assistant off; the switch cannot undo that.
    forced_off = state.reason == "Disabled by configuration."
    return {
        "enabled": state.enabled,
        "anonymous_enabled": state.anonymous_enabled,
        "reason": state.reason,
        "forced_off": forced_off,
        "updated_at": row.updated_at if row else None,
        "counters_reliable": guard.shared_cache_ok(),
        "spend": {
            "assistant_today": guard.spend_today_usd(),
            "assistant_daily_cap": guard._env_float("ASSISTANT_DAILY_BUDGET_USD", 5.0),
            "story_today": budget.spent_today(),
            "story_daily_cap": budget.house_daily_cap(),
            "pretelling_month": budget.spent_pretelling(),
            "pretelling_monthly_cap": budget.pretell_monthly_cap(),
        },
    }


class AIControlsView(APIView):
    """The assistant switch and model spend. Staff only, like Django admin."""

    permission_classes = STAFF

    def get(self, request):
        return Response(_ai_state())

    def post(self, request):
        enabled = request.data.get("enabled")
        anonymous = request.data.get("anonymous_enabled")
        reason = request.data.get("reason", "")
        if not isinstance(enabled, bool) or not isinstance(anonymous, bool):
            raise ValidationError(
                "enabled and anonymous_enabled must be true or false."
            )
        if not isinstance(reason, str):
            raise ValidationError({"reason": "Must be text."})
        guard.set_switch(
            enabled=enabled, anonymous_enabled=anonymous, reason=reason.strip()
        )
        logger.info(
            "Assistant switch set by user %s: enabled=%s anonymous=%s",
            request.user.pk,
            enabled,
            anonymous,
        )
        return Response(_ai_state())
