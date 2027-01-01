"""One read model of everything a contributor has submitted.

``CulturalEntity`` wrappers, relationship proposals, dataset submissions and
record photographs live in different tables with different review workflows.
This module reads them (never writes) and returns one list ordered newest
first, each row carrying a contributor-facing ``stage`` from
``contribution_stage``.

Pagination is keyset on ``(updated_at, kind, id)``: each family is queried for
at most ``limit + 1`` rows after the cursor, so the cost per page is constant
and no family is loaded in full. Related rows are prefetched or batched per
page; there is no per-row query.

``page_my_work`` serves numbered pages for the web list: it reads a light index
(timestamp, kind, id, stage) of the caller's rows, counts and filters on it, and
builds full rows only for the requested page.

Everything here is scoped to ``user``: a caller only ever sees their own work.
"""

from __future__ import annotations

import base64
import json
import uuid
from collections import defaultdict
from datetime import datetime, timedelta
from typing import Any

from django.contrib.contenttypes.models import ContentType
from django.core.cache import cache
from django.db.models import Count, Min, Prefetch, Q
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from .contribution_stage import (
    KIND_DATASET,
    KIND_ENTITY,
    KIND_PHOTO,
    KIND_RELATIONSHIP,
    KINDS,
    Stage,
    dataset_stage,
    entity_stage,
    photo_stage,
    relationship_stage,
)

DEFAULT_LIMIT = 20
MAX_LIMIT = 50

_FEEDBACK_ACTIVITIES = ("rejected", "changes_requested", "accepted", "commented")


# A usual wait is shown only when enough recent decisions support it; with
# fewer, any number would be a guess and is not shown at all.
WAIT_WINDOW_DAYS = 90
WAIT_MIN_SAMPLE = 20
_WAIT_CACHE_KEY = "my_work:typical_wait:entity"
_WAIT_CACHE_SECONDS = 3600
_DECISION_ACTIVITIES = ("accepted", "rejected", "changes_requested")


class InvalidCursor(ValueError):
    """The cursor was not produced by this module."""


# ── cursor ───────────────────────────────────────────────────────────────


def encode_cursor(updated_at: datetime, kind: str, pk: Any) -> str:
    raw = json.dumps([updated_at.isoformat(), kind, str(pk)])
    return base64.urlsafe_b64encode(raw.encode()).decode()


def decode_cursor(value: str) -> tuple[datetime, str, str]:
    try:
        ts, kind, pk = json.loads(base64.urlsafe_b64decode(value.encode()).decode())
        parsed = parse_datetime(ts)
        if parsed is None or kind not in KINDS:
            raise ValueError
        return parsed, kind, str(pk)
    except Exception as exc:  # any malformed cursor is a client error
        raise InvalidCursor("Invalid cursor.") from exc


def _coerce_pk(kind: str, raw: str):
    try:
        return int(raw) if kind == KIND_PHOTO else uuid.UUID(raw)
    except ValueError as exc:
        raise InvalidCursor("Invalid cursor.") from exc


def _after(qs, field: str, kind: str, cursor):
    """Rows that sort after ``cursor`` in descending ``(timestamp, kind, pk)`` order."""
    if cursor is None:
        return qs
    ts, cursor_kind, cursor_pk = cursor
    cond = Q(**{f"{field}__lt": ts})
    if kind == cursor_kind:
        cond |= Q(**{field: ts, "pk__lt": _coerce_pk(kind, cursor_pk)})
    elif kind < cursor_kind:
        cond |= Q(**{field: ts})
    return qs.filter(cond)


# ── small helpers ────────────────────────────────────────────────────────


def _ref(pk: Any) -> str:
    return str(pk).replace("-", "")[:8]


def _username(user) -> str | None:
    return getattr(user, "username", None) if user is not None else None


def _label(obj: Any) -> str:
    return str(getattr(obj, "name", None) or getattr(obj, "title", None) or obj)


def _entity_links(entity_id, stage: Stage) -> dict[str, str | None]:
    return {
        "detail": f"/contribute/my-contributions/entity/{entity_id}",
        "live": f"/knowledge/entity/view/{entity_id}"
        if stage == Stage.PUBLISHED
        else None,
        "revise": f"/contribute/entity/revise?entity={entity_id}"
        if stage in (Stage.NEEDS_YOU, Stage.NOT_ACCEPTED)
        else None,
    }


def _entity_feedback(activities) -> dict[str, Any] | None:
    for a in activities:  # newest first (Activity.Meta ordering)
        if a.activity_type in _FEEDBACK_ACTIVITIES and (a.comment or "").strip():
            return {"kind": a.activity_type, "text": a.comment, "at": a.created_at}
    return None


# ── per-family fetch + shape ─────────────────────────────────────────────


def _entities(user, cursor, n):
    from .models import Activity, CulturalEntity

    qs = _after(
        CulturalEntity.objects.filter(contributor=user),
        "updated_at",
        KIND_ENTITY,
        cursor,
    ).prefetch_related(
        Prefetch("activities", queryset=Activity.objects.select_related("user"))
    )
    return list(qs.order_by("-updated_at", "-pk")[:n])


def _entity_stage(raw_status, activities) -> Stage:
    """``pending_revision`` also covers work the contributor has already sent
    back (a revision, or a new fork): that waits for a reviewer, not for them."""
    stage = entity_stage(raw_status)
    if stage == Stage.NEEDS_YOU:
        for a in activities:  # newest first
            if a.activity_type == "changes_requested":
                break
            if a.activity_type == "revised":
                return Stage.IN_REVIEW
    return stage


def _answered_requests(entity_ids) -> set[Any]:
    """Of these ``pending_revision`` records, those already sent back to a reviewer.

    The same rule as ``_entity_stage``, for many records in one query, so the
    counts and stage filters agree with the stage each row shows.
    """
    from .models import Activity

    latest: dict[Any, str] = {}
    if entity_ids:
        for pk, event in (
            Activity.objects.filter(
                entity_id__in=entity_ids,
                activity_type__in=("changes_requested", "revised"),
            )
            .order_by("-created_at")
            .values_list("entity_id", "activity_type")
        ):
            latest.setdefault(pk, event)
    return {pk for pk, event in latest.items() if event == "revised"}


def _entity_item(e) -> dict[str, Any]:
    activities = list(e.activities.all())
    stage = _entity_stage(e.status, activities)
    return {
        "kind": KIND_ENTITY,
        "id": str(e.entity_id),
        "ref": _ref(e.entity_id),
        "title": e.name or "",
        "sentence": None,
        "category": e.category or None,
        "stage": stage.value,
        "raw_status": e.status,
        "submitted_at": e.created_at,
        "updated_at": e.updated_at,
        "latest_feedback": _entity_feedback(activities),
        "links": _entity_links(e.entity_id, stage),
        "_sort": (e.updated_at, KIND_ENTITY, e.pk),
        "_timeline": [
            {
                "event": a.activity_type,
                "at": a.created_at,
                "actor": _username(a.user),
                "note": a.comment or "",
            }
            for a in reversed(activities)
        ],
    }


def _relationships(user, cursor, n):
    from .models import RelationshipProposal

    qs = _after(
        RelationshipProposal.objects.filter(author=user),
        "updated_at",
        KIND_RELATIONSHIP,
        cursor,
    ).select_related("predicate")
    return list(qs.order_by("-updated_at", "-pk")[:n])


def _resolve_labels(proposals) -> dict[tuple[str, int], str]:
    """Names of every subject and object on the page: one query per entity type."""
    wanted: dict[str, set[int]] = defaultdict(set)
    for p in proposals:
        wanted[p.subject_entity_type.strip().lower()].add(p.subject_entity_id)
        wanted[p.object_entity_type.strip().lower()].add(p.object_entity_id)
    out: dict[tuple[str, int], str] = {}
    for model_name, ids in wanted.items():
        ct = ContentType.objects.filter(model=model_name).first()
        model = ct.model_class() if ct else None
        if model is None:
            continue
        for obj in model.objects.filter(pk__in=ids):
            out[(model_name, obj.pk)] = _label(obj)
    return out


def _relationship_item(p, labels) -> dict[str, Any]:
    stage = relationship_stage(p.status)
    subject = labels.get(
        (p.subject_entity_type.strip().lower(), p.subject_entity_id), "A record"
    )
    obj = labels.get(
        (p.object_entity_type.strip().lower(), p.object_entity_id), "another record"
    )
    sentence = f"{subject} — {p.predicate.label} — {obj}"
    feedback = None
    if (p.moderator_comment or "").strip():
        feedback = {
            "kind": "rejected" if stage == Stage.NOT_ACCEPTED else "commented",
            "text": p.moderator_comment,
            "at": p.resolved_at or p.updated_at,
        }
    return {
        "kind": KIND_RELATIONSHIP,
        "id": str(p.pk),
        "ref": _ref(p.pk),
        "title": sentence,
        "sentence": sentence,
        "category": None,
        "stage": stage.value,
        "raw_status": p.status,
        "submitted_at": p.submitted_at or p.created_at,
        "updated_at": p.updated_at,
        "latest_feedback": feedback,
        "links": {
            "detail": f"/contribute/my-contributions/relationship/{p.pk}",
            "live": None,
            # Only a draft can be edited; a decided proposal is not reopened.
            "revise": f"/contribute/relationship-proposal?id={p.pk}"
            if stage == Stage.DRAFT
            else None,
        },
        "_sort": (p.updated_at, KIND_RELATIONSHIP, p.pk),
        "_obj": p,
    }


def _datasets(user, cursor, n):
    from apps.dataset_submissions.models import DatasetSubmission

    qs = _after(
        DatasetSubmission.objects.filter(contributor=user),
        "updated_at",
        KIND_DATASET,
        cursor,
    )
    return list(qs.order_by("-updated_at", "-pk")[:n])


def _dataset_item(d) -> dict[str, Any]:
    stage = dataset_stage(d.status)
    feedback = None
    if (d.rejection_reason or "").strip():
        feedback = {"kind": "rejected", "text": d.rejection_reason, "at": d.updated_at}
    return {
        "kind": KIND_DATASET,
        "id": str(d.pk),
        "ref": _ref(d.pk),
        "title": d.title,
        "sentence": None,
        "category": None,
        "stage": stage.value,
        "raw_status": d.status,
        "submitted_at": d.created_at,
        "updated_at": d.updated_at,
        "latest_feedback": feedback,
        # The dataset pages already own the resubmit flow.
        "links": {
            "detail": f"/contribute/dataset/{d.pk}",
            "live": None,
            "revise": None,
        },
        "_sort": (d.updated_at, KIND_DATASET, d.pk),
        "_obj": d,
    }


def _photos(user, cursor, n):
    from .models import Media

    qs = _after(
        Media.objects.filter(uploaded_by=user, record_content_type__isnull=False),
        "created_at",
        KIND_PHOTO,
        cursor,
    ).select_related("cultural_entity")
    return list(qs.order_by("-created_at", "-pk")[:n])


def _published_photo_ids(photos) -> set[int]:
    """Ids of the page's photos that some published version shows (one query)."""
    from .models import PublishedVersion
    from .record_photos import ref_media_id

    if not photos:
        return set()
    wanted = {p.pk for p in photos}
    found: set[int] = set()
    rows = PublishedVersion.objects.filter(
        record_object_id__in={p.record_object_id for p in photos}
    ).values_list("media", flat=True)
    for items in rows:
        for item in items or []:
            mid = ref_media_id(item)
            if mid in wanted:
                found.add(mid)
    return found


def _photo_item(m, published_ids: set[int]) -> dict[str, Any]:
    entity = m.cultural_entity
    stage = photo_stage(
        withdrawn=m.withdrawn_at is not None,
        in_published_version=m.pk in published_ids,
        record_status=entity.status if entity is not None else "unknown",
    )
    record_name = entity.name if entity is not None else "a record"
    feedback = None
    if m.withdrawn_at is not None and (m.withdrawn_reason or "").strip():
        feedback = {
            "kind": "withdrawn",
            "text": m.withdrawn_reason,
            "at": m.withdrawn_at,
        }
    return {
        "kind": KIND_PHOTO,
        "id": str(m.pk),
        "ref": _ref(m.pk),
        "title": f"Photograph of {record_name}",
        "sentence": None,
        "category": None,
        "stage": stage.value,
        "raw_status": None,
        "submitted_at": m.created_at,
        "updated_at": m.created_at,
        "latest_feedback": feedback,
        "links": {
            "detail": f"/contribute/my-contributions/photo/{m.pk}",
            "live": f"/knowledge/entity/view/{entity.entity_id}"
            if entity is not None and stage == Stage.PUBLISHED
            else None,
            "revise": None,
        },
        "_sort": (m.created_at, KIND_PHOTO, m.pk),
        "_obj": m,
    }


# ── public API ───────────────────────────────────────────────────────────


def _public(item: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in item.items() if not k.startswith("_")}


def list_my_work(user, *, limit: int = DEFAULT_LIMIT, cursor: str | None = None):
    """Return ``(items, next_cursor)`` for ``user``'s own contributions."""
    limit = max(1, min(int(limit), MAX_LIMIT))
    parsed = decode_cursor(cursor) if cursor else None
    n = limit + 1

    proposals = _relationships(user, parsed, n)
    labels = _resolve_labels(proposals)
    photos = _photos(user, parsed, n)
    published = _published_photo_ids(photos)

    items = (
        [_entity_item(e) for e in _entities(user, parsed, n)]
        + [_relationship_item(p, labels) for p in proposals]
        + [_dataset_item(d) for d in _datasets(user, parsed, n)]
        + [_photo_item(m, published) for m in photos]
    )
    items.sort(key=lambda i: i["_sort"], reverse=True)

    page, has_more = items[:limit], len(items) > limit
    next_cursor = None
    if has_more and page:
        ts, kind, pk = page[-1]["_sort"]
        next_cursor = encode_cursor(ts, kind, pk)
    return [_public(i) for i in page], next_cursor


def _index(user, search: str = "") -> list[tuple[datetime, str, Any, Stage]]:
    """``(timestamp, kind, pk, stage)`` of every row, newest first."""
    from apps.dataset_submissions.models import DatasetSubmission

    from .models import CulturalEntity, Media, RelationshipProposal

    entities = CulturalEntity.objects.filter(contributor=user)
    datasets = DatasetSubmission.objects.filter(contributor=user)
    photos = Media.objects.filter(
        uploaded_by=user, record_content_type__isnull=False
    ).select_related("cultural_entity")
    proposals = RelationshipProposal.objects.filter(author=user)
    if search:
        entities = entities.filter(name__icontains=search)
        datasets = datasets.filter(title__icontains=search)
        photos = photos.filter(cultural_entity__name__icontains=search)
        # A proposal has no title of its own: its sentence is built from labels.
        found = list(proposals.select_related("predicate"))
        labels = _resolve_labels(found)
        needle = search.lower()
        proposal_rows = [
            (p.updated_at, p.pk, p.status)
            for p in found
            if needle in _relationship_item(p, labels)["title"].lower()
        ]
    else:
        proposal_rows = proposals.values_list("updated_at", "pk", "status")

    entity_rows = [
        (ts, pk, entity_stage(st))
        for ts, pk, st in entities.values_list("updated_at", "pk", "status")
    ]
    answered = _answered_requests(
        [pk for _ts, pk, stage in entity_rows if stage == Stage.NEEDS_YOU]
    )
    rows = [
        (ts, KIND_ENTITY, pk, Stage.IN_REVIEW if pk in answered else stage)
        for ts, pk, stage in entity_rows
    ]
    rows += [
        (ts, KIND_RELATIONSHIP, pk, relationship_stage(st))
        for ts, pk, st in proposal_rows
    ]
    rows += [
        (ts, KIND_DATASET, pk, dataset_stage(st))
        for ts, pk, st in datasets.values_list("updated_at", "pk", "status")
    ]
    photo_rows = list(photos)
    published = _published_photo_ids(photo_rows)
    for m in photo_rows:
        stage = Stage(_photo_item(m, published)["stage"])
        rows.append((m.created_at, KIND_PHOTO, m.pk, stage))
    rows.sort(key=lambda r: r[:3], reverse=True)
    return rows


def _build(rows) -> list[dict[str, Any]]:
    """Full items for index rows, in the order given."""
    from apps.dataset_submissions.models import DatasetSubmission

    from .models import Activity, CulturalEntity, Media, RelationshipProposal

    ids: dict[str, list[Any]] = defaultdict(list)
    for _ts, kind, pk, _stage in rows:
        ids[kind].append(pk)
    built: dict[tuple[str, Any], dict[str, Any]] = {}
    if ids[KIND_ENTITY]:
        for e in CulturalEntity.objects.filter(
            pk__in=ids[KIND_ENTITY]
        ).prefetch_related(
            Prefetch("activities", queryset=Activity.objects.select_related("user"))
        ):
            built[KIND_ENTITY, e.pk] = _entity_item(e)
    if ids[KIND_RELATIONSHIP]:
        proposals = list(
            RelationshipProposal.objects.filter(
                pk__in=ids[KIND_RELATIONSHIP]
            ).select_related("predicate")
        )
        labels = _resolve_labels(proposals)
        for p in proposals:
            built[KIND_RELATIONSHIP, p.pk] = _relationship_item(p, labels)
    if ids[KIND_DATASET]:
        for d in DatasetSubmission.objects.filter(pk__in=ids[KIND_DATASET]):
            built[KIND_DATASET, d.pk] = _dataset_item(d)
    if ids[KIND_PHOTO]:
        photos = list(
            Media.objects.filter(pk__in=ids[KIND_PHOTO]).select_related(
                "cultural_entity"
            )
        )
        published = _published_photo_ids(photos)
        for m in photos:
            built[KIND_PHOTO, m.pk] = _photo_item(m, published)
    return [
        _public(built[kind, pk])
        for _ts, kind, pk, _stage in rows
        if (kind, pk) in built
    ]


def page_my_work(
    user,
    *,
    limit: int = DEFAULT_LIMIT,
    offset: int = 0,
    stages: set[str] | None = None,
    search: str = "",
) -> dict[str, Any]:
    """One numbered page of ``user``'s work.

    ``count`` is the number of rows matching ``stages`` and ``search``;
    ``stage_counts`` covers every stage for the same search, so filter labels
    stay correct whichever filter is on.
    """
    limit = max(1, min(int(limit), MAX_LIMIT))
    offset = max(0, int(offset))
    rows = _index(user, search.strip())
    stage_counts: dict[str, int] = defaultdict(int)
    for row in rows:
        stage_counts[row[3].value] += 1
    if stages:
        rows = [r for r in rows if r[3].value in stages]
    return {
        "count": len(rows),
        "stage_counts": dict(stage_counts),
        "results": _build(rows[offset : offset + limit]),
    }


def get_my_work_item(user, kind: str, pk: str) -> dict[str, Any] | None:
    """One of ``user``'s own contributions with its timeline, or None.

    Someone else's contribution is indistinguishable from a missing one.
    """
    if kind not in KINDS:
        return None
    try:
        key = _coerce_pk(kind, pk)
    except InvalidCursor:
        return None

    if kind == KIND_ENTITY:
        from .models import Activity, CulturalEntity

        e = (
            CulturalEntity.objects.filter(contributor=user, pk=key)
            .prefetch_related(
                Prefetch("activities", queryset=Activity.objects.select_related("user"))
            )
            .first()
        )
        return _public_detail(_entity_item(e)) if e else None

    if kind == KIND_RELATIONSHIP:
        from .models import RelationshipProposal

        p = (
            RelationshipProposal.objects.filter(author=user, pk=key)
            .select_related("predicate")
            .prefetch_related("audit_events__actor")
            .first()
        )
        if p is None:
            return None
        item = _relationship_item(p, _resolve_labels([p]))
        item["_timeline"] = [
            {
                "event": ev.action,
                "at": ev.created_at,
                "actor": _username(ev.actor),
                "note": ev.comment or "",
            }
            for ev in p.audit_events.all()
        ]
        return _public_detail(item)

    if kind == KIND_DATASET:
        from apps.dataset_submissions.models import DatasetSubmission

        d = (
            DatasetSubmission.objects.filter(contributor=user, pk=key)
            .prefetch_related("events__actor")
            .first()
        )
        if d is None:
            return None
        item = _dataset_item(d)
        item["_timeline"] = [
            {
                "event": ev.to_status.lower(),
                "at": ev.created_at,
                "actor": _username(ev.actor),  # None means the system
                "note": ev.note or "",
            }
            for ev in d.events.all()
        ]
        return _public_detail(item)

    from .models import Media

    m = (
        Media.objects.filter(
            uploaded_by=user, pk=key, record_content_type__isnull=False
        )
        .select_related("cultural_entity")
        .first()
    )
    if m is None:
        return None
    item = _photo_item(m, _published_photo_ids([m]))
    item["_timeline"] = [
        {"event": "submitted", "at": m.created_at, "actor": _username(user), "note": ""}
    ]
    if m.withdrawn_at is not None:
        item["_timeline"].append(
            {
                "event": "withdrawn",
                "at": m.withdrawn_at,
                "actor": _username(m.withdrawn_by),
                "note": m.withdrawn_reason or "",
            }
        )
    return _public_detail(item)


def _public_detail(item: dict[str, Any]) -> dict[str, Any]:
    timeline = item.get("_timeline", [])
    out = _public(item)
    out["timeline"] = timeline
    return out


def typical_review_wait() -> dict[str, int] | None:
    """Median days from submission to a first reviewer decision, or None.

    Reads recent ``Activity`` rows of record contributions. Only records
    submitted once are counted, so a resubmission does not inflate the wait.
    Returns ``{"days": median, "sample": n}`` when at least ``WAIT_MIN_SAMPLE``
    decisions fall in the last ``WAIT_WINDOW_DAYS`` days, otherwise None.
    """
    cached = cache.get(_WAIT_CACHE_KEY, "miss")
    if cached != "miss":
        return cached

    from .models import Activity

    cutoff = timezone.now() - timedelta(days=WAIT_WINDOW_DAYS)
    decided = dict(
        Activity.objects.filter(
            activity_type__in=_DECISION_ACTIVITIES, created_at__gte=cutoff
        )
        .values("entity_id")
        .annotate(first=Min("created_at"))
        .values_list("entity_id", "first")
    )
    waits: list[float] = []
    if decided:
        submitted = (
            Activity.objects.filter(activity_type="submitted", entity_id__in=decided)
            .values("entity_id")
            .annotate(n=Count("pk"), at=Min("created_at"))
            .values_list("entity_id", "n", "at")
        )
        for entity_id, n, at in submitted:
            seconds = (decided[entity_id] - at).total_seconds()
            if n == 1 and seconds >= 0:
                waits.append(seconds / 86400)

    result = None
    if len(waits) >= WAIT_MIN_SAMPLE:
        waits.sort()
        mid = len(waits) // 2
        median = waits[mid] if len(waits) % 2 else (waits[mid - 1] + waits[mid]) / 2
        result = {"days": max(1, round(median)), "sample": len(waits)}
    cache.set(_WAIT_CACHE_KEY, result, _WAIT_CACHE_SECONDS)
    return result
