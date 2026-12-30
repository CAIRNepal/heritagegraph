"""Fill empty record images from a frozen snapshot keyed by the record's source IRI.

The snapshot comes from a ``tools/fetch_*`` script that matched each record on an
identifier it already carries (for DANAM monuments, the code heidICON puts in its
file names). Each item holds the image with its credit and a citation of the match.
This module never touches the network, and never replaces an image.
"""

from __future__ import annotations

from collections import Counter
from typing import Any

from apps.cidoc_data.models import LodExternalIdentity
from apps.cidoc_data.public_catalog import KIND_BY_MODEL, published
from apps.search.signals import batched_reindex
from django.db import transaction

REQUIRED = ("url", "file", "descriptionUrl", "license", "licenseUrl", "artist")
BATCH = 200


def apply_record_images(
    snapshot: dict[str, Any], *, dry_run: bool = True, limit: int | None = None
) -> Counter:
    """Fill the empty ``media`` of published records in the snapshot. Idempotent."""
    items = snapshot["items"]
    report: Counter = Counter(in_snapshot=len(items))
    rows = LodExternalIdentity.objects.filter(
        external_iri__in=list(items)
    ).select_related("content_type")
    targets: dict[type, dict[str, str]] = {}
    for row in rows:
        model = row.content_type.model_class()
        if model in KIND_BY_MODEL:
            targets.setdefault(model, {})[row.object_id] = row.external_iri
    report["matched_records"] = sum(len(t) for t in targets.values())
    left = limit
    for model, iri_of in targets.items():
        empty = published(KIND_BY_MODEL[model]).filter(media=[])
        pks = list(
            empty.filter(pk__in=list(iri_of))
            .order_by("pk")
            .values_list("pk", flat=True)
        )
        report["already_had_image_or_unpublished"] += len(iri_of) - len(pks)
        if left is not None:
            pks = pks[:left]
            left -= len(pks)
        for i in range(0, len(pks), BATCH):
            with transaction.atomic(), batched_reindex():
                batch = empty.filter(pk__in=pks[i : i + BATCH]).order_by("pk")
                for obj in batch if dry_run else batch.select_for_update():
                    item = items[iri_of[str(obj.pk)]]
                    if not all(item["media"].get(k) for k in REQUIRED):
                        report["skipped_incomplete_credit"] += 1
                        continue
                    report["filled"] += 1
                    if dry_run:
                        continue
                    obj.media = [item["media"]]
                    obj.field_sources = {
                        **(obj.field_sources or {}),
                        "media": item["citation"],
                    }
                    obj.save(update_fields=["media", "field_sources"])
    return report
