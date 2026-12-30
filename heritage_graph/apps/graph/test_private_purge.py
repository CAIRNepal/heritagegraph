"""A rebuild leaves no private IRI in any named graph. Test data."""

import tempfile
from io import StringIO
from pathlib import Path

from apps.cidoc_data.models import (
    ArchitecturalStructure,
    HeritageAssertion,
    KumariTenure,
)
from apps.graph.kg_engine.engine import KnowledgeGraphEngine
from apps.graph.kg_engine.partitions import GraphPartition
from apps.graph.kg_engine.uris import resource_uri_for_instance
from apps.graph.models import RDFSyncOutbox
from django.contrib.contenttypes.models import ContentType
from django.core.management import call_command
from django.test import TestCase, override_settings

PRED = "https://example.org/test/says"
OTHER = "https://example.org/test/other"
NOTE = "https://example.org/test/note"


class PrivatePurgeTest(TestCase):
    def setUp(self):
        store, snapshots, media = (
            tempfile.mkdtemp(prefix="hg_purge_") for _ in range(3)
        )
        override = override_settings(
            RDF_SYNC_ENABLED=True,
            OXIGRAPH_STORE_PATH=store,
            RDF_ENDPOINT_URL="",
            RDF_QUERY_URL="",
            GRAPH_SNAPSHOT_DIR=snapshots,
            MEDIA_ROOT=media,
        )
        override.enable()
        self.addCleanup(override.disable)
        self.snapshots = Path(snapshots)
        self.tenure = KumariTenure.objects.create(name="Test Tenure", status="accepted")
        structure = ArchitecturalStructure.objects.create(
            name="Test Temple", structure_type="temple", status="accepted"
        )
        self.claim = HeritageAssertion.objects.create(
            content_type=ContentType.objects.get_for_model(KumariTenure),
            object_id=self.tenure.pk,
            asserted_property="description",
            asserted_value="test",
            reconciliation_status="rejected",
            confidence="likely",
        )
        self.engine = KnowledgeGraphEngine()
        self.iri = resource_uri_for_instance(self.tenure)
        self.other = resource_uri_for_instance(structure)

    def write(self, subject, obj, graph):
        self.assertTrue(
            self.engine.store.upsert_object_triple(
                subject_uri=subject, pred_uri=PRED, object_uri=obj, graph_uri=graph
            )
        )

    def test_every_graph_is_cleared_of_private_iris(self):
        graphs = [
            GraphPartition.PUBLIC.uri(),
            GraphPartition.PROJECT.uri(suffix="test"),
            GraphPartition.DOCUMENT.uri(suffix="test"),
            "https://cair-nepal.org/heritagegraph/graph/dataset/test",
            None,
        ]
        for graph in graphs:
            self.write(self.iri, OTHER, graph)
            self.write(self.other, self.iri, graph)
            self.write(OTHER, self.other, graph)

        call_command("rdf_rebuild", stdout=StringIO())

        for graph in graphs:
            pattern = "?s ?p ?o"
            if graph:
                pattern = f"GRAPH <{graph}> {{ {pattern} }}"
            found = self.engine.query(f"SELECT ?s ?o WHERE {{ {pattern} }}")
            with self.subTest(graph=graph):
                self.assertNotIn(self.iri, {v for r in found for v in r.values()})
                self.assertIn(OTHER, {r["s"] for r in found})

    def test_the_claim_graphs_of_a_private_record_are_emptied(self):
        graph = GraphPartition.PROVENANCE.uri(suffix=str(self.claim.pk))
        # A note beside the reified claim names no IRI but still describes it.
        self.write(NOTE, OTHER, graph)
        call_command("rdf_rebuild", stdout=StringIO())
        self.assertEqual(
            self.engine.query(f"SELECT ?s WHERE {{ GRAPH <{graph}> {{ ?s ?p ?o }} }}"),
            [],
        )

    def test_a_queued_insert_naming_a_private_record_is_not_replayed(self):
        row = RDFSyncOutbox.objects.create(
            subject_uri="",
            operation=RDFSyncOutbox.Operation.INSERT_NT,
            payload={"ntriples": f"<{self.iri}> <{PRED}> <{OTHER}> ."},
        )
        call_command("rdf_rebuild", stdout=StringIO())
        row.refresh_from_db()
        self.assertIsNotNone(row.processed_at)

    def test_the_cached_dump_is_discarded(self):
        for name in ("public.nt", "public.json"):
            (self.snapshots / name).write_text("{}", encoding="utf-8")
        call_command("rdf_rebuild", stdout=StringIO())
        self.assertEqual(list(self.snapshots.glob("public.*")), [])
