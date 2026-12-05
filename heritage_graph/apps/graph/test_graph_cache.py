"""Shared kg/graph payload cache: version-token freshness, stale-while-rebuild."""

from unittest import mock

from apps.graph.kg_engine import graph_cache
from django.core.cache import cache
from django.test import SimpleTestCase, override_settings

LOCMEM = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}


@override_settings(CACHES=LOCMEM)
class GraphCacheTest(SimpleTestCase):
    def setUp(self):
        cache.clear()
        self.builds = 0

    def build(self):
        self.builds += 1
        return {"n": self.builds}

    def test_second_read_is_a_hit_without_rebuilding(self):
        self.assertEqual(graph_cache.get_or_build("k", self.build), ({"n": 1}, "built"))
        self.assertEqual(graph_cache.get_or_build("k", self.build), ({"n": 1}, "hit"))
        self.assertEqual(self.builds, 1)

    def test_change_serves_stale_once_then_fresh(self):
        graph_cache.get_or_build("k", self.build)
        graph_cache.mark_graph_changed()
        # Lock holder rebuilds inline when no background worker takes it.
        self.assertEqual(graph_cache.get_or_build("k", self.build), ({"n": 2}, "built"))
        self.assertEqual(graph_cache.get_or_build("k", self.build), ({"n": 2}, "hit"))

    def test_concurrent_reader_gets_stale_while_another_rebuilds(self):
        graph_cache.get_or_build("k", self.build)
        graph_cache.mark_graph_changed()
        version = graph_cache.current_version()
        cache.add(f"kg:graph:lock:k:{version}", 1)  # someone else is rebuilding
        self.assertEqual(graph_cache.get_or_build("k", self.build), ({"n": 1}, "stale"))
        self.assertEqual(self.builds, 1)

    def test_background_rebuild_serves_stale_and_queues(self):
        graph_cache.get_or_build("k", self.build)
        graph_cache.mark_graph_changed()
        queued = []
        payload, state = graph_cache.get_or_build(
            "k", self.build, schedule_rebuild=lambda: queued.append(1) or True
        )
        self.assertEqual((payload, state), ({"n": 1}, "stale"))
        self.assertEqual(queued, [1])
        graph_cache.rebuild("k", self.build)
        self.assertEqual(graph_cache.get_or_build("k", self.build), ({"n": 2}, "hit"))

    def test_params_key_is_order_independent(self):
        self.assertEqual(
            graph_cache.params_key(a=1, b=2), graph_cache.params_key(b=2, a=1)
        )

    def test_successful_store_write_marks_change(self):
        from apps.graph.kg_engine.store import KnowledgeGraphStore

        before = graph_cache.current_version()
        store = KnowledgeGraphStore()
        with (
            mock.patch.object(
                store, "_update_endpoint", return_value="http://x/update"
            ),
            mock.patch.object(store, "_remote_update", return_value=True),
        ):
            self.assertTrue(store.update("INSERT DATA {}"))
        self.assertNotEqual(graph_cache.current_version(), before)

    def test_failed_store_write_keeps_version(self):
        from apps.graph.kg_engine.store import KnowledgeGraphStore

        before = graph_cache.current_version()
        store = KnowledgeGraphStore()
        with (
            mock.patch.object(
                store, "_update_endpoint", return_value="http://x/update"
            ),
            mock.patch.object(store, "_remote_update", return_value=False),
        ):
            self.assertFalse(store.update("INSERT DATA {}"))
        self.assertEqual(graph_cache.current_version(), before)
