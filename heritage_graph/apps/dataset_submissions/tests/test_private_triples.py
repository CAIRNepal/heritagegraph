"""What ``without_private_triples`` leaves out of a dataset's graph.
Every record here is invented test data.
"""

from apps.cidoc_data.models import KumariTenure
from apps.graph.kg_engine.engine import without_private_triples
from apps.graph.kg_engine.uris import resource_uri_for_instance
from django.test import TestCase
from rdflib import Graph

PREFIXES = """
@prefix hg: <https://cair-nepal.org/heritagegraph/> .
@prefix ex: <http://example.org/vocab/> .
@prefix crm: <http://www.cidoc-crm.org/cidoc-crm/> .
@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
"""


class WithoutPrivateTriplesTest(TestCase):
    def kept(self, body):
        graph = Graph().parse(data=PREFIXES + body, format="turtle")
        return graph, without_private_triples(graph)

    def names(self, graph):
        return sorted(str(p).rsplit("/", 1)[-1].rsplit("#", 1)[-1] for _, p, _ in graph)

    def test_another_vocabulary_keeps_its_own_terms(self):
        graph, kept = self.kept(
            "ex:a ex:residence_structure ex:b ; ex:role_deity ex:c .\n"
            "ex:s rdf:predicate ex:role_deity ; rdfs:label \"Test\" .\n"
        )
        self.assertEqual(len(kept), len(graph))

    def test_a_type_named_like_a_slot_does_not_take_the_record_with_it(self):
        _, kept = self.kept(
            "ex:a crm:P2_has_type ex:role_deity ; rdfs:label \"Test A\" .\n"
            "ex:b crm:P2_has_type hg:role_deity ; rdfs:label \"Test B\" .\n"
        )
        self.assertEqual(self.names(kept), ["P2_has_type", "label", "label"])

    def test_a_reified_withheld_claim_is_left_out_whole(self):
        _, kept = self.kept(
            "ex:s a rdf:Statement ; rdf:subject ex:a ;\n"
            "    rdf:predicate hg:role_deity ; rdf:object ex:b .\n"
            "ex:a rdfs:label \"Test A\" .\n"
        )
        self.assertEqual(self.names(kept), ["label"])

    def test_a_blank_node_left_unreachable_goes_with_what_held_it(self):
        _, kept = self.kept(
            "ex:a hg:residence_structure [ rdfs:label \"Test Held\" ;\n"
            "        ex:when [ rdfs:label \"Test Date\" ] ] ;\n"
            "    rdfs:label \"Test A\" ; ex:note [ rdfs:label \"Test Kept\" ] .\n"
        )
        self.assertEqual(
            sorted(str(o) for _, p, o in kept if str(p).endswith("label")),
            ["Test A", "Test Kept"],
        )

    def test_a_private_record_id_is_left_out_whether_or_not_it_exists(self):
        tenure = KumariTenure.objects.create(name="Test Tenure", status="accepted")
        real = resource_uri_for_instance(tenure)
        missing = f"{real.rsplit('/', 1)[0]}/987654"
        counts = []
        for iri in (real, missing):
            _, kept = self.kept(
                f"<{iri}> rdfs:label \"Test\" .\n"
                f"ex:a ex:about <{iri}> ; rdfs:label \"Test A\" .\n"
            )
            counts.append(len(kept))
        self.assertEqual(counts, [1, 1])
