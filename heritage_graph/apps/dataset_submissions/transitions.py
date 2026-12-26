"""The single place where a submission's status changes."""

from __future__ import annotations

from django.db import transaction

from .exceptions import SubmissionValidationError, TransitionConflict
from .models import DatasetSubmission, DatasetSubmissionEvent
from .models import SubmissionStatus as S

SYSTEM = "system"
MODERATOR = "moderator"

# (from, to) -> who may perform it. ``None`` from-status is creation.
TRANSITIONS: dict[tuple[str | None, str], str] = {
    (None, S.SUBMITTED): SYSTEM,
    (S.SUBMITTED, S.VALIDATION_FAILED): SYSTEM,
    (S.SUBMITTED, S.PENDING_REVIEW): SYSTEM,
    (S.PENDING_REVIEW, S.REJECTED): MODERATOR,
    (S.PENDING_REVIEW, S.CHANGES_REQUESTED): MODERATOR,
    (S.PENDING_REVIEW, S.APPROVED): MODERATOR,
    (S.APPROVED, S.IMPORTED): SYSTEM,
    (S.APPROVED, S.IMPORT_FAILED): SYSTEM,
    (S.IMPORT_FAILED, S.APPROVED): MODERATOR,
}


def transition(
    submission: DatasetSubmission,
    new_status: str,
    actor=None,
    note: str = "",
    **fields,
) -> DatasetSubmission:
    """Move ``submission`` to ``new_status`` and record exactly one event.

    ``actor`` is None for system transitions. Extra ``fields`` (e.g.
    ``validation_report``, ``graph_iri``) are written in the same save. For a
    new, unsaved submission only ``SUBMITTED`` is allowed. Raises
    ``TransitionConflict`` (HTTP 409) outside the table.
    """
    new_status = str(new_status)
    with transaction.atomic():
        if submission._state.adding:
            current = None
        else:
            current = (
                DatasetSubmission.objects.select_for_update()
                .values_list("status", flat=True)
                .get(pk=submission.pk)
            )
        required = TRANSITIONS.get((current, new_status))
        if required is None:
            raise TransitionConflict(
                f"Cannot move a submission from {current or 'new'} to {new_status}.",
                details={"from": current, "to": new_status},
            )
        if (required == MODERATOR) != (actor is not None):
            raise TransitionConflict(
                f"{current} -> {new_status} must be performed by "
                + ("a moderator." if required == MODERATOR else "the system."),
                code="invalid_actor",
            )
        if new_status == S.REJECTED:
            if not note.strip():
                raise SubmissionValidationError(
                    "A reason is required to reject a submission.",
                    details={"reason": ["This field is required."]},
                )
            fields.setdefault("rejection_reason", note.strip())
        if new_status == S.CHANGES_REQUESTED and not note.strip():
            raise SubmissionValidationError(
                "Say what needs to change.", details={"note": ["This field is required."]}
            )

        for name, value in fields.items():
            setattr(submission, name, value)
        submission.status = new_status
        submission._status_write_ok = True
        try:
            if submission._state.adding:
                submission.save()
            else:
                submission.save(update_fields=["status", "updated_at", *fields])
        finally:
            submission._status_write_ok = False
        DatasetSubmissionEvent.objects.create(
            submission=submission,
            actor=actor,
            from_status=current or "",
            to_status=new_status,
            note=note,
        )
    return submission
