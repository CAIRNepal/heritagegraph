from unittest import mock

from django.test import Client, SimpleTestCase, override_settings

QUERY = "SELECT ?s WHERE { ?s ?p ?o } LIMIT 1"


def _upstream():
    resp = mock.Mock(
        status_code=200, content=b'{"head":{"vars":["s"]},"results":{"bindings":[]}}'
    )
    resp.headers = {"Content-Type": "application/sparql-results+json"}
    return resp


@override_settings(
    RDF_QUERY_URL="http://oxigraph.test:7878", SPARQL_THROTTLE_RATE="1000/min"
)
class SparqlProxyPostTests(SimpleTestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)

    def _post(self, **kwargs):
        with mock.patch(
            "apps.graph.sparql_proxy.requests.get", return_value=_upstream()
        ) as get:
            response = self.client.post("/api/v1/sparql/", **kwargs)
        return response, get

    def test_raw_sparql_query_body_is_accepted_without_csrf_token(self):
        response, get = self._post(data=QUERY, content_type="application/sparql-query")
        self.assertEqual(response.status_code, 200)
        forwarded = get.call_args.kwargs["params"]["query"]
        self.assertIn("?s ?p ?o", forwarded)
        self.assertIn("FILTER NOT EXISTS", forwarded)

    def test_form_encoded_query_is_accepted_without_csrf_token(self):
        response, get = self._post(data={"query": QUERY})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(get.call_args.args[0], "http://oxigraph.test:7878/query")

    def test_store_url_may_name_the_root_or_an_endpoint(self):
        for suffix in ("", "/", "/query", "/update", "/sparql"):
            with self.subTest(suffix=suffix):
                url = f"http://oxigraph.test:7878{suffix}"
                with override_settings(RDF_QUERY_URL=url):
                    _, get = self._post(data={"query": QUERY})
                self.assertEqual(
                    get.call_args.args[0], "http://oxigraph.test:7878/query"
                )

    def test_post_carries_the_care_headers(self):
        response, _ = self._post(data=QUERY, content_type="application/sparql-query")
        self.assertEqual(
            response["X-CARE-Tiers-Hidden"], "sensitive_indigenous,community_only"
        )
