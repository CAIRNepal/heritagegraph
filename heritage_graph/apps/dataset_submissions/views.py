import logging
import re

from django.conf import settings
from django.db.models import Q
from django.db.models.fields.json import KeyTransform
from django.http import Http404, HttpResponse
from rest_framework.exceptions import PermissionDenied
from rest_framework import mixins, permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from apps.heritage_data.contributor_terms import require_accepted as require_contributor_terms
from apps.heritage_data.models import Notification

from . import catalog_sync, importer, services, storage, withdrawal
from .exceptions import (
    DatasetSubmissionError,
    EarlierPartWaiting,
    ExistingSubjectsUnacknowledged,
    FileTooLarge,
    SelfApprovalForbidden,
    SensitiveSubmission,
    SubmissionValidationError,
    TransitionConflict,
)
from .models import (
    DatasetSubmission,
    DatasetSubmissionEvent,
    DatasetWithdrawalRequest,
    LIVE_STATUSES,
    SubmissionStatus,
    WithdrawalStatus,
)
from .permissions import IsModerator, IsOwnerOrModerator, is_moderator
from .serializers import (
    DatasetActivitySerializer,
    QueueSerializer,
    ReviewCommentSerializer,
    SubmissionCreateSerializer,
    SubmissionDetailSerializer,
    SubmissionListSerializer,
    WithdrawalSerializer,
)
from .throttles import DatasetUploadThrottle, DatasetValidateThrottle
from .transitions import transition
from .validation import upload_shapes, validate_turtle

logger = logging.getLogger(__name__)


def _notify(user, actor, message: str, submission) -> None:
    Notification.objects.create(
        user=user,
        actor=actor,
        notification_type="moderation",
        message=message,
        link=f"/contribute/dataset/{submission.id}",
    )


def _format_size(n: int) -> str:
    return f"{n // (1024 * 1024)} MB" if n >= 1024 * 1024 else f"{n} bytes"


def _class_rules() -> dict[str, dict[str, str]]:
    """The classes an upload may publish, as ``rules`` states them.

    Command line tools already installed treat every entry of ``classes`` as a
    record of its own. A place used to be folded into the record it locates, so
    places go under their own key, which only newer tools read. So do the kinds
    a newer tool derives from a CRM class: E22 alone does not say whether a
    record is an object or a manuscript.
    """
    return {
        "classes": {
            iri: key
            for iri, key in catalog_sync.CLASS_KEY.items()
            if key not in ("location", "document")
        },
        "record_kinds": {
            "object": catalog_sync.E22,
            "manuscript": catalog_sync.E22,
            "document": catalog_sync.CRM + "E73_Information_Object",
        },
        "place_classes": {
            iri: key
            for iri, key in catalog_sync.CLASS_KEY.items()
            if key == "location"
        },
    }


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
    # ``?search=`` on the caller's own list and on the moderator queue.
    search_fields = ["title", "institution"]

    def get_permissions(self):
        if self.action in ("rules", "shapes"):
            return [permissions.AllowAny()]  # published, so a client can check first
        if self.action in (
            "queue", "reject", "approve", "retry_import", "request_changes", "decide_withdrawal"
        ):  # fmt: skip
            return [permissions.IsAuthenticated(), IsModerator()]
        return super().get_permissions()

    def get_serializer_class(self):
        if self.action == "queue":
            return QueueSerializer
        if self.action == "list":
            return SubmissionListSerializer
        return SubmissionDetailSerializer

    def get_throttles(self):
        throttles = list(super().get_throttles())
        if self.action == "create":
            throttles.append(DatasetUploadThrottle())
        if self.action == "validate":
            throttles.append(DatasetValidateThrottle())
        return throttles

    def get_queryset(self):
        qs = super().get_queryset()
        if self.action == "list":
            qs = qs.filter(contributor=self.request.user)
            wanted = (self.request.query_params.get("status") or "").strip()
            return qs.filter(status=wanted) if wanted else qs
        return qs

    def handle_exception(self, exc):
        if isinstance(exc, DatasetSubmissionError):
            return Response({"error": exc.code, "details": exc.details}, status=exc.http_status)
        return super().handle_exception(exc)

    @staticmethod
    def _resolve_resubmission(user, previous_id):
        """The earlier submission being corrected: own, and not accepted."""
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
        unpublished = (
            previous.status == SubmissionStatus.IMPORTED
            and previous.row_supports.exists()
            and not previous.row_supports.filter(withdrawn_at__isnull=True).exists()
        )
        if not unpublished and previous.status not in (
            SubmissionStatus.VALIDATION_FAILED,
            SubmissionStatus.CHANGES_REQUESTED,
            SubmissionStatus.REJECTED,
        ):
            raise TransitionConflict(
                "Only a submission that failed validation, was returned, was rejected or "
                "was withdrawn can be corrected.",
                details={"status": previous.status},
            )
        return previous

    @staticmethod
    def _read_upload(request):
        """The uploaded .ttl file, or the error every upload route answers with."""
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
        return upload

    @staticmethod
    def _read_attachments(request) -> dict:
        """The optional files shown to the moderator: ``{name: (filename, bytes)}``."""
        found = {}
        limit = settings.DATASET_MAX_ATTACHMENT_BYTES
        for name in storage.ATTACHMENT_NAMES:
            upload = request.FILES.get(name)
            if upload is None:
                continue
            filename = upload.name.replace("\\", "/").rsplit("/", 1)[-1][:200]
            if not filename.lower().endswith((".json", ".jsonl", ".md", ".txt", ".csv")):
                raise SubmissionValidationError(
                    "Attachments must be text files (.json, .jsonl, .md, .txt, .csv).",
                    details={name: ["Unsupported file type."]},
                )
            if upload.size > limit:
                raise FileTooLarge(
                    f"{name} is larger than the {_format_size(limit)} limit.",
                    details={"limit_bytes": limit},
                )
            found[name] = (filename, upload.read())
        return found

    @action(
        detail=True,
        methods=["get"],
        url_path=r"attachments/(?P<name>review_summary|evidence|rights)",
    )
    def attachment(self, request, pk=None, name=None):
        """One attached file, for the uploader or a moderator."""
        submission = self.get_object()
        info = (submission.attachments or {}).get(name)
        if not info:
            raise Http404
        response = HttpResponse(
            storage.read_original(info["storage_key"]), content_type="text/plain; charset=utf-8"
        )
        response["Content-Disposition"] = f'attachment; filename="{name}-{submission.id}.txt"'
        response["X-Content-Type-Options"] = "nosniff"
        return response

    @action(detail=False, methods=["get"])
    def shapes(self, request):
        """The SHACL shapes an upload is checked against, as one Turtle document."""
        text = upload_shapes().serialize(format="turtle")
        return HttpResponse(text, content_type="text/turtle; charset=utf-8")

    @action(detail=False, methods=["get"])
    def rules(self, request):
        """What an upload must look like, so a client can prepare it before sending."""
        return Response(
            {
                "format": "turtle",
                "resource_ns": settings.HERITAGE_RESOURCE_NS,
                "accepted_namespaces": settings.HERITAGE_NAMESPACE_ALIASES,
                **_class_rules(),
                "licences": settings.DATASET_ALLOWED_LICENCES,
                "max_bytes": settings.DATASET_MAX_UPLOAD_BYTES,
                "max_triples": settings.DATASET_MAX_TRIPLES,
                "max_attachment_bytes": settings.DATASET_MAX_ATTACHMENT_BYTES,
                "attachments": storage.ATTACHMENT_NAMES,
                "shapes_url": request.build_absolute_uri("../shapes/"),
            }
        )

    @action(detail=False, methods=["post"])
    def validate(self, request):
        """Run the upload checks and return the report. Nothing is stored."""
        upload = self._read_upload(request)
        return Response(validate_turtle(upload.read()))

    def create(self, request, *args, **kwargs):
        require_contributor_terms(request.user)
        meta = SubmissionCreateSerializer(data=request.data)
        meta.is_valid(raise_exception=True)
        previous = self._resolve_resubmission(request.user, meta.validated_data.pop("resubmission_of"))
        upload = self._read_upload(request)
        submission = services.create_submission(
            user=request.user,
            data=upload.read(),
            filename=upload.name.replace("\\", "/").rsplit("/", 1)[-1],
            metadata=meta.validated_data,
            resubmission_of=previous,
            attachments=self._read_attachments(request),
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
            "flagged": [
                SubmissionStatus.VALIDATION_FAILED,
                SubmissionStatus.CHANGES_REQUESTED,
                SubmissionStatus.IMPORT_FAILED,
            ],
        }
        # A background import attempt is not a status change.
        qs = qs.exclude(
            from_status=SubmissionStatus.APPROVED, to_status=SubmissionStatus.APPROVED
        )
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
        """Moderator queue: waiting, stranded-approved and failed-import submissions, oldest first.

        ``?status=`` narrows it to one of those three.
        """
        statuses = [
            SubmissionStatus.PENDING_REVIEW,
            SubmissionStatus.APPROVED,
            SubmissionStatus.IMPORT_FAILED,
        ]
        wanted = (request.query_params.get("status") or "").strip()
        if wanted:
            statuses = [s for s in statuses if s == wanted]
        # The report of a large dataset is megabytes; read only the two parts a row shows.
        qs = (
            self.get_queryset()
            .prefetch_related(None)
            .filter(status__in=statuses)
            .defer("validation_report")
            .annotate(
                existing_subjects=KeyTransform("existing_subjects", "validation_report"),
                existing_check=KeyTransform("existing_check", "validation_report"),
            )
            .order_by("created_at", "id")
        )
        qs = self.filter_queryset(qs)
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

    @action(
        detail=True,
        methods=["post"],
        url_path="request-changes",
        parser_classes=[JSONParser, FormParser, MultiPartParser],
    )
    def request_changes(self, request, pk=None):
        """Send a waiting submission back with a note and per-fact comments."""
        submission = self.get_object()
        reason = request.data.get("note")
        comments = ReviewCommentSerializer(data=request.data.get("comments") or [], many=True)
        comments.is_valid(raise_exception=True)
        if len(comments.validated_data) > 200:
            raise SubmissionValidationError("At most 200 comments at a time.")
        transition(
            submission,
            SubmissionStatus.CHANGES_REQUESTED,
            actor=request.user,
            note=reason.strip() if isinstance(reason, str) else "",
            review_comments=[dict(c) for c in comments.validated_data],
        )
        _notify(
            submission.contributor,
            request.user,
            f'Changes were requested on your dataset "{submission.title}".',
            submission,
        )
        submission = self.get_queryset().get(pk=submission.pk)
        return Response(self.get_serializer(submission).data)

    @action(
        detail=True,
        methods=["post"],
        url_path="withdrawal",
        parser_classes=[JSONParser, FormParser, MultiPartParser],
    )
    def request_withdrawal(self, request, pk=None):
        """The contributor asks for a published dataset to be taken down."""
        submission = self.get_object()
        if submission.contributor_id != request.user.id:
            raise PermissionDenied("Only the person who uploaded a dataset can ask to withdraw it.")
        reason = request.data.get("reason")
        if not isinstance(reason, str) or not reason.strip():
            raise SubmissionValidationError(
                "Say why it should be withdrawn.", details={"reason": ["This field is required."]}
            )
        if submission.status != SubmissionStatus.IMPORTED:
            raise TransitionConflict(
                "Only a published dataset can be withdrawn.",
                details={"status": submission.status},
            )
        found, created = DatasetWithdrawalRequest.objects.get_or_create(
            submission=submission,
            status=WithdrawalStatus.PENDING,
            defaults={"requested_by": request.user, "reason": reason.strip()[:2000]},
        )
        return Response(
            WithdrawalSerializer(found).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )

    @action(detail=False, methods=["get"])
    def withdrawals(self, request):
        """Moderators see waiting requests; everyone else sees their own."""
        qs = DatasetWithdrawalRequest.objects.select_related("submission")
        if is_moderator(request.user):
            qs = qs.filter(status=WithdrawalStatus.PENDING)
        else:
            qs = qs.filter(requested_by=request.user)
        page = self.paginate_queryset(qs)
        rows = WithdrawalSerializer(page if page is not None else qs, many=True).data
        if page is not None:
            return self.get_paginated_response(rows)
        return Response(rows)

    @action(
        detail=False,
        methods=["post"],
        url_path=r"withdrawals/(?P<request_id>[0-9a-f-]{36})/decide",
        parser_classes=[JSONParser, FormParser, MultiPartParser],
    )
    def decide_withdrawal(self, request, request_id=None):
        """Approve (unpublishes the dataset) or refuse; a second person, never the requester."""
        found = DatasetWithdrawalRequest.objects.filter(pk=request_id).first()
        if found is None:
            raise Http404
        if found.requested_by_id == request.user.id:
            raise SelfApprovalForbidden("Another moderator must decide your own request.")
        decision = request.data.get("decision")
        if decision not in ("approve", "refuse"):
            raise SubmissionValidationError(
                "decision must be approve or refuse.", details={"decision": ["Invalid choice."]}
            )
        note = str(request.data.get("note") or "").strip()
        try:
            found = withdrawal.decide(
                found.pk, moderator=request.user, approve=decision == "approve", note=note
            )
        except withdrawal.GraphDropFailed:
            logger.exception("Withdrawal %s could not drop its graphs", found.pk)
            return Response(
                {"error": "graph_unavailable", "details": "Try again later."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        verb = "was withdrawn" if decision == "approve" else "stays published"
        _notify(
            found.requested_by,
            request.user,
            f'Your dataset "{found.submission.title}" {verb}.',
            found.submission,
        )
        return Response(WithdrawalSerializer(found).data)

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

    @staticmethod
    def _check_earlier_parts(submission):
        """A link needs both ends imported, so a split upload is approved in order."""
        part = re.search(r" \(part (\d+) of (\d+)\)$", submission.title)
        if part is None:
            return
        number, total = int(part[1]), int(part[2])
        base = submission.title[: part.start()]
        waiting = DatasetSubmission.objects.filter(
            contributor=submission.contributor_id,
            title__in=[f"{base} (part {n} of {total})" for n in range(1, number)],
            status__in=[s for s in LIVE_STATUSES if s != SubmissionStatus.IMPORTED],
        ).values_list("title", flat=True)
        if waiting:
            raise EarlierPartWaiting(
                "Approve the earlier parts first, or their links to this one are lost: "
                + ", ".join(sorted(waiting))
                + "."
            )

    def _approve_and_import(self, request, submission, *, retry):
        """Approve (or retry) and import: here for a small file, in the background
        worker for a large one (``validates_in_background``), which then answers
        APPROVED at once."""
        pk = submission.pk
        background = services.validates_in_background(submission.size_bytes)
        self._check_importable(request, submission, retry=retry)
        if retry and submission.status == SubmissionStatus.APPROVED:
            # Stranded APPROVED (the process died between approval and import): no
            # new transition, just run the import. For a large file the worker does
            # that by itself.
            logger.info(
                "Moderator %s asked to resume the import of submission %s", request.user.pk, pk
            )
            if background or importer.import_locked(pk) is not None:
                return self._import_response(pk)
            # Someone else finished it while we waited for the lock: 409 if it was
            # imported, otherwise (IMPORT_FAILED) take the normal path below.
            submission = self.get_queryset().get(pk=pk)
            self._check_importable(request, submission, retry=True)
        note = "Retry import"
        if not retry:
            self._check_earlier_parts(submission)
            note = "Approved" + self._existing_acknowledgement_note(request, submission)
        transition(submission, SubmissionStatus.APPROVED, actor=request.user, note=note)
        logger.info(
            "Moderator %s %s submission %s",
            request.user.pk, "retried the import of" if retry else "approved", pk,
        )
        if not background:
            importer.import_locked(pk)
        return self._import_response(pk)

    def _import_response(self, pk):
        submission = self.get_queryset().get(pk=pk)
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

        Answers 200 with the submission once approval was accepted. A large file
        is imported by the background worker: the status is APPROVED until it
        finishes. A failed import shows as status IMPORT_FAILED with the error in
        the last event's note (use retry-import).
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
        submission just run the import (409 for any other status). A large file is
        imported by the background worker, as on approve."""
        return self._approve_and_import(request, self.get_object(), retry=True)
