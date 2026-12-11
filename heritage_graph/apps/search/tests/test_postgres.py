"""PostgreSQL-only behaviour. Skipped on SQLite; run by the search-postgres CI job.

Local run (needs PostgreSQL with pg_trgm; pgvector optional)::

    cd heritage_graph
    DJANGO_SETTINGS_MODULE=settings.pipeline_e2e DB_HOST=localhost \\
        python manage.py test apps.search
"""

import unittest

from apps.cidoc_data.models import ArchitecturalStructure
from apps.search import indexing, services
from apps.search.models import SearchDocument, SearchSuggestion
from apps.search.normalize import normalize
from apps.search.tests.corpus import build_corpus
from django.core.cache import cache
from django.db import connection
from django.test import TestCase

ON_POSTGRES = connection.vendor == "postgresql"


@unittest.skipUnless(ON_POSTGRES, "needs PostgreSQL")
class PostgresSearchTest(TestCase):
    @classmethod
    def setUpTestData(cls):
        build_corpus()
        indexing.reindex()

    def setUp(self):
        cache.clear()

    def test_extensions_and_indexes_exist(self):
        with connection.cursor() as cur:
            cur.execute("SELECT extname FROM pg_extension")
            self.assertIn("pg_trgm", {r[0] for r in cur.fetchall()})
            cur.execute(
                "SELECT indexname FROM pg_indexes "
                "WHERE tablename IN ('search_suggestion','search_document')"
            )
            names = {r[0] for r in cur.fetchall()}
        for expected in (
            "search_sugg_prefix",
            "search_sugg_trgm",
            "search_doc_vector",
            "search_doc_title_trgm",
        ):
            self.assertIn(expected, names)

    def test_search_vector_is_filled_for_every_document(self):
        self.assertEqual(
            SearchDocument.objects.filter(search_vector__isnull=False).count(),
            SearchDocument.objects.count(),
        )

    def test_typos_find_the_record_in_the_top_three(self):
        for typo, expected in [
            ("Pashupathinath", "Pashupatinath Temple"),
            ("Bhaktpur Durbar", "Bhaktapur Durbar Square"),
            ("Swayambunath", "Swayambhunath Stupa"),
        ]:
            titles = [h.title for h in services.search(typo, log=False).hits[:3]]
            self.assertIn(expected, titles, typo)
            self.assertIn(
                expected, [m.label for m in services.suggest_matches(typo)], typo
            )

    def test_websearch_operators(self):
        titles = lambda q: {h.title for h in services.search(q, log=False).hits}  # noqa: E731
        self.assertEqual(
            titles('"royal palace"'), set()
        )  # words are not adjacent in any title
        self.assertIn("Bhaktapur Durbar Square", titles("durbar square"))
        self.assertNotIn("Bhaktapur Durbar Square", titles("durbar square -bhaktapur"))
        self.assertTrue(titles("bhaktapur or kathmandu"))

    def test_a_name_match_outranks_a_description_only_match(self):
        ArchitecturalStructure.objects.create(name="Zeta Hall", status="accepted")
        ArchitecturalStructure.objects.create(
            name="Other Place",
            status="accepted",
            description="Often confused with the zeta hall.",
        )
        indexing.reindex(["structure"])
        titles = [h.title for h in services.search("zeta hall", log=False).hits]
        self.assertEqual(titles[0], "Zeta Hall")
        self.assertIn("Other Place", titles)

    def test_trigram_handles_devanagari(self):
        word = normalize("इन्द्रजात्रा")
        with connection.cursor() as cur:
            cur.execute("SELECT similarity(%s, %s)", [word, word])
            self.assertGreater(cur.fetchone()[0], 0.9)

    def test_autocomplete_uses_the_trigram_and_prefix_indexes(self):
        SearchSuggestion.objects.bulk_create(
            [
                SearchSuggestion(
                    kind="structure",
                    object_id=f"pad-{i}",
                    label=f"Padding {i:05d}",
                    normalized=f"padding {i:05d}",
                )
                for i in range(5000)
            ]
        )

        def plan(sql):
            with connection.cursor() as cur:
                cur.execute("EXPLAIN " + sql)  # no params: % is literal here
                return "\n".join(r[0] for r in cur.fetchall())

        with connection.cursor() as cur:
            cur.execute("ANALYZE search_suggestion")
            cur.execute("SET LOCAL enable_seqscan = off")
        self.assertIn(
            "search_sugg_trgm",
            plan("SELECT 1 FROM search_suggestion WHERE normalized % 'pashupatinath'"),
        )
        self.assertRegex(
            plan("SELECT 1 FROM search_suggestion WHERE normalized LIKE 'pashupati%'"),
            r"search_sugg_(prefix|trgm)",
        )

    def test_facet_counts_match_the_filtered_set(self):
        result = services.search("kathmandu", log=False, page_size=60)
        self.assertEqual(sum(f["count"] for f in result.facets["kind"]), result.total)
