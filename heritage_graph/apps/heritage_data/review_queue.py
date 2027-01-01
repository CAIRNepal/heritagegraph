"""What is waiting for a reviewer, for how long, and whose turn it is.

One definition of each queue, used by the queue list, its tab counts and the
reviewer dashboard, so a count can never disagree with the list behind it.

``pending_revision`` covers two opposite situations: a record sent back to its
contributor, and a record whose contributor has answered. ``my_work`` already
tells them apart for contributors; the same rule is used here.
"""

from __future__ import annotations

from datetime import datetime, timedelta

from django.db.models import Exists, OuterRef, Q, QuerySet, Subquery
from django.db.models.functions import Coalesce
from django.utils import timezone

from .contribution_stage import Stage
from .my_work import _entity_stage

PENDING_STATUSES = ("pending_review", "pending_revision")
LONG_WAIT_DAYS = 14
_SUBMISSION_ACTIVITIES = ("submitted", "revised")

NEW = "new"
WAITING_ON_CONTRIBUTOR = "waiting_on_contributor"
RESUBMITTED = "resubmitted"
REVISED = "revised"


# ── one record ───────────────────────────────────────────────────────────


def review_state(entity) -> str | None:
    """Whose turn it is; ``None`` once the record is no longer pending."""
    if entity.status not in PENDING_STATUSES:
        return None
    if entity.status == "pending_review":
        return NEW
    activities = list(entity.activities.all())  # newest first
    if _entity_stage(entity.status, activities) == Stage.NEEDS_YOU:
        return WAITING_ON_CONTRIBUTOR
    sent_back = any(a.activity_type == "changes_requested" for a in activities)
    return RESUBMITTED if sent_back else REVISED


def submitted_at(entity) -> datetime:
    """When the contributor last handed the record to reviewers."""
    for a in entity.activities.all():  # newest first
        if a.activity_type in _SUBMISSION_ACTIVITIES:
            return a.created_at
    return entity.created_at


def state_since(entity) -> datetime:
    """When the current turn began: sent back, or (re)submitted."""
    if review_state(entity) == WAITING_ON_CONTRIBUTOR:
        for a in entity.activities.all():
            if a.activity_type == "changes_requested":
                return a.created_at
    return submitted_at(entity)


def days_in_review(entity) -> int:
    """Whole days a reviewer has kept this record waiting (0 when none has)."""
    if review_state(entity) in (None, WAITING_ON_CONTRIBUTOR):
        return 0
    return max(0, (timezone.now() - submitted_at(entity)).days)


def _revision_under_review(entity):
    return entity.current_revision or entity.get_latest_revision()


def _decisions_on_current_revision(entity):
    """Decisions on the text now under review, newest first."""
    revision = _revision_under_review(entity)
    since = submitted_at(entity)
    decisions = sorted(
        entity.review_decisions.all(), key=lambda d: d.created_at, reverse=True
    )
    for d in decisions:
        if d.revision_reviewed_id is None:
            # Older rows name no revision; the date says which text they saw.
            if d.created_at >= since:
                yield d
        elif revision is not None and d.revision_reviewed_id == revision.pk:
            yield d


def viewer_verdict(entity, user) -> str | None:
    """What ``user`` last decided on the text now under review."""
    if user is None or not user.is_authenticated:
        return None
    for d in _decisions_on_current_revision(entity):
        if d.reviewer_id == user.pk:
            return d.verdict
    return None


def awaiting_second_review(entity) -> bool:
    """One reviewer approved this text and a second must before it is published."""
    from .dual_review import ACCEPT_VERDICTS

    return entity.status in PENDING_STATUSES and any(
        d.verdict in ACCEPT_VERDICTS and d.reviewer_id != entity.contributor_id
        for d in _decisions_on_current_revision(entity)
    )


def is_open_to(entity, user) -> bool:
    """True when this reviewer can usefully decide the record now."""
    from .permissions import user_authored_entity

    return (
        review_state(entity) not in (None, WAITING_ON_CONTRIBUTOR)
        and not user_authored_entity(user, entity)
        and viewer_verdict(entity, user) is None
    )


def names_a_source(entity) -> bool:
    """Whether acceptance will find evidence (see ``require_evidence``)."""
    revision = _revision_under_review(entity)
    data = revision.data if revision is not None else None
    data = data if isinstance(data, dict) else {}
    if data.get("source") or str(data.get("source_citation") or "").strip():
        return True
    if "source" in data and "source_citation" in data:
        return False
    # The revision does not touch the source, so the record's own one stands.
    from .models import _resolve_linked_cidoc_instance

    record = _resolve_linked_cidoc_instance(entity)
    return bool(
        getattr(record, "source_id", None)
        or str(getattr(record, "source_citation", "") or "").strip()
    )


# ── querysets ────────────────────────────────────────────────────────────


def pending_entities() -> QuerySet:
    from .models import CulturalEntity

    return CulturalEntity.objects.filter(status__in=PENDING_STATUSES)


def waiting_longer_than(qs: QuerySet, days: int) -> QuerySet:
    """Records a reviewer has kept waiting for more than ``days`` days."""
    from .models import Activity

    history = Activity.objects.filter(entity=OuterRef("pk")).order_by("-created_at")
    return qs.annotate(
        _submitted_at=Coalesce(
            Subquery(
                history.filter(activity_type__in=_SUBMISSION_ACTIVITIES).values(
                    "created_at"
                )[:1]
            ),
            "created_at",
        ),
        _last_turn=Subquery(
            history.filter(activity_type__in=("changes_requested", "revised")).values(
                "activity_type"
            )[:1]
        ),
    ).filter(
        Q(status="pending_review") | Q(_last_turn="revised"),
        _submitted_at__lte=timezone.now() - timedelta(days=days),
    )


def filter_queue(qs: QuerySet, queue: str) -> QuerySet:
    """Narrow pending records to one tab. An unknown name means every record."""
    from .models import ReviewFlag

    open_flags = ReviewFlag.objects.filter(entity=OuterRef("pk"), is_resolved=False)
    if queue == "new_claims":
        return qs.filter(status="pending_review", review_decisions__isnull=True)
    if queue == "conflicts":
        return qs.filter(Exists(open_flags.filter(flag_type="contradiction")))
    if queue == "flagged":
        return qs.filter(Exists(open_flags.exclude(flag_type="contradiction")))
    if queue == "expiring":
        return waiting_longer_than(qs, LONG_WAIT_DAYS)
    return qs


def queue_counts() -> dict[str, int]:
    base = pending_entities()
    counts = {
        name: filter_queue(base, name).count()
        for name in ("new_claims", "conflicts", "flagged", "expiring")
    }
    counts["total"] = base.count()
    return counts
