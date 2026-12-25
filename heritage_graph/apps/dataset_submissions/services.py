"""Upload workflow: store the original, validate, move to the next status.

Small files are validated inside the upload request. Large ones (see
``DATASET_BACKGROUND_VALIDATION_MIN_BYTES``) are stored as SUBMITTED and
validated later by ``validate_pending`` (the ``validate_submissions`` command),
because checking a big file takes minutes and would tie up a web worker.
"""

from __future__ import annotations

import logging

from django.conf import settings
from django.db import IntegrityError, transaction

from . import storage
from .exceptions import (
    DuplicateSubmission,
    SubmissionValidationError,
    TransitionConflict,
)
from .models import LIVE_STATUSES, DatasetSubmission, DatasetSubmissionEvent
from .models import SubmissionStatus as S
from .transitions import transition
from .validation import new_report, validate_turtle

logger = logging.getLogger(__name__)

# A file is a duplicate while an earlier submission of the same bytes is live. The
# partial unique constraint ``uniq_live_dataset_sha256`` enforces this in the database.
DUPLICATE_BLOCKING = LIVE_STATUSES

# Note on the event that marks one background attempt (SUBMITTED -> SUBMITTED).
ATTEMPT_NOTE = "Background validation started"


def _is_duplicate(digest: str) -> bool:
    return DatasetSubmission.objects.filter(
        sha256=digest, status__in=DUPLICATE_BLOCKING
    ).exists()


def validates_in_background(size_bytes: int) -> bool:
    threshold = settings.DATASET_BACKGROUND_VALIDATION_MIN_BYTES
    return threshold > 0 and size_bytes >= threshold


def create_submission(
    *, user, data: bytes, filename: str, metadata: dict, resubmission_of=None, attachments=None
):
    """Create a submission from validated metadata and the raw file bytes.

    Returns it validated (PENDING_REVIEW / VALIDATION_FAILED), or still SUBMITTED
    when the file is large enough to be validated in the background.
    """
    digest = storage.sha256_hex(data)
    if _is_duplicate(digest):
        raise DuplicateSubmission("This exact file has already been submitted.")
    submission = DatasetSubmission(
        contributor=user,
        original_filename=filename[:255],
        sha256=digest,
        size_bytes=len(data),
        resubmission_of=resubmission_of,
        **metadata,
    )
    background = validates_in_background(len(data))
    saved_key = ""
    attached: list[str] = []
    try:
        with transaction.atomic():
            saved_key = storage.save_original(submission.id, data)
            submission.storage_key = saved_key
            for name, (attached_name, content) in (attachments or {}).items():
                key = storage.save_attachment(submission.id, name, content)
                attached.append(key)
                submission.attachments[name] = {
                    "filename": attached_name,
                    "size": len(content),
                    "sha256": storage.sha256_hex(content),
                    "storage_key": key,
                }
            transition(
                submission,
                S.SUBMITTED,
                None,
                "Uploaded; validation queued" if background else "Uploaded",
            )
            if not background:
                run_validation(submission, data)
    except IntegrityError as exc:
        # A concurrent upload of the same bytes won the race past the check above.
        storage.delete_original(saved_key)
        for key in attached:
            storage.delete_original(key)
        if DatasetSubmission.objects.filter(
            sha256=digest, status__in=DUPLICATE_BLOCKING
        ).exists():
            raise DuplicateSubmission(
                "This exact file has already been submitted."
            ) from exc
        raise
    except Exception:
        storage.delete_original(saved_key)
        for key in attached:
            storage.delete_original(key)
        raise
    return submission


def run_validation(
    submission: DatasetSubmission, data: bytes, budget: float | None = None
) -> DatasetSubmission:
    """SUBMITTED -> PENDING_REVIEW or VALIDATION_FAILED."""
    from .importer import graph_iri_for

    report = validate_turtle(data, own_graph=graph_iri_for(submission), budget=budget)
    parsed = report["parse"]["ok"]
    ok = report["conforms"]
    return transition(
        submission,
        S.PENDING_REVIEW if ok else S.VALIDATION_FAILED,
        None,
        "Validation passed" if ok else "Validation failed",
        validation_report=report,
        triple_count=report["counts"]["triples"] if parsed else None,
        subject_count=report["counts"]["subjects"] if parsed else None,
    )


def _fail(submission: DatasetSubmission, message: str) -> DatasetSubmission:
    """SUBMITTED -> VALIDATION_FAILED with ``message`` where the parse error goes.

    In the request these problems (not Turtle, too many triples, too slow) are a
    400 and nothing is stored; in the background the file is already stored, so
    the contributor sees them on the submission instead.
    """
    report = new_report()
    report["parse"] = {"ok": False, "error": message, "line": None}
    return transition(
        submission,
        S.VALIDATION_FAILED,
        None,
        "Validation failed",
        validation_report=report,
    )


def _attempts(submission: DatasetSubmission) -> int:
    return DatasetSubmissionEvent.objects.filter(
        submission=submission, to_status=S.SUBMITTED, note=ATTEMPT_NOTE
    ).count()


def validate_one(submission: DatasetSubmission) -> DatasetSubmission:
    """Validate one SUBMITTED submission from its stored original.

    Each start is recorded first (and committed), so a file that kills the
    worker (out of memory, say) is given up on after
    ``DATASET_BACKGROUND_MAX_ATTEMPTS`` starts instead of crash-looping it.
    """
    max_attempts = settings.DATASET_BACKGROUND_MAX_ATTEMPTS
    if _attempts(submission) >= max_attempts:
        return _fail(
            submission,
            f"Validation could not finish after {max_attempts} attempts. "
            "The file may be too large to check; split it into smaller .ttl files.",
        )
    DatasetSubmissionEvent.objects.create(
        submission=submission,
        from_status=S.SUBMITTED,
        to_status=S.SUBMITTED,
        note=ATTEMPT_NOTE,
    )
    data = storage.read_original(submission.storage_key)
    try:
        return run_validation(
            submission, data, budget=settings.DATASET_BACKGROUND_TIMEOUT_SECONDS
        )
    except SubmissionValidationError as exc:  # not Turtle, too many triples, too slow
        return _fail(submission, exc.message)


def validate_pending(limit: int | None = None) -> int:
    """Validate SUBMITTED submissions, oldest first; return how many were finished.

    A submission another process finished meanwhile is skipped (the transition
    raises a conflict). One failing submission never stops the others.
    """
    pending = DatasetSubmission.objects.filter(status=S.SUBMITTED).order_by(
        "created_at"
    )
    if limit:
        pending = pending[:limit]
    done = 0
    for submission in pending:
        try:
            validate_one(submission)
            done += 1
            logger.info(
                "Validated dataset submission %s: %s", submission.pk, submission.status
            )
        except TransitionConflict:
            continue
        except Exception:  # noqa: BLE001 — logged; retried on the next pass
            logger.exception(
                "Background validation of submission %s failed", submission.pk
            )
    return done
