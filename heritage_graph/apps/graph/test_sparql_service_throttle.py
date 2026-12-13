"""The SPARQL service key gives the MCP server one bucket of its own.

Run:
    cd heritage_graph
    DJANGO_ENV=development python manage.py test apps.graph.test_sparql_service_throttle
"""

from apps.graph.sparql_proxy import _is_sparql_service, _sparql_rate_limited
from django.core.cache import cache
from django.test import RequestFactory, SimpleTestCase, override_settings

LOCMEM = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}
HEADER = "HTTP_X_HERITAGEGRAPH_SERVER_KEY"


def _request(key=None, ip="203.0.113.9"):
    headers = {HEADER: key} if key is not None else {}
    return RequestFactory().get("/api/v1/sparql/", REMOTE_ADDR=ip, **headers)


def _limited(n, **kwargs):
    return [_sparql_rate_limited(_request(**kwargs)) for _ in range(n)]


@override_settings(
    CACHES=LOCMEM,
    SPARQL_THROTTLE_RATE="2/min",
    SPARQL_SERVICE_THROTTLE_RATE="4/min",
    SPARQL_SERVICE_KEY="s3cret",
)
class SparqlServiceThrottleTest(SimpleTestCase):
    def setUp(self):
        cache.clear()

    def test_anonymous_callers_keep_the_per_ip_limit(self):
        self.assertEqual(_limited(3), [False, False, True])

    def test_the_service_gets_its_own_larger_bucket(self):
        self.assertEqual(_limited(5, key="s3cret"), [False] * 4 + [True])

    def test_the_service_bucket_is_shared_across_ips(self):
        self.assertEqual(_limited(2, key="s3cret", ip="198.51.100.1"), [False] * 2)
        self.assertEqual(
            _limited(3, key="s3cret", ip="198.51.100.2"), [False] * 2 + [True]
        )

    def test_service_use_does_not_spend_the_ip_budget(self):
        _limited(4, key="s3cret")
        self.assertEqual(_limited(2), [False, False])

    def test_a_wrong_key_is_an_anonymous_caller(self):
        self.assertFalse(_is_sparql_service(_request(key="guess")))
        self.assertEqual(_limited(3, key="guess"), [False, False, True])

    def test_the_landing_key_does_not_unlock_the_service_bucket(self):
        with override_settings(LANDING_SERVER_KEY="landing"):
            self.assertFalse(_is_sparql_service(_request(key="landing")))

    @override_settings(SPARQL_SERVICE_KEY="")
    def test_no_key_configured_means_no_service_bucket(self):
        self.assertFalse(_is_sparql_service(_request(key="")))
        self.assertEqual(_limited(3, key=""), [False, False, True])
