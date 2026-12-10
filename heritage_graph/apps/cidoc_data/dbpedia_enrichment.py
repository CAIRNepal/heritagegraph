"""Link published records to DBpedia and fill what they lack from it.

Two ways in, both ending in ``apply_match``:

* **Exact, automatic** (``reconcile_published``): a published record that already
  has a Wikidata item is matched through DBpedia's ``owl:sameAs`` to that item.
  Nothing is guessed: an item with two DBpedia resources is skipped and counted.
* **Curator-confirmed** (``link_record``): a curator picks one fuzzy candidate and
  the server re-reads that resource from DBpedia before writing.

A name match alone is never written.

What a link adds, and only where the record has nothing yet:

* the DBpedia IRI, as an identifier on the record's identity cluster (projected as
  ``owl:sameAs``) and as a ``LodExternalIdentity`` row, so re-runs are idempotent;
* a Wikimedia Commons image, only when its licence resolves on Commons;
* Nepali / Nepal Bhasa labels in Devanagari that the record lacks.

Existing names, text, images and labels are never replaced. DBpedia article text
is CC BY-SA, so it is not copied; the public record links to the Wikipedia
article instead. Every filled field is cited in ``field_sources`` like the
Wikidata importer does.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from datetime import date
from typing import Any, Iterable

from apps.cidoc_data.models import DataSource, LodExternalIdentity
from apps.cidoc_data.public_catalog import KIND_BY_KEY, WD_ENTITY, Kind, published
from apps.cidoc_data.wikidata_import import _ensure_exact_match
from apps.graph.reconciliation.dbpedia import (
    RESOURCE_PREFIX,
    DbpediaClient,
    DbpediaMatch,
)
from django.contrib.contenttypes.models import ContentType
from django.db import transaction

logger = logging.getLogger(__name__)

CONTRIBUTOR = "dbpedia_reconcile"
DATA_SOURCE_IRI = "https://www.dbpedia.org/"
SCHEME = "dbpedia"


@dataclass
class Outcome:
    """What one record's link did (or, in a dry run, would do)."""

    ref: str
    resource: str = ""
    linked: bool = False
    filled: list[str] = field(default_factory=list)
    skipped: str = ""  # why nothing was written, when that is the case


@dataclass
class Report:
    outcomes: list[Outcome] = field(default_factory=list)
    counts: dict[str, int] = field(default_factory=dict)

    def bump(self, key: str, n: int = 1) -> None:
        self.counts[key] = self.counts.get(key, 0) + n


def ensure_data_source() -> DataSource:
    bound = LodExternalIdentity.objects.filter(external_iri=DATA_SOURCE_IRI).first()
    if bound:
        ds = DataSource.objects.filter(pk=bound.object_id).first()
        if ds:
            return ds
    ds, _ = DataSource.objects.get_or_create(
        name="DBpedia",
        defaults={
            "source_type": "web",
            "url": DATA_SOURCE_IRI,
            "citation": (
                "DBpedia, structured data extracted from Wikipedia. CC BY-SA 3.0. "
                "Used for identifiers, labels and the names of Wikimedia Commons "
                "images; no article text is copied."
            ),
            "note": "Linked by apps.cidoc_data.dbpedia_enrichment.",
            "ingest_status": "ready",
            "access_tier": "public",
            "care_labels": [],
        },
    )
    LodExternalIdentity.objects.update_or_create(
        external_iri=DATA_SOURCE_IRI,
        defaults={
            "content_type": ContentType.objects.get_for_model(
                ds, for_concrete_model=True
            ),
            "object_id": str(ds.pk),
            "import_pass": CONTRIBUTOR,
        },
    )
    return ds


def record_ref(kind: Kind, obj: Any) -> str:
    return f"hg-{kind.key}-{obj.pk}"


def dbpedia_link_of(obj: Any) -> LodExternalIdentity | None:
    return LodExternalIdentity.objects.filter(
        content_type=ContentType.objects.get_for_model(obj, for_concrete_model=True),
        object_id=str(obj.pk),
        external_iri__startswith=RESOURCE_PREFIX,
    ).first()


def _citation(
    match: DbpediaMatch, what: str, retrieved: str, media: dict | None = None
) -> str:
    via = f" (owl:sameAs Wikidata {match.wikidata})" if match.wikidata else ""
    if media:
        what = f"{what} {media['file']} from Wikimedia Commons"
    return f"DBpedia {match.resource}{via}: {what}, retrieved {retrieved}."


def plan(obj: Any, match: DbpediaMatch, media: dict | None) -> list[str]:
    """The fields ``apply_match`` would fill, without writing."""
    out = []
    if media and hasattr(obj, "media") and not obj.media:
        out.append("media")
    if hasattr(obj, "labels"):
        have = obj.labels or {}
        if any(k not in have for k in match.labels):
            out.append("labels")
    return out


def apply_match(
    obj: Any,
    kind: Kind,
    match: DbpediaMatch,
    media: dict | None,
    *,
    source: DataSource | None,
    dry_run: bool = False,
) -> Outcome:
    """Link ``obj`` to ``match`` and fill its empty fields. Idempotent.

    ``source`` is the DBpedia DataSource; a dry run writes nothing and needs none.
    """
    out = Outcome(ref=record_ref(kind, obj), resource=match.resource)
    ct = ContentType.objects.get_for_model(obj, for_concrete_model=True)

    elsewhere = (
        LodExternalIdentity.objects.filter(external_iri=match.resource)
        .exclude(content_type=ct, object_id=str(obj.pk))
        .exists()
    )
    if elsewhere:
        out.skipped = "resource_linked_to_another_record"
        return out
    existing = dbpedia_link_of(obj)
    if existing and existing.external_iri != match.resource:
        out.skipped = "record_linked_to_another_resource"
        return out

    out.filled = plan(obj, match, media)
    out.linked = True
    if dry_run:
        return out

    assert source is not None, "a write needs the DBpedia DataSource"
    retrieved = date.today().isoformat()
    with transaction.atomic():
        LodExternalIdentity.objects.update_or_create(
            external_iri=match.resource,
            defaults={
                "content_type": ct,
                "object_id": str(obj.pk),
                "import_pass": CONTRIBUTOR,
            },
        )
        _ensure_exact_match(
            obj,
            match.label or getattr(obj, "name", "") or str(obj.pk),
            match.resource,
            source,
            scheme=SCHEME,
            authority="DBpedia",
            contributor=CONTRIBUTOR,
        )
        changed: list[str] = []
        sources = dict(getattr(obj, "field_sources", None) or {})
        if "media" in out.filled and media:
            obj.media = [media]
            sources["media"] = _join(
                sources.get("media"), _citation(match, "image", retrieved, media)
            )
            changed.append("media")
        if "labels" in out.filled:
            obj.labels = {**match.labels, **(obj.labels or {})}
            sources["labels"] = _join(
                sources.get("labels"), _citation(match, "labels", retrieved)
            )
            changed.append("labels")
        if changed:
            obj.field_sources = sources
            obj.save(update_fields=[*changed, "field_sources"])
    return out


def _join(existing: str | None, new: str) -> str:
    return f"{existing} {new}" if existing else new


def _kinds(keys: Iterable[str] | None) -> list[Kind]:
    return [KIND_BY_KEY[k] for k in keys] if keys else list(KIND_BY_KEY.values())


def reconcile_published(
    client: DbpediaClient,
    *,
    kinds: Iterable[str] | None = None,
    limit: int | None = None,
    dry_run: bool = True,
) -> Report:
    """Exact-link every published record that has a Wikidata item.

    ``dry_run`` (the default) reports what would change and writes nothing.
    """
    report = Report()
    source = None if dry_run else ensure_data_source()
    remaining = limit
    for kind in _kinds(kinds):
        ct = ContentType.objects.get_for_model(kind.model, for_concrete_model=True)
        rows = list(
            LodExternalIdentity.objects.filter(
                content_type=ct, external_iri__startswith=WD_ENTITY
            )
            .values_list("object_id", "external_iri")
            .order_by("object_id")
        )
        qid_of = {oid: iri[len(WD_ENTITY) :] for oid, iri in rows}
        objs = {
            str(o.pk): o
            for o in published(kind).filter(pk__in=list(qid_of)).order_by("pk")
        }
        pks = list(objs)
        if remaining is not None:
            pks = pks[:remaining]
            remaining -= len(pks)
        if not pks:
            continue
        qids = [qid_of[p] for p in pks]
        matches, ambiguous = client.lookup_wikidata(qids)
        wanted_files = {
            m.image_file
            for p in pks
            if (m := matches.get(qid_of[p])) and m.image_file and not objs[p].media
        }
        media = client.commons_media(wanted_files) if wanted_files else {}
        for pk in pks:
            obj, qid = objs[pk], qid_of[pk]
            ref = record_ref(kind, obj)
            if qid in ambiguous:
                report.outcomes.append(
                    Outcome(ref=ref, skipped="several_dbpedia_resources")
                )
                report.bump("skipped:several_dbpedia_resources")
                continue
            match = matches.get(qid)
            if match is None:
                report.outcomes.append(Outcome(ref=ref, skipped="no_dbpedia_match"))
                report.bump("no_dbpedia_match")
                continue
            outcome = apply_match(
                obj,
                kind,
                match,
                media.get(match.image_file),
                source=source,
                dry_run=dry_run,
            )
            report.outcomes.append(outcome)
            if outcome.skipped:
                report.bump(f"skipped:{outcome.skipped}")
                continue
            report.bump("linked")
            for f in outcome.filled:
                report.bump(f"filled:{f}")
        if remaining is not None and remaining <= 0:
            break
    return report


def link_record(client: DbpediaClient, kind: Kind, obj: Any, resource: str) -> Outcome:
    """A curator confirmed ``resource`` for ``obj``: re-read it, then link."""
    match = client.by_resource(resource)
    if match is None:
        return Outcome(
            ref=record_ref(kind, obj),
            resource=resource,
            skipped="not_a_dbpedia_article",
        )
    media = None
    if match.image_file and hasattr(obj, "media") and not obj.media:
        media = client.commons_media([match.image_file]).get(match.image_file)
    return apply_match(obj, kind, match, media, source=ensure_data_source())
