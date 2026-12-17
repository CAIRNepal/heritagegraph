"""Photographs of published records.

How a photo reaches a record page:

1. A signed-in contributor uploads it with a licence, a credit line, alt text
   and the basis on which it may be published
   (``POST /api/v1/cidoc/<resource>/<pk>/photos/``). The file is stored once,
   in private gallery storage, with its SHA-256; it is never replaced.
2. The upload stages a change to the record (a new ``Revision`` marked
   ``_change: "photos"``) that appends a reference to the record's ``media``
   list. The record goes back to the review queue; nothing is public yet.
3. When a reviewer accepts, the record's ``media`` list is updated and a new
   ``PublishedVersion`` is recorded. Earlier versions keep their own list.
4. A curator can withdraw a photo (consent revoked, wrong subject). A withdrawn
   photo is hidden in every version and the record shows a withdrawal notice.

A reference in ``media`` looks like ``{"media_id": 12, "sha256": "…", "kind":
"upload"}``. Entries imported from Wikidata keep their old shape (``url``,
``license`` …) and are untouched.

Anonymous visitors get re-encoded JPEG renditions (500, 960 and 1600 px wide),
never the original: re-encoding drops EXIF data such as GPS coordinates that a
phone writes into the file. The original stays available to the uploader and to
reviewers, and its checksum is published.
"""

from __future__ import annotations

import hashlib
import io
import logging
from dataclasses import dataclass, field
from typing import Any

from django.conf import settings
from django.core.files.base import ContentFile
from django.utils import timezone

logger = logging.getLogger(__name__)

PHOTO_KIND = "upload"
CHANGE_MARKER = "photos"
RENDITION_WIDTHS = (500, 960, 1600)
MAX_FILES_PER_REQUEST = 10
ALLOWED_FORMATS = {"JPEG": "jpg", "PNG": "png", "WEBP": "webp"}

LICENSES = {
    "https://creativecommons.org/publicdomain/zero/1.0/": "CC0 1.0",
    "https://creativecommons.org/publicdomain/mark/1.0/": "Public Domain Mark 1.0",
    "https://creativecommons.org/licenses/by/4.0/": "CC BY 4.0",
    "https://creativecommons.org/licenses/by-sa/4.0/": "CC BY-SA 4.0",
}
CONSENT_BASES = {
    "own_work": "I took this photograph",
    "licensed": "The photographer licensed it under the licence given",
    "public_domain": "It is in the public domain",
    "community_consent": "The community or custodians agreed to its publication",
}


def max_bytes() -> int:
    return int(getattr(settings, "RECORD_PHOTO_MAX_BYTES", 20 * 1024 * 1024))


def max_pixels() -> int:
    return int(getattr(settings, "RECORD_PHOTO_MAX_PIXELS", 60_000_000))


def rendition_name(width: int) -> str:
    return f"w{width}.jpg"


# ── validation ───────────────────────────────────────────────────────────


class PhotoRejected(ValueError):
    """An upload or its metadata cannot be accepted. ``errors`` maps field to message."""

    def __init__(self, errors: dict[str, str]):
        super().__init__("; ".join(f"{k}: {v}" for k, v in errors.items()))
        self.errors = errors


@dataclass
class PhotoMeta:
    license: str
    credit: str
    consent_basis: str
    alt_text: str
    caption: str = ""
    access_tier: str = "public"


@dataclass
class CheckedImage:
    data: bytes
    sha256: str
    extension: str
    width: int
    height: int
    name: str = field(default="photo")


def _pick(values: list[str], index: int) -> str:
    """Per-file value: the i-th entry, or the only entry when one is shared."""
    if not values:
        return ""
    if len(values) == 1:
        return values[0].strip()
    return values[index].strip() if index < len(values) else ""


def parse_meta(data, count: int) -> list[PhotoMeta]:
    """Read licence, credit, consent, alt text and caption for ``count`` files.

    Every field may be sent once (shared by all files) or once per file, in
    file order. Licence, credit, consent basis and alt text are required.
    """

    def values(name: str) -> list[str]:
        if hasattr(data, "getlist"):
            return [str(v) for v in data.getlist(name)]
        raw = data.get(name)
        if raw is None:
            return []
        return [str(v) for v in raw] if isinstance(raw, list) else [str(raw)]

    fields = {
        name: values(name)
        for name in (
            "license",
            "credit",
            "consent_basis",
            "alt_text",
            "caption",
            "access_tier",
        )
    }
    errors: dict[str, str] = {}
    for name, vals in fields.items():
        if len(vals) > 1 and len(vals) != count:
            errors[name] = f"Send one value, or one per file ({count})."
    if errors:
        raise PhotoRejected(errors)

    out: list[PhotoMeta] = []
    for i in range(count):
        meta = PhotoMeta(
            license=_pick(fields["license"], i),
            credit=_pick(fields["credit"], i),
            consent_basis=_pick(fields["consent_basis"], i),
            alt_text=_pick(fields["alt_text"], i),
            caption=_pick(fields["caption"], i),
            access_tier=_pick(fields["access_tier"], i) or "public",
        )
        prefix = f"[{i}] " if count > 1 else ""
        if meta.license not in LICENSES:
            errors["license"] = (
                prefix + "Choose one of: " + ", ".join(LICENSES.values()) + "."
            )
        if not meta.credit:
            errors["credit"] = (
                prefix + "Say who took the photograph or holds its rights."
            )
        elif len(meta.credit) > 255:
            errors["credit"] = prefix + "Keep the credit under 255 characters."
        if meta.consent_basis not in CONSENT_BASES:
            errors["consent_basis"] = (
                prefix + "Say on what basis the photo may be published."
            )
        if not meta.alt_text:
            errors["alt_text"] = (
                prefix + "Describe what the photograph shows, for screen readers."
            )
        elif len(meta.alt_text) > 500:
            errors["alt_text"] = prefix + "Keep the description under 500 characters."
        if meta.access_tier not in (
            "public",
            "restricted",
            "community_only",
            "sensitive_indigenous",
        ):
            errors["access_tier"] = prefix + "Unknown access tier."
        out.append(meta)
    if errors:
        raise PhotoRejected(errors)
    return out


def check_image(upload) -> CheckedImage:
    """Read an uploaded file and prove it is a usable photograph."""
    from PIL import Image, UnidentifiedImageError

    size = getattr(upload, "size", None)
    if size is not None and size > max_bytes():
        raise PhotoRejected(
            {"file": f"Photos may be at most {max_bytes() // (1024 * 1024)} MB."}
        )
    data = upload.read()
    if not data:
        raise PhotoRejected({"file": "The file is empty."})
    if len(data) > max_bytes():
        raise PhotoRejected(
            {"file": f"Photos may be at most {max_bytes() // (1024 * 1024)} MB."}
        )
    try:
        with Image.open(io.BytesIO(data)) as probe:
            fmt = probe.format
            width, height = probe.size
            if width * height > max_pixels():
                raise PhotoRejected({"file": "The image has too many pixels."})
            probe.verify()
    except PhotoRejected:
        raise
    except (
        UnidentifiedImageError,
        OSError,
        SyntaxError,
        ValueError,
        Image.DecompressionBombError,
    ):
        raise PhotoRejected(
            {"file": "This is not a JPEG, PNG or WebP image."}
        ) from None
    if fmt not in ALLOWED_FORMATS:
        raise PhotoRejected({"file": "Upload a JPEG, PNG or WebP image."})
    return CheckedImage(
        data=data,
        sha256=hashlib.sha256(data).hexdigest(),
        extension=ALLOWED_FORMATS[fmt],
        width=width,
        height=height,
        name=getattr(upload, "name", "photo") or "photo",
    )


# ── storage ──────────────────────────────────────────────────────────────


def make_renditions(media, data: bytes) -> None:
    """Write the public JPEG renditions; EXIF (GPS, camera) is not carried over."""
    from PIL import Image, ImageOps

    from .gallery_media import derivative_storage_name, gallery_storage

    storage = gallery_storage()
    with Image.open(io.BytesIO(data)) as img:
        img = ImageOps.exif_transpose(img)
        if img.mode not in ("RGB", "L"):
            background = Image.new("RGB", img.size, (255, 255, 255))
            rgba = img.convert("RGBA")
            background.paste(rgba, mask=rgba.split()[-1])
            img = background
        elif img.mode == "L":
            img = img.convert("RGB")
        for width in RENDITION_WIDTHS:
            copy = img.copy()
            if copy.width > width:
                copy.thumbnail((width, width * 10), Image.LANCZOS)
            buf = io.BytesIO()
            copy.save(buf, format="JPEG", quality=85, optimize=True, progressive=True)
            name = derivative_storage_name(media, rendition_name(width))
            if storage.exists(name):
                storage.delete(name)
            storage.save(name, ContentFile(buf.getvalue()))


def create_photo(*, record, entity, image: CheckedImage, meta: PhotoMeta, user):
    """Store one photograph for ``record`` and its renditions. Returns the Media row."""
    from django.contrib.contenttypes.models import ContentType

    from .models import Media

    media = Media(
        media_type="image",
        cultural_entity=entity,
        record_content_type=ContentType.objects.get_for_model(
            type(record), for_concrete_model=True
        ),
        record_object_id=record.pk,
        sha256=image.sha256,
        license=meta.license,
        credit=meta.credit,
        caption=meta.caption,
        alt_text=meta.alt_text,
        consent_basis=meta.consent_basis,
        access_tier=meta.access_tier,
        description=meta.caption,
        width=image.width,
        height=image.height,
        uploaded_by=user,
        ocr_deferred=True,  # a photograph, not a document to transcribe
    )
    media.file.save(
        f"{image.sha256[:16]}.{image.extension}", ContentFile(image.data), save=False
    )
    media.full_clean(exclude=["file"])
    media.save()
    make_renditions(media, image.data)
    return media


def photo_ref(media) -> dict[str, Any]:
    return {"media_id": media.pk, "sha256": media.sha256, "kind": PHOTO_KIND}


def photo_review_entry(media) -> dict[str, Any]:
    """What a reviewer sees about a proposed photo, stored on the staged revision."""
    return {
        "media_id": media.pk,
        "sha256": media.sha256,
        "license": media.license,
        "license_label": LICENSES.get(media.license, media.license),
        "credit": media.credit,
        "consent_basis": media.consent_basis,
        "alt_text": media.alt_text,
        "caption": media.caption,
        "access_tier": media.access_tier,
        "width": media.width,
        "height": media.height,
        "rendition_path": f"/api/v1/data/gallery-media/{media.pk}/derivatives/{rendition_name(960)}/",
    }


def ref_media_id(item: Any) -> int | None:
    """The Media pk an entry of a record's ``media`` list points at, if any."""
    if not isinstance(item, dict) or "media_id" not in item:
        return None
    try:
        return int(item["media_id"])
    except (TypeError, ValueError):
        return None


def foreign_refs(record, items) -> list[int]:
    """Photo references in ``items`` that are not photos of ``record``.

    A record's ``media`` list is editable through ordinary edits, so a forged
    reference to another record's (perhaps restricted) photo must be refused.
    """
    from django.contrib.contenttypes.models import ContentType

    from .models import Media

    ids = {i for i in (ref_media_id(x) for x in items or []) if i is not None}
    if not ids:
        return []
    ct = ContentType.objects.get_for_model(type(record), for_concrete_model=True)
    own = set(
        Media.objects.filter(
            pk__in=ids, record_content_type=ct, record_object_id=record.pk
        ).values_list("pk", flat=True)
    )
    return sorted(ids - own)


# ── visibility ───────────────────────────────────────────────────────────


def can_review(user) -> bool:
    from .permissions import can_curate_qr

    return can_curate_qr(user)


def is_in_published_version(media) -> bool:
    """True when some published version of the photo's record shows it."""
    from .models import PublishedVersion

    versions = PublishedVersion.objects.filter(
        record_content_type_id=media.record_content_type_id,
        record_object_id=media.record_object_id,
    ).values_list("media", flat=True)
    return any(
        ref_media_id(item) == media.pk for items in versions for item in (items or [])
    )


def record_is_visible(media, viewer) -> bool:
    from apps.cidoc_data.list_visibility import entity_is_visible

    model = (
        media.record_content_type.model_class()
        if media.record_content_type_id
        else None
    )
    return model is not None and entity_is_visible(
        model, media.record_object_id, viewer
    )


def photo_is_visible(media, user, request_or_user) -> bool:
    """Visibility of a record photo's renditions.

    Reviewers and the uploader always see it (they must judge or follow it).
    Anyone else sees it only when it is public, not withdrawn, its record is
    visible, and a published version of that record shows it: a photo waiting
    for review is never public.
    """
    if user is not None and (media.uploaded_by_id == user.pk or can_review(user)):
        return True
    if media.withdrawn_at is not None:
        return False
    return (
        media.access_tier == "public"
        and record_is_visible(media, request_or_user)
        and is_in_published_version(media)
    )


def original_is_visible(media, user) -> bool:
    """The untouched original (with its EXIF data): uploader and reviewers only."""
    return user is not None and (media.uploaded_by_id == user.pk or can_review(user))


def withdraw(media, *, user, reason: str) -> None:
    media.withdrawn_at = timezone.now()
    media.withdrawn_reason = reason.strip()
    media.withdrawn_by = user
    media.save(
        update_fields=["withdrawn_at", "withdrawn_reason", "withdrawn_by", "updated_at"]
    )
