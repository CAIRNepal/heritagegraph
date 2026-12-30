"""``repair_dataset_import``: an import that stopped after its commit.

In a ``TestCase`` nothing queued for after the commit runs, which is the state
an interrupted import leaves: rows that are neither indexed nor in the graph.
"""

import tempfile
import uuid
from io import StringIO

from apps.cidoc_data import public_catalog as cat
from apps.cidoc_data.rdf_publish import resource_uri_for_instance
from apps.dataset_submissions.tests.test_background_import import Base
from apps.dataset_submissions.tests.test_catalog_sync_api import SAMPLE
from apps.graph.kg_engine.partitions import GraphPartition
from apps.graph.kg_engine.store import KnowledgeGraphStore
from apps.search.models import SearchDocument
from django.core.management import CommandError, call_command
from django.test import override_settings


@override_settings(
    OXIGRAPH_STORE_PATH=tempfile.mkdtemp(prefix="hg_repair_"),
    RDF_ENDPOINT_URL="",
    RDF_QUERY_URL="",
    RDF_SYNC_ENABLED=True,
)
class RepairTest(Base):
    def setUp(self):
        super().setUp()
        KnowledgeGraphStore().clear_named_graph(GraphPartition.PUBLIC.uri())
        self.submission = self.make_submission(SAMPLE)
        self.assertEqual(self.post(self.submission).status_code, 200)
        self.submission.refresh_from_db()
        self.assertEqual(self.submission.status, "IMPORTED")

    def rows(self):
        return [
            row
            for kind in cat.KINDS
            for row in cat.published(kind).filter(source__isnull=False)
        ]

    def in_graph(self, row):
        return KnowledgeGraphStore().select(
            f"SELECT ?t WHERE {{ GRAPH <{GraphPartition.PUBLIC.uri()}> "
            f"{{ <{resource_uri_for_instance(row)}> a ?t }} }}"
        )

    def repair(self, *args):
        out = StringIO()
        call_command(
            "repair_dataset_import", str(self.submission.pk), *args, stdout=out
        )
        return out.getvalue()

    def test_rows_are_indexed_and_projected(self):
        rows = self.rows()
        self.assertTrue(rows)
        self.assertFalse(SearchDocument.objects.exists())
        self.assertFalse(any(self.in_graph(row) for row in rows))

        self.repair("--dry-run")
        self.assertFalse(SearchDocument.objects.exists())

        for _ in range(2):  # safe to run again
            self.assertIn("Done.", self.repair())
            self.assertEqual(SearchDocument.objects.count(), len(rows))
            self.assertTrue(all(self.in_graph(row) for row in rows))

    def test_a_record_withdrawn_since_stays_out(self):
        rows = self.rows()
        gone = rows[0]
        type(gone).objects.filter(pk=gone.pk).update(status="draft")
        self.repair()
        self.assertFalse(self.in_graph(gone))
        self.assertEqual(SearchDocument.objects.count(), len(rows) - 1)

    def test_only_an_imported_submission_is_repaired(self):
        self.submission.__class__.objects.filter(pk=self.submission.pk).update(
            status="APPROVED"
        )
        with self.assertRaisesMessage(CommandError, "only IMPORTED"):
            self.repair()
        with self.assertRaisesMessage(CommandError, "No dataset submission"):
            call_command("repair_dataset_import", str(uuid.uuid4()))
