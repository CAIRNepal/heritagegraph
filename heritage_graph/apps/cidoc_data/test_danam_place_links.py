"""Imported places become cited links: the importer and ``link_danam_places``.

Every record here is invented test data in the shape of the DANAM corpus.
"""

import json
import tempfile
from io import StringIO
from pathlib import Path

from apps.cidoc_data.danam_import.materialize import run_import
from apps.cidoc_data.models import (
    ArchitecturalStructure,
    DataSource,
    HeritageAssertion,
    Location,
)
from apps.heritage_data.models import PublishedVersion
from apps.search.models import SearchDocument
from django.contrib.contenttypes.models import ContentType
from django.core.management import call_command
from django.test import TestCase

HG = "https://cair-nepal.org/heritagegraph/"
RDFS_LABEL = "http://www.w3.org/2000/01/rdf-schema#label"
TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type"
P55 = "http://www.cidoc-crm.org/cidoc-crm/P55_has_current_location"
INFLUENCED = "http://www.w3.org/ns/prov#wasInfluencedBy"
WIKIDATA_CORPUS = "https://data.cair-nepal.org/heritagegraph/source/wikidata"
BASE = "https://example.org/test/"
LINK = "relationship.has_current_location"


def corpus() -> str:
    lines = []

    def iri(s, p, o):
        lines.append(f"<{s}> <{p}> <{o}> <{BASE}g> .")

    def label(s, text):
        lines.append(f'<{s}> <{RDFS_LABEL}> "{text}"@en <{BASE}g> .')

    def structure(slug, name, place=None):
        s = BASE + slug
        iri(s, TYPE, HG + "ArchitecturalStructure")
        label(s, name)
        if place:
            iri(s, P55, BASE + place)
        return s

    # A real place shared by two structures, a place minted for one monument,
    # a place with no label, and a structure with no place at all.
    first = structure("s1", "Test First Temple", "square")
    iri(first, INFLUENCED, WIKIDATA_CORPUS)
    structure("s2", "Test Second Temple", "square")
    structure("s3", "Test Mirror Temple", "mirror")
    structure("s4", "Test Nameless Place Temple", "node123")
    structure("s5", "Test Homeless Temple")
    label(BASE + "square", "Test Shared Square")
    label(BASE + "mirror", "test mirror temple")
    return "\n".join(lines) + "\n"


def import_corpus():
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "test.nq"
        path.write_text(corpus(), encoding="utf-8")
        return run_import(path, dry_run=False, include_reject_audit=False)


def structure(name):
    return ArchitecturalStructure.objects.get(name=name)


def links():
    return HeritageAssertion.objects.filter(asserted_property=LINK)


def as_imported_before():
    """What an import left behind before it made links."""
    links().delete()
    DataSource.objects.filter(name__startswith="DANAM bulk import").delete()
    for s in ArchitecturalStructure.objects.all():
        s.location_name = s.name
        s.save(update_fields=["location_name"])


def command(*args):
    out = StringIO()
    call_command("link_danam_places", *args, "--json", stdout=out)
    return json.loads(out.getvalue())


class ImporterPlaceLinkTest(TestCase):
    def test_a_new_import_links_places_and_names_them(self):
        report = import_corpus()
        self.assertEqual(report.failures, [])
        self.assertEqual(
            sorted(links().values_list("object_id", flat=True)),
            sorted(
                structure(n).pk for n in ("Test First Temple", "Test Second Temple")
            ),
        )
        names = dict(
            ArchitecturalStructure.objects.values_list("name", "location_name")
        )
        self.assertEqual(names["Test First Temple"], "Test Shared Square")
        self.assertEqual(names["Test Mirror Temple"], "")
        self.assertEqual(names["Test Nameless Place Temple"], "")
        self.assertEqual(names["Test Homeless Temple"], "")

    def test_the_link_cites_what_the_import_recorded(self):
        import_corpus()
        first = links().get(object_id=structure("Test First Temple").pk)
        self.assertEqual(first.source.name, "Wikidata (DANAM corpus)")
        self.assertIn(f"{BASE}s1", first.source_citation)
        self.assertIn(f"{BASE}square", first.source_citation)
        self.assertEqual(
            (first.reconciliation_status, first.confidence, first.contributed_by),
            ("accepted", "likely", "danam_import"),
        )
        second = links().get(object_id=structure("Test Second Temple").pk)
        self.assertTrue(second.source.name.startswith("DANAM bulk import (batch "))

    def test_importing_again_changes_nothing(self):
        import_corpus()
        before = (links().count(), DataSource.objects.count())
        import_corpus()
        self.assertEqual((links().count(), DataSource.objects.count()), before)


class LinkDanamPlacesCommandTest(TestCase):
    def setUp(self):
        import_corpus()
        as_imported_before()

    def test_dry_run_writes_nothing(self):
        sources = DataSource.objects.count()
        data = command()
        self.assertFalse(data["applied"])
        self.assertEqual(data["counts"]["links_created"], 2)
        self.assertEqual(data["counts"]["link_skipped_place_mirrors_structure"], 1)
        self.assertEqual(data["counts"]["link_skipped_place_unnamed"], 1)
        self.assertEqual(data["counts"]["link_skipped_no_place"], 1)
        self.assertEqual(data["counts"]["location_name_replaced"], 2)
        self.assertEqual(data["counts"]["location_name_blanked"], 3)
        self.assertEqual(links().count(), 0)
        self.assertEqual(DataSource.objects.count(), sources)
        self.assertEqual(
            structure("Test First Temple").location_name, "Test First Temple"
        )

    def test_apply_links_repairs_and_is_idempotent(self):
        data = command("--apply", "--batch-size", "2")
        self.assertEqual(data["counts"]["links_created"], 2)
        self.assertEqual(links().count(), 2)
        self.assertEqual(
            structure("Test First Temple").location_name, "Test Shared Square"
        )
        self.assertEqual(structure("Test Mirror Temple").location_name, "")
        again = command("--apply")["counts"]
        self.assertNotIn("links_created", again)
        self.assertNotIn("location_name_replaced", again)
        self.assertNotIn("location_name_blanked", again)
        self.assertEqual(again["link_skipped_already_asserted"], 2)

    def test_the_link_is_public_and_the_search_index_follows(self):
        first = structure("Test First Temple")
        with self.captureOnCommitCallbacks(execute=True):
            command("--apply")
        record = self.client.get(
            f"/api/v1/cidoc/public/records/hg-structure-{first.pk}/"
        ).json()
        self.assertEqual(
            [(r["label"], r["target"]["name"]) for r in record["relations"]],
            [("Located at", "Test Shared Square")],
        )
        document = SearchDocument.objects.get(kind="structure", object_id=str(first.pk))
        self.assertIn("Test Shared Square", str(document.__dict__))

    def test_a_decision_already_taken_is_not_overridden(self):
        first = structure("Test First Temple")
        place = first.has_current_location
        HeritageAssertion.objects.create(
            content_type=_ct(ArchitecturalStructure),
            object_id=first.pk,
            object_content_type=_ct(Location),
            object_object_id=place.pk,
            asserted_property=LINK,
            reconciliation_status="rejected",
        )
        command("--apply")
        self.assertEqual(
            list(
                links()
                .filter(object_id=first.pk)
                .values_list("reconciliation_status", flat=True)
            ),
            ["rejected"],
        )

    def test_curator_work_is_left_alone(self):
        first = structure("Test First Temple")
        first.location_name = "Curator's Own Words"
        first.save(update_fields=["location_name"])
        second = structure("Test Second Temple")
        second.has_current_location = Location.objects.create(
            name="Test Curator Place", status="accepted"
        )
        second.save(update_fields=["has_current_location"])
        mirror = structure("Test Mirror Temple")
        mirror.contributor = "someone"
        mirror.save(update_fields=["contributor"])

        data = command("--apply")

        self.assertEqual(
            structure("Test First Temple").location_name, "Curator's Own Words"
        )
        self.assertFalse(links().filter(object_id=second.pk).exists())
        self.assertEqual(data["counts"]["link_skipped_place_not_from_import"], 1)
        self.assertEqual(
            structure("Test Mirror Temple").location_name, "Test Mirror Temple"
        )

    def test_unpublished_records_are_not_touched(self):
        ArchitecturalStructure.objects.filter(name="Test First Temple").update(
            status="draft"
        )
        Location.objects.filter(name="Test Shared Square").update(status="draft")
        data = command("--apply")
        self.assertEqual(data["counts"]["skipped_not_published"], 1)
        self.assertEqual(data["counts"]["link_skipped_place_not_published"], 1)
        self.assertEqual(links().count(), 0)
        # An unpublished place's name must not reach the public record.
        self.assertEqual(structure("Test Second Temple").location_name, "")

    def test_a_record_with_versions_gets_a_new_one(self):
        first = structure("Test First Temple")
        PublishedVersion.objects.create(
            record_content_type=_ct(ArchitecturalStructure),
            record_object_id=first.pk,
            number=1,
        )
        command("--apply")
        latest = PublishedVersion.objects.filter(record_object_id=first.pk).order_by(
            "-number"
        )[0]
        self.assertEqual(latest.number, 2)
        self.assertEqual(latest.snapshot["location_name"], "Test Shared Square")


def _ct(model):
    return ContentType.objects.get_for_model(model)
