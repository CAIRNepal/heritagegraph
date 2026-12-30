"""What keeps the public catalog quick under load: plain counts, ordering
indexes, shared results and a limit on facet and map requests.
Every record here is invented test data.
"""

import importlib
import re
import threading
import time
import unittest
from unittest.mock import patch

from apps.cidoc_data import catalog_cache, public_catalog_views
from apps.cidoc_data import public_catalog as cat
from apps.cidoc_data.models import Deity, HeritageAssertion
from apps.cidoc_data.publication_policy import (
    WITHHELD_SLOTS,
    is_withheld_property,
)
from apps.cidoc_data.test_catalog_explore import Explore, make, structure
from apps.cidoc_data.test_catalog_ontology_kinds import PUBLIC, claim
from apps.search import indexing
from django.contrib.contenttypes.models import ContentType
from django.core.cache import cache
from django.db import connection
from django.test import SimpleTestCase, TestCase, override_settings
from django.test.utils import CaptureQueriesContext

migration = importlib.import_module(
    "apps.cidoc_data.migrations.0032_catalog_list_indexes"
)


class NoJoinRepeatsARowTest(TestCase):
    """The counts and lists use no DISTINCT, which holds only while every
    condition on a kind stays on its own table or in a subquery.
    """

    def test_search_fields_are_columns_of_the_kind(self):
        for kind in cat.KINDS:
            for name in (*kind.search, "labels", "country", "media"):
                field = kind.model._meta.get_field(name)
                self.assertTrue(field.concrete, (kind.key, name))
                self.assertFalse(field.is_relation, (kind.key, name))

    def test_no_filter_joins_another_table(self):
        for kind in cat.KINDS:
            qs = (
                cat.published(kind)
                .filter(cat.search_q(kind, "test"))
                .filter(country="NP")
                .exclude(media=[])
                .filter(pk__in=[1])
            )
            str(qs.query)  # joins are set up as the query is built
            joined = [a for a, n in qs.query.alias_refcount.items() if n]
            self.assertEqual(joined, [kind.model._meta.db_table], kind.key)


class OrderIndexTest(SimpleTestCase):
    def test_the_index_and_the_list_use_one_pattern(self):
        self.assertEqual(
            migration.NOT_A_LETTER_FIRST, public_catalog_views.NOT_A_LETTER_FIRST
        )


@unittest.skipUnless(connection.vendor == "postgresql", "PostgreSQL only")
class OrderIndexPlanTest(TestCase):
    def test_the_name_order_is_read_from_its_index(self):
        kind = cat.KIND_BY_KEY["structure"]
        with connection.cursor() as cursor:
            cursor.execute("SET LOCAL enable_seqscan = off")
            cursor.execute("SET LOCAL enable_sort = off")
        plan = public_catalog_views._order(cat.published(kind), "name")[:24].explain()
        self.assertIn("cidoc_structure_name_order", plan)


class SingleFlightTest(SimpleTestCase):
    def setUp(self):
        cache.clear()

    def test_identical_work_is_done_once(self):
        calls, results = [], []

        def compute():
            calls.append(1)
            time.sleep(0.2)
            return "done"

        threads = [
            threading.Thread(
                target=lambda: results.append(
                    catalog_cache.cached("test", ["same"], compute)
                )
            )
            for _ in range(8)
        ]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        self.assertEqual(len(calls), 1)
        self.assertEqual(results, ["done"] * 8)
        self.assertEqual(catalog_cache._flights, {})

    def test_a_failure_is_not_kept(self):
        with self.assertRaises(ZeroDivisionError):
            catalog_cache.cached("test", ["fails"], lambda: 1 / 0)
        self.assertEqual(catalog_cache.cached("test", ["fails"], lambda: 2), 2)
        self.assertEqual(catalog_cache._flights, {})

    def test_results_are_kept_no_longer_than_the_documented_bound(self):
        # DOKPLOY.md, "Urgent takedown": the landing keeps responses 300 s.
        self.assertLessEqual(catalog_cache.CACHE_SECONDS, 60)


class SharedCountsTest(Explore):
    @classmethod
    def setUpTestData(cls):
        with cls.captureOnCommitCallbacks(execute=True):
            make(Deity, "Test Deity")
            cls.temple = structure("Test Temple", country="NP", point="27.7, 85.3")
            structure("Test Other", country="TR", point="27.8, 85.4")
        indexing.reindex()

    def counted(self, **params):
        """The per-country count queries the request runs."""
        with CaptureQueriesContext(connection) as seen:
            data = self.data(**params)
        sql = [
            q["sql"]
            for q in seen
            if re.match(r'SELECT "cidoc_data_\w+"."country"', q["sql"])
        ]
        return data, sql

    def test_counts_are_plain_and_shared_across_category_country_and_area(self):
        first, sql = self.counted(category="deities")
        self.assertTrue(sql)
        self.assertFalse([q for q in sql if "DISTINCT" in q])
        self.assertEqual(first["counts"]["monuments"], 2)
        for params in (
            {"category": "monuments", "map": 1},
            {"country": "NP", "sort": "recent"},
            {"category": "monuments", "map": 1, "bbox": "85,27,86,28"},
        ):
            data, sql = self.counted(**params)
            self.assertEqual(sql, [], params)
        self.assertEqual(data["countries"], {"NP": 1, "TR": 1})

    def test_a_withdrawn_record_leaves_the_counts_at_once(self):
        self.assertEqual(self.data()["counts"]["monuments"], 2)
        with self.captureOnCommitCallbacks(execute=True):
            self.temple.status = "draft"
            self.temple.save()
        self.assertEqual(self.data()["counts"]["monuments"], 1)

    def test_a_restricted_record_leaves_the_counts_at_once(self):
        self.assertEqual(self.data()["countries"]["NP"], 1)
        with self.captureOnCommitCallbacks(execute=True):
            self.temple.access_tier = "restricted"
            self.temple.save()
        self.assertNotIn("NP", self.data()["countries"])

    def test_a_search_is_counted_apart(self):
        self.assertEqual(self.data()["total"], 3)
        self.assertEqual(self.data(q="Deity")["total"], 1)


class ExploreLimitTest(Explore):
    def get_public(self, **params):
        return self.client.get(PUBLIC, params)

    @override_settings(CATALOG_EXPLORE_SLOTS=0)
    def test_facets_and_map_are_refused_without_a_free_slot(self):
        for params in ({"facets": 1}, {"map": "true"}):
            response = self.get_public(**params)
            self.assertEqual(response.status_code, 503, params)
            self.assertEqual(response["Retry-After"], "5")
            self.assertEqual(response["Cache-Control"], "no-store")
        self.assertEqual(self.get_public().status_code, 200)

    @override_settings(CATALOG_EXPLORE_SLOTS=1)
    def test_a_slot_is_given_back(self):
        for _ in range(3):
            self.assertEqual(self.get_public(facets=1).status_code, 200)
        with patch.object(
            public_catalog_views.catalog_map, "points_for", side_effect=RuntimeError
        ):
            cache.clear()
            with self.assertRaises(RuntimeError):
                self.get_public(map=1)
        self.assertEqual(catalog_cache._busy, 0)
        self.assertEqual(self.get_public(map=1).status_code, 200)

    def test_a_second_request_is_refused_while_the_slots_are_held(self):
        inside, release = threading.Event(), threading.Event()
        statuses = []
        view = catalog_cache.limit_explore(
            lambda request: (inside.set(), release.wait(5), "served")[2]
        )

        class Request:
            GET = {"facets": "1"}

        with override_settings(CATALOG_EXPLORE_SLOTS=1):
            held = threading.Thread(target=lambda: statuses.append(view(Request())))
            held.start()
            self.assertTrue(inside.wait(5))
            refused = view(Request())
            release.set()
            held.join()
        self.assertEqual(refused.status_code, 503)
        self.assertEqual(statuses, ["served"])


class WithheldByNameTest(TestCase):
    """The relation walk tests each property name once, in Python. It must show
    what the per-row rule in the database shows, and never a withheld claim.
    """

    @classmethod
    def setUpTestData(cls):
        subject = make(Deity, "Test Subject")
        ct = ContentType.objects.get_for_model(Deity)
        names = []
        for slot in sorted(WITHHELD_SLOTS) + ["dedicated_to", "located_in"]:
            camel = slot.split("_")[0] + "".join(
                part.title() for part in slot.split("_")[1:]
            )
            for spelling in (slot, slot.upper(), camel, slot.replace("_", "-")):
                names += [
                    f"relationship.{spelling}",
                    f"relationship.heritageGraph:{spelling}",
                    f"relationship.https://example.test/ns#{spelling}",
                    f"relationship.{spelling} ",
                    f"relationship.not_{spelling}",
                    f"relationship.{spelling}_note",
                ]
        cls.names = sorted({name for name in names if len(name) <= 100})
        HeritageAssertion.objects.bulk_create(
            HeritageAssertion(
                content_type=ct,
                object_id=subject.pk,
                object_content_type=ct,
                object_object_id=subject.pk,
                asserted_property=name,
                reconciliation_status="accepted",
                confidence="likely",
            )
            for name in cls.names
        )

    def shown(self, *among):
        rows = cat.relation_assertions(*among)
        return sorted(rows.values_list("asserted_property", flat=True))

    def test_both_forms_show_the_same_claims(self):
        expected = [n for n in self.names if not is_withheld_property(n)]
        self.assertEqual(self.shown(cat.properties_in_use()), expected)
        self.assertEqual(self.shown(), expected)
        for name in (
            "relationship.role_deity",
            "relationship.ROLE_DEITY",
            "relationship.roleDeity ",
            "relationship.heritageGraph:role-deity",
        ):
            self.assertIn(name, self.names)
            self.assertNotIn(name, expected)
        self.assertIn("relationship.dedicated_to", expected)

    def test_a_name_that_appears_after_they_were_read_is_left_out(self):
        rows = cat.relation_assertions(cat.properties_in_use())
        claim = HeritageAssertion.objects.filter(
            asserted_property="relationship.dedicated_to"
        ).get()
        claim.pk = None
        claim.asserted_property = "relationship.heritageGraph:roleDeity_new"
        HeritageAssertion.objects.bulk_create([claim])
        self.assertNotIn(
            claim.asserted_property,
            rows.values_list("asserted_property", flat=True),
        )


class ManyClaimsReadTheSameTest(Explore):
    """A record with many claims is read by property name, not row by row."""

    @classmethod
    def setUpTestData(cls):
        with cls.captureOnCommitCallbacks(execute=True):
            cls.deity = make(Deity, "Test Deity")
            cls.temple = structure("Test Temple")
            claim(cls.temple, "dedicated_to", cls.deity)
            claim(cls.temple, "role_deity", make(Deity, "Test Hidden"))
        indexing.reindex()

    def responses(self):
        cache.clear()
        deity = f"hg-deity-{self.deity.pk}"
        return [
            self.client.get(url).json()
            for url in (
                f"{PUBLIC}{deity}/",
                f"{PUBLIC}hg-structure-{self.temple.pk}/",
                f"{PUBLIC}hg-structure-{self.temple.pk}/related/",
                f"{PUBLIC}?deity={deity}&facets=1",
            )
        ]

    def test_both_ways_answer_alike(self):
        by_row = self.responses()
        with patch.object(cat, "MANY_CLAIMS", 1):
            self.assertIsNotNone(cat.properties_if_many(Deity, [self.deity.pk]))
            by_name = self.responses()
        self.assertEqual(by_name, by_row)
        self.assertNotIn("Test Hidden", str(by_name[1]))
        self.assertEqual(by_name[3]["total"], 1)
