import io
import json
from unittest import mock

from apps.assistant.services.retrieval import build_graph_context
from apps.search import evaluation, indexing, mcp_tools, services
from apps.search.models import SearchChunk
from apps.search.tests.corpus import LEAK, build_corpus
from django.core.cache import cache
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase, override_settings


class IndexedTestCase(TestCase):
    @classmethod
    def setUpTestData(cls):
        build_corpus()
        indexing.reindex()

    def setUp(self):
        cache.clear()


class GoldenSetTest(IndexedTestCase):
    def test_every_golden_query_meets_its_minimum_rank(self):
        golden = evaluation.load()
        metrics, results = evaluation.evaluate(
            golden, lambda q: [h.title for h in services.retrieve(q, k=10)]
        )
        failed = [(r.group, r.q, r.rank, r.max_rank) for r in results if not r.passed]
        self.assertEqual(failed, [])
        self.assertGreaterEqual(metrics["recall@5"], 0.95)
        self.assertGreaterEqual(metrics["mrr@10"], 0.8)

    def test_eval_command_prints_metrics_and_checks_a_baseline(self):
        out = io.StringIO()
        call_command("search_eval", stdout=out)
        self.assertIn("recall@5", out.getvalue())
        self.assertNotIn("BELOW MINIMUM", out.getvalue())

        import os
        import tempfile

        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as fh:
            json.dump({"recall@5": 1.5}, fh)  # impossible baseline
        try:
            with self.assertRaises(CommandError):
                call_command("search_eval", baseline=fh.name, stdout=io.StringIO())
        finally:
            os.unlink(fh.name)


class AssistantRetrievalTest(IndexedTestCase):
    def test_uses_ranked_results_and_keeps_the_return_shape(self):
        text, sources = build_graph_context("pashupathinath")  # typo
        self.assertIn("Pashupatinath Temple", text)
        self.assertTrue(sources)
        self.assertEqual(set(sources[0]), {"id", "type", "title", "excerpt"})
        self.assertTrue(sources[0]["type"].startswith("graph_"))
        self.assertIn("Pashupatinath Temple", [s["title"] for s in sources[:2]])

    def test_never_includes_unpublished(self):
        text, sources = build_graph_context("zleak draft temple pashupatinath")
        self.assertNotIn(LEAK, text)
        self.assertFalse([s for s in sources if LEAK in s["title"]])

    def test_no_match_message_and_empty_query(self):
        text, sources = build_graph_context("qqqqzzzz")
        self.assertIn("No public graph excerpts matched", text)
        self.assertEqual(sources, [])
        self.assertEqual(build_graph_context("  "), ("", []))

    def test_limits_per_category(self):
        _, sources = build_graph_context("durbar", per_type=1)
        self.assertEqual(len(sources), 1)


class McpToolsTest(IndexedTestCase):
    def test_search_returns_hits_and_caps_limit(self):
        out = mcp_tools.search_catalog("stupa", limit=1000)
        self.assertLessEqual(len(out["results"]), mcp_tools.MAX_LIMIT)
        self.assertTrue(out["results"])

    def test_filters_and_errors(self):
        out = mcp_tools.search_catalog("", kind="festival")
        self.assertEqual([h["title"] for h in out["results"]], ["Indra Jatra"])
        self.assertIn("error", mcp_tools.search_catalog("x", kind="nope"))
        self.assertIn("error", mcp_tools.lookup_vocabulary("colour"))

    def test_get_record_treats_unpublished_like_missing(self):
        ref = mcp_tools.search_catalog("pashupatinath temple")["results"][0]["ref"]
        self.assertIn("name", mcp_tools.get_record(ref))
        from apps.cidoc_data.models import ArchitecturalStructure

        draft = ArchitecturalStructure.objects.get(name=f"{LEAK} Draft Temple")
        self.assertEqual(
            mcp_tools.get_record(f"hg-structure-{draft.pk}"),
            {"error": "Record not found."},
        )
        self.assertEqual(
            mcp_tools.get_record("hg-structure-999999"), {"error": "Record not found."}
        )

    def test_queries_are_logged_on_the_mcp_channel(self):
        from apps.search.models import SearchQueryLog

        mcp_tools.search_catalog("stupa")
        self.assertEqual(SearchQueryLog.objects.get().channel, "mcp")

    def test_rate_limit(self):
        with mock.patch.object(mcp_tools, "RATE_PER_MINUTE", 2):
            mcp_tools.lookup_vocabulary("kind")
            mcp_tools.lookup_vocabulary("kind")
            self.assertIn("Rate limit", mcp_tools.lookup_vocabulary("kind")["error"])


@override_settings(SEARCH_EMBEDDING_DIMENSIONS=3)
class SemanticTest(IndexedTestCase):
    def fake_embed(self, texts):
        return [[float(len(t) % 7), 0.0, 1.0] for t in texts]

    def test_unchanged_chunks_are_not_embedded_again(self):
        from apps.search import semantic

        with mock.patch.object(semantic, "embed", side_effect=self.fake_embed) as emb:
            first = semantic.index_embeddings()
            calls = emb.call_count
            second = semantic.index_embeddings()
        self.assertGreater(first["embedded"], 0)
        self.assertEqual(second["embedded"], 0)
        self.assertEqual(emb.call_count, calls)
        self.assertEqual(SearchChunk.objects.filter(field="card").count(), 9)

    def test_model_change_re_embeds_everything(self):
        from apps.search import semantic

        with mock.patch.object(semantic, "embed", side_effect=self.fake_embed):
            semantic.index_embeddings()
            with override_settings(SEARCH_EMBEDDING_MODEL="other/model"):
                again = semantic.index_embeddings()
        self.assertEqual(again["skipped"], 0)
        self.assertGreater(again["embedded"], 0)

    def test_chunks_follow_the_record(self):
        from apps.cidoc_data.models import ArchitecturalStructure
        from apps.search import semantic

        with mock.patch.object(semantic, "embed", side_effect=self.fake_embed):
            semantic.index_embeddings(["structure"])
            ArchitecturalStructure.objects.filter(name="Pashupatinath Temple").update(
                description=""
            )
            stats = semantic.index_embeddings(["structure"])
        self.assertEqual(stats["removed"], 1)

    def test_card_text_is_a_metadata_card(self):
        from apps.cidoc_data import public_catalog as cat
        from apps.cidoc_data.models import ArchitecturalStructure
        from apps.search import semantic

        obj = ArchitecturalStructure.objects.get(name="Pashupatinath Temple")
        card = dict(semantic.chunk_rows(cat.KIND_BY_KEY["structure"], obj))["card"]
        self.assertIn("Name: Pashupatinath Temple", card)
        self.assertIn("Location: Kathmandu", card)

    def test_provider_failure_leaves_keyword_search_working(self):
        from apps.search import semantic

        with (
            mock.patch.object(semantic, "available", return_value=True),
            mock.patch.object(
                semantic, "search", side_effect=RuntimeError("provider down")
            ),
        ):
            with self.assertRaises(RuntimeError):
                services.retrieve("stupa", mode="hybrid")
        self.assertTrue(services.retrieve("stupa", mode="keyword"))

    def test_unavailable_without_postgres_so_hybrid_is_keyword(self):
        from apps.search import semantic

        self.assertFalse(semantic.available())

    def test_command_refuses_embeddings_when_unavailable(self):
        with self.assertRaises(CommandError):
            call_command("search_reindex", embeddings=True, stdout=io.StringIO())


class ReindexCommandTest(TestCase):
    def test_if_empty_builds_once_then_skips(self):
        build_corpus()
        out = io.StringIO()
        call_command("search_reindex", if_empty=True, stdout=out)
        self.assertIn("structure: indexed 4", out.getvalue())
        out = io.StringIO()
        call_command("search_reindex", if_empty=True, stdout=out)
        self.assertIn("skipping", out.getvalue())

    def test_unknown_kind_is_an_error_and_prune_logs_deletes_old_rows(self):
        with self.assertRaises(CommandError):
            call_command("search_reindex", kind=["nope"], stdout=io.StringIO())
        from datetime import timedelta

        from apps.search.models import SearchQueryLog
        from django.utils import timezone

        old = SearchQueryLog.objects.create(query="old")
        SearchQueryLog.objects.filter(pk=old.pk).update(
            created_at=timezone.now() - timedelta(days=100)
        )
        SearchQueryLog.objects.create(query="new")
        call_command("search_prune_logs", days=90, stdout=io.StringIO())
        self.assertEqual(
            list(SearchQueryLog.objects.values_list("query", flat=True)), ["new"]
        )
