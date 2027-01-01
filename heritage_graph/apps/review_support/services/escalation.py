"""Asking a named expert about a record (feature 12)."""

from apps.heritage_data.dual_review import ACCEPT_VERDICTS, status_for
from apps.heritage_data.models import (
    Activity,
    CulturalEntity,
    Notification,
    ReviewDecision,
    ReviewerRole,
)
from apps.heritage_data.permissions import user_authored_entity
from apps.heritage_data.review_queue import PENDING_STATUSES
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import Q
from rest_framework.exceptions import NotFound, ValidationError

from ..models import SupportLog
from . import Refused
from .common import (
    FINAL_VERDICTS,
    decisions_on,
    display_name,
    is_pending,
    revision_under_review,
)
from .decisions import ensure_can_decide
from .interest import declared_reviewer_ids, exclude_declared


def expert_candidates(entity, sender, area=""):
    """Active reviewers who may be asked about ``entity``."""
    roles = (
        ReviewerRole.objects.filter(is_active=True, user__is_active=True)
        .exclude(user_id=sender.pk)
        .exclude(user_id__in=declared_reviewer_ids(entity))
        .select_related("user")
        .order_by("user__username")
    )
    area = area.strip().lower()
    return [
        role
        for role in roles
        if not user_authored_entity(role.user, entity)
        and (
            not area or any(area in str(a).lower() for a in role.expertise_areas or [])
        )
    ]


def validate_escalation(sender, entity, expert) -> None:
    """Every rule on who may be asked; also for the decide route's ``escalated_to``."""
    ensure_can_decide(sender, entity)
    if not is_pending(entity):
        raise Refused("This record is no longer waiting for review.")
    revision = revision_under_review(entity)
    if (
        status_for(entity)["required"]
        and decisions_on(entity, revision)
        .filter(reviewer=sender, verdict__in=ACCEPT_VERDICTS)
        .exists()
    ):
        # The expert may be the second reviewer, who must not learn our view.
        raise Refused(
            "Your approval is recorded and a second reviewer reviews it blind, "
            "so you cannot escalate this record."
        )
    if expert is None:
        return
    if not any(r.user_id == expert.pk for r in expert_candidates(entity, sender)):
        raise ValidationError(
            {
                "escalated_to": "Choose an active reviewer who is not you, not the "
                "contributor and has not declared an interest."
            }
        )


@transaction.atomic
def escalate(sender, entity_id, expert_id, question) -> ReviewDecision:
    try:
        entity = CulturalEntity.objects.select_for_update().get(entity_id=entity_id)
    except CulturalEntity.DoesNotExist as exc:
        raise NotFound("Record not found.") from exc
    question = (question or "").strip()
    if not question:
        raise ValidationError({"question": "Write the question for the expert."})
    try:
        expert = get_user_model().objects.filter(pk=expert_id).first()
    except (ValueError, TypeError, DjangoValidationError):  # not a UUID
        expert = None
    if expert is None:
        raise ValidationError({"expert_id": "Choose an expert."})
    validate_escalation(sender, entity, expert)

    revision = revision_under_review(entity)
    if ReviewDecision.objects.filter(
        entity=entity,
        revision_reviewed=revision,
        reviewer=sender,
        verdict="escalate",
        escalated_to=expert,
    ).exists():
        raise Refused("You have already asked this expert about this revision.")
    decision = ReviewDecision.objects.create(
        entity=entity,
        reviewer=sender,
        revision_reviewed=revision,
        verdict="escalate",
        escalated_to=expert,
        # Not ``feedback``: the question is for reviewers, not the contributor.
        internal_note=question,
    )
    Activity.objects.create(
        entity=entity,
        user=sender,
        activity_type="escalated",
        comment="Escalated to an expert reviewer.",
    )
    SupportLog.objects.create(
        entity=entity,
        actor=sender,
        kind="escalated",
        detail={"expert": expert.username},
    )
    notify_expert(decision)
    return decision


def notify_expert(decision) -> None:
    if decision.escalated_to_id is None:
        return
    Notification.objects.create(
        user=decision.escalated_to,
        actor=decision.reviewer,
        notification_type="submission_update",
        message=f"{display_name(decision.reviewer)} asked for your view on "
        f'"{decision.entity.name}".',
        entity=decision.entity,
        link=f"/curation/review/{decision.entity.entity_id}",
    )


def escalated_to_me(queryset, user):
    """Pending records someone asked ``user`` about and they have not decided."""
    asked = ReviewDecision.objects.filter(escalated_to=user, verdict="escalate")
    decided = ReviewDecision.objects.filter(
        reviewer=user, verdict__in=(*FINAL_VERDICTS, "request_changes")
    )
    # A decision answers the question only if it is on the same text.
    answered = Q()
    for entity_id, revision_id in decided.values_list(
        "entity_id", "revision_reviewed_id"
    ):
        answered |= Q(entity_id=entity_id, revision_reviewed_id=revision_id)
    if answered:
        asked = asked.exclude(answered)
    return exclude_declared(
        queryset.filter(status__in=PENDING_STATUSES, pk__in=asked.values("entity_id")),
        user,
    )
