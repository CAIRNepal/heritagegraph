import logging

from django.conf import settings
from django.db import transaction
from django.db.models import Q
from django.http import HttpResponse
from rest_framework.exceptions import PermissionDenied
from rest_framework import mixins, permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from apps.heritage_data.contributor_terms import require_accepted as require_contributor_terms

from . import importer, services, storage
from .exceptions import (
    DatasetSubmissionError,
    ExistingSubjectsUnacknowledged,
    FileTooLarge,
    SelfApprovalForbidden,
    SensitiveSubmission,
    SubmissionValidationError,
    TransitionConflict,
)
from .models import DatasetSubmission, DatasetSubmissionEvent, SubmissionStatus
from .permissions import IsModerator, IsOwnerOrModerator, is_moderator
from .serializers import (
    DatasetActivitySerializer,
    SubmissionCreateSerializer,
    SubmissionDetailSerializer,
    SubmissionListSerializer,
)
from .throttles import DatasetUploadThrottle
from .transitions import transition

logger = logging.getLogger(__name__)


def _format_size(n: int) -> str:
    return f"{n // (1024 * 1024)} MB" if n >= 1024 * 1024 else f"{n} bytes"


class DatasetSubmissionViewSet(
    mixins.CreateModelMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    viewsets.GenericViewSet,
):
    queryset = DatasetSubmission.objects.select_related("contributor").prefetch_related(
        "events__actor"
    )
    permission_classes = [permissions.IsAuthenticated, IsOwnerOrModerator]
    parser_classes = [MultiPartParser]

    def get_permissions(self):
        if self.action in ("queue", "reject", "approve", "retry_import"):
            return [permissions.IsAuthenticated(), IsModerator()]
        return super().get_permissions()

    def get_serializer_class(self):
        if self.action in ("list", "queue"):
            return SubmissionListSerializer
        return SubmissionDetailSerializer

    def get_throttles(self):
        throttles = list(super().get_throttles())
        if self.action == "create":
            throttles.append(DatasetUploadThrottle())
        return throttles

    def get_queryset(self):
        qs = super().get_queryset()
        if self.action == "list":
            return qs.filter(contributor=self.request.user)
        return qs

    def handle_exception(self, exc):
        if isinstance(exc, DatasetSubmissionError):
            return Response({"error": exc.code, "details": exc.details}, status=exc.http_status)
        return super().handle_exception(exc)

    @staticmethod
    def _resolve_resubmission(user, previous_id):
        """The earlier submission being corrected: own, and failed or rejected."""
        if previous_id is None:
            return None
        previous = DatasetSubmission.objects.filter(pk=previous_id).first()
        if previous is None:
            raise SubmissionValidationError(
                "The submission being corrected does not exist.",
                details={"resubmission_of": ["Unknown submission."]},
            )
        if previous.contributor_id != user.id:
            raise PermissionDenied("You can only correct your own submissions.")
        if previous.status not in (SubmissionStatus.VALIDATION_FAILED, SubmissionStatus.REJECTED):
            raise TransitionConflict(
                "Only a submission that failed validation or was rejected can be corrected.",
                details={"status": previous.status},
            )
        return previous

    def create(self, request, *args, **kwargs):
        require_contributor_terms(request.user)
        meta = SubmissionCreateSerializer(data=request.data)
        meta.is_valid(raise_exception=True)
        previous = self._resolve_resubmission(request.user, meta.validated_data.pop("resubmission_of"))
        upload = request.FILES.get("file")
        if upload is None:
            raise SubmissionValidationError(
                "A .ttl file is required.", details={"file": ["This field is required."]}
            )
        if not upload.name.lower().endswith(".ttl"):
            raise SubmissionValidationError(
                "Only Turtle (.ttl) files are accepted.", code="invalid_file_type"
            )
        limit = settings.DATASET_MAX_UPLOAD_BYTES
        if upload.size > limit:
            raise FileTooLarge(
                f"The file is larger than the {_format_size(limit)} limit.",
                details={"limit_bytes": limit, "message": f"Limit is {_format_size(limit)}."},
            )
        submission = services.create_submission(
            user=request.user,
            data=upload.read(),
            filename=upload.name.replace("\\", "/").rsplit("/", 1)[-1],
            metadata=meta.validated_data,
            resubmission_of=previous,
        )
        submission = self.get_queryset().get(pk=submission.pk)
        return Response(
            SubmissionDetailSerializer(submission, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=["get"])
    def download(self, request, pk=None):
        submission = self.get_object()
        response = HttpResponse(
            storage.read_original(submission.storage_key), content_type="text/turtle"
        )
        response["Content-Disposition"] = f'attachment; filename="submission-{submission.id}.ttl"'
        response["X-Content-Type-Options"] = "nosniff"
        return response

    @action(detail=False, methods=["get"])
    def activity(self, request):
        """Status changes of dataset submissions, newest first, for the Activity page.

        Moderators see every submission's history; everyone else sees only the
        history of their own submissions. ``?type=`` takes the Activity types
        (submitted, accepted, rejected, flagged) and ``?username=`` filters by
        the person who acted or uploaded.
        """
        qs = DatasetSubmissionEvent.objects.select_related("submission__contributor", "actor")
        if not is_moderator(request.user):
            qs = qs.filter(submission__contributor=request.user)
        username = (request.query_params.get("username") or "").strip()
        if username:
            qs = qs.filter(
                Q(actor__username=username) | Q(submission__contributor__username=username)
            )
        wanted = (request.query_params.get("type") or "").strip()
        status_for = {
            "submitted": [SubmissionStatus.SUBMITTED, SubmissionStatus.PENDING_REVIEW],
            "accepted": [SubmissionStatus.APPROVED, SubmissionStatus.IMPORTED],
            "rejected": [SubmissionStatus.REJECTED],
            "flagged": [SubmissionStatus.VALIDATION_FAILED, SubmissionStatus.IMPORT_FAILED],
        }
        if wanted:
            qs = qs.filter(to_status__in=status_for.get(wanted, []))
        qs = qs.order_by("-created_at")
        page = self.paginate_queryset(qs)
        rows = DatasetActivitySerializer(page if page is not None else qs, many=True).data
        if page is not None:
            return self.get_paginated_response(rows)
        return Response(rows)

    @action(detail=False, methods=["get"])
    def queue(self, request):
        """Moderator queue: waiting, stranded-approved and failed-import submissions, oldest first."""
        qs = self.get_queryset().filter(
            status__in=[
                SubmissionStatus.PENDING_REVIEW,
                SubmissionStatus.APPROVED,
                SubmissionStatus.IMPORT_FAILED,
            ]
        ).order_by("created_at")
        page = self.paginate_queryset(qs)
        serializer = self.get_serializer(page if page is not None else qs, many=True)
        if page is not None:
            return self.get_paginated_response(serializer.data)
        return Response(serializer.data)

    @action(
        detail=True, methods=["post"], parser_classes=[JSONParser, FormParser, MultiPartParser]
    )
    def reject(self, request, pk=None):
        submission = self.get_object()
        reason = request.data.get("reason")
        if not isinstance(reason, str) or not reason.strip():
            raise SubmissionValidationError(
                "A reason is required to reject a submission.",
                details={"reason": ["This field is required."]},
            )
        transition(submission, SubmissionStatus.REJECTED, actor=request.user, note=reason.strip())
        logger.info("Moderator %s rejected submission %s", request.user.pk, submission.pk)
        submission = self.get_queryset().get(pk=submission.pk)
        return Response(self.get_serializer(submission).data)

    @staticmethod
    def _existing_acknowledgement_note(request, submission) -> str:
        """Enforce ``acknowledged_existing``; return the suffix for the APPROVED note."""
        report = submission.validation_report or {}
        existing = report.get("existing_subjects") or []
        unchecked = not (report.get("existing_check") or {}).get("ok", True)
        if not existing and not unchecked:
            return ""
        value = request.data.get("acknowledged_existing")
        acknowledged = value is True or str(value).strip().lower() in ("true", "1", "yes", "on")
        if not acknowledged:
            if existing:
                message = (
                    f"This dataset touches {len(existing)} existing record(s); "
                    "set acknowledged_existing to approve."
                )
            else:
                message = (
                    "The existing-subject check could not run at validation time; "
                    "set acknowledged_existing to approve."
                )
            raise ExistingSubjectsUnacknowledged(
                message,
                details={
                    "message": message,
                    "count": len(existing),
                    "existing_subjects": existing,
                    "existing_check_ok": not unchecked,
                },
            )
        parts = []
        if existing:
            parts.append(f"Acknowledged {len(existing)} existing subjects")
        if unchecked:
            parts.append("Acknowledged that the existing-subject check could not run")
        return ". " + ". ".join(parts)

    @staticmethod
    def _check_importable(request, submission, *, retry):
        """Shared guards for approve and retry-import (409 / 403 otherwise)."""
        allowed = (
            (SubmissionStatus.IMPORT_FAILED, SubmissionStatus.APPROVED)
            if retry
            else (SubmissionStatus.PENDING_REVIEW,)
        )
        if submission.status not in allowed:
            raise TransitionConflict(
                f"Cannot {'retry the import of' if retry else 'approve'} a submission "
                f"that is {submission.status}.",
                details={"from": submission.status, "required": [str(a) for a in allowed]},
            )
        if submission.contributor_id == request.user.id:
            raise SelfApprovalForbidden(
                "You cannot approve your own submission; another moderator must do it."
            )
        if submission.contains_sensitive:
            raise SensitiveSubmission(
                "This submission is flagged as containing sensitive material and cannot be "
                "approved in this version."
            )

    def _approve_and_import(self, request, submission, *, retry):
        pk = submission.pk
        self._check_importable(request, submission, retry=retry)
        if retry and submission.status == SubmissionStatus.APPROVED:
            # Stranded APPROVED (the process died between approval and import): no
            # new transition, just run the import. The row lock makes a concurrent
            # retry wait, then see IMPORTED and get a 409.
            with transaction.atomic():
                locked = DatasetSubmission.objects.select_for_update().get(pk=submission.pk)
                self._check_importable(request, locked, retry=True)
                if locked.status != SubmissionStatus.APPROVED:
                    # Became IMPORT_FAILED while we waited: take the normal path below.
                    submission = locked
                else:
                    logger.info(
                        "Moderator %s resumed the import of approved submission %s",
                        request.user.pk, locked.pk,
                    )
                    importer.import_submission(locked)
                    submission = None
            if submission is None:
                submission = self.get_queryset().get(pk=pk)
                self._log_import_outcome(submission)
                return Response(self.get_serializer(submission).data)
        note = "Retry import"
        if not retry:
            note = "Approved" + self._existing_acknowledgement_note(request, submission)
        transition(submission, SubmissionStatus.APPROVED, actor=request.user, note=note)
        logger.info(
            "Moderator %s %s submission %s",
            request.user.pk, "retried the import of" if retry else "approved", submission.pk,
        )
        importer.import_submission(submission)
        submission = self.get_queryset().get(pk=submission.pk)
        self._log_import_outcome(submission)
        return Response(self.get_serializer(submission).data)

    @staticmethod
    def _log_import_outcome(submission):
        if submission.status == SubmissionStatus.IMPORT_FAILED:
            logger.warning("Import of submission %s failed", submission.pk)
        else:
            logger.info("Submission %s is now %s", submission.pk, submission.status)

    @action(
        detail=True, methods=["post"], parser_classes=[JSONParser, FormParser, MultiPartParser]
    )
    def approve(self, request, pk=None):
        """Approve and import into the submission's own named graph.

        Answers 200 with the submission once approval was accepted; a failed
        import shows as status IMPORT_FAILED with the error in the last event's
        note (use retry-import).
        """
        return self._approve_and_import(request, self.get_object(), retry=False)

    @action(
        detail=True,
        methods=["post"],
        url_path="retry-import",
        parser_classes=[JSONParser, FormParser, MultiPartParser],
    )
    def retry_import(self, request, pk=None):
        """IMPORT_FAILED -> APPROVED, then run the import again; for a stranded APPROVED
        submission just run the import (409 for any other status)."""
        return self._approve_and_import(request, self.get_object(), retry=True)
