"""Anonymous SPARQL sees only the published graph (#95, slice: SPARQL).

Three anonymous endpoints run caller-supplied SPARQL. The store also holds
assertion, provenance, project-draft, document and imported graphs, so the
dataset is pinned to the public graph for everyone except reviewers and staff.

Run:
    cd heritage_graph
    DJANGO_ENV=development python manage.py test apps.graph.test_sparql_public_policy
"""

from __future__ import annotations

from unittest import mock

from apps.graph import sparql_policy
from apps.graph.kg_engine.partitions import GraphPartition
from django.contrib.auth import get_user_model
from django.test import SimpleTestCase, TestCase, override_settings
from rest_framework.test import APIClient

User = get_user_model()
PUBLIC = GraphPartition.PUBLIC.uri()
ENDPOINT = "http://oxigraph.test/query"


class QueryTextTests(SimpleTestCase):
    def test_clean_queries_pass(self):
        for q in (
            "SELECT ?s WHERE { ?s ?p ?o } LIMIT 5",
            f"SELECT ?s WHERE {{ GRAPH <{PUBLIC}> {{ ?s ?p ?o }} }}",
            'SELECT ?s WHERE { ?s <http://ex.org/from> "service" }',
            "SELECT ?from WHERE { ?from ?p ?o }",
            "SELECT * WHERE { ?s ex:service ?o } # SERVICE in a comment",
        ):
            with self.subTest(q=q):
                self.assertIsNone(sparql_policy.public_query_violation(q))

    def test_dataset_redeclaration_and_federation_are_rejected(self):
        for q in (
            "SELECT * FROM <http://x/graph/assertion/1> WHERE { ?s ?p ?o }",
            "SELECT * from named <http://x/g> WHERE { GRAPH ?g { ?s ?p ?o } }",
            "SELECT * WHERE { SERVICE <http://evil.test/sparql> { ?s ?p ?o } }",
            "SELECT * WHERE { service silent <http://evil.test/> { ?s ?p ?o } }",
            "SELECT *\nFROM\n<http://x/g>\nWHERE { ?s ?p ?o }",
        ):
            with self.subTest(q=q):
                self.assertIsNotNone(sparql_policy.public_query_violation(q))

    def test_an_oversized_query_is_rejected(self):
        q = "SELECT * WHERE { ?s ?p ?o } #" + "x" * 30_000 + "\n" + " " * 30_000
        self.assertIsNotNone(sparql_policy.public_query_violation(q))


class DatasetPinTests(SimpleTestCase):
    """The pinned dataset really hides other graphs (real pyoxigraph store)."""

    def setUp(self):
        from pyoxigraph import Literal, NamedNode, Quad, Store

        self.store = Store()
        p = NamedNode("http://ex.org/p")
        for graph, value in (
            (PUBLIC, "published"),
            ("https://cair-nepal.org/heritagegraph/graph/assertion/1", "assertion"),
            ("https://cair-nepal.org/heritagegraph/graph/project/9", "draft"),
        ):
            self.store.add(
                Quad(NamedNode("http://ex.org/s"), p, Literal(value), NamedNode(graph))
            )
        self.NamedNode = NamedNode

    def values(self, q, *, pinned):
        kwargs = {}
        if pinned:
            g = [self.NamedNode(PUBLIC)]
            kwargs = {"default_graph": g, "named_graphs": g}
        else:
            kwargs = {"use_default_graph_as_union": True}
        res = self.store.query(q, **kwargs)
        return {str(sol["o"].value) for sol in res}

    def test_unpinned_queries_can_read_every_graph(self):
        q = "SELECT ?o WHERE { GRAPH ?g { ?s ?p ?o } }"
        self.assertEqual(
            self.values(q, pinned=False), {"published", "assertion", "draft"}
        )

    def test_pinned_graph_variable_query_sees_only_the_public_graph(self):
        q = "SELECT ?o WHERE { GRAPH ?g { ?s ?p ?o } }"
        self.assertEqual(self.values(q, pinned=True), {"published"})

    def test_pinned_query_naming_a_private_graph_gets_nothing(self):
        q = (
            "SELECT ?o WHERE { GRAPH "
            "<https://cair-nepal.org/heritagegraph/graph/assertion/1> { ?s ?p ?o } }"
        )
        self.assertEqual(self.values(q, pinned=True), set())

    def test_pinned_default_pattern_reads_the_public_graph(self):
        self.assertEqual(
            self.values("SELECT ?o WHERE { ?s ?p ?o }", pinned=True), {"published"}
        )


class FakeResponse:
    status_code = 200
    headers = {"Content-Type": "application/sparql-results+json"}
    content = b'{"head":{"vars":[]},"results":{"bindings":[]}}'
    text = content.decode()

    def raise_for_status(self):
        pass

    def json(self):
        return {"head": {"vars": []}, "results": {"bindings": []}}


@override_settings(
    RDF_QUERY_URL=ENDPOINT, RDF_ENDPOINT_URL="", SPARQL_THROTTLE_RATE="1000/min"
)
class EndpointEnforcementTests(TestCase):
    """What each endpoint actually sends to the store."""

    QUERY = "SELECT ?s WHERE { GRAPH ?g { ?s ?p ?o } }"

    def setUp(self):
        self.anon = APIClient()
        self.member = User.objects.create_user(
            username="member", email="m@example.com", password="x"
        )
        self.staff = User.objects.create_user(
            username="staffer", email="s@example.com", password="x", is_staff=True
        )

    def client_for(self, user):
        client = APIClient()
        client.force_authenticate(user)
        # /graph/sparql/ is a plain Django view: it only sees session auth.
        client.force_login(user)
        return client

    def sent(self, call):
        with mock.patch("requests.get", return_value=FakeResponse()) as get:
            resp = call()
        return resp, get

    def get_endpoints(self):
        return (
            ("/graph/sparql/", "get"),
            ("/cidoc/sparql/", "get"),
        )

    def _call(self, client, path, query):
        if path == "/cidoc/kg/query/":
            return client.post(path, {"query": query}, format="json")
        return client.get(path, {"query": query})

    ALL = ("/graph/sparql/", "/cidoc/sparql/", "/cidoc/kg/query/")

    def test_anonymous_requests_are_pinned_to_the_public_graph(self):
        for path in self.ALL:
            with self.subTest(path=path):
                resp, get = self.sent(lambda: self._call(self.anon, path, self.QUERY))
                self.assertEqual(resp.status_code, 200, resp.content[:300])
                params = get.call_args.kwargs["params"]
                self.assertEqual(params["default-graph-uri"], PUBLIC)
                self.assertEqual(params["named-graph-uri"], PUBLIC)

    def test_a_member_is_pinned_too(self):
        for path in self.ALL:
            with self.subTest(path=path):
                resp, get = self.sent(
                    lambda: self._call(self.client_for(self.member), path, self.QUERY)
                )
                self.assertEqual(resp.status_code, 200, resp.content[:300])
                self.assertEqual(
                    get.call_args.kwargs["params"]["named-graph-uri"], PUBLIC
                )

    def test_staff_queries_are_not_pinned(self):
        for path in self.ALL:
            with self.subTest(path=path):
                resp, get = self.sent(
                    lambda: self._call(self.client_for(self.staff), path, self.QUERY)
                )
                self.assertEqual(resp.status_code, 200, resp.content[:300])
                params = get.call_args.kwargs["params"]
                self.assertNotIn("named-graph-uri", params)
                self.assertNotIn("default-graph-uri", params)

    def test_anonymous_from_and_service_are_refused_before_reaching_the_store(self):
        bad = (
            "SELECT * FROM NAMED <https://cair-nepal.org/heritagegraph/graph/assertion/1>"
            " WHERE { GRAPH ?g { ?s ?p ?o } }",
            "SELECT * WHERE { SERVICE <http://evil.test/> { ?s ?p ?o } }",
        )
        for path in self.ALL:
            for query in bad:
                with self.subTest(path=path, query=query[:30]):
                    resp, get = self.sent(lambda: self._call(self.anon, path, query))
                    self.assertEqual(resp.status_code, 400, resp.content[:300])
                    get.assert_not_called()

    def test_staff_may_still_use_from_named(self):
        query = "SELECT * FROM NAMED <http://x/g> WHERE { GRAPH ?g { ?s ?p ?o } }"
        resp, get = self.sent(
            lambda: self._call(self.client_for(self.staff), "/cidoc/sparql/", query)
        )
        self.assertEqual(resp.status_code, 200, resp.content[:300])
        get.assert_called()

    def test_writes_are_still_refused(self):
        for path in ("/cidoc/sparql/", "/cidoc/kg/query/"):
            with self.subTest(path=path):
                resp, get = self.sent(
                    lambda: self._call(
                        self.anon, path, "DROP GRAPH <http://x/g> ; SELECT * {?s ?p ?o}"
                    )
                )
                self.assertEqual(resp.status_code, 400)
                get.assert_not_called()

    @override_settings(RDF_PUBLIC_GRAPH_URI="")
    def test_with_no_public_graph_configured_anonymous_gets_no_data(self):
        for path in ("/graph/sparql/", "/cidoc/sparql/"):
            with self.subTest(path=path):
                resp, get = self.sent(lambda: self._call(self.anon, path, self.QUERY))
                self.assertEqual(resp.status_code, 503)
                get.assert_not_called()
