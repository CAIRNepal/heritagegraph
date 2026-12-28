"""``manage.py report_connectivity``: what it counts and what it leaves out."""

import json
from io import StringIO

from apps.cidoc_data.models import (
    ArchitecturalStructure,
    Deity,
    HeritageAssertion,
    Location,
)
from apps.heritage_data.models import Media
from django.contrib.contenttypes.models import ContentType
from django.core.management import call_command
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext


def relate(subject, obj, code, **extra):
    def ct(o):
        return ContentType.objects.get_for_model(o, for_concrete_model=True)

    fields = {
        "reconciliation_status": "accepted",
        "confidence": "likely",
        "source_citation": "Test citation",
    }
    return HeritageAssertion.objects.create(
        content_type=ct(subject),
        object_id=subject.pk,
        object_content_type=ct(obj),
        object_object_id=obj.pk,
        asserted_property=f"relationship.{code}",
        **(fields | extra),
    )


def report():
    out = StringIO()
    call_command("report_connectivity", "--json", stdout=out)
    return json.loads(out.getvalue())


def row(rows, key, value):
    return next(r for r in rows if r[key] == value)


class ConnectivityReportTest(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.place = Location.objects.create(name="Test Place", status="accepted")
        cls.deity = Deity.objects.create(name="Test Deity", status="accepted")
        cls.linked = ArchitecturalStructure.objects.create(
            name="Test Linked Temple",
            structure_type="temple",
            location_name="Test Place",
            has_current_location=cls.place,
            status="accepted",
        )
        # Its place is known only to the column, and it names itself as its place.
        cls.unasserted = ArchitecturalStructure.objects.create(
            name="Test Self Temple",
            structure_type="Other",
            location_name="test self temple ",
            has_current_location=cls.place,
            status="accepted",
        )
        cls.draft = ArchitecturalStructure.objects.create(
            name="Test Draft Temple",
            structure_type="temple",
            has_current_location=cls.place,
            status="draft",
        )
        relate(cls.linked, cls.place, "has_current_location")
        relate(cls.linked, cls.deity, "dedicated_to")
        relate(cls.linked, cls.deity, "dedicated_to")  # the same edge, cited twice
        relate(cls.draft, cls.deity, "dedicated_to")  # one end is not published
        relate(cls.unasserted, cls.deity, "dedicated_to", contributed_by="test-seed")
        relate(
            cls.unasserted,
            cls.deity,
            "invokes_deity",
            reconciliation_status="pending",
        )

    def test_records_count_published_and_total(self):
        records = report()["records"]
        structures = row(records, "model", "ArchitecturalStructure")
        self.assertEqual((structures["published"], structures["total"]), (2, 3))
        self.assertEqual(row(records, "model", "Location")["category"], "places")
        self.assertIsNone(row(records, "model", "CasteGroup")["kind"])

    def test_relations_are_distinct_published_and_curated(self):
        relations = report()["relations"]
        self.assertEqual(relations["total"], 2)
        self.assertEqual(
            relations["by_predicate"], {"dedicated_to": 1, "has_current_location": 1}
        )
        self.assertEqual(relations["not_location"], 1)
        self.assertEqual(relations["not_location_percent"], 50.0)
        self.assertEqual(relations["excluded_test_contributor"], 1)

    def test_records_without_relations(self):
        rows = report()["without_relations"]
        self.assertEqual(row(rows, "kind", "structure")["without_relations"], 1)
        self.assertEqual(row(rows, "kind", "deity")["without_relations"], 0)

    def test_field_coverage_does_not_count_other(self):
        rows = report()["field_coverage"]
        fields = row(rows, "kind", "structure")["fields"]
        self.assertEqual(fields["structure_type"], {"filled": 1, "percent": 50.0})
        self.assertEqual(fields["media"]["filled"], 0)

    def test_structure_place_gaps(self):
        places = report()["structure_places"]
        self.assertEqual(places["with_place"], {"published": 2, "total": 3})
        self.assertEqual(
            places["place_without_assertion"], {"published": 1, "total": 2}
        )
        self.assertEqual(
            places["location_name_is_own_name"], {"published": 1, "total": 1}
        )

    def test_text_output_names_no_record_and_writes_nothing(self):
        before = HeritageAssertion.objects.count()
        out = StringIO()
        call_command("report_connectivity", stdout=out)
        self.assertIn("not about location: 1 (50.0%)", out.getvalue())
        self.assertNotIn("Test Linked Temple", out.getvalue())
        self.assertEqual(HeritageAssertion.objects.count(), before)


class ConnectivityReportGateTest(TestCase):
    """What the report must not count, and what it must classify."""

    @classmethod
    def setUpTestData(cls):
        cls.structure = ArchitecturalStructure.objects.create(
            name="Test Route Temple",
            structure_type="temple",
            status="accepted",
            point="27.7,85.3",
            coordinates_legacy="not read by the public record",
            media=[
                {"url": "http://example.org/plain-http.jpg"},
                {"media_id": 999999},
            ],
        )
        cls.pictured = ArchitecturalStructure.objects.create(
            name="Test Pictured Temple",
            structure_type="temple",
            status="accepted",
            coordinates_legacy="27.7,85.3",
            media=[{"url": "https://example.org/test.jpg"}],
        )
        cls.restricted = ArchitecturalStructure.objects.create(
            name="Test Restricted Temple",
            structure_type="temple",
            status="accepted",
            access_tier="restricted",
        )
        cls.deity = Deity.objects.create(name="Test Deity", status="accepted")
        relate(cls.structure, cls.deity, "route_places")
        relate(cls.restricted, cls.deity, "dedicated_to")
        relate(
            cls.structure,
            cls.deity,
            "invokes_deity",
            reconciliation_status="superseded",
        )

    def test_route_places_is_a_location_relation(self):
        relations = report()["relations"]
        self.assertEqual(relations["by_predicate"], {"route_places": 1})
        self.assertEqual(relations["not_location"], 0)

    def test_a_relation_touching_a_location_is_location(self):
        place = Location.objects.create(name="Test Land", status="accepted")
        relate(self.structure, place, "endowed_land")
        relations = report()["relations"]
        self.assertEqual(relations["total"], 2)
        self.assertEqual(relations["not_location"], 0)

    def test_restricted_records_and_superseded_claims_are_left_out(self):
        data = report()
        self.assertNotIn("dedicated_to", data["relations"]["by_predicate"])
        self.assertNotIn("invokes_deity", data["relations"]["by_predicate"])
        structures = row(data["records"], "model", "ArchitecturalStructure")
        self.assertEqual((structures["published"], structures["total"]), (2, 3))

    def test_coordinates_and_media_agree_with_the_public_record(self):
        fields = row(report()["field_coverage"], "kind", "structure")["fields"]
        # Only ``point`` gives coordinates, and only an https image or a
        # public uploaded photo counts as media.
        self.assertEqual(fields["coordinates"]["filled"], 1)
        self.assertEqual(fields["media"]["filled"], 1)

    def test_uploaded_photos_are_fetched_once_per_kind(self):
        for i in range(5):
            ArchitecturalStructure.objects.create(
                name=f"Test Photo Temple {i}",
                structure_type="temple",
                status="accepted",
                media=[{"media_id": 1000 + i}],
            )
        with CaptureQueriesContext(connection) as queries:
            report()
        photo_queries = [
            q for q in queries if f'FROM "{Media._meta.db_table}"' in q["sql"]
        ]
        self.assertEqual(len(photo_queries), 1)
