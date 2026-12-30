"""Give records imported from Wikidata the image their own Wikidata item names.

A record that came from Wikidata carries its item's Q-ID in its source IRI and in
its citation, so its image needs no matching: it is the item's main image (P18).
Nothing is guessed from a name. A record without an image on its item stays empty.

The images come from a frozen snapshot (``tools/fetch_wikidata_images.py``), each
with the licence and author its Commons file page states, so a run can be repeated
exactly and this module never touches the network.

Only an empty ``media`` is filled. The Q-ID is deliberately *not* added as a
``LodExternalIdentity``: ``public_catalog.public_id`` prefers a Wikidata identity,
so that would change the public address of every record.
"""

from __future__ import annotations

import re
from collections import Counter
from typing import Any, Iterator

from apps.cidoc_data.models import ArchitecturalStructure, LodExternalIdentity
from apps.cidoc_data.public_catalog import KIND_BY_MODEL, published
from apps.search.signals import batched_reindex
from django.contrib.contenttypes.models import ContentType
from django.db import transaction

SOURCE_IRI_RE = re.compile(r"/(Q[1-9][0-9]{0,12})$")
CITED_ITEM_RE = re.compile(r"wikidata\.org/(?:entity|wiki)/(Q[1-9][0-9]{0,12})\b")
REQUIRED = ("url", "file", "descriptionUrl", "license")
BATCH = 200


def exact_qids() -> dict[int, str]:
    """``{structure pk: Q-ID}`` where the source IRI and the citation agree."""
    rows = LodExternalIdentity.objects.filter(
        content_type=ContentType.objects.get_for_model(ArchitecturalStructure),
        external_iri__regex=r"/Q[1-9][0-9]*$",
    ).values_list("object_id", "external_iri")
    by_iri = {
        int(object_id): m[1]
        for object_id, iri in rows.iterator()
        if object_id.isdigit() and (m := SOURCE_IRI_RE.search(iri))
    }
    citations = ArchitecturalStructure.objects.filter(
        source_citation__contains="wikidata.org/"
    ).values_list("pk", "source_citation")
    return {
        pk: by_iri[pk]
        for pk, text in citations.iterator()
        if pk in by_iri and set(CITED_ITEM_RE.findall(text)) == {by_iri[pk]}
    }


def citation(qid: str, item: dict[str, Any], retrieved: str) -> str:
    media = item["media"]
    by = f" by {media['artist']}" if media.get("artist") else ""
    return (
        f"Wikidata {qid} (revision {item['revision']}), main image (P18): "
        f"{media['file']}{by}, {media['license']}, from Wikimedia Commons, "
        f"retrieved {retrieved}."
    )


def _batches(items: list, size: int) -> Iterator[list]:
    for i in range(0, len(items), size):
        yield items[i : i + size]


def apply_images(
    snapshot: dict[str, Any], *, dry_run: bool = True, limit: int | None = None
) -> Counter:
    """Fill the empty ``media`` of every exactly identified record. Idempotent."""
    items, retrieved = snapshot["items"], snapshot["retrieved"]
    report: Counter = Counter()
    qids = exact_qids()
    report["records_with_qid"] = len(qids)
    wanted = sorted(pk for pk, qid in qids.items() if qid in items)
    report["records_without_image_on_item"] = len(qids) - len(wanted)
    kind = KIND_BY_MODEL[ArchitecturalStructure]
    empty = published(kind).filter(media=[])
    open_pks = set(empty.values_list("pk", flat=True))
    todo = [pk for pk in wanted if pk in open_pks]
    report["already_had_image_or_unpublished"] = len(wanted) - len(todo)
    for pks in _batches(todo[:limit], BATCH):
        with transaction.atomic(), batched_reindex():
            rows = empty.filter(pk__in=pks).order_by("pk")
            for obj in rows if dry_run else rows.select_for_update():
                qid = qids[obj.pk]
                item = items[qid]
                if not all(item["media"].get(k) for k in REQUIRED):
                    report["skipped_incomplete_credit"] += 1
                    continue
                report["filled"] += 1
                if dry_run:
                    continue
                obj.media = [item["media"]]
                obj.field_sources = {
                    **(obj.field_sources or {}),
                    "media": citation(qid, item, retrieved),
                }
                obj.save(update_fields=["media", "field_sources"])
    return report
