"""How a record's sources reach the public API, including removed ones.

Run:
    cd heritage_graph
    DJANGO_ENV=development python manage.py test apps.cidoc_data.test_public_sources
"""

from apps.cidoc_data.models import ArchitecturalStructure, DataSource
from rest_framework.test import APITestCase

LIST = "/api/v1/cidoc/public/records/"


class PublicSourcesTest(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.source = DataSource.objects.create(
            name="Nepal Heritage Survey",
            source_type="published",
            citation="Survey of Kathmandu Valley, 1990.",
            url="https://example.org/survey",
            author="A. Author",
            publication_year="1990",
            language="English",
            license_iri="https://creativecommons.org/licenses/by/4.0/",
        )
        cls.temple = ArchitecturalStructure.objects.create(
            name="Sourced Temple",
            status="accepted",
            source=cls.source,
            source_citation="Field visit, March 2025.",
        )

    def sources(self):
        return self.client.get(f"{LIST}hg-structure-{self.temple.pk}/").json()["sources"]

    def test_registered_source_states_who_when_and_under_what_licence(self):
        s = self.sources()[0]
        self.assertEqual(s["kind"], "registered")
        self.assertEqual(s["status"], "active")
        self.assertEqual(s["author"], "A. Author")
        self.assertEqual(s["year"], "1990")
        self.assertEqual(s["source_type"], "Published Source")
        self.assertEqual(s["language"], "English")
        self.assertEqual(s["licence"], "CC BY 4.0")
        self.assertEqual(s["url"], "https://example.org/survey")

    def test_inline_citation_is_listed_separately(self):
        inline = [s for s in self.sources() if s["kind"] == "inline"]
        self.assertEqual([s["citation"] for s in inline], ["Field visit, March 2025."])

    def test_a_removed_source_is_kept_and_says_it_was_removed(self):
        self.source.mark_removed("Withdrawn by the publisher.")
        s = self.sources()[0]
        self.assertEqual(s["status"], "removed")
        self.assertEqual(s["removal_reason"], "Withdrawn by the publisher.")
        self.assertIsNotNone(s["removed_at"])
        # The trail survives: name and citation stay; the live link does not.
        self.assertEqual(s["name"], "Nepal Heritage Survey")
        self.assertEqual(s["citation"], "Survey of Kathmandu Valley, 1990.")
        self.assertEqual(s["url"], "")

    def test_a_live_source_has_no_removal_fields_set(self):
        s = self.sources()[0]
        self.assertIsNone(s["removed_at"])
        self.assertEqual(s["removal_reason"], "")
