"""Machine-generated claims stay candidates: AI never accepts or publishes.

Drives the real epistemic routing pathway (``run_epistemic_routing``), not just a
configuration value, with the graph clients faked so any attempted graph write is
recorded. A claim may only be accepted by a human reviewer, so whatever the
confidence score and however the pipeline is configured, routing must leave every
claim ``pending`` (or ``disputed`` on conflict) with its machine origin recorded,
and must write nothing to any graph.

Run:
    cd heritage_graph
    DJANGO_ENV=development python manage.py test apps.document_processing.test_ai_claims_stay_candidates
"""

from __future__ import annotations

import os
from unittest import mock

from apps.cidoc_data.models import HeritageAssertion
from apps.document_processing.services.agents import epistemic_router_agent as router
from apps.document_processing.services.agents.config import PipelineConfig
from apps.document_processing.services.agents.types import (
    CandidateAssertion,
    EntityResolutionResult,
    ResolvedAssertion,
    RouteDecision,
    Triple,
    ValidatedAssertion,
)
from apps.graph.kg_engine.store import KnowledgeGraphStore
from django.test import TestCase


class _RecordingSparql:
    """Stands in for the Oxigraph client; records every attempted write."""

    writes: list[tuple[str, str | None]] = []
    existing: set[str] = set()

    def __init__(self, *_args, **_kwargs) -> None:
        pass

    def existing_objects(self, *_args, **_kwargs) -> set[str]:
        return set(type(self).existing)

    def insert_data(self, ntriples: str, *, graph_uri: str | None = None) -> bool:
        type(self).writes.append((ntriples, graph_uri))
        return True


def _resolved(score: float) -> EntityResolutionResult:
    candidate = CandidateAssertion(
        triple=Triple(
            subject="Changu Narayan Temple",
            subject_type="E22_Human-Made_Object",
            predicate="P1_is_identified_by",
            object="Changu Narayan",
            object_type="literal",
        ),
        confidence_score=score,
        source_chunk_id="chunk-1",
        char_start=0,
        char_end=10,
        extraction_model="test-model",
        page_number=3,
    )
    return EntityResolutionResult(
        resolved=[
            ResolvedAssertion(
                validated=ValidatedAssertion(candidate=candidate, checks_passed=[]),
                subject_uri="https://example.org/resource/temple-1",
                object_uri=None,
                subject_is_new=True,
                object_is_new=False,
            )
        ]
    )


class AIClaimsStayCandidatesTests(TestCase):
    def setUp(self):
        _RecordingSparql.writes = []
        _RecordingSparql.existing = set()
        patches = [
            mock.patch.object(router, "SparqlClient", _RecordingSparql),
            mock.patch.object(
                KnowledgeGraphStore, "insert_ntriples", return_value=True
            ),
            mock.patch.object(KnowledgeGraphStore, "copy_graph", return_value=True),
        ]
        self.store_insert, self.store_copy = (
            patches[1].start(),
            patches[2].start(),
        )
        patches[0].start()
        for p in patches:
            self.addCleanup(p.stop)

    def _route(self, score: float, config: PipelineConfig | None = None):
        return router.run_epistemic_routing(
            _resolved(score), document_id="doc-1", config=config or PipelineConfig()
        )

    def assertNothingPublished(self):
        self.assertEqual(_RecordingSparql.writes, [], "graph insert attempted")
        self.store_insert.assert_not_called()
        self.store_copy.assert_not_called()

    def assertOnlyCandidates(self):
        statuses = set(
            HeritageAssertion.objects.values_list("reconciliation_status", flat=True)
        )
        self.assertFalse(statuses & {"accepted"}, f"AI claim accepted: {statuses}")

    def test_highest_confidence_is_queued_for_review_not_accepted(self):
        result = self._route(0.99)

        routed = result.routed[0]
        self.assertNotEqual(routed.route, RouteDecision.AUTO_ACCEPT)
        self.assertFalse(routed.oxigraph_written)
        claim = HeritageAssertion.objects.get(id=routed.db_assertion_id)
        self.assertEqual(claim.reconciliation_status, "pending")
        self.assertNothingPublished()

    def test_machine_origin_is_recorded_on_the_candidate(self):
        result = self._route(0.99)

        claim = HeritageAssertion.objects.get(id=result.routed[0].db_assertion_id)
        self.assertTrue(claim.attributed_to_agent.startswith("pipeline/"))
        self.assertIn("document_id: doc-1", claim.data_quality_note)

    def test_no_score_can_produce_an_accepted_claim(self):
        for score in (0.5, 0.7, 0.9, 0.99, 1.0):
            with self.subTest(score=score):
                self._route(score)
        self.assertOnlyCandidates()
        self.assertNothingPublished()

    def test_default_environment_config_cannot_publish(self):
        with mock.patch.dict(os.environ, clear=False) as env:
            for key in list(env):
                if key.startswith(("HERITAGEGRAPH_", "RDF_KG_PROMOTE")):
                    del env[key]
            config = PipelineConfig.from_env()

        self.assertFalse(config.promote_to_public_graph)
        self._route(0.99, config)
        self.assertOnlyCandidates()
        self.assertNothingPublished()

    def test_misconfiguration_cannot_re_enable_publishing(self):
        # Every knob an operator could turn toward "auto-publish" is turned.
        config = PipelineConfig(
            threshold_auto_accept=0.0,
            threshold_community_review=0.0,
            promote_to_public_graph=True,
            write_prov_triples=True,
        )

        result = self._route(0.99, config)

        self.assertNotEqual(result.routed[0].route, RouteDecision.AUTO_ACCEPT)
        self.assertOnlyCandidates()
        self.assertNothingPublished()

    def test_conflicting_claim_is_disputed_not_accepted(self):
        _RecordingSparql.existing = {"A different existing value"}

        result = self._route(0.99)

        claim = HeritageAssertion.objects.get(id=result.routed[0].db_assertion_id)
        self.assertEqual(claim.reconciliation_status, "disputed")
        self.assertNothingPublished()
