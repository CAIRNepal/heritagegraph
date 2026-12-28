"""What each public relation says about its evidence. Every record here is
invented test data.
"""

import json

from apps.cidoc_data.models import ArchitecturalStructure, DataSource
from apps.cidoc_data.test_catalog_ontology_kinds import PUBLIC, Base, claim
from django.contrib.auth import get_user_model
from django.utils import timezone


class RelationEvidenceTest(Base):
    @classmethod
    def setUpTestData(cls):
        cls.user = get_user_model().objects.create_user(
            username="test_contributor", email="test.contributor@example.org"
        )
        cls.subject = ArchitecturalStructure.objects.create(
            name="Test Subject Temple",
            structure_type="Temple",
            status="accepted",
        )
        cls.other = ArchitecturalStructure.objects.create(
            name="Test Other Temple", structure_type="Temple", status="accepted"
        )
        cls.source = DataSource.objects.create(
            name="Test Survey Book",
            citation="Test citation, p. 1",
            url="https://example.org/test-book",
        )
        cls.assertion = claim(
            cls.subject,
            "conceptually_influenced_by",
            cls.other,
            source=cls.source,
            source_citation="Test page 4",
            confidence="uncertain",
            contributed_by="test.contributor@example.org",
            data_quality_note="test.contributor private note",
        )

    def relations(self):
        return {
            r["target"]["name"]: r
            for r in self.record(f"hg-structure-{self.subject.pk}")["relations"]
        }

    def test_a_relation_states_its_confidence_and_registered_source(self):
        relation = self.relations()["Test Other Temple"]
        self.assertEqual(relation["source_citation"], "Test page 4")
        self.assertEqual(
            relation["evidence"],
            {
                "confidence": "uncertain",
                "source": {
                    "name": "Test Survey Book",
                    "citation": "Test citation, p. 1",
                    "url": "https://example.org/test-book",
                    "removed": False,
                },
            },
        )

    def test_a_claim_with_no_registered_source_states_only_its_confidence(self):
        other = ArchitecturalStructure.objects.create(
            name="Test Third Temple", structure_type="Temple", status="accepted"
        )
        claim(self.subject, "conceptually_influenced_by", other)
        self.assertEqual(
            self.relations()["Test Third Temple"]["evidence"],
            {"confidence": "likely", "source": None},
        )

    def test_a_removed_source_keeps_its_name_but_loses_its_link(self):
        DataSource.objects.filter(pk=self.source.pk).update(removed_at=timezone.now())
        source = self.relations()["Test Other Temple"]["evidence"]["source"]
        self.assertEqual((source["url"], source["removed"]), ("", True))

    def test_no_contributor_or_internal_id_reaches_the_public(self):
        body = json.dumps(
            [
                self.record(f"hg-structure-{self.subject.pk}")["relations"],
                self.get(f"{PUBLIC}hg-structure-{self.subject.pk}/relations/").json(),
            ]
        )
        for private in (
            "test.contributor",
            "test_contributor",
            str(self.source.pk),
            str(self.assertion.pk),
        ):
            if len(private) > 6:
                self.assertNotIn(private, body)
