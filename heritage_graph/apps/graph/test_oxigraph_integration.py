"""Integration tests against a REAL Oxigraph HTTP server (#95: #113, #112, #115).

Opt-in. Skipped unless ``OXIGRAPH_TEST_URL`` points at a throwaway server, e.g.::

    oxigraph serve --location <empty temp dir> --bind 127.0.0.1:7899
    OXIGRAPH_TEST_URL=http://127.0.0.1:7899 DJANGO_ENV=development \\
        python manage.py test apps.graph.test_oxigraph_integration

WARNING: every test **wipes all graphs** of that server. Never point it at a real
store. The server is only ever driven over HTTP here (no mocks, no in-memory
store): SPARQL protocol queries and updates, the Graph Store endpoint used by
dumps and deposits, and the real Django projection signals.

What is real here: the Oxigraph server (queries, updates, graph store, dataset
restriction by ``default-graph-uri`` / ``named-graph-uri``), the Django views,
the projection and withdrawal code, the export functions and management
commands. What is not: Postgres (the Django test database is SQLite) and the
Celery/outbox retry path.
"""

from __future__ import annotations

import io
import os
import tempfile
from pathlib import Path

import requests
from apps.cidoc_data.identity_constants import IDENTITY_SAME_REFERENT_PROPERTY
from apps.cidoc_data.models import EntityCluster, HeritageAssertion, Person
from apps.graph.kg_engine.engine import get_kg_engine
from apps.graph.kg_engine.linkset_export import build_linkset_ttl
from apps.graph.kg_engine.nanopub_export import export_nanopubs
from apps.graph.kg_engine.partitions import GraphPartition
from apps.graph.kg_engine.rdfstar_export import export_rdfstar_trig
from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from django.core.management import call_command
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

BASE_URL = os.environ.get("OXIGRAPH_TEST_URL", "").rstrip("/")
PUBLIC = GraphPartition.PUBLIC.uri()
ASSERTION_G = "https://cair-nepal.org/heritagegraph/graph/assertion/it-1"
PROJECT_G = "https://cair-nepal.org/heritagegraph/graph/project/it-1"
RES = "http://example.org/resource"
User = get_user_model()


def _server_settings():
    return override_settings(
        RDF_SYNC_ENABLED=True,
        RDF_QUERY_URL=f"{BASE_URL}/query",
        RDF_ENDPOINT_URL=f"{BASE_URL}/update",
        RDF_RESOURCE_BASE_URI=RES,
        SPARQL_THROTTLE_RATE="10000/min",
        OXIGRAPH_STORE_PATH=os.path.join(
            tempfile.gettempdir(), "hg-unused-local-store"
        ),
    )


def _update(sparql: str) -> None:
    r = requests.post(
        f"{BASE_URL}/update",
        data=sparql.encode(),
        headers={"Content-Type": "application/sparql-update"},
        timeout=30,
    )
    r.raise_for_status()


def _select(sparql: str, **params) -> list[dict]:
    r = requests.get(
        f"{BASE_URL}/query",
        params={"query": sparql, **params},
        headers={"Accept": "application/sparql-results+json"},
        timeout=30,
    )
    r.raise_for_status()
    return r.json()["results"]["bindings"]


def _wipe() -> None:
    _update("DROP ALL")


def _graph_text(graph: str) -> str:
    r = requests.get(
        f"{BASE_URL}/store",
        params={"graph": graph},
        headers={"Accept": "application/n-triples"},
        timeout=30,
    )
    return r.text if r.status_code == 200 else ""


def _all_quads_text() -> str:
    rows = _select("SELECT ?g ?s ?p ?o WHERE { GRAPH ?g { ?s ?p ?o } }")
    return "\n".join(
        " ".join(b[k]["value"] for k in ("g", "s", "p", "o")) for b in rows
    )


class _RealServerCase(TestCase):
    @classmethod
    def setUpClass(cls):
        from unittest import SkipTest

        if not BASE_URL:
            raise SkipTest("set OXIGRAPH_TEST_URL to a THROWAWAY Oxigraph server")
        super().setUpClass()
        try:
            requests.get(f"{BASE_URL}/query", params={"query": "ASK {}"}, timeout=5)
        except Exception as exc:  # pragma: no cover
            super().tearDownClass()
            raise SkipTest(f"Oxigraph not reachable at {BASE_URL}: {exc}")

    def setUp(self):
        _wipe()
        self._cm = _server_settings()
        self._cm.enable()
        self.addCleanup(self._cm.disable)


# --------------------------------------------------------------------------- #
# #113: anonymous SPARQL against the real server
# --------------------------------------------------------------------------- #
class RealServerSparqlPolicyTests(_RealServerCase):
    def setUp(self):
        super().setUp()
        _update(
            f"""INSERT DATA {{
              GRAPH <{PUBLIC}> {{ <http://ex/s> <http://ex/p> "PUB-VALUE" }}
              GRAPH <{ASSERTION_G}> {{ <http://ex/s> <http://ex/p> "ASSERTION-SECRET" }}
              GRAPH <{PROJECT_G}> {{ <http://ex/s> <http://ex/p> "PROJECT-SECRET" }}
            }}"""
        )
        self.anon = APIClient()
        self.staff = APIClient()
        user = User.objects.create_user(
            username="staffer", email="s@example.com", password="x", is_staff=True
        )
        self.staff.force_authenticate(user)
        self.staff.force_login(user)

    ENDPOINTS = ("/graph/sparql/", "/cidoc/sparql/", "/cidoc/kg/query/")

    def run_query(self, client, path, query):
        if path == "/cidoc/kg/query/":
            return client.post(path, {"query": query}, format="json")
        return client.get(path, {"query": query})

    def test_the_server_honours_dataset_parameters(self):
        """Direct protocol check: this is the assumption the policy rests on."""
        q = "SELECT ?o WHERE { GRAPH ?g { ?s ?p ?o } }"
        everything = {b["o"]["value"] for b in _select(q)}
        self.assertEqual(
            everything, {"PUB-VALUE", "ASSERTION-SECRET", "PROJECT-SECRET"}
        )
        pinned = {
            b["o"]["value"]
            for b in _select(
                q, **{"default-graph-uri": PUBLIC, "named-graph-uri": PUBLIC}
            )
        }
        self.assertEqual(pinned, {"PUB-VALUE"})

    def test_anonymous_sees_only_the_public_graph_on_every_endpoint(self):
        queries = {
            "graph-variable": "SELECT ?o WHERE { GRAPH ?g { ?s ?p ?o } }",
            "default-pattern": "SELECT ?o WHERE { ?s ?p ?o }",
            "naming-private": f"SELECT ?o WHERE {{ GRAPH <{ASSERTION_G}> {{ ?s ?p ?o }} }}",
            "naming-project": f"SELECT ?o WHERE {{ GRAPH <{PROJECT_G}> {{ ?s ?p ?o }} }}",
        }
        for path in self.ENDPOINTS:
            for name, q in queries.items():
                with self.subTest(path=path, query=name):
                    resp = self.run_query(self.anon, path, q)
                    self.assertEqual(resp.status_code, 200, resp.content[:300])
                    body = resp.content.decode()
                    self.assertNotIn("ASSERTION-SECRET", body)
                    self.assertNotIn("PROJECT-SECRET", body)
        # and the public data is really returned (the pin is not just returning nothing)
        for path in self.ENDPOINTS:
            with self.subTest(path=path, check="public-visible"):
                resp = self.run_query(
                    self.anon, path, "SELECT ?o WHERE { GRAPH ?g { ?s ?p ?o } }"
                )
                self.assertIn("PUB-VALUE", resp.content.decode())

    def test_from_from_named_and_service_are_rejected_with_400(self):
        bad = {
            "FROM": f"SELECT ?o FROM <{ASSERTION_G}> WHERE {{ ?s ?p ?o }}",
            "FROM NAMED": f"SELECT ?o FROM NAMED <{ASSERTION_G}> WHERE {{ GRAPH ?g {{ ?s ?p ?o }} }}",
            "SERVICE": "SELECT ?o WHERE { SERVICE <http://127.0.0.1:9/sparql> { ?s ?p ?o } }",
        }
        for path in self.ENDPOINTS:
            for name, q in bad.items():
                with self.subTest(path=path, construct=name):
                    resp = self.run_query(self.anon, path, q)
                    self.assertEqual(resp.status_code, 400, resp.content[:300])

    def test_staff_is_unrestricted(self):
        for path in self.ENDPOINTS:
            with self.subTest(path=path):
                resp = self.run_query(
                    self.staff, path, "SELECT ?o WHERE { GRAPH ?g { ?s ?p ?o } }"
                )
                self.assertEqual(resp.status_code, 200, resp.content[:300])
                body = resp.content.decode()
                for secret in ("PUB-VALUE", "ASSERTION-SECRET", "PROJECT-SECRET"):
                    self.assertIn(secret, body)


# --------------------------------------------------------------------------- #
# #112 / #115: real projection, withdrawal, exports and deposit
# --------------------------------------------------------------------------- #
class RealServerWithdrawalAndExportTests(_RealServerCase):
    def setUp(self):
        super().setUp()
        # rdf_export_dump also dumps the schema graph, which 404s when empty.
        _update(
            f"INSERT DATA {{ GRAPH <{GraphPartition.SCHEMA.uri()}> "
            '{ <http://ex/schema> <http://ex/p> "schema" } }'
        )
        self.ct = ContentType.objects.get_for_model(Person)
        with self.captureOnCommitCallbacks(execute=True):
            self.a = self._person("Alpha Kept")
            self.b = self._person("Beta Kept")
            self.w = self._person("Withdrawn Gamma")
            self.edge_a_w = self._edge(self.a, self.w)
            self.edge_w_b = self._edge(self.w, self.b)
            self.edge_a_b = self._edge(self.a, self.b)
            self._slot(self.w, "GAMMA-SLOT-VALUE")
            self._slot(self.a, "ALPHA-SLOT-VALUE")
        self.cluster_w = self._cluster(self.w)
        self.cluster_a = self._cluster(self.a)

    def _person(self, name):
        return Person.objects.create(name=name, status="accepted", visibility="public")

    def _uri(self, p):
        return f"{RES}/person/{p.pk}"

    def _edge(self, s, o):
        return HeritageAssertion.objects.create(
            content_type=self.ct,
            object_id=s.pk,
            object_content_type=self.ct,
            object_object_id=o.pk,
            asserted_property="relationship.related_to",
            asserted_value="",
            reconciliation_status="accepted",
            confidence="certain",
        )

    def _slot(self, p, value):
        return HeritageAssertion.objects.create(
            content_type=self.ct,
            object_id=p.pk,
            asserted_property="description",
            asserted_value=value,
            reconciliation_status="accepted",
            confidence="certain",
        )

    def _cluster(self, p):
        cluster = EntityCluster.objects.create(
            canonical_label=p.name,
            type_scope="person",
            external_identifiers={
                "wikidata": f"https://www.wikidata.org/entity/Q{p.pk}"
            },
        )
        HeritageAssertion.objects.create(
            content_type=self.ct,
            object_id=p.pk,
            entity_cluster=cluster,
            asserted_property=IDENTITY_SAME_REFERENT_PROPERTY,
            asserted_value="",
            reconciliation_status="accepted",
            confidence="certain",
        )
        return cluster

    def withdraw(self):
        self.w.visibility = "private"
        with self.captureOnCommitCallbacks(execute=True):
            self.w.save()

    def mentions(self, text, person):
        return self._uri(person) in text or f"Q{person.pk}" in text

    def test_precondition_the_real_projection_populated_the_server(self):
        public = _graph_text(PUBLIC)
        for p in (self.a, self.b, self.w):
            self.assertIn(self._uri(p), public, f"{p.name} should be projected")
        # edges and belief graphs exist before withdrawal
        self.assertIn(self._uri(self.w), public)
        beliefs = [
            b["g"]["value"]
            for b in _select("SELECT DISTINCT ?g WHERE { GRAPH ?g { ?s ?p ?o } }")
        ]
        self.assertTrue(any("/graph/assertion/" in g for g in beliefs), beliefs)
        rows = _select(
            f"SELECT ?s ?o WHERE {{ GRAPH <{PUBLIC}> {{ ?s ?p ?o . "
            f"FILTER(?o = <{self._uri(self.w)}>) }} }}"
        )
        self.assertTrue(rows, "an inbound edge to the record exists before withdrawal")

    def test_withdrawal_removes_the_record_and_inbound_edges_from_every_graph(self):
        self.withdraw()
        public = _graph_text(PUBLIC)
        self.assertNotIn(self._uri(self.w), public)
        self.assertIn(self._uri(self.a), public)
        self.assertIn(self._uri(self.b), public)
        everything = _all_quads_text()
        self.assertNotIn(self._uri(self.w), everything, "no graph may still name it")
        self.assertNotIn("GAMMA-SLOT-VALUE", everything)
        self.assertIn("ALPHA-SLOT-VALUE", everything.replace("\n", " "))
        # the unrelated A->B edge survived in the public graph
        rows = _select(
            f"SELECT ?s WHERE {{ GRAPH <{PUBLIC}> {{ <{self._uri(self.a)}> ?p "
            f"<{self._uri(self.b)}> }} }}"
        )
        self.assertTrue(rows, "edges between records that stay must be kept")

    def test_an_inbound_edge_with_no_assertion_behind_it_is_removed_too(self):
        """``delete_subject`` itself (#112), independent of assertion withdrawal.

        Edges projected from assertions are also removed by the assertion
        withdrawal (#115), so the stray edge below, which no assertion backs
        (e.g. one written by an import), is what isolates the inbound delete.
        """
        stray = "http://example.org/resource/stray-source"
        _update(
            f"INSERT DATA {{ GRAPH <{PUBLIC}> {{ <{stray}> "
            f"<http://example.org/p/mentions> <{self._uri(self.w)}> }} }}"
        )
        self.withdraw()
        rows = _select(
            f"SELECT ?s WHERE {{ GRAPH <{PUBLIC}> {{ ?s ?p <{self._uri(self.w)}> }} }}"
        )
        self.assertEqual(rows, [], "a stray inbound edge survived the withdrawal")

    def test_republishing_restores_the_record_and_its_edges(self):
        self.withdraw()
        self.w.visibility = "public"
        with self.captureOnCommitCallbacks(execute=True):
            self.w.save()
        public = _graph_text(PUBLIC)
        self.assertIn(self._uri(self.w), public)
        inbound = _select(
            f"SELECT ?s WHERE {{ GRAPH <{PUBLIC}> {{ ?s ?p <{self._uri(self.w)}> }} }}"
        )
        self.assertTrue(inbound, "inbound edge is projected again on republish")

    def test_exports_contain_no_withdrawn_record(self):
        self.withdraw()
        with tempfile.TemporaryDirectory() as tmp:
            nano_dir = Path(tmp) / "nano"
            n_nano = export_nanopubs(nano_dir)
            nano = "".join(p.read_text(encoding="utf-8") for p in nano_dir.iterdir())
            star_path = Path(tmp) / "star.trig"
            export_rdfstar_trig(star_path)
            star = star_path.read_text(encoding="utf-8")
        linkset = build_linkset_ttl()
        for label, text in (("nanopub", nano), ("rdfstar", star), ("linkset", linkset)):
            with self.subTest(export=label):
                self.assertFalse(
                    self.mentions(text, self.w), f"{label} names withdrawn"
                )
                self.assertNotIn("GAMMA-SLOT-VALUE", text)
        self.assertGreater(n_nano, 0)
        self.assertTrue(self.mentions(nano + star, self.a), "kept records still export")
        self.assertIn(self._uri(self.a), linkset)

    def test_rdf_export_dump_contains_no_withdrawn_record(self):
        self.withdraw()
        with tempfile.TemporaryDirectory() as tmp:
            call_command("rdf_export_dump", output_dir=tmp, stdout=io.StringIO())
            dump = (Path(tmp) / "heritagegraph-public.nt").read_text(encoding="utf-8")
        self.assertNotIn(self._uri(self.w), dump)
        self.assertNotIn("Withdrawn Gamma", dump)
        self.assertIn(self._uri(self.a), dump)
        self.assertIn(self._uri(self.b), dump)

    def test_deposit_public_and_belief_files_contain_no_withdrawn_record(self):
        """Runs the deposit's own dump helpers (public graph + belief graphs).

        The full ``build_deposit`` command also runs the SHACL, audit and
        competency-query reports, which fail on Windows for unrelated, known
        reasons (cp1252); those reports are out of scope here.
        """
        from apps.graph.management.commands import build_deposit as dep

        self.withdraw()
        public = dep._dump_nquads([PUBLIC]).decode("utf-8")
        beliefs_graphs = dep._graphs_under(
            GraphPartition.ASSERTION.uri()
        ) + dep._graphs_under(GraphPartition.PROVENANCE.uri())
        beliefs = dep._dump_nquads(beliefs_graphs).decode("utf-8")
        for label, text in (("public", public), ("beliefs", beliefs)):
            with self.subTest(file=label):
                self.assertNotIn(self._uri(self.w), text)
                self.assertNotIn("GAMMA-SLOT-VALUE", text)
        self.assertIn(self._uri(self.a), public)
        self.assertTrue(beliefs_graphs, "kept records still have belief graphs")
        self.assertIn(self._uri(self.a), beliefs)

    def test_engine_store_is_the_real_server(self):
        """Guard: these tests must be talking to the HTTP server, not a local store."""
        store = get_kg_engine().store
        self.assertTrue(store._query_endpoint().startswith(BASE_URL))
        self.assertTrue(store._update_endpoint().startswith(BASE_URL))


class ProxyEndpointNormalisationTests(TestCase):
    """Not a server test: the documented RDF_QUERY_URL must not become /query/query."""

    def test_documented_query_url_is_not_doubled(self):
        from apps.graph.sparql_proxy import _oxigraph_query_endpoint

        for raw in (
            "http://oxigraph:7878/query",
            "http://oxigraph:7878",
            "http://oxigraph:7878/sparql",
        ):
            with (
                self.subTest(raw=raw),
                override_settings(RDF_QUERY_URL=raw, RDF_ENDPOINT_URL=""),
            ):
                self.assertEqual(
                    _oxigraph_query_endpoint(), "http://oxigraph:7878/query"
                )
