"""Gated gallery media: private storage, effective visibility, one file endpoint.

Rules:

- ``Media.file`` lives in *private* storage (``GALLERY_MEDIA_PRIVATE_ROOT``),
  never under the public ``MEDIA_ROOT``/``MEDIA_URL``. The storage has no URL, so
  nothing can accidentally publish a direct link.
- Every gallery file, including thumbnails and derivatives, is served by
  ``GalleryMediaFileView``. Django authorizes, then hands off to the web server
  with ``X-Accel-Redirect`` (``GALLERY_MEDIA_ACCEL_PREFIX``) or, when that is
  unset (dev/test), streams the file itself. Responses are ``private``.
- Effective visibility is the media tier AND the parent entity being visible
  (through the single CIDOC resolver). Owners and staff see their own/all.
  Anything unresolvable fails closed. Hidden media 404s, never 403.
"""

from __future__ import annotations

import logging
import mimetypes
import re
import shutil
from pathlib import Path

from django.conf import settings
from django.core.files.storage import FileSystemStorage
from django.http import FileResponse, Http404, HttpResponse
from django.utils.cache import patch_cache_control, patch_vary_headers
from django.utils.deconstruct import deconstructible

logger = logging.getLogger(__name__)

PUBLIC_TIER = "public"  # same literal as cidoc_data.list_visibility.PUBLIC_TIER
DERIVATIVE_DIR = "heritage_media/derivatives"
_SAFE_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")


@deconstructible
class GalleryPrivateStorage(FileSystemStorage):
    """Filesystem storage outside the public media path, with no public URL."""

    def __init__(self):
        super().__init__()

    @property
    def base_location(self):
        return str(settings.GALLERY_MEDIA_PRIVATE_ROOT)

    @property
    def location(self):
        return str(Path(self.base_location).resolve())

    def url(self, name):
        raise ValueError(
            "Gallery media has no public URL; use the gated gallery-media endpoint."
        )


def gallery_storage() -> GalleryPrivateStorage:
    return GalleryPrivateStorage()


def derivative_storage_name(media, name: str) -> str:
    """Storage path of a derivative (thumbnail etc.) of ``media``."""
    return f"{DERIVATIVE_DIR}/{media.pk}/{name}"


# -- visibility ---------------------------------------------------------------


def _user(user_or_request):
    user = getattr(user_or_request, "user", user_or_request)
    return (
        user if user is not None and getattr(user, "is_authenticated", False) else None
    )


def _is_owner(media, user) -> bool:
    if user is None:
        return False
    if media.ingestion_contributor_id == user.pk:
        return True
    if media.cultural_entity_id and media.cultural_entity.contributor_id == user.pk:
        return True
    return bool(media.submission_id and media.submission.contributor_id == user.pk)


def _parent_visible(media, viewer) -> bool:
    """The CIDOC entity behind the media's wrapper must be visible.

    Media with no resolvable CIDOC parent (submission-only, ingestion-only,
    unlinked wrapper) fails closed for everyone but owners and staff.
    """
    ce = media.cultural_entity
    if ce is None or ce.cidoc_content_type_id is None or ce.cidoc_object_id is None:
        return False
    from apps.cidoc_data.list_visibility import entity_is_visible

    model = ce.cidoc_content_type.model_class()
    return model is not None and entity_is_visible(model, ce.cidoc_object_id, viewer)


def media_is_visible(media, user_or_request) -> bool:
    """Effective visibility: media tier AND parent visible (owner/staff bypass)."""
    from apps.cidoc_data.list_visibility import is_staff_viewer

    if is_staff_viewer(user_or_request):
        return True
    user = _user(user_or_request)
    if media.is_record_photo:
        # Record photographs follow their record's published versions, not the
        # wrapper's contributor (see ``record_photos.photo_is_visible``).
        from .record_photos import photo_is_visible

        return photo_is_visible(media, user, user_or_request)
    if _is_owner(media, user):
        return True
    return media.access_tier == PUBLIC_TIER and _parent_visible(media, user_or_request)


def visible_media(queryset, user_or_request) -> list:
    """Media rows from ``queryset`` the viewer may see (same rule as the endpoint)."""
    qs = queryset.select_related(
        "cultural_entity", "cultural_entity__cidoc_content_type", "submission"
    )
    return [m for m in qs if media_is_visible(m, user_or_request)]


def legacy_media_fallback(entity, user_or_request) -> list:
    """``MetaData.media`` JSON list as a read-only gallery fallback.

    DISPLAY-ONLY, NOT ENFORCED: items carry no per-item tier and point at
    external URLs this system cannot gate. They inherit the parent entity's
    visibility (hidden entity -> empty list) and nothing more. Scheduled for
    retirement once legacy items are migrated into ``Media``; never use this as
    an access-control boundary.
    """
    from apps.cidoc_data.list_visibility import entity_is_visible

    if not entity_is_visible(type(entity), entity.pk, user_or_request):
        return []
    return list(getattr(entity, "media", None) or [])


# -- serving ------------------------------------------------------------------


def _file_response(request, storage_name: str):
    storage = gallery_storage()
    if not storage.exists(storage_name):
        raise Http404
    content_type = mimetypes.guess_type(storage_name)[0] or "application/octet-stream"
    prefix = getattr(settings, "GALLERY_MEDIA_ACCEL_PREFIX", "") or ""
    if prefix:
        response = HttpResponse(content_type=content_type)
        response["X-Accel-Redirect"] = f"{prefix.rstrip('/')}/{storage_name}"
    else:
        response = FileResponse(
            storage.open(storage_name, "rb"), content_type=content_type
        )
    patch_cache_control(response, private=True, no_cache=True)
    patch_vary_headers(response, ("Authorization", "Cookie"))
    response["X-Content-Type-Options"] = "nosniff"
    response["Content-Disposition"] = "inline"
    return response


# -- relocating pre-existing public files ---------------------------------------


def move_legacy_gallery_files(media_model=None) -> int:
    """Move gallery files still under the public ``MEDIA_ROOT`` into private storage.

    Idempotent; returns the number of files moved. Skips rows whose file is
    already private or missing, and never overwrites a private file.
    """
    if media_model is None:
        from apps.heritage_data.models import Media as media_model

    public_root = getattr(settings, "MEDIA_ROOT", "") or ""
    if not str(public_root):
        return 0
    public_root = Path(public_root).resolve()
    private_root = Path(gallery_storage().location)
    if public_root == private_root:
        return 0
    moved = 0
    for name in media_model.objects.exclude(file="").values_list("file", flat=True):
        src = (public_root / name).resolve()
        if public_root not in src.parents or not src.is_file():
            continue
        dest = private_root / name
        if dest.exists():
            continue
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(src), str(dest))
        moved += 1
    return moved
