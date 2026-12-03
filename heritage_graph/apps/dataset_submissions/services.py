"""Upload workflow: store the original, validate, move to the next status."""

from __future__ import annotations

from django.db import transaction

from . import storage
from .exceptions import DuplicateSubmission
from .models import DatasetSubmission
from .models import SubmissionStatus as S
from .transitions import transition
from .validation import validate_turtle

# A file is a duplicate while an earlier submission of the same bytes is live.
DUPLICATE_BLOCKING = [S.SUBMITTED, S.PENDING_REVIEW, S.APPROVED, S.IMPORTED, S.IMPORT_FAILED]


def create_submission(*, user, data: bytes, filename: str, metadata: dict, resubmission_of=None):
    """Create a submission from validated metadata and the raw file bytes."""
    digest = storage.sha256_hex(data)
    if DatasetSubmission.objects.filter(sha256=digest, status__in=DUPLICATE_BLOCKING).exists():
        raise DuplicateSubmission("This exact file has already been submitted.")
    submission = DatasetSubmission(
        contributor=user,
        original_filename=filename[:255],
        sha256=digest,
        size_bytes=len(data),
        resubmission_of=resubmission_of,
        **metadata,
    )
    saved_key = ""
    try:
        with transaction.atomic():
            saved_key = storage.save_original(submission.id, data)
            submission.storage_key = saved_key
            transition(submission, S.SUBMITTED, None, "Uploaded")
            run_validation(submission, data)
    except Exception:
        storage.delete_original(saved_key)
        raise
    return submission


def run_validation(submission: DatasetSubmission, data: bytes) -> DatasetSubmission:
    """SUBMITTED -> PENDING_REVIEW or VALIDATION_FAILED."""
    from .importer import graph_iri_for

    report = validate_turtle(data, own_graph=graph_iri_for(submission))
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
