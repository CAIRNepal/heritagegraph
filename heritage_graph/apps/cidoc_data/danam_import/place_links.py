"""Show the place a DANAM import already recorded for a structure.

The importer writes a structure's ``crm:P55`` place to the
``has_current_location`` column only, which no public page reads: relations come
from ``HeritageAssertion``. It also wrote the structure's *own* name to
``location_name``. This module turns the column into an accepted, cited
assertion and repairs the self-named text. The importer and the
``link_danam_places`` command share it.

A link is made only when the import file itself states it: the caller passes the
file's (structure, place) pairs and its SHA-256, and a column that says anything
else is someone's edit, not DANAM's statement.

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


def _identities(model: type, pks: list[int]) -> dict[int, list[LodExternalIdentity]]:
    """The structures-pass identities of each row, where the importer bound any."""
    rows = LodExternalIdentity.objects.filter(
        content_type=ContentType.objects.get_for_model(model),
        object_id__in=[str(pk) for pk in pks],
        import_pass="structures",
    ).order_by("external_iri")
    out: dict[int, list[LodExternalIdentity]] = {}
    for row in rows:
        out.setdefault(int(row.object_id), []).append(row)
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
    name = f"HeritageGraph DANAM import file (batch {sha256[:16]})"
    found = DataSource.objects.filter(name=name).first()
    return found or DataSource.objects.create(
        name=name,
        # A compiled data file is none of the source categories.
        source_type="",
        citation=(
            "HeritageGraph's import file (N-Quads), built from DANAM and other "
            f"sources. SHA-256 {sha256}."
        ),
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


def link_places(
    pks: list[int],
    *,
    pairs: set[tuple[str, str]],
    sha256: str,
    apply: bool,
    result: Result,
) -> None:
    """Link one batch of structures. The caller provides the transaction.

    ``pairs`` are the (structure IRI, place IRI) statements of the import file
    whose hash is ``sha256``.
    """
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
    claims: dict[int, list[HeritageAssertion]] = {}
    for claim in HeritageAssertion.objects.filter(
        content_type=structure_ct,
        object_id__in=pks,
        asserted_property=LINK_PROPERTY,
    ).order_by("pk"):
        claims.setdefault(claim.object_id, []).append(claim)
    replaced_by_import = set(
        HeritageAssertion.objects.filter(
            content_type=structure_ct,
            object_id__in=pks,
            asserted_property=LINK_PROPERTY,
            contributed_by=IMPORT_CONTRIBUTOR,
            supersedes__isnull=False,
        ).values_list("supersedes_id", flat=True)
    )

    for s in structures:
        if s.contributor != IMPORT_CONTRIBUTOR:
            result.counts["skipped_not_imported"] += 1
            continue
        if s.pk not in published:
            result.counts["skipped_not_published"] += 1
            continue
        result.counts["examined"] += 1
        identities = structure_ids.get(s.pk, [])
        iris = [i.external_iri for i in identities if i.source_batch_sha256 == sha256]
        if identities and not iris:
            # This file is not the one the record was last imported from.
            result.counts["skipped_other_batch"] += 1
            continue
        place = s.has_current_location
        stated = None
        if place and iris:
            stated = next(
                (
                    (iri, p.external_iri)
                    for iri in iris
                    for p in place_ids.get(place.pk, [])
                    if (iri, p.external_iri) in pairs
                ),
                None,
            )
            if stated is None:
                result.counts["column_disagrees_with_file"] += 1
                continue
        if place is None:
            problem = "no_place"
        elif place.pk not in published_places:
            problem = "place_not_published"
        else:
            own = place_ids.get(place.pk, [])
            place_iri = stated[1] if stated else own[0].external_iri if own else ""
            problem = place_problem(place.name, place_iri, s.name)

        mine = claims.get(s.pk, [])
        # One claim from anyone else and the question is a curator's to settle.
        curated = any(c.contributed_by != IMPORT_CONTRIBUTOR for c in mine)
        same = [
            c
            for c in mine
            if place
            and c.object_content_type_id == location_ct.pk
            and c.object_object_id == place.pk
        ]
        # The importer's standing claims about a place the file has moved on from.
        stale = [
            c
            for c in mine
            if stated
            and not curated
            and c not in same
            and c.reconciliation_status == "accepted"
        ]
        # Rejected, disputed or retired by a curator: it must not come back.
        decided = any(
            not (c.reconciliation_status == "superseded" and c.pk in replaced_by_import)
            for c in same
        )
        link = None
        if problem:
            result.counts[f"link_skipped_{problem}"] += 1
        elif curated or decided:
            result.counts["link_skipped_already_asserted"] += 1
        elif not iris:
            result.counts["link_skipped_no_traceable_source"] += 1
        else:
            link = stated
            result.counts["links_created"] += 1
        # A new place that is not worth naming still ends the old claim.
        retiring = bool(stale) and (
            link is not None or problem in ("place_unnamed", "place_mirrors_structure")
        )
        if retiring:
            result.counts["link_replaced" if link else "link_retired"] += len(stale)

        old_names = {_norm(s.name)}
        if retiring:
            old_names |= {
                _norm(name)
                for name in Location.objects.filter(
                    pk__in=[c.object_object_id for c in stale]
                ).values_list("name", flat=True)
            }
        new_location_name = None
        wanted = "" if problem else place.name[:200]
        if (
            _norm(s.location_name)
            and _norm(s.location_name) in old_names
            and s.location_name != wanted
        ):
            new_location_name = wanted
            result.counts[
                "location_name_replaced" if wanted else "location_name_blanked"
            ] += 1

        if link or retiring or new_location_name is not None:
            result.sample(
                pk=s.pk,
                name=s.name,
                link_to=place.name if link else None,
                location_name=new_location_name,
            )
        if not apply:
            continue
        if retiring:
            for claim in stale:
                claim.reconciliation_status = "superseded"
                claim.save(update_fields=["reconciliation_status"])
        if link:
            assertion = HeritageAssertion(
                content_type=structure_ct,
                object_id=s.pk,
                object_content_type=location_ct,
                object_object_id=place.pk,
                asserted_property=LINK_PROPERTY,
                source=_recorded_source(s.note) or _batch_source(sha256),
                source_citation=(
                    f"HeritageGraph import file: {link[0]} has current location "
                    f"(crm:P55) {link[1]}; batch SHA-256 {sha256[:16]}."
                ),
                confidence="likely",
                reconciliation_status="accepted",
                contributed_by=IMPORT_CONTRIBUTOR,
                data_quality_note=f"batch_sha256={sha256[:16]}",
                supersedes=stale[0] if retiring else None,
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
    *,
    pairs: set[tuple[str, str]],
    sha256: str,
    apply: bool,
    batch_size: int = BATCH_SIZE,
    sample_size: int = 10,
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
            link_places(
                pks[start : start + batch_size],
                pairs=pairs,
                sha256=sha256,
                apply=apply,
                result=result,
            )
    return result
