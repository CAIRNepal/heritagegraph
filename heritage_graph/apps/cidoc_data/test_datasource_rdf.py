"""``emit_datasource_rdf`` must produce well-formed N-Triples whatever the source holds."""

from unittest import mock

from django.test import TestCase, override_settings
from rdflib import Graph, Literal, URIRef

from apps.cidoc_data.models import DataSource
from apps.cidoc_data.tasks import emit_datasource_rdf

DCT = "http://purl.org/dc/terms/"
INJECT = 'Evil" \ line\nbreak\r\ttab " . <http://x/x> <http://x/y> <http://x/z> .'


@override_settings(RDF_SYNC_ENABLED=True)
class EmitDatasourceRdfTests(TestCase):
    def emitted(self, **fields):
        source = DataSource.objects.create(source_type="field_survey", **fields)
        with mock.patch("apps.graph.kg_engine.outbox.enqueue_insert_nt") as enqueue:
            emit_datasource_rdf.run(str(source.pk))
        enqueue.assert_called_once()
        return source, enqueue.call_args.kwargs["ntriples"]

    def test_hostile_literals_are_escaped_and_add_no_triples(self):
        pid = "https://example.org/graph/submission/1"
        source, nt = self.emitted(
            name=INJECT, pid=pid, datacite_creator=INJECT, datacite_identifier=INJECT
        )
        graph = Graph()
        graph.parse(data=nt, format="nt")
        subject = URIRef(pid)
        self.assertEqual(len(graph), 5)
        self.assertFalse(list(graph.triples((URIRef("http://x/x"), None, None))))
        for predicate in ("title", "creator", "identifier"):
            self.assertEqual(
                list(graph.objects(subject, URIRef(DCT + predicate))), [Literal(INJECT)]
            )

    def test_pid_cannot_break_out_of_its_iri(self):
        pid = "https://example.org/a> <http://x/y> <http://x/z> . <https://example.org/b"
        source, nt = self.emitted(name="Plain", pid=pid)
        graph = Graph()
        graph.parse(data=nt, format="nt")
        self.assertEqual(len(graph), 3)
        self.assertFalse(list(graph.triples((None, URIRef("http://x/y"), None))))
