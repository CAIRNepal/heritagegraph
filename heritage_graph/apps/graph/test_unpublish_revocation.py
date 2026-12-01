"""Unpublishing a record removes it from the public graph completely (#95).

``delete_subject`` used to delete only the withdrawn record's outgoing triples, so
every other record's edge pointing at it stayed in the public graph and remained
anonymously readable. The generated SPARQL is run here against a real in-memory
pyoxigraph store, so the test checks the data, not the query text.

Run:
    cd heritage_graph
    DJANGO_ENV=development python manage.py test apps.graph.test_unpublish_revocation
"""

from __future__ import annotations

from apps.graph.kg_engine.partitions import GraphPartition
from apps.graph.kg_engine.store import KnowledgeGraphStore
from django.test import SimpleTestCase
from pyoxigraph import Literal, NamedNode, Quad, Store

PUBLIC = GraphPartition.PUBLIC.uri()
ASSERTION = "https://cair-nepal.org/heritagegraph/graph/assertion/1"
EX = "http://ex.org/"
WITHDRAWN = NamedNode(EX + "withdrawn")
STAYS = NamedNode(EX + "stays")
OTHER = NamedNode(EX + "other")
LABEL = NamedNode(EX + "label")
KNOWS = NamedNode(EX + "knows")


class DeleteSubjectTests(SimpleTestCase):
    def setUp(self):
        self.mem = Store()
        graph = NamedNode(PUBLIC)
        for s, p, o in (
            (WITHDRAWN, LABEL, Literal("Withdrawn record")),
            (WITHDRAWN, KNOWS, STAYS),  # outgoing
            (STAYS, KNOWS, WITHDRAWN),  # inbound edge from a record that stays
            (OTHER, KNOWS, WITHDRAWN),  # another inbound edge
            (STAYS, LABEL, Literal("Stays")),
            (OTHER, KNOWS, STAYS),  # unrelated edge
        ):
            self.mem.add(Quad(s, p, o, graph))
        # a different graph: untouched by a public-graph revocation
        self.mem.add(Quad(STAYS, KNOWS, WITHDRAWN, NamedNode(ASSERTION)))

        self.kg = KnowledgeGraphStore.__new__(KnowledgeGraphStore)
        self.kg.update = lambda sparql, **_: (self.mem.update(sparql), True)[1]

    def public_triples(self):
        return {
            (q.subject.value, q.predicate.value, getattr(q.object, "value", ""))
            for q in self.mem.quads_for_pattern(None, None, None, NamedNode(PUBLIC))
        }

    def test_outgoing_and_inbound_triples_are_both_removed_from_the_public_graph(self):
        self.assertTrue(
            self.kg.delete_subject(subject_uri=WITHDRAWN.value, graph_uri=PUBLIC)
        )
        remaining = self.public_triples()
        for s, _p, o in remaining:
            self.assertNotEqual(s, WITHDRAWN.value)
            self.assertNotEqual(o, WITHDRAWN.value, "an edge into it survived")

    def test_unrelated_public_triples_are_kept(self):
        self.kg.delete_subject(subject_uri=WITHDRAWN.value, graph_uri=PUBLIC)
        self.assertEqual(
            self.public_triples(),
            {
                (STAYS.value, LABEL.value, "Stays"),
                (OTHER.value, KNOWS.value, STAYS.value),
            },
        )

    def test_other_graphs_are_not_touched(self):
        self.kg.delete_subject(subject_uri=WITHDRAWN.value, graph_uri=PUBLIC)
        remaining = list(
            self.mem.quads_for_pattern(None, None, None, NamedNode(ASSERTION))
        )
        self.assertEqual(len(remaining), 1)

    def test_deleting_a_resource_with_no_triples_is_a_no_op(self):
        before = self.public_triples()
        self.assertTrue(
            self.kg.delete_subject(subject_uri=EX + "never-there", graph_uri=PUBLIC)
        )
        self.assertEqual(self.public_triples(), before)
