"""The landing server's catalog reads get their own throttle budget.

Run:
    cd heritage_graph
    DJANGO_ENV=development python manage.py test apps.heritage_data.test_trusted_server_throttle
"""

from apps.heritage_data.throttles import AnonOrTrustedServerRateThrottle
from django.core.cache import cache
from django.test import SimpleTestCase, override_settings
from rest_framework.request import Request
from rest_framework.settings import api_settings
from rest_framework.test import APIRequestFactory

RATES = {
    **api_settings.DEFAULT_THROTTLE_RATES,
    "anon": "2/min",
    "trusted_server": "4/min",
}
LOCMEM = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}


def _allowed(key: str | None = None, ip: str = "203.0.113.9") -> bool:
    headers = {"HTTP_X_HERITAGEGRAPH_SERVER_KEY": key} if key is not None else {}
    raw = APIRequestFactory().get(
        "/api/v1/cidoc/public/records/", REMOTE_ADDR=ip, **headers
    )
    throttle = AnonOrTrustedServerRateThrottle()
    return throttle.allow_request(Request(raw), view=None)


@override_settings(CACHES=LOCMEM, LANDING_SERVER_KEY="s3cret")
class TrustedServerThrottleTest(SimpleTestCase):
    def setUp(self):
        cache.clear()
        AnonOrTrustedServerRateThrottle.THROTTLE_RATES = RATES

    def tearDown(self):
        AnonOrTrustedServerRateThrottle.THROTTLE_RATES = (
            api_settings.DEFAULT_THROTTLE_RATES
        )

    def test_server_key_gets_its_own_larger_budget(self):
        self.assertEqual([_allowed("s3cret") for _ in range(5)], [True] * 4 + [False])

    def test_server_budget_is_separate_from_the_ip_budget(self):
        for _ in range(4):
            _allowed("s3cret")
        # Same IP, no key: its anon budget is untouched.
        self.assertEqual([_allowed() for _ in range(3)], [True, True, False])

    def test_wrong_key_is_plain_anonymous(self):
        self.assertEqual([_allowed("nope") for _ in range(3)], [True, True, False])

    @override_settings(LANDING_SERVER_KEY="")
    def test_no_configured_key_disables_the_scope(self):
        self.assertEqual([_allowed("") for _ in range(3)], [True, True, False])
