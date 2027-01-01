"""Reviewer workflow records kept beside the review tables, never inside them."""

import uuid

from django.conf import settings
from django.db import models
from django.db.models import Q

ENTITY = "heritage_data.CulturalEntity"


class SupportModel(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class InterestDeclaration(SupportModel):
    """A reviewer saying they are connected to a record and will not decide it."""

    entity = models.ForeignKey(
        ENTITY, on_delete=models.CASCADE, related_name="interest_declarations"
    )
    reviewer = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+"
    )
    reason = models.TextField(blank=True)
    withdrawn_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "review_support_declaration"
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["entity", "reviewer"],
                condition=Q(withdrawn_at__isnull=True),
                name="review_support_one_active_declaration",
            )
        ]


class SupportLog(SupportModel):
    """Append-only history of declarations, escalations and settlements.

    Kept apart from ``Activity``, which contributors can read.
    """

    entity = models.ForeignKey(ENTITY, on_delete=models.CASCADE, related_name="+")
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+"
    )
    kind = models.CharField(max_length=40)
    detail = models.JSONField(default=dict, blank=True)

    class Meta:
        db_table = "review_support_log"
        ordering = ["-created_at"]


class ClaimCheck(SupportModel):
    SUPPORTED = "supported"
    UNSUPPORTED = "unsupported"
    NOT_CHECKED = "not_checked"
    STATES = [
        (SUPPORTED, "Supported"),
        (UNSUPPORTED, "Unsupported"),
        (NOT_CHECKED, "Not checked"),
    ]

    entity = models.ForeignKey(ENTITY, on_delete=models.CASCADE, related_name="+")
    revision = models.ForeignKey(
        "heritage_data.Revision", on_delete=models.CASCADE, related_name="+"
    )
    reviewer = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+"
    )
    claim_key = models.CharField(max_length=120)
    state = models.CharField(max_length=20, choices=STATES)

    class Meta:
        db_table = "review_support_claim_check"
        ordering = ["claim_key"]
        constraints = [
            models.UniqueConstraint(
                fields=["revision", "reviewer", "claim_key"],
                name="review_support_one_check_per_claim",
            )
        ]


class DecisionReason(SupportModel):
    CODES = [
        ("no_source", "No source"),
        ("source_unsupported", "Source does not support this"),
        ("dating_unclear", "Dating unclear"),
        ("possible_duplicate", "Possible duplicate"),
        ("sensitive_content", "Sensitive content"),
        ("other", "Other"),
    ]

    decision = models.OneToOneField(
        "heritage_data.ReviewDecision",
        on_delete=models.CASCADE,
        related_name="support_reason",
    )
    code = models.CharField(max_length=30, choices=CODES)

    class Meta:
        db_table = "review_support_decision_reason"
        ordering = ["-created_at"]


class SettlementCase(SupportModel):
    """A first approval met a second reviewer's rejection."""

    entity = models.ForeignKey(
        ENTITY, on_delete=models.CASCADE, related_name="settlement_cases"
    )
    revision = models.ForeignKey(
        "heritage_data.Revision", on_delete=models.CASCADE, related_name="+"
    )
    approval = models.ForeignKey(
        "heritage_data.ReviewDecision", on_delete=models.CASCADE, related_name="+"
    )
    rejection = models.ForeignKey(
        "heritage_data.ReviewDecision", on_delete=models.CASCADE, related_name="+"
    )
    settlement = models.ForeignKey(
        "heritage_data.ReviewDecision",
        on_delete=models.CASCADE,
        related_name="+",
        null=True,
        blank=True,
    )
    settled_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "review_support_settlement"
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["entity", "revision"],
                name="review_support_one_case_per_revision",
            )
        ]


class RecordFollow(SupportModel):
    entity = models.ForeignKey(ENTITY, on_delete=models.CASCADE, related_name="+")
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+"
    )

    class Meta:
        db_table = "review_support_follow"
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["entity", "user"], name="review_support_one_follow"
            )
        ]


class AlertDelivery(SupportModel):
    """One row per (follower, flag), so an event notifies at most once."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+"
    )
    flag = models.ForeignKey(
        "heritage_data.ReviewFlag", on_delete=models.CASCADE, related_name="+"
    )

    class Meta:
        db_table = "review_support_alert_delivery"
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["user", "flag"], name="review_support_one_alert_per_event"
            )
        ]
