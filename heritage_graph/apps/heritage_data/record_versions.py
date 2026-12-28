"""Published versions of CIDOC records: the unit a citation points at.

A version is recorded every time a review is accepted
(``accept_contribution``). Version numbers are consecutive per record and are
never reused or rewritten, so "version 3 of hg-monument-12" means the same
facts and photographs for as long as the record exists.

Records published before versions existed, or imported without review, get a
version 1 from their live row (``ensure_initial_version`` /
``backfill_published_versions``).
"""

from __future__ import annotations

import copy
import logging
from typing import Any

from django.contrib.contenttypes.models import ContentType
from django.db import IntegrityError, transaction

logger = logging.getLogger(__name__)

# Columns that describe the workflow or the row itself, not the published content.
_SNAPSHOT_EXCLUDED = frozenset({"id", "status", "contributor", "created_at"})


def _json_safe(value: Any) -> Any:
    from apps.cidoc_data.registry_validation import coerce_for_jsonschema

    return coerce_for_jsonschema(value)


def snapshot_of(instance) -> dict[str, Any]:
    """The record's own columns, JSON-safe, keyed by attribute name (``source_id``)."""
    out: dict[str, Any] = {}
    for field in instance._meta.concrete_fields:
        if field.primary_key or field.name in _SNAPSHOT_EXCLUDED:
            continue
        out[field.attname] = _json_safe(getattr(instance, field.attname))
    return out


def _record_ct(instance) -> ContentType:
    return ContentType.objects.get_for_model(type(instance), for_concrete_model=True)


def versions_of(instance):
    """Published versions of ``instance``, newest first."""
    from .models import PublishedVersion

    return PublishedVersion.objects.filter(
        record_content_type=_record_ct(instance), record_object_id=instance.pk
    ).order_by("-number")


def latest_version(instance):
    return versions_of(instance).first()


def version_of(instance, number: int):
    return versions_of(instance).filter(number=number).first()


def record_published_version(
    instance, *, entity=None, revision=None, editor=None, summary: str = ""
):
    """Append the next published version of ``instance`` from its current row.

    Call inside the transaction that published the row. Numbering is serialized
    by locking the record row, so two concurrent accepts cannot share a number.
    """
    from .models import PublishedVersion

    model = type(instance)
    with transaction.atomic():
        model.objects.select_for_update().filter(pk=instance.pk).first()
        latest = latest_version(instance)
        number = (latest.number + 1) if latest else 1
        return PublishedVersion.objects.create(
            record_content_type=_record_ct(instance),
            record_object_id=instance.pk,
            number=number,
            entity=entity,
            revision=revision,
            snapshot=snapshot_of(instance),
            media=_json_safe(list(getattr(instance, "media", None) or [])),
            change_summary=summary[:255],
            published_by=editor,
        )


def ensure_initial_version(instance, *, published_at=None):
    """Version 1 from the live row, for a published record that has none yet."""
    from .models import PublishedVersion

    if versions_of(instance).exists():
        return None
    try:
        with transaction.atomic():
            kwargs = {}
            if published_at is not None:
                kwargs["published_at"] = published_at
            return PublishedVersion.objects.create(
                record_content_type=_record_ct(instance),
                record_object_id=instance.pk,
                number=1,
                snapshot=snapshot_of(instance),
                media=_json_safe(list(getattr(instance, "media", None) or [])),
                change_summary="Published before version history was kept",
                **kwargs,
            )
    except IntegrityError:
        return None  # created concurrently


def instance_at_version(instance, version):
    """An unsaved copy of ``instance`` holding the columns of ``version``.

    Only the record's own columns are restored; links to other records and
    assertions are read live. Never save the returned object.
    """
    at = copy.copy(instance)
    at._state = copy.copy(instance._state)
    at._state.fields_cache = {}
    fields = {f.attname: f for f in instance._meta.concrete_fields}
    for attname, raw in (version.snapshot or {}).items():
        field = fields.get(attname)
        if field is None or field.primary_key:
            continue
        try:
            value = field.to_python(raw)
        except Exception:
            value = raw
        setattr(at, attname, value)
    at.media = list(version.media or [])
    at._published_version = version
    return at


def backfill_published_versions(models=None) -> int:
    """Give every published record without versions a version 1. Idempotent."""
    from apps.cidoc_data import public_catalog
    from apps.cidoc_data.publication_policy import is_published_for_rdf

    from .models import PublishedVersion

    if models is None:
        models = [k.model for k in public_catalog.KINDS]
    created = 0
    for model in models:
        kind = public_catalog.KIND_BY_MODEL.get(model)
        # A record the catalog does not list (an imported mirror place) has no
        # page a version could be cited from.
        rows = (
            public_catalog.published(kind)
            if kind is not None and kind.listed
            else model.objects.all()
        )
        # Already versioned rows are left out in the query, so a start-up run
        # costs what is new and not what is stored.
        versioned = PublishedVersion.objects.filter(
            record_content_type=ContentType.objects.get_for_model(
                model, for_concrete_model=True
            )
        ).values("record_object_id")
        for obj in rows.exclude(pk__in=versioned).iterator():
            if not is_published_for_rdf(obj):
                continue
            published_at = getattr(obj, "updated_at", None) or getattr(
                obj, "created_at", None
            )
            if ensure_initial_version(obj, published_at=published_at) is not None:
                created += 1
    return created
