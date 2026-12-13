"""The paid AI assistant endpoint has its own, tighter rate limits.

Run:
    cd heritage_graph
    DJANGO_ENV=development python manage.py test apps.assistant.test_throttling
"""

from unittest import mock

from apps.assistant.throttles import (
    AssistantBurstThrottle,
    AssistantDailyThrottle,
    AssistantGlobalDailyThrottle,
)
from django.core.cache import cache
from django.test import TestCase
from rest_framework.request import Request
from rest_framework.test import APIRequestFactory

URL = "/api/v1/assistant/chat/"
BODY = {"message": "hi"}

RATES = {
    "assistant_anon": "2/min",
    "assistant_anon_daily": "3/day",
    "assistant_user": "4/min",
    "assistant_user_daily": "6/day",
    "assistant_global_daily": "5/day",
}


def _drf_request(ip="203.0.113.1", user=None):
    raw = APIRequestFactory().post(URL, BODY, format="json", REMOTE_ADDR=ip)
    req = Request(raw)
    if user is not None:
        req._user = user
        req._request.user = user
    return req


class _User:
    is_authenticated = True
    pk = 7


class AssistantThrottleTests(TestCase):
    def setUp(self):
        cache.clear()
        patches = [
            mock.patch.object(c, "THROTTLE_RATES", RATES)
            for c in (
                AssistantBurstThrottle,
                AssistantDailyThrottle,
                AssistantGlobalDailyThrottle,
            )
        ]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)

    def test_anonymous_burst_limit(self):
        results = [
            AssistantBurstThrottle().allow_request(_drf_request(), None)
            for _ in range(3)
        ]
        self.assertEqual(results, [True, True, False])

    def test_anonymous_daily_limit(self):
        results = [
            AssistantDailyThrottle().allow_request(_drf_request(), None)
            for _ in range(4)
        ]
        self.assertEqual(results, [True, True, True, False])

    def test_signed_in_users_get_a_bigger_budget(self):
        results = [
            AssistantBurstThrottle().allow_request(_drf_request(user=_User()), None)
            for _ in range(5)
        ]
        self.assertEqual(results, [True, True, True, True, False])

    def test_limits_are_per_caller(self):
        for _ in range(3):
            AssistantBurstThrottle().allow_request(_drf_request("203.0.113.1"), None)
        self.assertTrue(
            AssistantBurstThrottle().allow_request(_drf_request("203.0.113.2"), None)
        )

    def test_global_cap_applies_across_callers(self):
        results = [
            AssistantGlobalDailyThrottle().allow_request(
                _drf_request(f"203.0.113.{i}"), None
            )
            for i in range(1, 7)
        ]
        self.assertEqual(results, [True] * 5 + [False])

    @mock.patch("apps.assistant.views.run_assistant_turn")
    def test_endpoint_returns_429_with_retry_after(self, run):
        from apps.assistant.services.chat_completion import AssistantTurnResult

        run.return_value = AssistantTurnResult("ok", None, [])
        self.client.raise_request_exception = False
        session = self.client.post(
            "/api/v1/assistant/session/", {}, content_type="application/json"
        ).json()["session"]
        # setUp already lowered the rates; the first two calls use up the budget.
        for i in range(2):
            self.client.post(
                URL,
                {"message": f"hi {i}"},
                content_type="application/json",
                HTTP_X_HG_CHAT_SESSION=session,
            )
        response = self.client.post(
            URL,
            {"message": "hi again"},
            content_type="application/json",
            HTTP_X_HG_CHAT_SESSION=session,
        )
        self.assertEqual(response.status_code, 429)
        self.assertIn("Retry-After", response.headers)
