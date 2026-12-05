"""The one authorized endpoint for gallery files (see ``gallery_media``)."""

from django.http import Http404
from rest_framework.permissions import AllowAny
from rest_framework.views import APIView

from .gallery_media import (
    _SAFE_NAME,
    _file_response,
    derivative_storage_name,
    media_is_visible,
)


class GalleryMediaFileView(APIView):
    """GET gallery-media/<pk>/file/ and gallery-media/<pk>/derivatives/<name>/."""

    permission_classes = [AllowAny]

    def get(self, request, pk, name=None):
        from apps.heritage_data.models import Media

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
            return _file_response(request, media.file.name)
        if not _SAFE_NAME.match(name):
            raise Http404
        return _file_response(request, derivative_storage_name(media, name))
