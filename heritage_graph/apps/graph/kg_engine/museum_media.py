"""Museum narrative + imagery for live KG nodes (ORM only).

Surfaces contributor ``note`` text, linked ``Media`` uploads and images frozen
with their licence by an authority import. Everything here is backed by a
Postgres row: Postgres is the source of truth and the graph is its projection
(docs/adr/0001-two-read-contracts.md). There is deliberately no fallback to the frontend's demo
corpus; label-matched, uncited prose must never reach a live record. Also emits
``schema:image`` / ``rdfs:comment`` triples for RDF projection.
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field
from typing import Any

from apps.cidoc_data.cidoc_registry_keys import (
    DJANGO_MODEL_TO_REGISTRY_CLASS_KEY,
    registry_class_key_for_model,
)
from apps.graph.ontology_config import RDF_PREFIXES

CRM = RDF_PREFIXES["crm"]
RDFS = RDF_PREFIXES["rdfs"]
SCHEMA_IMAGE = RDF_PREFIXES["schema"] + "image"

#: Upload index lifetime. Short enough that a new upload shows without a
#: restart; long enough that one graph build reads it once. Media saves and
#: deletes also clear it (see ``apps.graph.apps``).
_UPLOAD_INDEX_TTL_SECONDS = 60


@dataclass
class MuseumMediaBundle:
    comment: str | None = None
    image_url: str | None = None
    images: list[str] = field(default_factory=list)
    image_credits: dict[str, dict[str, str]] = field(default_factory=dict)
    narrative_source: str | None = None  # orm_note
    image_source: str | None = None


def comment_from_instance(instance: Any) -> str | None:
    label = getattr(instance, "name", None) or getattr(instance, "title", None)
    note = getattr(instance, "note", None)
    if note and str(note).strip():
        return str(note).strip()[:4000]
    for attr in ("description", "abstract", "summary"):
        raw = getattr(instance, attr, None)
        if not raw or not str(raw).strip():
            continue
        text = str(raw).strip()
        if label and text.lower() == str(label).strip().lower():
            continue
        # Guard against junk (single words, stray punctuation) but keep short
        # real sentences: a 50-char contributor description must not be
        # silently dropped from the graph narrative.
        if len(text) < 20:
            continue
        return text[:4000]
    return None


def _absolute_media_url(file_field: Any) -> str | None:
    if not file_field:
        return None
    try:
        url = file_field.url
    except Exception:
        return None
    if not url:
        return None
    if url.startswith("http://") or url.startswith("https://"):
        return url
    from django.conf import settings

    base = (
        getattr(settings, "PUBLIC_API_BASE_URL", None)
        or getattr(settings, "SITE_URL", None)
        or "http://localhost:8000"
    )
    return f"{str(base).rstrip('/')}{url}"


_upload_index_lock = threading.Lock()
_upload_index: dict[tuple[str, int], list[Any]] | None = None
_upload_index_built_at = 0.0


def clear_upload_media_index(*_args: Any, **_kwargs: Any) -> None:
    """Drop the memoised upload index (signal-receiver compatible)."""
    global _upload_index
    with _upload_index_lock:
        _upload_index = None


def _build_upload_media_index() -> dict[tuple[str, int], list[Any]]:
    """(registry_segment, cidoc_pk) -> image Media linked via entity revisions.

    Two queries in total: revisions, then every image for the entities they
    name (it used to be one Media query per revision).
    """
    from apps.heritage_data.models import Media, Revision
    from django.apps import apps

    entity_for_key: dict[tuple[str, int], Any] = {}
    segment_for_model: dict[str, str | None] = {}
    for entity_id, data in Revision.objects.values_list("entity_id", "data"):
        data = data if isinstance(data, dict) else {}
        model_name = data.get("_cidoc_model")
        cidoc_id = data.get("_cidoc_id")
        if not model_name or cidoc_id is None:
            continue
        name = str(model_name)
        if name not in segment_for_model:
            try:
                segment_for_model[name] = registry_class_key_for_model(
                    apps.get_model("cidoc_data", name)
                )
            except Exception:
                segment_for_model[name] = None
        segment = segment_for_model[name]
        if not segment:
            continue
        try:
            key = (segment, int(cidoc_id))
        except (TypeError, ValueError):
            continue
        entity_for_key.setdefault(key, entity_id)

    media_by_entity: dict[Any, list[Any]] = {}
    for media in Media.objects.filter(
        cultural_entity_id__in=set(entity_for_key.values()), media_type="image"
    ).order_by("id"):
        media_by_entity.setdefault(media.cultural_entity_id, []).append(media)

    return {
        key: media_by_entity[entity_id]
        for key, entity_id in entity_for_key.items()
        if media_by_entity.get(entity_id)
    }


def _cidoc_upload_media_index() -> dict[tuple[str, int], list[Any]]:
    global _upload_index, _upload_index_built_at
    with _upload_index_lock:
        age = time.monotonic() - _upload_index_built_at
        if _upload_index is not None and age < _UPLOAD_INDEX_TTL_SECONDS:
            return _upload_index
    index = _build_upload_media_index()
    with _upload_index_lock:
        _upload_index = index
        _upload_index_built_at = time.monotonic()
    return index


def media_bundle_for_resource(
    segment: str,
    pk: int,
    *,
    label: str | None = None,
    instance: Any | None = None,
) -> MuseumMediaBundle:
    """Resolve narrative + imagery for one curated resource IRI."""
    bundle = MuseumMediaBundle()

    if instance is not None:
        note = comment_from_instance(instance)
        if note:
            bundle.comment = note
            bundle.narrative_source = "orm_note"

    upload_index = _cidoc_upload_media_index()
    uploads = upload_index.get((segment, pk)) or []
    for media in uploads:
        url = _absolute_media_url(media.file)
        if not url:
            continue
        if url not in bundle.images:
            bundle.images.append(url)
        bundle.image_credits[url] = {
            "source": "HeritageGraph contributor upload",
            "license": "See record provenance",
            "artist": getattr(media, "description", None) or "",
        }
    if bundle.images:
        bundle.image_url = bundle.images[0]
        bundle.image_source = "orm_media"

    # Images frozen with their licence by an authority import (Commons via Wikidata).
    for item in (getattr(instance, "media", None) or []) if instance is not None else []:
        url = item.get("url") if isinstance(item, dict) else None
        if not url or url in bundle.images:
            continue
        bundle.images.append(url)
        bundle.image_credits[url] = {
            k: item[k]
            for k in ("source", "license", "licenseUrl", "artist", "descriptionUrl", "retrieved")
            if item.get(k)
        }
        if not bundle.image_url:
            bundle.image_url = url
            bundle.image_source = "record_media"

    return bundle


def representation_triples_for_instance(
    instance: Any,
    subject_uri: str,
) -> tuple[list[tuple[str, str | None, tuple[str, str] | None]], set[str]]:
    """Return (triple tuples, managed predicates) for museum comment + schema:image."""
    from apps.cidoc_data.cidoc_registry_keys import registry_class_key_for_model

    triples: list[tuple[str, str | None, tuple[str, str] | None]] = []
    managed: set[str] = set()

    note = comment_from_instance(instance)
    if note:
        triples.append((subject_uri, RDFS + "comment", (note[:4000], "xsd:string")))
        managed.add(RDFS + "comment")

    segment = registry_class_key_for_model(instance.__class__)
    pk = getattr(instance, "pk", None)
    label = getattr(instance, "name", None) or getattr(instance, "title", None)
    if segment and pk is not None:
        bundle = media_bundle_for_resource(
            segment,
            int(pk),
            label=str(label) if label else None,
            instance=instance,
        )
        for url in bundle.images[:8]:
            triples.append((subject_uri, SCHEMA_IMAGE, (url, "xsd:anyURI")))
        if bundle.images:
            managed.add(SCHEMA_IMAGE)

    return triples, managed


def registry_segment_for_model_name(model_name: str) -> str | None:
    return DJANGO_MODEL_TO_REGISTRY_CLASS_KEY.get(model_name)
