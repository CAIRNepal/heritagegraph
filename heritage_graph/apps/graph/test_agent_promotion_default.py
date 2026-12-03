"""Agent output must not reach the public graph unless promotion is enabled.

Seam: ``promote_ntriples_to_public`` (what the epistemic router calls for an
accepted agent triple) and the pipeline config the router consults.
"""

import os
from unittest import mock

from apps.document_processing.services.agents.config import PipelineConfig
from apps.graph.kg_engine.partitions import GraphPartition
from apps.graph.kg_engine.promotion import promote_ntriples_to_public
from django.test import SimpleTestCase, override_settings

NT = "<https://cair-nepal.org/heritagegraph/resource/x> <http://www.w3.org/2000/01/rdf-schema#label> \"x\" .\n"


class FakeStore:
    def __init__(self):
        self.writes = []

    def insert_ntriples(self, ntriples, *, graph_uri):
        self.writes.append((ntriples, graph_uri))
        return True


class AgentPromotionDefaultTest(SimpleTestCase):
    def test_accepted_agent_output_stays_out_of_public_graph_by_default(self):
        store = FakeStore()
        promote_ntriples_to_public(NT, store=store)
        self.assertEqual(store.writes, [])

    @override_settings(RDF_KG_PROMOTE_ON_AUTO_ACCEPT=True)
    def test_explicit_opt_in_publishes_to_public_graph(self):
        store = FakeStore()
        promote_ntriples_to_public(NT, store=store)
        self.assertEqual(store.writes, [(NT, GraphPartition.PUBLIC.uri())])

    def test_pipeline_config_default_is_off_and_env_can_enable(self):
        env = {k: v for k, v in os.environ.items() if k != "RDF_KG_PROMOTE_ON_AUTO_ACCEPT"}
        with mock.patch.dict(os.environ, env, clear=True):
            self.assertFalse(PipelineConfig.from_env().promote_to_public_graph)
        with mock.patch.dict(os.environ, {"RDF_KG_PROMOTE_ON_AUTO_ACCEPT": "true"}):
            self.assertTrue(PipelineConfig.from_env().promote_to_public_graph)
