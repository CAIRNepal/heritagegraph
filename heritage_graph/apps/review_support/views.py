"""Endpoints under ``/api/v1/data/review-support/``. Rules live in ``services``."""

from apps.heritage_data.models import CulturalEntity, ReviewDecision
from apps.heritage_data.permissions import (
    IsCommunityReviewer,
    scope_entities_for_user,
)
from django.shortcuts import get_object_or_404
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from .list_serializers import annotate_decisions
from .models import DecisionReason, InterestDeclaration, SettlementCase
from .permissions import IsActiveExpertCurator, IsDecisionAuthor
from .services import alerts, blind, claims, escalation, interest, reasons, settlement
from .services.common import (
    decisions_on,
    display_name,
    is_accepted,
    is_curator,
    is_pending,
    person,
    revision_under_review,
)
from .services.decisions import can_decide

REVIEWERS = [permissions.IsAuthenticated, IsCommunityReviewer]


class RecordView(APIView):
    """A view about one record the caller is allowed to read."""

    permission_classes = REVIEWERS

    def get_entity(self):
        records = scope_entities_for_user(
            CulturalEntity.objects.all(), self.request.user
        )
        return get_object_or_404(records, entity_id=self.kwargs["entity_id"])


def _decision(row) -> dict:
    return {
        "id": str(row.pk),
        "reviewer": person(row.reviewer),
        "verdict": row.verdict,
        "feedback": row.feedback,
        "internal_note": row.internal_note,
        "created_at": row.created_at,
    }


def _settlement(entity, user, hidden):
    case = settlement.open_case(entity)
    if case is None:
        return None
    eligible = settlement.eligible_curators(entity)
    mine = any(u.pk == user.pk for u in eligible)
    sides = []
    # Only to those no longer blind: the two reviewers and an eligible curator.
    if not hidden:
        rows = [case.approval, case.rejection]
        sides = annotate_decisions(rows, [_decision(r) for r in rows])
        if mine:
            for row, side in zip(rows, sides):
                side["claims"] = claims.checks_for(entity, row.reviewer)
    return {
        "can_settle": mine,
        "eligible_curators": len(eligible),
        "decisions": sides,
        "needs_conflict_handling": entity.review_flags.filter(
            flag_type="contradiction", is_resolved=False
        ).exists(),
    }


class SupportSummaryView(RecordView):
    """Everything this app knows about one record, for the viewer."""

    def get(self, request, entity_id):
        entity = self.get_entity()
        user = request.user
        revision = revision_under_review(entity)
        hidden = blind.hidden_authors(entity, user)
        mine = InterestDeclaration.objects.filter(
            entity=entity, reviewer=user, withdrawn_at__isnull=True
        ).first()
        allowed, code, detail = can_decide(user, entity)
        asked = (
            decisions_on(entity, revision)
            .filter(verdict="escalate", escalated_to__isnull=False)
            .select_related("reviewer", "escalated_to")
            .order_by("-created_at")
            if revision
            else []
        )
        body = {
            "entity_id": str(entity.entity_id),
            "name": entity.name,
            "pending": is_pending(entity),
            "accepted": is_accepted(entity),
            "viewer_is_author": entity.contributor_id == user.pk,
            "declaration": mine
            and {"reason": mine.reason, "created_at": mine.created_at},
            "can_decide": {"allowed": allowed, "code": code, "detail": detail},
            "blind": {
                "first_review_hidden": bool(hidden),
                "approvals_count": len(hidden),
            },
            "settlement": _settlement(entity, user, hidden),
            "escalations": [
                {
                    "sender": person(d.reviewer),
                    "expert": person(d.escalated_to),
                    "question": d.internal_note or d.feedback,
                    "created_at": d.created_at,
                    "to_me": d.escalated_to_id == user.pk,
                }
                for d in asked
            ],
            "following": alerts.is_following(user, entity),
        }
        if is_curator(user):
            # Reasons are for the person who declared and for expert curators.
            body["declarations"] = [
                {
                    "reviewer": person(d.reviewer),
                    "reason": d.reason,
                    "created_at": d.created_at,
                    "withdrawn_at": d.withdrawn_at,
                }
                for d in InterestDeclaration.objects.filter(
                    entity=entity
                ).select_related("reviewer")
            ]
        return Response(body)


class InterestView(RecordView):
    def post(self, request, entity_id):
        row = interest.declare(
            request.user, self.get_entity(), str(request.data.get("reason") or "")
        )
        return Response(
            {"reason": row.reason, "created_at": row.created_at},
            status=status.HTTP_201_CREATED,
        )

    def delete(self, request, entity_id):
        interest.withdraw(request.user, self.get_entity())
        return Response(status=status.HTTP_204_NO_CONTENT)


class ExpertListView(RecordView):
    def get(self, request, entity_id):
        rows = escalation.expert_candidates(
            self.get_entity(), request.user, request.query_params.get("area", "")
        )
        return Response(
            [
                {
                    "id": str(r.user_id),
                    "name": display_name(r.user),
                    "role": r.role,
                    "expertise_areas": r.expertise_areas or [],
                }
                for r in rows
            ]
        )


class EscalationView(RecordView):
    def post(self, request, entity_id):
        entity = self.get_entity()
        decision = escalation.escalate(
            request.user,
            entity.entity_id,
            request.data.get("expert_id"),
            request.data.get("question"),
        )
        return Response({"id": str(decision.pk)}, status=status.HTTP_201_CREATED)


class ClaimCheckView(RecordView):
    def _body(self, entity, checks):
        revision = revision_under_review(entity)
        return {
            "revision_id": revision and str(revision.pk),
            "checks": checks,
        }

    def get(self, request, entity_id):
        entity = self.get_entity()
        return Response(self._body(entity, claims.checks_for(entity, request.user)))

    def put(self, request, entity_id):
        entity = self.get_entity()
        saved = claims.save_checks(
            entity,
            request.user,
            request.data.get("revision_id"),
            request.data.get("checks"),
        )
        return Response(self._body(entity, saved))


class ReasonListView(RecordView):
    """The decisions the viewer may see, each with its reason code."""

    def get(self, request, entity_id):
        rows = blind.visible_decisions(
            ReviewDecision.objects.filter(entity=self.get_entity())
            .select_related("reviewer", "entity")
            .order_by("-created_at"),
            request.user,
        )
        out = [
            {
                "id": str(r.pk),
                "reviewer": person(r.reviewer),
                "verdict": r.verdict,
                "created_at": r.created_at,
                "mine": r.reviewer_id == request.user.pk,
            }
            for r in rows
        ]
        return Response(annotate_decisions(rows, out))


class DecisionReasonView(APIView):
    permission_classes = [*REVIEWERS, IsDecisionAuthor]

    def put(self, request, decision_id):
        decision = get_object_or_404(ReviewDecision, pk=decision_id)
        self.check_object_permissions(request, decision)
        code = reasons.clean_reason_code(request.data.get("reason_code"))
        if code:
            reasons.record_reason(decision, code)
        else:
            DecisionReason.objects.filter(decision=decision).delete()
        return Response({"reason_code": code or None})


class SettlementView(RecordView):
    permission_classes = [*REVIEWERS, IsActiveExpertCurator]

    def post(self, request, entity_id):
        decision = settlement.settle(request, self.get_entity().entity_id)
        return Response(
            {"id": str(decision.pk), "verdict": decision.verdict},
            status=status.HTTP_201_CREATED,
        )


class FollowView(RecordView):
    def post(self, request, entity_id):
        alerts.follow(request.user, self.get_entity())
        return Response({"following": True}, status=status.HTTP_201_CREATED)

    def delete(self, request, entity_id):
        alerts.unfollow(request.user, self.get_entity())
        return Response({"following": False})


class AssignedView(APIView):
    """Records waiting on this reviewer by name: asked about, or to settle."""

    permission_classes = REVIEWERS

    def get(self, request):
        user = request.user
        records = scope_entities_for_user(CulturalEntity.objects.all(), user)
        asked = []
        for entity in escalation.escalated_to_me(records, user).order_by("name"):
            row = (
                ReviewDecision.objects.filter(
                    entity=entity, verdict="escalate", escalated_to=user
                )
                .select_related("reviewer")
                .order_by("-created_at")
                .first()
            )
            asked.append(
                {
                    "entity_id": str(entity.entity_id),
                    "name": entity.name,
                    "sender": person(row.reviewer),
                    "question": row.internal_note or row.feedback,
                    "created_at": row.created_at,
                }
            )
        disputed = [
            {"entity_id": str(e.entity_id), "name": e.name}
            for e in records.filter(
                pk__in=SettlementCase.objects.filter(settled_at__isnull=True).values(
                    "entity_id"
                )
            ).order_by("name")
            if settlement.can_settle(user, e)
        ]
        return Response({"escalated": asked, "to_settle": disputed})
