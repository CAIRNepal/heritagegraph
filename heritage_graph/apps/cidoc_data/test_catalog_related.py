""" "Related because": records sharing a deity, tradition, festival or place.
Every record here is invented test data.
"""

from apps.cidoc_data.models import (
    ArchitecturalStructure,
    Deity,
    KumariTenure,
    Location,
    Tradition,
)
from apps.cidoc_data.test_catalog_ontology_kinds import PUBLIC, Base, claim
from django.core.cache import cache
from django.db import connection
from django.test.utils import CaptureQueriesContext

OK = {"status": "accepted"}


def temple(name, **extra):
    return ArchitecturalStructure.objects.create(
        name=name, structure_type="Temple", **{**OK, **extra}
    )


class RelatedBecauseTest(Base):
    @classmethod
    def setUpTestData(cls):
        cls.deity = Deity.objects.create(name="Test Shared Deity", **OK)
        cls.tradition = Tradition.objects.create(name="Test Shared Tradition", **OK)
        cls.country = Location.objects.create(name="Test Country", **OK)
        cls.province = Location.objects.create(name="Test Province", **OK)
        cls.town = Location.objects.create(name="Test Town", **OK)
        claim(cls.province, "located_in", cls.country)
        claim(cls.town, "located_in", cls.province)

        cls.subject = temple("Test Subject")
        cls.twice = temple("Test Shares Two")
        cls.once = temple("Test Shares Tradition")
        cls.broad = temple("Test Shares Country Only")
        cls.direct = temple("Test Directly Connected")
        cls.draft = temple("Test Draft", status="draft")
        cls.restricted = temple("Test Restricted", access_tier="restricted")
        for record in (cls.subject, cls.twice, cls.direct, cls.draft, cls.restricted):
            claim(record, "dedicated_to", cls.deity)
        for record in (cls.subject, cls.twice, cls.once):
            claim(record, "has_religious_tradition", cls.tradition)
        claim(cls.subject, "conceptually_influenced_by", cls.direct)
        for record in (cls.subject, cls.broad):
            claim(record, "has_current_location", cls.country)
            claim(record, "has_current_location", cls.province)

    def related(self, record=None, kind="structure"):
        record = record or self.subject
        response = self.client.get(f"{PUBLIC}hg-{kind}-{record.pk}/related/")
        self.assertEqual(response.status_code, 200)
        return response.json()["results"]

    def reasons(self, results):
        return {
            r["name"]: sorted((b["kind"], b["name"]) for b in r["because"])
            for r in results
        }

    def test_records_are_ranked_by_what_they_share_and_say_what(self):
        results = self.related()
        self.assertEqual(
            [r["name"] for r in results], ["Test Shares Two", "Test Shares Tradition"]
        )
        self.assertEqual(
            self.reasons(results)["Test Shares Two"],
            [
                ("deity", "Test Shared Deity"),
                ("tradition", "Test Shared Tradition"),
            ],
        )
        self.assertEqual(results[0]["because"][0]["id"], f"hg-deity-{self.deity.pk}")

    def test_a_shared_town_is_a_reason_but_a_country_or_province_is_not(self):
        neighbour = temple("Test Town Neighbour")
        for record in (self.subject, neighbour):
            claim(record, "has_current_location", self.town)
        results = self.related()
        self.assertEqual(
            self.reasons(results)["Test Town Neighbour"], [("location", "Test Town")]
        )
        self.assertNotIn("Test Shares Country Only", self.reasons(results))

    def test_hidden_records_neither_appear_nor_weigh(self):
        names = self.reasons(self.related())
        for hidden in ("Test Draft", "Test Restricted", "Test Directly Connected"):
            self.assertNotIn(hidden, names)
        # A deity that is not public is no reason and is not named.
        Deity.objects.filter(pk=self.deity.pk).update(status="draft")
        cache.clear()
        self.assertNotIn("Test Shared Deity", str(self.related()))

    def test_a_record_with_nothing_shared_has_none(self):
        self.assertEqual(self.related(temple("Test Alone")), [])

    def test_hidden_and_kumari_records_are_404(self):
        for record in (self.draft, self.restricted):
            response = self.client.get(f"{PUBLIC}hg-structure-{record.pk}/related/")
            self.assertEqual(response.status_code, 404)
        tenure = KumariTenure.objects.create(name="Test Tenure", **OK)
        claim(tenure, "has_religious_tradition", self.tradition)
        self.assertNotIn("Test Tenure", str(self.related()))

    def test_the_work_does_not_grow_with_the_number_of_matches(self):
        def queries():
            cache.clear()
            with CaptureQueriesContext(connection) as context:
                self.related()
            return len(context.captured_queries)

        before = queries()
        for n in range(8):
            claim(temple(f"Test Extra {n}"), "dedicated_to", self.deity)
        self.assertLessEqual(queries(), before)

    def test_a_tradition_or_place_is_what_is_shared_not_a_sharer(self):
        claim(self.deity, "has_religious_tradition", self.tradition)
        names = self.reasons(self.related(self.twice))
        self.assertNotIn("Test Shared Tradition", names)
        self.assertNotIn("Test Town", names)

    def test_a_doubted_claim_is_no_reason_from_either_end(self):
        theirs = temple("Test Doubted Theirs")
        claim(theirs, "dedicated_to", self.deity, confidence="uncertain")
        self.assertNotIn("Test Doubted Theirs", self.reasons(self.related()))
        mine = temple("Test Doubting")
        claim(mine, "dedicated_to", self.deity, confidence="speculative")
        self.assertEqual(self.related(mine), [])

    def test_only_the_relations_that_say_what_is_shared_count(self):
        critic = temple("Test Influenced")
        claim(critic, "conceptually_influenced_by", self.deity)
        self.assertNotIn("Test Influenced", self.reasons(self.related()))

    def test_a_tradition_most_records_hold_is_never_the_only_reason(self):
        for n in range(6):
            claim(
                temple(f"Test Follower {n}"), "has_religious_tradition", self.tradition
            )
        cache.clear()
        names = self.reasons(self.related())
        self.assertNotIn("Test Shares Tradition", names)
        self.assertFalse([n for n in names if n.startswith("Test Follower")])
        # Beside something particular it is still said.
        self.assertIn(("tradition", "Test Shared Tradition"), names["Test Shares Two"])

    def test_the_share_is_of_records_that_state_a_tradition(self):
        for n in range(6):
            claim(
                temple(f"Test Follower {n}"), "has_religious_tradition", self.tradition
            )
        for n in range(100):
            temple(f"Test Without Tradition {n}")
        cache.clear()
        self.assertNotIn("Test Shares Tradition", self.reasons(self.related()))

    def test_hidden_followers_do_not_make_a_tradition_widely_held(self):
        for n in range(6):
            hidden = temple(f"Test Hidden Follower {n}", status="draft")
            claim(hidden, "has_religious_tradition", self.tradition)
        cache.clear()
        self.assertIn("Test Shares Tradition", self.reasons(self.related()))
