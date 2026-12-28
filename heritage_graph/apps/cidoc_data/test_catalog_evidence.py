"""What each public relation says about its evidence. Every record here is
invented test data.
"""

import json

from apps.cidoc_data.models import (
    ArchitecturalStructure,
    DataSource,
    Deity,
    Tradition,
)
from apps.cidoc_data.test_catalog_ontology_kinds import PUBLIC, Base, claim
from django.contrib.auth import get_user_model
from django.core.cache import cache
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

    def test_a_source_that_is_not_public_is_not_named(self):
        for tier in (
            "org_only",
            "community_only",
            "sensitive_indigenous",
            "restricted",
        ):
            DataSource.objects.filter(pk=self.source.pk).update(access_tier=tier)
            ArchitecturalStructure.objects.filter(pk=self.subject.pk).update(
                source=self.source
            )
            cache.clear()
            record = self.record(f"hg-structure-{self.subject.pk}")
            evidence = next(
                r
                for r in record["relations"]
                if r["target"]["name"] == "Test Other Temple"
            )["evidence"]
            self.assertEqual(
                evidence, {"confidence": "uncertain", "source": None}, tier
            )
            body = json.dumps(record)
            for private in ("Test Survey Book", "Test citation, p. 1", "test-book"):
                self.assertNotIn(private, body, tier)

    def test_a_source_address_that_is_not_a_web_address_is_dropped(self):
        DataSource.objects.filter(pk=self.source.pk).update(url="javascript:alert(1)")
        ArchitecturalStructure.objects.filter(pk=self.subject.pk).update(
            source=self.source
        )
        record = self.record(f"hg-structure-{self.subject.pk}")
        self.assertNotIn("javascript:", json.dumps(record))


class SpecificityTest(Base):
    """How many public records point where a relation points, and how many of a
    group are monuments.
    """

    @classmethod
    def setUpTestData(cls):
        ok = {"status": "accepted"}
        cls.broad = Tradition.objects.create(name="Test Broad Tradition", **ok)
        cls.narrow = Tradition.objects.create(name="Test Narrow Tradition", **ok)
        cls.deity = Deity.objects.create(name="Test Counted Deity", **ok)
        temple = ArchitecturalStructure.objects.create(
            name="Test Counted Temple", structure_type="Temple", **ok
        )
        hidden = ArchitecturalStructure.objects.create(
            name="Test Hidden Temple", structure_type="Temple", status="draft"
        )
        cls.temple = temple
        for record in (temple, cls.deity, hidden):
            claim(record, "has_religious_tradition", cls.broad)
        claim(temple, "has_religious_tradition", cls.narrow)
        claim(temple, "dedicated_to", cls.deity)
        claim(cls.narrow, "dedicated_to", cls.deity)

    def test_an_outgoing_relation_says_how_many_public_records_share_it(self):
        found = {
            r["target"]["name"]: r.get("target_linked")
            for r in self.record(f"hg-structure-{self.temple.pk}")["relations"]
        }
        self.assertEqual(found["Test Broad Tradition"], 2)
        self.assertEqual(found["Test Narrow Tradition"], 1)

    def test_a_group_counts_its_monuments(self):
        groups = self.record(f"hg-deity-{self.deity.pk}")["relation_groups"]
        dedicated = next(g for g in groups if g["predicate"] == "dedicated_to")
        self.assertEqual((dedicated["total"], dedicated["monuments"]), (2, 1))

    def test_a_group_states_the_weakest_confidence_among_what_it_counts(self):
        claim(self.narrow, "dedicated_to", self.deity, confidence="certain")
        doubted = ArchitecturalStructure.objects.create(
            name="Test Doubted Temple", structure_type="Temple", status="accepted"
        )
        claim(doubted, "dedicated_to", self.deity, confidence="speculative")
        groups = self.record(f"hg-deity-{self.deity.pk}")["relation_groups"]
        dedicated = next(g for g in groups if g["predicate"] == "dedicated_to")
        self.assertEqual(dedicated["confidence"], "speculative")
        self.assertEqual(dedicated["monument_confidence"], "speculative")
