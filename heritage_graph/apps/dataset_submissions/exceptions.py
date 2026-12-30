"""Domain errors, mapped to ``{"error", "details"}`` responses by the viewset."""

from __future__ import annotations

from rest_framework import status


class DatasetSubmissionError(Exception):
    http_status = status.HTTP_400_BAD_REQUEST
    code = "invalid_request"

    def __init__(self, message: str = "", details=None, code: str | None = None):
        super().__init__(message)
        self.message = message
        self.details = details if details is not None else message
        if code:
            self.code = code


class SubmissionValidationError(DatasetSubmissionError):
    http_status = status.HTTP_400_BAD_REQUEST
    code = "validation_error"


class TransitionConflict(DatasetSubmissionError):
    """Status change not allowed by the transition table (HTTP 409)."""

    http_status = status.HTTP_409_CONFLICT
    code = "invalid_transition"


class EarlierPartWaiting(TransitionConflict):
    """A later part of a split upload cannot go in before the earlier ones."""

    code = "earlier_part_waiting"


class DuplicateSubmission(DatasetSubmissionError):
    http_status = status.HTTP_409_CONFLICT
    code = "duplicate_file"


class SelfApprovalForbidden(DatasetSubmissionError):
    http_status = status.HTTP_403_FORBIDDEN
    code = "self_approval"


class SensitiveSubmission(DatasetSubmissionError):
    """Submissions flagged as containing sensitive material cannot be approved in v1."""

    http_status = status.HTTP_409_CONFLICT
    code = "sensitive_blocked"


class ExistingSubjectsUnacknowledged(SubmissionValidationError):
    """Approval needs ``acknowledged_existing``: the dataset touches existing records."""

    code = "existing_subjects_unacknowledged"


class ImportFailure(Exception):
    """The import step failed; recorded as IMPORT_FAILED (never a 500 to the client)."""


class FileTooLarge(DatasetSubmissionError):
    http_status = status.HTTP_413_REQUEST_ENTITY_TOO_LARGE
    code = "file_too_large"


class NotTurtle(SubmissionValidationError):
    """The upload is not Turtle (JSON-LD, RDF/XML, N-Quads, TriG, ...)."""

    code = "not_turtle"


class TooManyTriples(SubmissionValidationError):
    code = "too_many_triples"


class PrivateContent(SubmissionValidationError):
    """The file holds Kumari records or properties: nothing of it is accepted."""

    code = "private_content"


class ValidationTimeout(SubmissionValidationError):
    code = "validation_timeout"
