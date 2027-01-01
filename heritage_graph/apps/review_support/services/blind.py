"""Blind second review (feature 13).

While a sensitive record waits for its second review, a reviewer who has not
recorded their own verdict may learn that a first review exists, but not its
verdict, feedback or author. Escalation questions stay visible.
"""

from apps.heritage_data.dual_review import ACCEPT_VERDICTS, status_for
from apps.heritage_data.models import CulturalEntity, ReviewDecision
from apps.heritage_data.permissions import can_curate_qr
from apps.heritage_data.review_queue import PENDING_STATUSES
from django.db.models import Q

from .common import FINAL_VERDICTS, decisions_on, revision_under_review
from .settlement import can_settle

# What a first review leaves in the history contributors and reviewers read.
_REVIEW_ACTIVITIES = (
    "commented",
    "changes_requested",
    "conflict_resolved",
    "accepted",
    "rejected",
)


def hidden_authors(entity, user) -> frozenset:
    """Ids of the first reviewers whose review ``user`` must not see yet."""
    if entity.status not in PENDING_STATUSES:
        return frozenset()
    signed_in = bool(user and user.is_authenticated)
    # Only someone who could be the second reviewer needs to be kept blind.
    if signed_in and not can_curate_qr(user):
        return frozenset()
    revision = revision_under_review(entity)
    if revision is None:
        return frozenset()
    decisions = decisions_on(entity, revision)
    authors = set(
        decisions.filter(verdict__in=ACCEPT_VERDICTS)
        .exclude(reviewer_id=entity.contributor_id)
        .values_list("reviewer_id", flat=True)
    )
    if not authors:
        return frozenset()
    if signed_in and (
        decisions.filter(reviewer=user, verdict__in=FINAL_VERDICTS).exists()
        or can_settle(user, entity)
    ):
        return frozenset()
    if not status_for(entity)["required"]:
        return frozenset()
    return frozenset(authors)


def is_blind(entity, user) -> bool:
    return bool(hidden_authors(entity, user))


class _Cache:
    """One lookup per record while filtering a list."""

    def __init__(self, user):
        self.user = user
        self._seen = {}

    def get(self, entity):
        if entity.pk not in self._seen:
            self._seen[entity.pk] = hidden_authors(entity, self.user)
        return self._seen[entity.pk]


def _hidden_decision(row, hidden) -> bool:
    if row.reviewer_id not in hidden or row.verdict == "escalate":
        return False
    revision = revision_under_review(row.entity)
    return row.revision_reviewed_id == revision.pk


def _hidden_activity(row, hidden) -> bool:
    return (
        row.user_id in hidden
        and row.activity_type in _REVIEW_ACTIVITIES
        and row.created_at >= revision_under_review(row.entity).created_at
    )


def visible_decisions(rows, user) -> list:
    cache = _Cache(user)
    return [r for r in rows if not _hidden_decision(r, cache.get(r.entity))]


def visible_activities(rows, user) -> list:
    cache = _Cache(user)
    return [r for r in rows if not _hidden_activity(r, cache.get(r.entity))]


def _contested_entities():
    """Pending records that have at least one approval: the only blind ones."""
    return CulturalEntity.objects.filter(
        status__in=PENDING_STATUSES,
        pk__in=ReviewDecision.objects.filter(verdict__in=ACCEPT_VERDICTS).values(
            "entity_id"
        ),
    )


def hide_blind_decisions(queryset, user):
    """A ``ReviewDecision`` queryset without what ``user`` may not see."""
    for entity in _contested_entities():
        hidden = hidden_authors(entity, user)
        if hidden:
            queryset = queryset.exclude(
                Q(
                    entity=entity,
                    reviewer_id__in=hidden,
                    revision_reviewed=revision_under_review(entity),
                )
                & ~Q(verdict="escalate")
            )
    return queryset


def hide_blind_activities(queryset, user):
    """An ``Activity`` queryset without what ``user`` may not see."""
    for entity in _contested_entities():
        hidden = hidden_authors(entity, user)
        if hidden:
            queryset = queryset.exclude(
                entity=entity,
                user_id__in=hidden,
                activity_type__in=_REVIEW_ACTIVITIES,
                created_at__gte=revision_under_review(entity).created_at,
            )
    return queryset


def redact_dual_review(entity, user, data: dict) -> dict:
    """``dual_review.status_for`` without the first reviewer's name."""
    hidden = hidden_authors(entity, user)
    if not hidden:
        return data
    return {
        **data,
        "approvals": [],
        "approvals_count": len(data.get("approvals") or []),
        "first_review_hidden": True,
    }


def redact_notification(notification, data: dict, user) -> dict:
    """Take the actor off a notification that would name a first reviewer."""
    entity = notification.entity
    if entity and notification.actor_id in hidden_authors(entity, user):
        return {**data, "actor_username": None, "actor_display_name": None}
    return data
