"""A literal claim that stops standing leaves the public graph. Test data."""

import tempfile
from io import StringIO

from apps.cidoc_data.models import DataSource, Deity, HeritageAssertion
from apps.graph.kg_engine.partitions import GraphPartition
from apps.graph.kg_engine.store import KnowledgeGraphStore
from apps.graph.kg_engine.uris import (
    relationship_predicate_uri,
    resource_uri_for_instance,
)
from django.contrib.contenttypes.models import ContentType
from django.core.management import call_command
from django.test import TestCase, override_settings

CLAIMED = "Test claimed value"
OWN = "Test column value"


class LiteralRetractionTest(TestCase):
    def setUp(self):
        override = override_settings(
            RDF_SYNC_ENABLED=True,
            OXIGRAPH_STORE_PATH=tempfile.mkdtemp(prefix="hg_literal_"),
            RDF_ENDPOINT_URL="",
            RDF_QUERY_URL="",
            GRAPH_SNAPSHOT_DIR=tempfile.mkdtemp(),
            MEDIA_ROOT=tempfile.mkdtemp(),
        )
        override.enable()
        self.addCleanup(override.disable)
        self.source = DataSource.objects.create(name="Test source", source_type="web")
        with self.captureOnCommitCallbacks(execute=True):
            self.deity = Deity.objects.create(name="Test Deity", status="accepted")

    def claim(self, value=CLAIMED, prop="iconography_note", **extra):
        with self.captureOnCommitCallbacks(execute=True):
            return HeritageAssertion.objects.create(
                content_type=ContentType.objects.get_for_model(Deity),
                object_id=self.deity.pk,
                asserted_property=prop,
                asserted_value=value,
                source=self.source,
                confidence="likely",
                reconciliation_status="accepted",
                **extra,
            )

    def decide(self, row, status):
        with self.captureOnCommitCallbacks(execute=True):
            row.reconciliation_status = status
            row.save()

    def values(self, prop="iconography_note"):
        rows = KnowledgeGraphStore().select(
            f"SELECT ?o WHERE {{ GRAPH <{GraphPartition.PUBLIC.uri()}> {{ "
            f"<{resource_uri_for_instance(self.deity)}> "
            f"<{relationship_predicate_uri(prop)}> ?o }} }}"
        )
        return {r["o"] for r in rows}

    def test_a_claim_that_stops_standing_takes_its_value_with_it(self):
        for status in ("disputed", "superseded", "rejected", "pending"):
            with self.subTest(status=status):
                row = self.claim()
                self.assertEqual(self.values(), {CLAIMED})
                self.decide(row, status)
                self.assertEqual(self.values(), set())

    def test_a_deleted_claim_takes_its_value_with_it(self):
        row = self.claim()
        with self.captureOnCommitCallbacks(execute=True):
            row.delete()
        self.assertEqual(self.values(), set())

    def test_an_accepted_replacement_takes_the_old_value_out(self):
        old = self.claim()
        self.claim("Test newer value", supersedes=old)
        self.assertEqual(self.values(), {"Test newer value"})

    def test_a_value_another_accepted_claim_states_stays(self):
        first, _second = self.claim(), self.claim()
        self.decide(first, "disputed")
        self.assertEqual(self.values(), {CLAIMED})

    def test_another_accepted_value_comes_back(self):
        self.claim("Test older value")
        newer = self.claim()
        self.decide(newer, "rejected")
        self.assertEqual(self.values(), {"Test older value"})

    def test_the_records_own_value_stays(self):
        self.assertEqual(self.values("name"), {"Test Deity"})
        same = self.claim("Test Deity", prop="name")
        self.decide(same, "disputed")
        self.assertEqual(self.values("name"), {"Test Deity"})
        other = self.claim(OWN, prop="name")
        self.decide(other, "disputed")
        self.assertEqual(self.values("name"), {"Test Deity"})

    def test_a_rebuild_removes_a_value_left_behind(self):
        row = self.claim()
        # Changed without signals, as earlier releases left the store.
        HeritageAssertion.objects.filter(pk=row.pk).update(
            reconciliation_status="disputed"
        )
        self.assertEqual(self.values(), {CLAIMED})
        call_command("rdf_rebuild", stdout=StringIO())
        self.assertEqual(self.values(), set())

    def test_a_pending_proposal_touches_nothing_on_rebuild(self):
        self.claim()
        with self.captureOnCommitCallbacks(execute=True):
            HeritageAssertion.objects.create(
                content_type=ContentType.objects.get_for_model(Deity),
                object_id=self.deity.pk,
                asserted_property="iconography_note",
                asserted_value=CLAIMED,
                reconciliation_status="pending",
            )
        call_command("rdf_rebuild", stdout=StringIO())
        self.assertEqual(self.values(), {CLAIMED})
