"""Indexing around bulk imports: dating of collection records, rows an
interrupted import never wrote, and one cache bump per batch.
Every record here is invented test data.
"""

from io import StringIO
from unittest.mock import patch

from apps.cidoc_data.models import (
    Deity,
    Document,
    HeritageAssertion,
    HeritageObject,
    Manuscript,
)
from apps.search import versioning
from apps.search.models import SearchDocument
from apps.search.signals import batched_reindex
from django.contrib.contenttypes.models import ContentType
from django.core.management import call_command
from django.db import transaction
from django.test import TestCase


class CollectionYearsTest(TestCase):
    """The period filter reads the years of each collection kind."""

    def years(self, model, **fields):
        with self.captureOnCommitCallbacks(execute=True):
            row = model.objects.create(status="accepted", **fields)
        doc = SearchDocument.objects.get(object_id=str(row.pk))
        return doc.year_start, doc.year_end

    def test_an_object_is_dated_by_its_years(self):
        self.assertEqual(
            self.years(HeritageObject, name="Test Object", creation_date="1650/1700"),
            (1650, 1700),
        )

    def test_a_manuscript_is_dated_by_its_years(self):
        self.assertEqual(
            self.years(Manuscript, name="Test Manuscript", creation_date="1702"),
            (1702, 1702),
        )

    def test_a_document_is_dated_by_its_publication_date(self):
        self.assertEqual(
            self.years(Document, name="Test Document", publication_date="1984-03"),
            (1984, 1984),
        )

    def test_the_sources_own_wording_is_not_read_as_years(self):
        # It may count in another era.
        self.assertEqual(
            self.years(HeritageObject, name="Test Undated", date_text="800"),
            (None, None),
        )


class MissingRowsTest(TestCase):
    def test_single_missing_rows_are_indexed_and_others_left(self):
        with self.captureOnCommitCallbacks(execute=True):
            kept = Deity.objects.create(name="Test Kept", status="accepted")
            lost = Deity.objects.create(name="Test Lost", status="accepted")
            Deity.objects.create(name="Test Draft", status="draft")
        rows = SearchDocument.objects.filter(kind="deity")
        rows.filter(object_id=str(kept.pk)).update(title="Untouched")
        rows.filter(object_id=str(lost.pk)).delete()

        out = StringIO()
        call_command("search_reindex", "--missing", "--dry-run", stdout=out)
        self.assertIn("deity: would index 1 missing", out.getvalue())
        self.assertEqual(rows.count(), 1)

        call_command("search_reindex", "--missing", stdout=StringIO())
        self.assertEqual(
            sorted(rows.values_list("title", flat=True)), ["Test Lost", "Untouched"]
        )


class OneBumpPerBatchTest(TestCase):
    def setUp(self):
        with self.captureOnCommitCallbacks(execute=True):
            self.deities = [
                Deity.objects.create(name=f"Test Deity {n}", status="accepted")
                for n in range(4)
            ]

    def claim(self, subject, obj, status="accepted"):
        ct = ContentType.objects.get_for_model(Deity)
        return HeritageAssertion.objects.create(
            content_type=ct,
            object_id=subject.pk,
            object_content_type=ct,
            object_object_id=obj.pk,
            asserted_property="relationship.is_component_of",
            reconciliation_status=status,
            confidence="likely",
        )

    def bumps(self, write):
        with patch.object(versioning, "bump", wraps=versioning.bump) as bump:
            with self.captureOnCommitCallbacks(execute=True):
                write()
        return bump.call_count

    def batch(self, *calls):
        with transaction.atomic(), batched_reindex():
            for call in calls:
                call()

    def test_a_batch_of_claims_bumps_once(self):
        a, b, c, d = self.deities
        self.assertEqual(
            self.bumps(
                lambda: self.batch(
                    lambda: self.claim(a, b),
                    lambda: self.claim(a, c),
                    lambda: self.claim(a, d),
                )
            ),
            1,
        )
        # The next batch asks again, and a claim outside one bumps for itself.
        self.assertEqual(self.bumps(lambda: self.batch(lambda: self.claim(b, c))), 1)
        self.assertEqual(self.bumps(lambda: (self.claim(b, d), self.claim(c, d))), 2)

    def test_a_takedown_bumps_even_inside_a_batch(self):
        a, b, c, _d = self.deities
        first, second = self.claim(a, b), self.claim(a, c)

        def withdraw():
            first.reconciliation_status = "rejected"
            first.save()

        self.assertEqual(
            self.bumps(lambda: self.batch(lambda: self.claim(b, c), withdraw)), 2
        )
        self.assertEqual(self.bumps(lambda: self.batch(second.delete)), 1)
