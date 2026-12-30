"""Dataset submission (Turtle upload -> review -> publish) models.

``DatasetSubmission.status`` may only be changed through
``apps.dataset_submissions.transitions.transition``; ``save()`` refuses any
other status change. ``DatasetSubmissionEvent`` is append-only.
"""

from __future__ import annotations

import uuid

from django.conf import settings
from django.db import models


class SubmissionStatus(models.TextChoices):
    SUBMITTED = "SUBMITTED", "Submitted"
    VALIDATION_FAILED = "VALIDATION_FAILED", "Failed validation"
    PENDING_REVIEW = "PENDING_REVIEW", "Waiting for review"
    CHANGES_REQUESTED = "CHANGES_REQUESTED", "Changes requested"
    REJECTED = "REJECTED", "Rejected"
    APPROVED = "APPROVED", "Approved"
    IMPORTED = "IMPORTED", "Imported"
    IMPORT_FAILED = "IMPORT_FAILED", "Import failed"


# A file's bytes may be in at most one submission in these statuses (duplicate check).
# VALIDATION_FAILED, CHANGES_REQUESTED and REJECTED are terminal, so resubmitting corrected bytes (or the
# same bytes after a rejection) stays possible.
LIVE_STATUSES = [
    SubmissionStatus.SUBMITTED,
    SubmissionStatus.PENDING_REVIEW,
    SubmissionStatus.APPROVED,
    SubmissionStatus.IMPORTED,
    SubmissionStatus.IMPORT_FAILED,
]


class DatasetSubmission(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    contributor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="dataset_submissions",
    )
    title = models.CharField(max_length=300)
    description = models.TextField(blank=True)
    institution = models.CharField(max_length=300)
    licence = models.URLField(max_length=200)
    rights_statement = models.TextField(blank=True)
    # ISO 3166-1 alpha-2 country of the records; copied to each catalog row on import.
    country = models.CharField(max_length=2, blank=True, default="")
    contains_sensitive = models.BooleanField(default=False)

    original_filename = models.CharField(max_length=255, blank=True)  # display only
    storage_key = models.CharField(max_length=300, blank=True)
    sha256 = models.CharField(max_length=64, db_index=True)
    size_bytes = models.PositiveBigIntegerField(default=0)

    status = models.CharField(
        max_length=20,
        choices=SubmissionStatus.choices,
        default=SubmissionStatus.SUBMITTED,
        db_index=True,
    )
    validation_report = models.JSONField(default=dict, blank=True)
    triple_count = models.PositiveIntegerField(null=True, blank=True)
    subject_count = models.PositiveIntegerField(null=True, blank=True)
    graph_iri = models.CharField(max_length=500, blank=True)
    rejection_reason = models.TextField(blank=True)
    # [{"subject": iri, "property": iri, "comment": text}] from "request changes".
    review_comments = models.JSONField(default=list, blank=True)
    # {"review_summary"|"evidence"|"rights": {filename, size, sha256, storage_key}}.
    # For moderators and the uploader only; never imported into the graph.
    attachments = models.JSONField(default=dict, blank=True)
    resubmission_of = models.ForeignKey(
        "self",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="resubmissions",
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        db_table = "dataset_submission"
        constraints = [
            models.UniqueConstraint(
                fields=["sha256"],
                condition=models.Q(status__in=LIVE_STATUSES),
                name="uniq_live_dataset_sha256",
            )
        ]

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._loaded_status = None if self._state.adding else self.status
        self._status_write_ok = False

    def save(self, *args, **kwargs):
        if (
            not self._state.adding
            and not self._status_write_ok
            and self.status != self._loaded_status
        ):
            raise RuntimeError(
                "DatasetSubmission.status can only be changed via transitions.transition()."
            )
        super().save(*args, **kwargs)
        self._loaded_status = self.status

    def __str__(self) -> str:
        return f"{self.title} [{self.status}]"


class _AppendOnlyQuerySet(models.QuerySet):
    def update(self, **kwargs):
        raise RuntimeError("DatasetSubmissionEvent is append-only.")

    def delete(self):
        raise RuntimeError("DatasetSubmissionEvent is append-only.")

    def bulk_update(self, *args, **kwargs):
        raise RuntimeError("DatasetSubmissionEvent is append-only.")


class DatasetSubmissionEvent(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    submission = models.ForeignKey(
        DatasetSubmission, on_delete=models.PROTECT, related_name="events"
    )
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="+",
    )  # null = system
    from_status = models.CharField(max_length=20, blank=True)  # blank = creation
    to_status = models.CharField(max_length=20, choices=SubmissionStatus.choices)
    note = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    objects = _AppendOnlyQuerySet.as_manager()

    class Meta:
        ordering = ["created_at"]
        db_table = "dataset_submission_event"

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise RuntimeError("DatasetSubmissionEvent is append-only.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise RuntimeError("DatasetSubmissionEvent is append-only.")


class DatasetCreatedRow(models.Model):
    """A catalog row that a submission's sync created (not merely updated).

    Written by ``catalog_sync`` at creation time. Submissions imported before
    this table existed have no rows here; the unpublish command then treats
    every row of such a submission as "updated, leave alone".
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    submission = models.ForeignKey(
        DatasetSubmission, on_delete=models.PROTECT, related_name="created_rows"
    )
    content_type = models.ForeignKey("contenttypes.ContentType", on_delete=models.CASCADE)
    object_id = models.CharField(max_length=64)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["created_at"]
        db_table = "dataset_submission_created_row"
        constraints = [
            models.UniqueConstraint(
                fields=["submission", "content_type", "object_id"],
                name="uniq_dataset_created_row",
            )
        ]


class DatasetAssertionSupport(models.Model):
    """A dataset states the link an assertion records.

    One link has one assertion row, attributed to one dataset. This table holds
    every dataset that states it, so withdrawing one does not take the link from
    another, and a link a withdrawal retired can be told from one a curator
    retired.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    submission = models.ForeignKey(
        DatasetSubmission, on_delete=models.PROTECT, related_name="assertion_supports"
    )
    assertion = models.ForeignKey(
        "cidoc_data.HeritageAssertion",
        on_delete=models.CASCADE,
        related_name="dataset_supports",
    )
    #: Set when the dataset is withdrawn; its statement no longer counts.
    withdrawn_at = models.DateTimeField(null=True, blank=True)
    #: The withdrawal is what retired the assertion. Cleared once it is accepted
    #: again, so a later retirement by a curator stands.
    retired_assertion = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["created_at"]
        db_table = "dataset_submission_assertion_support"
        constraints = [
            models.UniqueConstraint(
                fields=["submission", "assertion"],
                name="uniq_dataset_assertion_support",
            )
        ]


class DatasetRowSupport(models.Model):
    """A dataset states the record a catalog row holds, and what it says of it.

    The row is composed from every live support (``row_support``), so withdrawing
    one dataset does not take the record from another.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    submission = models.ForeignKey(
        DatasetSubmission, on_delete=models.PROTECT, related_name="row_supports"
    )
    content_type = models.ForeignKey("contenttypes.ContentType", on_delete=models.CASCADE)
    object_id = models.CharField(max_length=64)
    #: Name, fields, labels, citation and country as the file gives them. Null for a
    #: support older than this table: read from the stored file when first needed.
    facts = models.JSONField(null=True, blank=True)
    withdrawn_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["created_at"]
        db_table = "dataset_submission_row_support"
        constraints = [
            models.UniqueConstraint(
                fields=["submission", "content_type", "object_id"],
                name="uniq_dataset_row_support",
            )
        ]
        indexes = [
            models.Index(fields=["content_type", "object_id"], name="ds_row_support_row")
        ]


class DatasetRowState(models.Model):
    """What imports have done to one catalog row."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    content_type = models.ForeignKey("contenttypes.ContentType", on_delete=models.CASCADE)
    object_id = models.CharField(max_length=64)
    dataset_created = models.BooleanField(default=False)
    #: A curator's row as it was before the first dataset wrote to it.
    original = models.JSONField(null=True, blank=True)
    #: Columns as the last import left them; a different value is a curator's edit.
    written = models.JSONField(null=True, blank=True)
    #: The withdrawal that unpublished the row. Only a correction of it republishes.
    withdrawn_by = models.ForeignKey(
        DatasetSubmission, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["created_at"]
        db_table = "dataset_submission_row_state"
        constraints = [
            models.UniqueConstraint(
                fields=["content_type", "object_id"], name="uniq_dataset_row_state"
            )
        ]


class WithdrawalStatus(models.TextChoices):
    PENDING = "pending", "Waiting"
    APPROVED = "approved", "Withdrawn"
    REFUSED = "refused", "Refused"


class DatasetWithdrawalRequest(models.Model):
    """A contributor asking for a published dataset to be taken down (consent withdrawn)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    submission = models.ForeignKey(
        DatasetSubmission, on_delete=models.PROTECT, related_name="withdrawal_requests"
    )
    requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+"
    )
    reason = models.TextField()
    status = models.CharField(
        max_length=10, choices=WithdrawalStatus.choices, default=WithdrawalStatus.PENDING
    )
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    decided_at = models.DateTimeField(null=True, blank=True)
    decision_note = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["created_at"]
        db_table = "dataset_withdrawal_request"
        constraints = [
            models.UniqueConstraint(
                fields=["submission"],
                condition=models.Q(status="pending"),
                name="uniq_pending_dataset_withdrawal",
            )
        ]
