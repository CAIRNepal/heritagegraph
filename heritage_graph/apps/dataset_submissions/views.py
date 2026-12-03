import logging

from django.conf import settings
from django.http import HttpResponse
from rest_framework import mixins, permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response

from apps.heritage_data.contributor_terms import require_accepted as require_contributor_terms

from . import services, storage
from .exceptions import DatasetSubmissionError, FileTooLarge, SubmissionValidationError
from .models import DatasetSubmission
from .permissions import IsOwnerOrModerator
from .serializers import (
    SubmissionCreateSerializer,
    SubmissionDetailSerializer,
    SubmissionListSerializer,
)
from .throttles import DatasetUploadThrottle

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

    def get_serializer_class(self):
        if self.action == "list":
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

    def create(self, request, *args, **kwargs):
        require_contributor_terms(request.user)
        meta = SubmissionCreateSerializer(data=request.data)
        meta.is_valid(raise_exception=True)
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
