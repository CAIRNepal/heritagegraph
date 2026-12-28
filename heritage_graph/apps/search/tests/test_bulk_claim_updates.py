"""Bulk claim updates send no signal, so they move the search version themselves.
Every record here is invented test data.
"""

from unittest.mock import patch

from apps.cidoc_data.models import Deity, HeritageAssertion
from apps.cidoc_data.rdf_signals import _maybe_mark_superseded_assertion
from apps.graph.reconciliation import service
from apps.search import versioning
from django.contrib.contenttypes.models import ContentType
from django.test import TestCase, override_settings


@override_settings(RDF_SYNC_ENABLED=False)
class BulkClaimUpdateTest(TestCase):
    def setUp(self):
        deity = Deity.objects.create(name="Test Deity", status="accepted")
        self.old, self.new = (
            HeritageAssertion.objects.create(
                content_type=ContentType.objects.get_for_model(Deity),
                object_id=deity.pk,
                asserted_property="iconography_note",
                asserted_value="Test value",
                confidence="likely",
                reconciliation_status="accepted",
            )
            for _ in range(2)
        )

    def moved(self, run):
        with patch.object(versioning, "bump") as bump:
            run()
        return bump.called

    def test_superseding_a_claim(self):
        self.new.supersedes = self.old

        def run():
            with self.captureOnCommitCallbacks(execute=True):
                _maybe_mark_superseded_assertion(self.new)

        self.assertTrue(self.moved(run))

    def test_reconciliation_with_and_without_a_match(self):
        match = {"score": 1.0, "iri": "http://example.org/test", "authority": "test"}
        for found in ([], [match]):
            with (
                self.subTest(found=found),
                patch.object(service, "suggest_getty_aat", return_value=found),
                patch.object(service, "suggest_wikidata", return_value=[]),
                patch.object(service, "_write_exact_match_to_outbox"),
            ):
                self.assertTrue(
                    self.moved(lambda: service.reconcile_assertion(str(self.old.pk)))
                )
