"""The one authorized endpoint for gallery files (see ``gallery_media``)."""

from django.http import Http404
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .gallery_media import (
    _SAFE_NAME,
    _file_response,
    _user,
    derivative_storage_name,
    media_is_visible,
)


class GalleryMediaFileView(APIView):
    """GET gallery-media/<pk>/file/ and gallery-media/<pk>/derivatives/<name>/."""

    permission_classes = [AllowAny]

    def get(self, request, pk, name=None):
        from apps.cidoc_data.list_visibility import is_staff_viewer
        from apps.heritage_data.models import Media

        from .record_photos import original_is_visible

        try:
            media = Media.objects.select_related(
                "cultural_entity", "cultural_entity__cidoc_content_type", "submission"
            ).get(pk=pk)
        except Media.DoesNotExist:
            raise Http404 from None
        if not media_is_visible(media, request):
            raise Http404
        if name is None:
            if not media.file:
                raise Http404
            # A record photo's original keeps the EXIF data the camera wrote
            # (often GPS); the public sees the re-encoded renditions only.
            if (
                media.is_record_photo
                and not is_staff_viewer(request)
                and not original_is_visible(media, _user(request))
            ):
                raise Http404
            return _file_response(request, media.file.name)
        if not _SAFE_NAME.match(name):
            raise Http404
        return _file_response(request, derivative_storage_name(media, name))


class RecordPhotoWithdrawView(APIView):
    """POST gallery-media/<pk>/withdraw/ {"reason": "..."}: hide a record photo everywhere.

    Reviewers and staff only. The photo disappears from every version of its
    record, including versions already cited; the record page shows that a
    photograph was withdrawn and why. The file itself is kept for the audit trail.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        from apps.heritage_data.models import Activity, Media

        from .record_photos import can_review, withdraw

        if not can_review(request.user):
            return Response(
                {"detail": "Only reviewers can withdraw a photograph."},
                status=status.HTTP_403_FORBIDDEN,
            )
        media = Media.objects.filter(pk=pk, record_object_id__isnull=False).first()
        if media is None:
            raise Http404
        reason = str(request.data.get("reason") or "").strip()
        if not reason:
            return Response(
                {
                    "reason": "Say why the photograph is withdrawn; the reason is shown publicly."
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        if media.withdrawn_at is not None:
            return Response(
                {"detail": "This photograph is already withdrawn."},
                status=status.HTTP_409_CONFLICT,
            )
        withdraw(media, user=request.user, reason=reason)
        if media.cultural_entity_id:
            Activity.objects.create(
                entity=media.cultural_entity,
                user=request.user,
                activity_type="flagged",
                comment=f"Withdrew photograph {media.pk}: {reason}",
            )
        return Response(
            {
                "media_id": media.pk,
                "withdrawn_at": media.withdrawn_at.isoformat(),
                "withdrawn_reason": media.withdrawn_reason,
            }
        )
