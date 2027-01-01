"""Writes: visibility, record photos, field notes. Views stay thin."""

from __future__ import annotations

import hashlib
import io

from apps.heritage_data import contributor_terms
from apps.heritage_data.models import Activity, CulturalEntity, Revision
from apps.heritage_data.record_photos import (
    check_image,
    create_photo,
    make_renditions,
    parse_meta,
    photo_ref,
    photo_review_entry,
)
from django.core.files.base import ContentFile
from django.db import transaction
from rest_framework.exceptions import ValidationError

from . import privacy
from .models import (
    FieldNote,
    RecordPhotoAttachment,
    SupportPhoto,
    VisibilityChoice,
)

# ── photos ───────────────────────────────────────────────────────────────


def stripped_jpeg(data: bytes, max_width: int = 1600) -> bytes:
    """Re-encode so no EXIF, XMP or comment (GPS included) survives."""
    from PIL import Image, ImageOps

    with Image.open(io.BytesIO(data)) as img:
        img = ImageOps.exif_transpose(img).convert("RGB")
        img.thumbnail((max_width, max_width * 10), Image.LANCZOS)
        clean = Image.new("RGB", img.size)
        clean.paste(img)
        buf = io.BytesIO()
        clean.save(buf, format="JPEG", quality=85)
    return buf.getvalue()


def save_support_photo(upload, user, meta=None) -> SupportPhoto:
    """``upload`` is an uploaded file; raises ``PhotoRejected`` when unusable."""
    image = check_image(upload)
    data = stripped_jpeg(image.data)
    photo = SupportPhoto(
        owner=user,
        sha256=hashlib.sha256(data).hexdigest(),
        license=meta.license if meta else "",
        credit=meta.credit if meta else "",
        consent_basis=meta.consent_basis if meta else "",
        alt_text=meta.alt_text if meta else "",
    )
    photo.file.save(f"{photo.sha256[:16]}.jpg", ContentFile(data), save=False)
    photo.save()
    return photo


def attach_record_photos(entity, files, data, user):
    """Photos for a record still under review; the reviewer sees them with it."""
    from apps.heritage_data.record_photos import MAX_FILES_PER_REQUEST

    contributor_terms.require_accepted(user)
    cidoc = privacy.record_of(entity)
    if cidoc is None:
        raise ValidationError(
            {"detail": "This kind of contribution cannot hold photos yet."}
        )
    if entity.accepted_revision_id or entity.status not in (
        "draft",
        "pending_review",
        "pending_revision",
    ):
        raise ValidationError(
            {"detail": "Add photos to a published record from its own page."}
        )
    existing = entity.photo_attachments.count()
    if not files:
        raise ValidationError({"file": "Attach at least one photograph."})
    if existing + len(files) > MAX_FILES_PER_REQUEST:
        raise ValidationError(
            {"file": f"A record takes at most {MAX_FILES_PER_REQUEST} photographs."}
        )
    metas = parse_meta(data, len(files))
    images = [check_image(f) for f in files]
    tier = privacy.effective_tier(entity)
    created = []
    with transaction.atomic():
        CulturalEntity.objects.select_for_update().get(pk=entity.pk)
        for image, meta in zip(images, metas):
            # A photo is never more open than its record.
            meta.access_tier = privacy.strictest(meta.access_tier, tier)
            media = create_photo(
                record=cidoc, entity=entity, image=image, meta=meta, user=user
            )
            # The shared renditions keep a JPEG comment; write them again from
            # a copy that carries no metadata at all.
            make_renditions(media, stripped_jpeg(image.data))
            RecordPhotoAttachment.objects.create(entity=entity, media=media)
            created.append(media)
        latest = entity.get_latest_revision()
        revision = Revision.objects.create(
            entity=entity,
            data=dict(latest.data) if latest else {},
            revision_number=(latest.revision_number + 1) if latest else 1,
            created_by=user,
        )  # the pre_save signal adds the photos
        entity.current_revision = revision
        entity.save(update_fields=["current_revision"])
    return created


def merge_attached_photos(entity, data: dict) -> dict:
    """``data`` with the photos awaiting this record's first review."""
    attachments = [
        a.media
        for a in entity.photo_attachments.select_related("media")
        if a.media.withdrawn_at is None
    ]
    if not attachments:
        return data
    ids = {m.pk for m in attachments}

    def others(key):
        return [
            x
            for x in data.get(key) or []
            if not (isinstance(x, dict) and x.get("media_id") in ids)
        ]

    return {
        **data,
        "media": others("media") + [photo_ref(m) for m in attachments],
        "_photos": others("_photos") + [photo_review_entry(m) for m in attachments],
    }


# ── visibility ───────────────────────────────────────────────────────────


def apply_floor(entity, data: dict) -> dict:
    """``data`` no more open than the entity's chosen visibility."""
    row = entity.visibility_choices.order_by("-created_at").first()
    if row is None or row.tier == "public":
        return data
    tier = privacy.strictest(data.get("access_tier"), row.tier)
    return {**data, "access_tier": tier}


@transaction.atomic
def set_visibility(entity, choice: str, reason: str, user) -> str:
    """Store a visibility choice and apply it to the record at once.

    The permission class has already decided that ``user`` may move from the
    current tier to this one.
    """
    tier = privacy.VISIBILITY[choice]
    CulturalEntity.objects.select_for_update().get(pk=entity.pk)
    VisibilityChoice.objects.create(
        entity=entity, tier=tier, reason=reason, set_by=user
    )

    cidoc = privacy.record_of(entity)
    if cidoc is not None:
        cidoc.access_tier = tier
        cidoc.save(update_fields=["access_tier"])
    # A review applies the revision onto the record, so the revisions under
    # review must say the same thing.
    revisions = {
        r.pk: r for r in (entity.current_revision, entity.get_latest_revision()) if r
    }
    for revision in revisions.values():
        data = dict(revision.data or {})
        data["access_tier"] = tier
        revision.data = data
        revision.save(update_fields=["data"])
    return tier


# ── field notes ──────────────────────────────────────────────────────────

CATEGORIES = [c for c, _ in CulturalEntity.CATEGORY_CHOICES]


def blur(latitude, longitude, exact: bool):
    """Keep about a kilometre of precision unless the user chose the exact spot."""
    if latitude is None or longitude is None:
        return None, None
    if exact:
        return latitude, longitude
    return round(latitude, 2), round(longitude, 2)


@transaction.atomic
def convert_field_note(note: FieldNote, *, name, category, include_location, user):
    """Send a field note to review as a record credited to its author.

    The note's photo stays private. The location goes along only when asked for.
    """
    note = FieldNote.objects.select_for_update().get(pk=note.pk)
    if note.entity_id:
        raise ValidationError({"detail": "This note is already a record."})
    owner = note.owner
    contributor_terms.require_accepted(owner)
    data = {"name": name, "description": note.text, "category": category}
    if note.place_text:
        data["location_name"] = note.place_text
    if include_location and note.latitude is not None:
        data["coordinates"] = f"{note.latitude}, {note.longitude}"
    data["source_citation"] = "Field note by the contributor"
    entity = CulturalEntity.objects.create(
        name=name,
        description=note.text,
        category=category,
        status="pending_review",
        contributor=owner,
    )
    revision = Revision.objects.create(
        entity=entity, data=data, revision_number=1, created_by=user
    )
    entity.current_revision = revision
    entity.save(update_fields=["current_revision"])
    Activity.objects.create(
        entity=entity,
        user=owner,
        activity_type="submitted",
        comment=f'Submitted "{name}" from a field note',
    )
    note.entity = entity
    note.save(update_fields=["entity", "updated_at"])
    return entity


def accepted_at(entity):
    row = (
        Activity.objects.filter(entity=entity, activity_type="accepted")
        .order_by("-created_at")
        .first()
    )
    return row.created_at if row else None
