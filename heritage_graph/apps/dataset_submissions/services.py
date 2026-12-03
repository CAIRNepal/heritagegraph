"""Upload workflow: store the original, validate, move to the next status."""

from __future__ import annotations

from django.db import IntegrityError, transaction

from . import storage
from .exceptions import DuplicateSubmission
from .models import LIVE_STATUSES, DatasetSubmission
from .models import SubmissionStatus as S
from .transitions import transition
from .validation import validate_turtle

# A file is a duplicate while an earlier submission of the same bytes is live. The
# partial unique constraint ``uniq_live_dataset_sha256`` enforces this in the database.
DUPLICATE_BLOCKING = LIVE_STATUSES


def _is_duplicate(digest: str) -> bool:
    return DatasetSubmission.objects.filter(sha256=digest, status__in=DUPLICATE_BLOCKING).exists()


def create_submission(*, user, data: bytes, filename: str, metadata: dict, resubmission_of=None):
    """Create a submission from validated metadata and the raw file bytes."""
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
    saved_key = ""
    try:
        with transaction.atomic():
            saved_key = storage.save_original(submission.id, data)
            submission.storage_key = saved_key
            transition(submission, S.SUBMITTED, None, "Uploaded")
            run_validation(submission, data)
    except IntegrityError as exc:
        # A concurrent upload of the same bytes won the race past the check above.
        storage.delete_original(saved_key)
        if DatasetSubmission.objects.filter(sha256=digest, status__in=DUPLICATE_BLOCKING).exists():
            raise DuplicateSubmission("This exact file has already been submitted.") from exc
        raise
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
