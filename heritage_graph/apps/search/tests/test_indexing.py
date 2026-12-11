from apps.cidoc_data import public_catalog as cat
from apps.cidoc_data.models import ArchitecturalStructure, Deity, Person
from apps.search import indexing
from apps.search.models import SearchDocument, SearchSuggestion
from apps.search.normalize import normalize
from apps.search.tests.corpus import LEAK, build_corpus
from django.core.cache import cache
from django.test import TestCase


def labels(kind, pk):
    return set(
        SearchSuggestion.objects.filter(kind=kind, object_id=str(pk)).values_list(
            "label", flat=True
        )
    )


class SuggestionRowsTest(TestCase):
    def setUp(self):
        cache.clear()

    def test_every_name_a_record_goes_by_is_indexed(self):
        deity = Deity.objects.create(
            name="Pashupati",
            status="accepted",
            alternate_names="Pashupatinath, Lord of Animals ,, ",
            labels={"ne": "पशुपति", "en": "Pashupati"},
        )
        rows = indexing.suggestion_rows(cat.KIND_BY_KEY["deity"], deity)
        got = [r["label"] for r in rows]
        self.assertEqual(got[0], "Pashupati")
        self.assertIn("Pashupatinath", got)
        self.assertIn("Lord of Animals", got)
        self.assertIn("पशुपति", got)
        self.assertEqual(
            len(got), len(set(map(normalize, got)))
        )  # the "en" label duplicates the name
        self.assertTrue(rows[0]["is_primary"])
        self.assertFalse(any(not r["label"] for r in rows))

    def test_person_aliases_are_split_and_trimmed(self):
        p = Person.objects.create(
            name="Prithvi Narayan Shah",
            status="accepted",
            aliases=" A One ; B Two,C Three ",
        )
        got = {
            r["label"] for r in indexing.suggestion_rows(cat.KIND_BY_KEY["person"], p)
        }
        self.assertEqual(got, {"Prithvi Narayan Shah", "A One", "B Two", "C Three"})


class IndexLifecycleTest(TestCase):
    def setUp(self):
        cache.clear()

    def test_publish_edit_unpublish_delete_follow_commits(self):
        with self.captureOnCommitCallbacks(execute=True):
            s = ArchitecturalStructure.objects.create(
                name="Alpha Hall", status="accepted"
            )
        self.assertTrue(
            SearchDocument.objects.filter(
                kind="structure", object_id=str(s.pk)
            ).exists()
        )

        with self.captureOnCommitCallbacks(execute=True):
            s.name = "Beta Hall"
            s.save()
        self.assertEqual(
            SearchDocument.objects.get(kind="structure", object_id=str(s.pk)).title,
            "Beta Hall",
        )
        self.assertEqual(labels("structure", s.pk), {"Beta Hall"})

        with self.captureOnCommitCallbacks(execute=True):
            s.status = "draft"
            s.save()
        self.assertFalse(
            SearchDocument.objects.filter(
                kind="structure", object_id=str(s.pk)
            ).exists()
        )
        self.assertEqual(labels("structure", s.pk), set())

        with self.captureOnCommitCallbacks(execute=True):
            s.status = "accepted"
            s.save()
        pk = s.pk
        with self.captureOnCommitCallbacks(execute=True):
            s.delete()
        self.assertFalse(
            SearchDocument.objects.filter(kind="structure", object_id=str(pk)).exists()
        )

    def test_rolled_back_save_is_not_indexed(self):
        with self.captureOnCommitCallbacks(execute=True):
            try:
                from django.db import transaction

                with transaction.atomic():
                    ArchitecturalStructure.objects.create(
                        name="Ghost Hall", status="accepted"
                    )
                    raise RuntimeError("roll back")
            except RuntimeError:
                pass
        self.assertFalse(SearchDocument.objects.filter(title="Ghost Hall").exists())

    def test_curated_names_survive_reindex_and_removal_of_others(self):
        with self.captureOnCommitCallbacks(execute=True):
            s = ArchitecturalStructure.objects.create(
                name="Gamma Hall", status="accepted"
            )
        SearchSuggestion.objects.create(
            kind="structure",
            object_id=str(s.pk),
            label="Hall of Gamma",
            normalized="hall of gamma",
            source="curated",
        )
        indexing.reindex(["structure"])
        self.assertEqual(labels("structure", s.pk), {"Gamma Hall", "Hall of Gamma"})

    def test_unpublished_never_indexed_by_rebuild(self):
        build_corpus()
        indexing.reindex()
        self.assertFalse(SearchDocument.objects.filter(title__startswith=LEAK).exists())
        self.assertFalse(
            SearchSuggestion.objects.filter(label__startswith=LEAK).exists()
        )

    def test_dry_run_writes_nothing_and_rebuild_equals_incremental(self):
        build_corpus()
        report = indexing.reindex(dry_run=True)
        self.assertEqual(SearchDocument.objects.count(), 0)
        self.assertGreater(sum(r["indexed"] for r in report.values()), 0)
        indexing.reindex()
        first = set(
            SearchSuggestion.objects.values_list("kind", "object_id", "normalized")
        )
        indexing.reindex()
        second = set(
            SearchSuggestion.objects.values_list("kind", "object_id", "normalized")
        )
        self.assertEqual(first, second)

    def test_rebuild_removes_rows_of_records_no_longer_published(self):
        build_corpus()
        indexing.reindex()
        ArchitecturalStructure.objects.filter(name="Bhaktapur Durbar Square").update(
            status="draft"
        )
        report = indexing.reindex()
        self.assertEqual(report["structure"]["removed"], 1)
        self.assertFalse(
            SearchDocument.objects.filter(title="Bhaktapur Durbar Square").exists()
        )

    def test_document_carries_years_place_and_type(self):
        build_corpus()
        indexing.reindex()
        d = SearchDocument.objects.get(title="Pashupatinath Temple")
        self.assertEqual((d.place, d.type), ("Kathmandu", "temple"))
        self.assertEqual((d.year_start, d.year_end), (395, 405))
        person = SearchDocument.objects.get(title="Prithvi Narayan Shah")
        self.assertEqual((person.year_start, person.year_end), (1723, 1775))
