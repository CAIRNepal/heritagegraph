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
from apps.cidoc_data.models import Deity
from apps.cidoc_data.test_catalog_explore import Explore, make, structure
from apps.cidoc_data.test_catalog_ontology_kinds import PUBLIC
from apps.search import indexing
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
