"""``manage.py report_connectivity``: what it counts and what it leaves out."""

import json
from io import StringIO

from apps.cidoc_data.models import (
    ArchitecturalStructure,
    Deity,
    HeritageAssertion,
    Location,
)
from django.contrib.contenttypes.models import ContentType
from django.core.management import call_command
from django.test import TestCase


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
        self.assertIsNone(row(records, "model", "Location")["kind"])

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
