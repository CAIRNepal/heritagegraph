"""A first approval met a second rejection: an expert curator settles (feature 15)."""

from apps.cidoc_data.registry_slots import MissingEvidence
from apps.heritage_data.dual_review import (
    ACCEPT_VERDICTS,
    AwaitingSecondReview,
    status_for,
)
from apps.heritage_data.models import (
    Activity,
    CulturalEntity,
    IllegalStatusTransition,
    Notification,
    ReviewDecision,
)
from apps.heritage_data.permissions import user_authored_entity
from apps.heritage_data.reviewer_roles import active_curators
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError

from ..models import SettlementCase, SupportLog
from . import Refused
from .common import (
    FINAL_VERDICTS,
    decisions_on,
    is_curator,
    is_pending,
    revision_under_review,
)
from .interest import declared_reviewer_ids


def open_case(entity):
    """The unsettled disagreement about the text now under review, if any."""
    if not is_pending(entity):
        return None
    revision = revision_under_review(entity)
    if revision is None:
        return None
    return (
        SettlementCase.objects.filter(
            entity=entity, revision=revision, settled_at__isnull=True
        )
        .select_related("approval__reviewer", "rejection__reviewer")
        .first()
    )


def eligible_curators(entity):
    """Users who may settle: expert curators who made neither decision."""
    revision = revision_under_review(entity)
    ruled_out = set(declared_reviewer_ids(entity))
    ruled_out.update(
        decisions_on(entity, revision)
        .filter(verdict__in=FINAL_VERDICTS)
        .values_list("reviewer_id", flat=True)
    )
    return [
        role.user
        for role in active_curators()
        .exclude(user_id__in=ruled_out)
        .select_related("user")
        if not user_authored_entity(role.user, entity)
    ]


def can_settle(user, entity) -> bool:
    return (
        is_curator(user)
        and open_case(entity) is not None
        and any(u.pk == user.pk for u in eligible_curators(entity))
    )


@transaction.atomic
def hold_for_settlement(decision):
    """Keep a record pending when a second reviewer rejects a first approval.

    Call after the rejection's ``ReviewDecision`` row exists and before it is
    applied, inside the transaction that holds the entity's row lock. Returns
    the response body when the rejection must not be applied, else ``None``.
    """
    entity = decision.entity
    revision = decision.revision_reviewed
    if decision.verdict != "reject" or revision is None or not is_pending(entity):
        return None
    if not status_for(entity)["required"]:
        return None
    approval = (
        decisions_on(entity, revision)
        .filter(verdict__in=ACCEPT_VERDICTS)
        .exclude(reviewer_id__in=[entity.contributor_id, decision.reviewer_id])
        .order_by("created_at")
        .first()
    )
    if approval is None:
        return None

    SettlementCase.objects.get_or_create(
        entity=entity,
        revision=revision,
        defaults={"approval": approval, "rejection": decision},
    )
    SupportLog.objects.create(
        entity=entity, actor=decision.reviewer, kind="settlement_opened"
    )
    curators = eligible_curators(entity)
    for curator in curators:
        Notification.objects.create(
            user=curator,
            notification_type="submission_update",
            message=f'Two reviewers disagree about "{entity.name}". '
            "Your decision as expert curator is needed.",
            entity=entity,
            link=f"/curation/review/{entity.entity_id}",
        )
    detail = (
        "Your rejection is recorded. The reviewers disagree, so an expert "
        "curator will decide. The record stays in review."
        if curators
        else "Your rejection is recorded. The reviewers disagree and no expert "
        "curator is eligible to decide yet, so the record stays in review."
    )
    return {
        "status": "awaiting_settlement",
        "detail": detail,
        "eligible_curators": len(curators),
    }


def settle(request, entity_id):
    """Apply an expert curator's final decision on an open disagreement."""
    from apps.heritage_data.serializers import ReviewDecisionCreateSerializer

    from .reasons import clean_reason_code, record_reason

    code = clean_reason_code(request.data.get("reason_code"))
    with transaction.atomic():
        try:
            entity = CulturalEntity.objects.select_for_update().get(entity_id=entity_id)
        except CulturalEntity.DoesNotExist as exc:
            raise NotFound("Record not found.") from exc
        # Re-read under the lock: another curator may have settled it already.
        case = open_case(entity)
        if case is None:
            raise Refused("There is no disagreement waiting to be settled.")
        user = request.user
        if not can_settle(user, entity):
            raise PermissionDenied(
                "Only an expert curator who made neither decision can settle this."
            )

        serializer = ReviewDecisionCreateSerializer(
            data=request.data, context={"request": request, "entity": entity}
        )
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        data.pop("escalated_to", None)
        verdict = data["verdict"]
        if verdict not in ("accept", "reject"):
            raise ValidationError({"verdict": "Choose accept or reject."})
        feedback = (data.get("feedback") or "").strip()
        if not feedback:
            raise ValidationError({"feedback": "Give the reason for your decision."})

        decision = ReviewDecision.objects.create(
            entity=entity, reviewer=user, revision_reviewed=case.revision, **data
        )
        try:
            if verdict == "accept":
                entity.accept_contribution(user, feedback)
            else:
                entity.reject_contribution(user, feedback)
        except (IllegalStatusTransition, MissingEvidence) as exc:
            raise ValidationError({"detail": str(exc)}) from exc
        except AwaitingSecondReview as exc:
            raise Refused(str(exc)) from exc

        record_reason(decision, code)
        case.settlement = decision
        case.settled_at = timezone.now()
        case.save(update_fields=["settlement", "settled_at", "updated_at"])
        if data.get("conflict_handling", "not_applicable") != "not_applicable":
            entity.review_flags.filter(
                flag_type="contradiction", is_resolved=False
            ).update(is_resolved=True, resolved_by=user, resolved_at=timezone.now())
            Activity.objects.create(
                entity=entity,
                user=user,
                activity_type="conflict_resolved",
                comment=data.get("reconciliation_note", ""),
            )
        SupportLog.objects.create(
            entity=entity, actor=user, kind="settled", detail={"verdict": verdict}
        )
        outcome = "accepted" if verdict == "accept" else "rejected"
        Notification.objects.create(
            user=entity.contributor,
            actor=user,
            notification_type="review_decision",
            message=f'Your contribution "{entity.name}" has been {outcome} by an '
            f"expert curator. Feedback: {feedback[:200]}",
            entity=entity,
            link=f"/contribute/my-contributions/entity/{entity.entity_id}",
        )
        for reviewer in (case.approval.reviewer, case.rejection.reviewer):
            Notification.objects.create(
                user=reviewer,
                actor=user,
                notification_type="review_decision",
                message=f'An expert curator {outcome} "{entity.name}".',
                entity=entity,
                link=f"/curation/review/{entity.entity_id}",
            )
    return decision
