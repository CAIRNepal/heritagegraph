"""Show the place a DANAM import already recorded for a structure.

The importer writes a structure's ``crm:P55`` place to the
``has_current_location`` column only, which no public page reads: relations come
from ``HeritageAssertion``. It also wrote the structure's *own* name to
``location_name``. This module turns the column into an accepted, cited
assertion and repairs the self-named text. The importer and the
``link_danam_places`` command share it.

Some corpora mint one place per monument, named after it. Such a place says
nothing a reader does not already know, so no link is made to it.
"""

from __future__ import annotations

from collections import Counter
from typing import Any

from apps.cidoc_data.danam_import.constants import IMPORT_CONTRIBUTOR
from apps.cidoc_data.list_visibility import published_metadata_q
from apps.cidoc_data.models import (
    ArchitecturalStructure,
    DataSource,
    HeritageAssertion,
    Location,
    LodExternalIdentity,
)
from django.contrib.contenttypes.models import ContentType
from django.db import transaction

LINK_PROPERTY = "relationship.has_current_location"
#: The importer's label for a place with none.
UNNAMED = "Unnamed place"
BATCH_SIZE = 500


def _norm(text: str | None) -> str:
    return " ".join((text or "").split()).casefold()


def place_problem(place_name: str, place_iri: str, structure_name: str) -> str:
    """Why a place is not worth naming to a reader, or ``""``."""
    name = _norm(place_name)
    tail = _norm(place_iri.rstrip("/").rsplit("/", 1)[-1])
    if len(name) < 2 or name == _norm(UNNAMED) or (tail and name == tail):
        return "place_unnamed"
    if name == _norm(structure_name):
        return "place_mirrors_structure"
    return ""


def _identities(model: type, pks: list[int]) -> dict[int, LodExternalIdentity]:
    """The structures-pass identity of each row, when the importer bound one."""
    rows = LodExternalIdentity.objects.filter(
        content_type=ContentType.objects.get_for_model(model),
        object_id__in=[str(pk) for pk in pks],
        import_pass="structures",
    ).order_by("external_iri")
    out: dict[int, LodExternalIdentity] = {}
    for row in rows:
        out.setdefault(int(row.object_id), row)
    return out


def _recorded_source(note: str) -> DataSource | None:
    """The corpus DataSource named by the ``source:`` line the importer wrote."""
    for line in (note or "").splitlines():
        if not line.startswith("source: "):
            continue
        row = LodExternalIdentity.objects.filter(
            external_iri=line.removeprefix("source: ").strip(),
            content_type=ContentType.objects.get_for_model(DataSource),
        ).first()
        if row:
            return DataSource.objects.filter(pk=row.object_id).first()
    return None


def _batch_source(sha256: str) -> DataSource:
    """The import file itself, for rows that name no corpus source."""
    name = f"DANAM bulk import (batch {sha256[:16]})"
    found = DataSource.objects.filter(name=name).first()
    return found or DataSource.objects.create(
        name=name,
        source_type="published",
        citation=f"DANAM HeritageGraph N-Quads import file, SHA-256 {sha256}.",
        ingest_status="ready",
        access_tier="public",
    )


class Result:
    def __init__(self, sample_size: int = 0) -> None:
        self.counts: Counter[str] = Counter()
        self.samples: list[dict[str, Any]] = []
        self.sample_size = sample_size

    def sample(self, **row: Any) -> None:
        if len(self.samples) < self.sample_size:
            self.samples.append(row)


def link_places(pks: list[int], *, apply: bool, result: Result) -> None:
    """Link one batch of structures. The caller provides the transaction."""
    from apps.heritage_data.record_versions import (
        record_published_version,
        versions_of,
    )

    structure_ct = ContentType.objects.get_for_model(ArchitecturalStructure)
    location_ct = ContentType.objects.get_for_model(Location)
    structures = list(
        ArchitecturalStructure.objects.filter(pk__in=pks)
        .select_related("has_current_location")
        .order_by("pk")
    )
    place_pks = [
        s.has_current_location_id for s in structures if s.has_current_location_id
    ]
    structure_ids = _identities(ArchitecturalStructure, [s.pk for s in structures])
    place_ids = _identities(Location, place_pks)
    published = set(
        ArchitecturalStructure.objects.filter(
            published_metadata_q(), pk__in=pks
        ).values_list("pk", flat=True)
    )
    published_places = set(
        Location.objects.filter(published_metadata_q(), pk__in=place_pks).values_list(
            "pk", flat=True
        )
    )
    # Any claim about the place, whatever its status, is a decision already
    # taken: a rejected or superseded one must not come back.
    asserted = set(
        HeritageAssertion.objects.filter(
            content_type=structure_ct,
            object_id__in=pks,
            asserted_property=LINK_PROPERTY,
        ).values_list("object_id", flat=True)
    )

    for s in structures:
        if s.contributor != IMPORT_CONTRIBUTOR:
            result.counts["skipped_not_imported"] += 1
            continue
        if s.pk not in published:
            result.counts["skipped_not_published"] += 1
            continue
        result.counts["examined"] += 1
        place = s.has_current_location
        place_id = place_ids.get(place.pk) if place else None
        place_iri = place_id.external_iri if place_id else ""
        if place is None:
            problem = "no_place"
        elif place.pk not in published_places:
            problem = "place_not_published"
        else:
            problem = place_problem(place.name, place_iri, s.name)

        identity = structure_ids.get(s.pk)
        sha = (identity.source_batch_sha256 if identity else "") or ""
        link = None
        if problem:
            result.counts[f"link_skipped_{problem}"] += 1
        elif s.pk in asserted:
            result.counts["link_skipped_already_asserted"] += 1
        elif place_id is None:
            # Not a place the import made: someone else set this column.
            result.counts["link_skipped_place_not_from_import"] += 1
        elif identity is None or not sha:
            result.counts["link_skipped_no_traceable_source"] += 1
        else:
            link = {"structure": identity.external_iri, "place": place_iri}
            result.counts["links_created"] += 1

        new_location_name = None
        if _norm(s.location_name) and _norm(s.location_name) == _norm(s.name):
            new_location_name = "" if problem else place.name[:200]
            result.counts[
                "location_name_replaced"
                if new_location_name
                else "location_name_blanked"
            ] += 1

        if link or new_location_name is not None:
            result.sample(
                pk=s.pk,
                name=s.name,
                link_to=place.name if link else None,
                location_name=new_location_name,
            )
        if not apply:
            continue
        if link:
            assertion = HeritageAssertion(
                content_type=structure_ct,
                object_id=s.pk,
                object_content_type=location_ct,
                object_object_id=place.pk,
                asserted_property=LINK_PROPERTY,
                source=_recorded_source(s.note) or _batch_source(sha),
                source_citation=(
                    f"DANAM import: {link['structure']} has current location "
                    f"(crm:P55) {link['place']}; batch SHA-256 {sha[:16]}."
                ),
                confidence="likely",
                reconciliation_status="accepted",
                contributed_by=IMPORT_CONTRIBUTOR,
                data_quality_note=f"batch_sha256={sha[:16]}",
            )
            assertion.full_clean()
            assertion.save()
        if new_location_name is not None:
            s.location_name = new_location_name
            s.save(update_fields=["location_name"])
            # A cited version keeps the old text; the change needs its own.
            if versions_of(s).exists():
                record_published_version(
                    s, summary="Place name corrected from the DANAM import"
                )


def link_all_places(
    *, apply: bool, batch_size: int = BATCH_SIZE, sample_size: int = 10
) -> Result:
    """Every imported structure, in batches of one transaction each."""
    from apps.search.signals import batched_reindex

    result = Result(sample_size)
    pks = list(
        ArchitecturalStructure.objects.filter(contributor=IMPORT_CONTRIBUTOR)
        .order_by("pk")
        .values_list("pk", flat=True)
    )
    for start in range(0, len(pks), batch_size):
        with transaction.atomic(), batched_reindex():
            link_places(pks[start : start + batch_size], apply=apply, result=result)
    return result
