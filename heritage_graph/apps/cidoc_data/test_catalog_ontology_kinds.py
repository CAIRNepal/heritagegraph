"""Places, traditions, dated events, identified deities and relation paging in
the public catalog. Every record here is invented test data.
"""

from apps.cidoc_data import public_catalog as catalog
from apps.cidoc_data.models import (
    ArchitecturalStructure,
    Deity,
    Enshrinement,
    Event,
    Guthi,
    HeritageAssertion,
    Location,
    Production,
    SyncreticRelationship,
    Tradition,
    TransferOfCustody,
)
from apps.cidoc_data.test_danam_place_links import import_corpus, structure
from django.contrib.contenttypes.models import ContentType
from django.core.cache import cache
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext

PUBLIC = "/api/v1/cidoc/public/records/"


def ct(obj):
    return ContentType.objects.get_for_model(obj)


def claim(subject, predicate, target, **extra):
    values = {"reconciliation_status": "accepted", "confidence": "likely"}
    values.update(extra)
    return HeritageAssertion.objects.create(
        content_type=ct(subject),
        object_id=subject.pk,
        object_content_type=ct(target),
        object_object_id=target.pk,
        asserted_property=f"relationship.{predicate}",
        **values,
    )


class Base(TestCase):
    def setUp(self):
        cache.clear()

    def get(self, url, **params):
        return self.client.get(url, params)

    def record(self, ref):
        response = self.get(f"{PUBLIC}{ref}/")
        self.assertEqual(response.status_code, 200, ref)
        return response.json()

    def names(self, category):
        data = self.get(PUBLIC, category=category, page_size=60).json()
        return sorted(r["name"] for r in data["results"])


class ImportedPlaceTest(Base):
    """Places made by the real DANAM importer."""

    @classmethod
    def setUpTestData(cls):
        with cls.captureOnCommitCallbacks(execute=True):
            report = import_corpus()
        assert not report.failures, report.failures

    def test_only_places_that_say_more_than_their_monument_are_listed(self):
        self.assertEqual(self.names("places"), ["Test Shared Square"])
        counts = self.get(PUBLIC).json()["counts"]
        self.assertEqual(counts["places"], 1)

    def test_a_mirrored_or_unnamed_place_has_no_page_and_no_search_hit(self):
        for name in ("test mirror temple", "node123"):
            place = Location.objects.get(name=name)
            self.assertEqual(
                self.get(f"{PUBLIC}hg-location-{place.pk}/").status_code, 404, name
            )
            self.assertEqual(
                self.get("/api/v1/cidoc/public/suggest/", q=name[:8]).json()["results"]
                and [
                    r
                    for r in self.get(
                        "/api/v1/cidoc/public/suggest/", q=name[:8]
                    ).json()["results"]
                    if r["category"] == "places"
                ],
                [],
            )

    def test_the_importer_defaults_are_not_stated_as_facts(self):
        place = Location.objects.get(name="Test Shared Square")
        self.assertEqual((place.type, place.current_status), ("monument", "preserved"))
        record = self.record(f"hg-location-{place.pk}")
        self.assertEqual(record["facts"], [])
        self.assertEqual(record["type"], "")
        self.assertEqual(
            sorted(r["target"]["name"] for r in record["relations"]),
            ["Test First Temple", "Test Second Temple"],
        )

    def test_a_shared_place_is_a_link_from_its_monument(self):
        temple = structure("Test First Temple")
        target = self.record(f"hg-structure-{temple.pk}")["relations"][0]["target"]
        self.assertTrue(target["linkable"])
        self.assertEqual(target["category"], "places")

    def test_a_description_or_a_differently_named_structure_lists_a_place(self):
        place = Location.objects.get(name="test mirror temple")
        place.description = "Test description."
        place.save()
        self.assertIn("test mirror temple", self.names("places"))


class MirrorPlaceRuleTest(Base):
    """A curator's edits must not turn an importer's mirror into a place."""

    @classmethod
    def setUpTestData(cls):
        with cls.captureOnCommitCallbacks(execute=True):
            report = import_corpus()
        assert not report.failures, report.failures

    def listed(self, place):
        return place.name in self.names("places")

    def mirror(self):
        return Location.objects.get(name="test mirror temple")

    def test_renaming_the_structure_does_not_list_the_mirror(self):
        temple = structure("Test Mirror Temple")
        temple.name = "Test Renamed Temple"
        temple.save()
        self.assertFalse(self.listed(self.mirror()))

    def test_renaming_the_place_does_not_list_the_mirror(self):
        place = self.mirror()
        place.name = "Test Renamed Square"
        place.save()
        self.assertFalse(self.listed(place))

    def test_case_and_spacing_do_not_make_a_name_different(self):
        temple = structure("Test Mirror Temple")
        ArchitecturalStructure.objects.filter(pk=temple.pk).update(
            name="  TEST mirror   temple ", title="TEST  Mirror Temple"
        )
        self.assertFalse(self.listed(self.mirror()))

    def test_a_blank_description_does_not_list_the_mirror(self):
        Location.objects.filter(name="test mirror temple").update(
            description=" \u00a0 \n"
        )
        self.assertFalse(self.listed(self.mirror()))

    def test_a_non_breaking_space_does_not_make_a_name_different(self):
        temple = structure("Test Mirror Temple")
        ArchitecturalStructure.objects.filter(pk=temple.pk).update(
            name="Test\u00a0Mirror Temple", title="Test Mirror\u00a0Temple"
        )
        self.assertFalse(self.listed(self.mirror()))

    def test_a_structure_that_is_not_public_does_not_count(self):
        place = self.mirror()
        for extra in ({"status": "draft"}, {"access_tier": "restricted"}):
            ArchitecturalStructure.objects.create(
                name="Test Other Shrine",
                title="Test Other Shrine",
                structure_type="Temple",
                has_current_location=place,
                **{"status": "accepted", **extra},
            )
        self.assertFalse(self.listed(place))

    def test_two_published_structures_list_a_place_whatever_their_names(self):
        place = self.mirror()
        ArchitecturalStructure.objects.create(
            name="test mirror temple",
            structure_type="Temple",
            has_current_location=place,
            status="accepted",
        )
        self.assertTrue(self.listed(place))


class EventKindTest(Base):
    def test_only_historical_events_are_published_as_historical_events(self):
        ok = {"status": "accepted", "description": "Test text."}
        Event.objects.create(name="Test Flood", type="historical", **ok)
        others = [
            Event.objects.create(name=f"Test {kind}", type=kind, **ok)
            for kind in ("festival", "ritual", "ceremony")
        ]
        self.assertEqual(self.names("events"), ["Test Flood"])
        temple = ArchitecturalStructure.objects.create(
            name="Test Temple", structure_type="Temple", status="accepted"
        )
        claim(temple, "was_present_at", others[0])
        target = self.record(f"hg-structure-{temple.pk}")["relations"][0]["target"]
        self.assertEqual(
            (target["class_label"], target["linkable"]), ("Festival", False)
        )


class CuratedPlaceAndTraditionTest(Base):
    def test_a_curators_place_is_listed_with_what_it_states(self):
        place = Location.objects.create(
            name="Test Town", type="city", status="accepted"
        )
        self.assertEqual(self.names("places"), ["Test Town"])
        record = self.record(f"hg-location-{place.pk}")
        self.assertEqual(record["facts"], [{"label": "Type", "value": "City"}])
        self.assertEqual(record["ontology"]["crm_label"], "E53 Place")

    def test_a_tradition_is_a_record_and_unpublished_ones_are_not(self):
        tradition = Tradition.objects.create(
            name="Test Way", description="Test text.", status="accepted"
        )
        Tradition.objects.create(name="Test Draft Way", status="draft")
        self.assertEqual(self.names("traditions"), ["Test Way"])
        record = self.record(f"hg-tradition-{tradition.pk}")
        self.assertEqual(record["category"], "traditions")
        self.assertEqual(record["paragraphs"], ["Test text."])

    def test_the_later_categories_count_zero_until_something_is_published(self):
        counts = self.get(PUBLIC).json()["counts"]
        for category in ("places", "traditions", "iconography", "events"):
            self.assertEqual(counts[category], 0, category)


class DatedEventTest(Base):
    @classmethod
    def setUpTestData(cls):
        ok = {"status": "accepted"}
        cls.temple = ArchitecturalStructure.objects.create(
            name="Test Temple", structure_type="Temple", **ok
        )
        cls.deity = Deity.objects.create(name="Test Deity", **ok)
        cls.hidden_deity = Deity.objects.create(
            name="Test Hidden Deity", status="draft"
        )
        cls.guthi = Guthi.objects.create(name="Test Guthi", guthi_type="Other", **ok)
        cls.place = Location.objects.create(name="Test Square", **ok)
        Production.objects.create(
            name="Test Building",
            produced_object=cls.temple,
            took_place_at=cls.place,
            carried_out_by="Test Builders",
            date_earliest="1702",
            **ok,
        )
        cls.enshrinement = Enshrinement.objects.create(
            name="Test Installation", enshrined_deity=cls.hidden_deity, **ok
        )
        claim(cls.temple, "has_custody_event", cls.enshrinement)
        TransferOfCustody.objects.create(
            name="Test Handover",
            transferred_object=cls.temple,
            transferred_to_guthi=cls.guthi,
            transferred_from_actor="12",
            date_earliest="1801",
            **ok,
        )
        for hidden in (
            {"status": "draft"},
            {"status": "accepted", "access_tier": "restricted"},
            {"status": "accepted", "care_labels": ["test-label"]},
        ):
            Production.objects.create(
                name="Test Hidden Event", produced_object=cls.temple, **hidden
            )

    def test_events_are_dated_entries_oldest_first(self):
        record = self.record(f"hg-structure-{self.temple.pk}")
        self.assertEqual(
            [(e["type"], e["date"]) for e in record["events"]],
            [
                ("production", "1702 or later"),
                ("transfer_of_custody", "1801 or later"),
                ("enshrinement", ""),
            ],
        )
        self.assertEqual(record["events_total"], 3)
        production, transfer, enshrinement = record["events"]
        self.assertEqual(
            [(p["role"], p["name"]) for p in production["parts"]],
            [("Place", "Test Square"), ("Carried out by", "Test Builders")],
        )
        # A bare row id in a text column says nothing to a reader.
        self.assertEqual(
            [(p["role"], p["name"]) for p in transfer["parts"]], [("To", "Test Guthi")]
        )
        # An unpublished deity is left out of the entry.
        self.assertEqual(enshrinement["parts"], [])

    def test_a_date_known_at_one_end_says_which_end(self):
        temple = ArchitecturalStructure.objects.create(
            name="Test Dated Temple", structure_type="Temple", status="accepted"
        )
        for name, dates in (
            ("Test Latest", {"date_latest": "1705"}),
            ("Test Century", {"date_earliest": "17XX", "date_latest": "17XX"}),
            ("Test Early", {"date_earliest": "1650", "date_latest": "1660"}),
        ):
            Production.objects.create(
                name=name, produced_object=temple, status="accepted", **dates
            )
        events = self.record(f"hg-structure-{temple.pk}")["events"]
        self.assertEqual(
            [(e["name"], e["date"]) for e in events],
            [
                ("Test Early", "1650 to 1660"),
                ("Test Century", "17XX"),
                ("Test Latest", "by 1705"),
            ],
        )

    def test_a_superseded_claim_brings_no_event_and_no_relation(self):
        old = claim(self.temple, "has_custody_event", self.enshrinement)
        HeritageAssertion.objects.filter(
            asserted_property="relationship.has_custody_event"
        ).exclude(pk=old.pk).delete()
        claim(self.temple, "dedicated_to", self.deity, supersedes=old)
        record = self.record(f"hg-structure-{self.temple.pk}")
        self.assertNotIn("enshrinement", [e["type"] for e in record["events"]])
        self.assertEqual(
            [r["predicate"] for r in record["relations"]], ["dedicated_to"]
        )

    def test_a_test_contributors_claim_brings_no_event(self):
        HeritageAssertion.objects.filter(
            asserted_property="relationship.has_custody_event"
        ).update(contributed_by="test-seed")
        record = self.record(f"hg-structure-{self.temple.pk}")
        self.assertNotIn("enshrinement", [e["type"] for e in record["events"]])

    def test_the_place_of_an_event_shows_it_too(self):
        record = self.record(f"hg-location-{self.place.pk}")
        self.assertEqual([e["name"] for e in record["events"]], ["Test Building"])
        self.assertEqual(record["events"][0]["parts"][0]["name"], "Test Temple")


class IdentifiedDeityTest(Base):
    @classmethod
    def setUpTestData(cls):
        ok = {"status": "accepted"}
        cls.first = Deity.objects.create(name="Test First Deity", **ok)
        cls.second = Deity.objects.create(name="Test Second Deity", **ok)
        cls.third = Deity.objects.create(name="Test Third Deity", **ok)
        cls.draft = Deity.objects.create(name="Test Draft Deity", status="draft")
        SyncreticRelationship.objects.create(
            name="Test Identification",
            assigned_to_deity=str(cls.first.pk),
            assigned_equivalent=f"hg-deity-{cls.second.pk}, {cls.draft.pk}",
            source_citation="Test source.",
            **ok,
        )
        # A name is never matched.
        SyncreticRelationship.objects.create(
            name="Test Named Identification",
            assigned_to_deity="Test First Deity",
            assigned_equivalent="Test Third Deity",
            **ok,
        )
        SyncreticRelationship.objects.create(
            name="Test Pending Identification",
            assigned_to_deity=str(cls.first.pk),
            assigned_equivalent=str(cls.third.pk),
            status="draft",
        )

    def links_of(self, deity):
        return [
            (r["label"], r["target"]["name"], r["source_citation"])
            for r in self.record(f"hg-deity-{deity.pk}")["relations"]
        ]

    def test_an_identification_by_id_links_both_deities(self):
        self.assertEqual(
            self.links_of(self.first),
            [("Identified with", "Test Second Deity", "Test source.")],
        )
        self.assertEqual(
            self.links_of(self.second),
            [("Identified with", "Test First Deity", "Test source.")],
        )
        self.assertEqual(self.links_of(self.third), [])

    def test_accepted_claims_link_and_read_the_same_from_both_ends(self):
        claim(self.third, "assigned_equivalent", self.first)
        claim(
            self.second,
            "assigned_equivalent",
            self.third,
            reconciliation_status="pending",
        )
        self.assertIn(
            ("Identified with", "Test Third Deity", ""), self.links_of(self.first)
        )
        self.assertEqual(
            self.links_of(self.third), [("Identified with", "Test First Deity", "")]
        )

    def test_each_kind_of_identification_has_its_own_wording(self):
        cases = {
            "": ("Identified with", "Identified with"),
            "Equivalence": ("Identified with", "Identified with"),
            "Appropriation": (
                "Claimed adoption between traditions",
                "Claimed adoption between traditions",
            ),
            "Fusion": ("Combines features of", "Features combined in"),
            "Historical": ("Developed from", "Developed into"),
        }
        for kind, (forward, backward) in cases.items():
            SyncreticRelationship.objects.all().delete()
            SyncreticRelationship.objects.create(
                name="Test Identification",
                assigned_to_deity=str(self.first.pk),
                assigned_equivalent=str(self.second.pk),
                syncretic_type=kind,
                status="accepted",
            )
            for deity, label in ((self.first, forward), (self.second, backward)):
                record = self.record(f"hg-deity-{deity.pk}")
                self.assertEqual(
                    [(r["label"], r["syncretic_type"]) for r in record["relations"]],
                    [(label, kind)],
                    kind,
                )
                self.assertEqual(
                    [g["label"] for g in record["relation_groups"]], [label], kind
                )

    def test_a_linked_identification_is_not_listed_again_as_a_claim(self):
        row = SyncreticRelationship.objects.get(name="Test Identification")
        claim(row, "assigned_to_deity", self.first)
        claim(row, "assigned_equivalent", self.second)
        for deity in (self.first, self.second):
            self.assertEqual(
                [r["label"] for r in self.record(f"hg-deity-{deity.pk}")["relations"]],
                ["Identified with"],
            )

    def test_an_identification_with_care_labels_links_nothing(self):
        SyncreticRelationship.objects.filter(name="Test Identification").update(
            care_labels=["test-label"]
        )
        self.assertEqual(self.links_of(self.first), [])


class RelationPagingTest(Base):
    @classmethod
    def setUpTestData(cls):
        ok = {"status": "accepted"}
        cls.place = Location.objects.create(name="Test Busy Square", **ok)
        cls.guthi = Guthi.objects.create(name="Test Guthi", guthi_type="Other", **ok)
        cls.structures = ArchitecturalStructure.objects.bulk_create(
            ArchitecturalStructure(
                name=f"Test Temple {i:03d}", structure_type="Temple", **ok
            )
            for i in range(75)
        )
        for s in cls.structures:
            claim(s, "has_current_location", cls.place)
        claim(cls.guthi, "took_place_at", cls.place)

    def test_the_record_holds_a_sample_and_the_totals(self):
        record = self.record(f"hg-location-{self.place.pk}")
        self.assertEqual(len(record["relations"]), catalog.MAX_RELATIONS)
        totals = {g["predicate"]: g["total"] for g in record["relation_groups"]}
        self.assertEqual(totals, {"has_current_location": 75, "took_place_at": 1})
        # The one link of the small group is not crowded out.
        self.assertIn("took_place_at", {r["predicate"] for r in record["relations"]})

    def test_every_relation_can_be_paged_through(self):
        url = f"{PUBLIC}hg-location-{self.place.pk}/relations/"
        names = []
        for page in (1, 2):
            data = self.get(
                url,
                predicate="has_current_location",
                direction="in",
                page=page,
                page_size=50,
            ).json()
            self.assertEqual((data["total"], data["total_pages"]), (75, 2))
            names += [r["target"]["name"] for r in data["results"]]
        self.assertEqual(sorted(names), sorted(s.name for s in self.structures))
        self.assertEqual(self.get(url, direction="sideways").status_code, 400)
        self.assertEqual(self.get(url, page="x").status_code, 400)
        self.assertEqual(self.get(f"{PUBLIC}hg-location-0/relations/").status_code, 404)

    def test_a_hidden_record_is_not_listed_or_counted(self):
        hidden = self.structures[:3]
        for row, change in zip(
            hidden, ({"status": "draft"}, {"access_tier": "restricted"}, {})
        ):
            if change:
                ArchitecturalStructure.objects.filter(pk=row.pk).update(**change)
        claim_of_third = HeritageAssertion.objects.get(object_id=hidden[2].pk)
        claim_of_third.reconciliation_status = "rejected"
        claim_of_third.save()
        url = f"{PUBLIC}hg-location-{self.place.pk}/relations/"
        data = self.get(url, predicate="has_current_location", page_size=100).json()
        self.assertEqual(data["total"], 72)
        self.assertEqual(
            [
                (g["predicate"], g["type"], g["total"])
                for g in data["groups"]
                if g["predicate"] == "has_current_location"
            ],
            [("has_current_location", "Temple", 72)],
        )
        names = {r["target"]["name"] for r in data["results"]}
        self.assertFalse(names & {s.name for s in hidden})

    def test_a_record_with_no_stated_type_is_grouped_by_its_class(self):
        record = self.record(f"hg-location-{self.place.pk}")
        guthi = [
            g for g in record["relation_groups"] if g["predicate"] == "took_place_at"
        ]
        self.assertEqual([(g["type"], g["total"]) for g in guthi], [("Guthi", 1)])
        url = f"{PUBLIC}hg-location-{self.place.pk}/relations/"
        self.assertEqual(self.get(url, type="Guthi").json()["total"], 1)

    def test_a_places_monuments_are_counted_and_paged_by_type(self):
        ArchitecturalStructure.objects.filter(
            pk__in=[s.pk for s in self.structures[:2]]
        ).update(structure_type="Stupa")
        record = self.record(f"hg-location-{self.place.pk}")
        self.assertEqual(
            [
                (g["type"], g["total"])
                for g in record["relation_groups"]
                if g["predicate"] == "has_current_location"
            ],
            [("Temple", 73), ("Stupa", 2)],
        )
        stupas = [r for r in record["relations"] if r["target"]["type"] == "Stupa"]
        self.assertEqual(len(stupas), 2)
        url = f"{PUBLIC}hg-location-{self.place.pk}/relations/"
        data = self.get(
            url, predicate="has_current_location", direction="in", type="Stupa"
        ).json()
        self.assertEqual(data["total"], 2)

    def test_queries_do_not_grow_with_the_number_of_links(self):
        def queries():
            with CaptureQueriesContext(connection) as ctx:
                self.record(f"hg-location-{self.place.pk}")
            return len(ctx)

        many = queries()
        HeritageAssertion.objects.filter(
            object_id__in=[s.pk for s in self.structures[5:]]
        ).delete()
        self.assertLessEqual(many, queries() + 2)
        self.assertLess(many, 45)
