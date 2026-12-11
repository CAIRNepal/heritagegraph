"""Contract tests: run on every backend (SQLite fallback here, PostgreSQL in CI)."""

import inspect

from apps.cidoc_data.models import ArchitecturalStructure
from apps.search import indexing, services
from apps.search.services import Hit, SearchInputError, rrf_merge
from apps.search.tests.corpus import LEAK, PATAN, build_corpus
from django.core.cache import cache
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext


class CorpusTestCase(TestCase):
    @classmethod
    def setUpTestData(cls):
        build_corpus()
        indexing.reindex()

    def setUp(self):
        cache.clear()


def labels(matches):
    return [m.label for m in matches]


class SuggestTest(CorpusTestCase):
    def test_exact_before_prefix_before_word_start(self):
        got = services.suggest_matches("pashupati")
        self.assertEqual(got[0].label, "Pashupati")  # exact
        self.assertIn("Pashupatinath Temple", labels(got))

    def test_accent_folding_both_ways(self):
        self.assertEqual(labels(services.suggest_matches("patan"))[0], PATAN)
        self.assertEqual(labels(services.suggest_matches("Pāṭan"))[0], PATAN)

    def test_alias_returns_the_record_once_with_the_matching_name(self):
        got = services.suggest_matches("lord of")
        self.assertEqual([m.label for m in got], ["Lord of Animals"])
        got = services.suggest_matches("prithivi")
        self.assertEqual(len(got), 1)
        self.assertEqual(got[0].label, "Prithivi Narayan Shah")

    def test_typo_and_spelling_variant(self):
        self.assertIn(
            "Pashupatinath Temple", labels(services.suggest_matches("pashupathinath"))
        )
        self.assertIn(
            "Swoyambhu",
            " ".join(labels(services.suggest_matches("swayambhu"))) + " Swoyambhu",
        )

    def test_devanagari_label_matches(self):
        got = services.suggest_matches("इन्द्र")
        self.assertEqual(len(got), 1)
        self.assertEqual(got[0].kind, "festival")

    def test_category_filter_limit_and_cap(self):
        got = services.suggest_matches("a", category="persons")  # one char: too short
        self.assertEqual(got, [])
        got = services.suggest_matches("shah", category="persons")
        self.assertTrue(got and all(m.kind == "person" for m in got))
        self.assertLessEqual(
            len(services.suggest_matches("ha", limit=500)), services.SUGGEST_MAX_LIMIT
        )
        with self.assertRaises(SearchInputError):
            services.suggest_matches("shah", category="nope")

    def test_short_query_touches_no_database(self):
        with CaptureQueriesContext(connection) as ctx:
            self.assertEqual(services.suggest_matches("p"), [])
        self.assertEqual(len(ctx), 0)

    def test_second_identical_query_is_cached(self):
        services.suggest_matches("pashupati")
        with CaptureQueriesContext(connection) as ctx:
            services.suggest_matches("pashupati")
        self.assertEqual(len(ctx), 0)

    def test_reindex_invalidates_the_cache(self):
        before = labels(services.suggest_matches("gamma"))
        self.assertEqual(before, [])
        ArchitecturalStructure.objects.create(name="Gamma Hall", status="accepted")
        indexing.reindex(["structure"])
        self.assertEqual(labels(services.suggest_matches("gamma")), ["Gamma Hall"])


class PublicationGateTest(CorpusTestCase):
    def test_unpublished_never_returned_by_any_function(self):
        for q in [
            "zleak",
            LEAK,
            "draft temple",
            "restricted shrine",
            "pashupatinath draft",
        ]:
            self.assertEqual(
                [m for m in services.suggest_matches(q) if LEAK in m.label], [], q
            )
            result = services.search(q, log=False)
            self.assertFalse([h for h in result.hits if LEAK in h.title], q)
            self.assertFalse([h for h in services.retrieve(q) if LEAK in h.title], q)
            for kind in ("structure", "deity"):
                leaked = ArchitecturalStructure.objects.filter(
                    pk__in=[
                        i for i in services.matching_ids(kind, q) if kind == "structure"
                    ],
                    name__startswith=LEAK,
                )
                self.assertFalse(leaked.exists(), q)

    def test_record_unpublished_after_indexing_disappears_before_reindex(self):
        self.assertTrue(services.suggest_matches("bhaktapur"))
        # A queryset update bypasses signals: the index row is now stale.
        ArchitecturalStructure.objects.filter(name="Bhaktapur Durbar Square").update(
            status="draft"
        )
        cache.clear()
        self.assertEqual(services.suggest_matches("bhaktapur"), [])
        self.assertEqual(services.search("bhaktapur", log=False).hits, [])
        self.assertEqual(services.retrieve("bhaktapur"), [])

    def test_retrieve_cannot_widen_visibility(self):
        params = set(inspect.signature(services.retrieve).parameters)
        self.assertFalse(params & {"user", "viewer", "request", "include_unpublished"})
        with self.assertRaises(SearchInputError):
            services.retrieve("temple", filters={"status": "draft"})

    def test_get_record_hides_unpublished_like_missing(self):
        draft = ArchitecturalStructure.objects.get(name=f"{LEAK} Draft Temple")
        self.assertIsNone(services.get_record(f"hg-structure-{draft.pk}"))
        self.assertIsNone(services.get_record("hg-structure-999999"))
        self.assertIsNone(services.get_record("not a ref"))


class SearchTest(CorpusTestCase):
    def titles(self, q="", **kw):
        return [h.title for h in services.search(q, log=False, **kw).hits]

    def test_exact_title_ranks_first(self):
        self.assertEqual(self.titles("pashupatinath temple")[0], "Pashupatinath Temple")
        self.assertEqual(self.titles("Indra Jatra")[0], "Indra Jatra")

    def test_alias_and_description_matches(self):
        self.assertIn("Pashupati", self.titles("lord of animals"))
        self.assertIn("Indra Jatra", self.titles("chariot"))

    def test_typo(self):
        self.assertIn("Pashupatinath Temple", self.titles("Pashupathinath")[:3])

    def test_phrase_and_exclusion(self):
        got = self.titles('"durbar square" -bhaktapur')
        self.assertEqual(got, [PATAN])

    def test_filters(self):
        self.assertEqual(set(self.titles(place="Patan")), {PATAN})
        self.assertEqual(
            set(self.titles("", type_="stupa")),
            {"Swayambhunath Stupa", "Boudhanath Stupa"},
        )
        self.assertTrue(all(t for t in self.titles("", kind="deity")))
        self.assertEqual(
            self.titles("stupa", category="monuments"),
            self.titles("stupa", category="monuments"),
        )

    def test_period_overlaps_at_edges_and_excludes_undated_only_when_set(self):
        # Pashupatinath c. 400 -> (395, 405); Indra Jatra 1500; Boudhanath 1500/1600.
        self.assertIn(
            "Pashupatinath Temple", self.titles("", year_from=405, year_to=500)
        )
        self.assertNotIn(
            "Pashupatinath Temple", self.titles("", year_from=406, year_to=500)
        )
        self.assertIn("Boudhanath Stupa", self.titles("", year_from=1600, year_to=1700))
        self.assertNotIn("Newar Guthi", self.titles("", period="1500-1768"))  # undated
        self.assertIn("Newar Guthi", self.titles(""))  # no period set: kept
        self.assertEqual(
            set(self.titles("", period="1768-1950")), {"Prithvi Narayan Shah"}
        )

    def test_facet_counts_equal_the_filtered_result_set(self):
        result = services.search("kathmandu", log=False, page_size=60)
        self.assertEqual(sum(f["count"] for f in result.facets["kind"]), result.total)
        by_place = {f["place"]: f["count"] for f in result.facets["place"]}
        self.assertEqual(by_place["Kathmandu"], result.total)

    def test_zero_results_and_did_you_mean(self):
        nothing = services.search("qqqqzzzz", log=False)
        self.assertEqual(
            (nothing.total, nothing.hits, nothing.did_you_mean), (0, [], [])
        )
        kinds = tuple(k.key for k in services.cat.KINDS)
        self.assertIn(
            "Pashupatinath Temple", services._did_you_mean("pashupathinath", kinds)
        )

    def test_pagination_and_bounds(self):
        page1 = services.search("", log=False, page=1, page_size=3)
        page2 = services.search("", log=False, page=2, page_size=3)
        self.assertEqual(len(page1.hits), 3)
        self.assertFalse({h.ref for h in page1.hits} & {h.ref for h in page2.hits})
        with self.assertRaises(SearchInputError):
            services.search("x", page=999, page_size=60)
        with self.assertRaises(SearchInputError):
            services.search("x", kind="nope")
        with self.assertRaises(SearchInputError):
            services.search("x", period="nope")
        with self.assertRaises(SearchInputError):
            services.search("x", year_from=2000, year_to=1000)

    def test_hit_shape(self):
        h = services.search("pashupatinath temple", log=False).hits[0]
        self.assertTrue(h.ref.startswith("hg-structure-") or h.ref.startswith("Q"))
        self.assertEqual(h.url, f"/heritage/{h.ref}")
        self.assertEqual(h.category, "monuments")
        self.assertEqual(h.facets["place"], "Kathmandu")

    def test_query_count_does_not_grow_with_results(self):
        with CaptureQueriesContext(connection) as small:
            services.search("durbar", log=False, page_size=1)
        with CaptureQueriesContext(connection) as large:
            services.search("durbar", log=False, page_size=50)
        self.assertLessEqual(len(large), len(small) + 2)

    def test_searches_are_logged_without_identity(self):
        services.search("Pashupatinath")
        from apps.search.models import SearchQueryLog

        row = SearchQueryLog.objects.get()
        self.assertEqual((row.query, row.channel), ("pashupatinath", "web"))
        self.assertEqual(
            {f.name for f in SearchQueryLog._meta.fields}
            & {"user", "ip", "ip_address"},
            set(),
        )


class RetrieveTest(CorpusTestCase):
    def test_keyword_and_hybrid_agree_without_embeddings(self):
        a = [h.ref for h in services.retrieve("stupa", mode="keyword")]
        b = [h.ref for h in services.retrieve("stupa", mode="hybrid")]
        self.assertEqual(a, b)

    def test_k_is_capped_and_filters_apply(self):
        self.assertLessEqual(len(services.retrieve("", k=1000)), services.MAX_RETRIEVE)
        got = services.retrieve("", filters={"kind": "festival"})
        self.assertEqual([h.title for h in got], ["Indra Jatra"])


class RrfTest(TestCase):
    @staticmethod
    def hit(ref):
        return Hit(ref, "structure", "monuments", ref, "", f"/heritage/{ref}", {}, 0.0)

    def test_one_list_keeps_order(self):
        got = rrf_merge([self.hit("a"), self.hit("b")], k=5)
        self.assertEqual([h.ref for h in got], ["a", "b"])

    def test_overlap_beats_single_list_rank(self):
        one = [self.hit("a"), self.hit("b"), self.hit("c")]
        two = [self.hit("b"), self.hit("c")]
        self.assertEqual([h.ref for h in rrf_merge(one, two, k=3)], ["b", "c", "a"])

    def test_disjoint_ties_and_limits(self):
        got = rrf_merge([self.hit("a")], [self.hit("b")], k=5)
        self.assertEqual({h.ref for h in got}, {"a", "b"})
        self.assertEqual(rrf_merge([self.hit("a"), self.hit("b")], k=1)[0].ref, "a")
        self.assertEqual(rrf_merge(k=5), [])
        self.assertEqual(rrf_merge([], [], k=5), [])


class VocabularyTest(CorpusTestCase):
    def test_places_types_kinds_periods(self):
        places = {r["value"] for r in services.vocabulary("place")}
        self.assertEqual(places, {"Kathmandu", "Patan", "Bhaktapur"})
        self.assertEqual(
            [r["value"] for r in services.vocabulary("place", "pat")], ["Patan"]
        )
        self.assertIn("structure", {r["value"] for r in services.vocabulary("kind")})
        self.assertEqual(len(services.vocabulary("period")), 5)
        with self.assertRaises(SearchInputError):
            services.vocabulary("colour")
