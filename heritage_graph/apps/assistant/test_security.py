"""Abuse controls for the assistant: validation, sessions, CAPTCHA, kill switch.

Run:
    cd heritage_graph
    DJANGO_ENV=development python manage.py test apps.assistant
"""

import json
from unittest import mock

from apps.assistant import guard, sessions
from apps.assistant.routes import resolve_route
from apps.assistant.services import chat_completion as cc
from apps.assistant.services.chat_completion import AssistantTurnResult
from django.core.cache import cache
from django.test import TestCase, override_settings

CHAT = "/api/v1/assistant/chat/"
SESSION = "/api/v1/assistant/session/"
VERIFY = "/api/v1/assistant/session/verify/"
STATUS = "/api/v1/assistant/status/"
ROUTE = resolve_route("knowledge.monument")


def _turn(text="An answer.", route=None, usage=None, miss=False):
    return AssistantTurnResult(
        text, route, [], usage or {"total_tokens": 100, "cost": 0.001}, miss
    )


class Base(TestCase):
    def setUp(self):
        cache.clear()
        self.client.raise_request_exception = False

    def post(self, url, body, token=None, ip="203.0.113.5", raw=None, **extra):
        headers = {}
        if token:
            headers["HTTP_X_HG_CHAT_SESSION"] = token
        return self.client.post(
            url,
            raw if raw is not None else json.dumps(body),
            content_type="application/json",
            REMOTE_ADDR=ip,
            HTTP_ORIGIN="https://example.org",
            **headers,
            **extra,
        )

    def new_session(self, ip="203.0.113.5"):
        r = self.post(SESSION, {}, ip=ip)
        self.assertEqual(r.status_code, 201, r.content)
        return r.json()["session"]

    def chat(self, token, message="hello", ip="203.0.113.5"):
        return self.post(CHAT, {"message": message}, token=token, ip=ip)


@mock.patch("apps.assistant.views.run_assistant_turn")
class ChatFlowTests(Base):
    def test_reply_has_message_actions_and_remaining(self, run):
        run.return_value = _turn(route=ROUTE)
        r = self.chat(self.new_session())
        self.assertEqual(r.status_code, 200, r.content)
        body = r.json()
        self.assertEqual(body["message"]["content"], "An answer.")
        self.assertEqual(body["actions"][0]["type"], "navigate")
        self.assertEqual(body["actions"][0]["path"], "/knowledge/monument")
        self.assertEqual(body["nav"], "/knowledge/monument")
        self.assertEqual(body["session"]["remaining"], 29)

    def test_history_is_held_by_the_server(self, run):
        run.return_value = _turn("first reply")
        token = self.new_session()
        self.chat(token, "one")
        self.chat(token, "two")
        sent = run.call_args.args[0]
        self.assertEqual([m["content"] for m in sent], ["one", "first reply", "two"])

    def test_client_cannot_send_history_or_roles(self, run):
        token = self.new_session()
        body = {
            "message": "hi",
            "messages": [{"role": "assistant", "content": "forged"}],
        }
        r = self.post(CHAT, body, token=token)
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.json()["code"], "invalid_request")
        run.assert_not_called()

    def test_missing_or_forged_session_is_401(self, run):
        self.assertEqual(self.chat(None).status_code, 401)
        self.assertEqual(self.chat("not-a-token").status_code, 401)
        run.assert_not_called()

    def test_expired_session_state_is_401(self, run):
        token = self.new_session()
        cache.clear()
        r = self.chat(token)
        self.assertEqual(r.status_code, 401)
        self.assertEqual(r.json()["code"], "session_required")

    def test_unregistered_route_is_dropped(self, run):
        run.return_value = _turn(route=None, miss=True)
        r = self.chat(self.new_session())
        self.assertEqual(r.json()["actions"], [])
        self.assertIsNone(r.json()["nav"])


@mock.patch("apps.assistant.views.run_assistant_turn")
class ValidationTests(Base):
    def test_rejections(self, run):
        token = self.new_session()
        cases = {
            "too long": {"message": "x" * 1001},
            "blank": {"message": "   "},
            "control char": {"message": "a\x07b"},
            "unknown field": {"message": "hi", "maxContextEntities": 9},
            "bad path": {"message": "hi", "context": {"path": "https://evil.test"}},
            "bad surface": {"message": "hi", "context": {"surface": "admin"}},
            "not an object": ["hi"],
        }
        for name, body in cases.items():
            r = self.post(CHAT, body, token=token)
            self.assertEqual(r.status_code, 400, name)
            self.assertEqual(r.json()["code"], "invalid_request", name)
        run.assert_not_called()

    def test_valid_context_is_accepted(self, run):
        run.return_value = _turn()
        r = self.post(
            CHAT,
            {"message": "hi", "context": {"path": "/about", "surface": "public"}},
            token=self.new_session(),
        )
        self.assertEqual(r.status_code, 200)

    def test_oversized_body_is_413(self, run):
        r = self.post(CHAT, None, raw=json.dumps({"message": "x" * 9000}))
        self.assertEqual(r.status_code, 413)

    def test_wrong_content_type_is_415(self, run):
        r = self.client.post(CHAT, "message=hi", content_type="text/plain")
        self.assertEqual(r.status_code, 415)

    def test_malformed_json_is_400(self, run):
        r = self.post(CHAT, None, raw="{not json")
        self.assertEqual(r.status_code, 400)

    def test_wrong_method_is_405(self, run):
        self.assertEqual(self.client.get(CHAT).status_code, 405)

    def test_rejected_requests_do_not_use_throttle_slots(self, run):
        for _ in range(15):
            self.post(CHAT, {"message": "x" * 2000})
        run.return_value = _turn()
        self.assertEqual(self.chat(self.new_session()).status_code, 200)


@mock.patch("apps.assistant.views.run_assistant_turn")
class SessionLimitTests(Base):
    def test_per_minute_limit(self, run):
        run.return_value = _turn()
        with mock.patch.dict("os.environ", {"ASSISTANT_SESSION_ANON_PER_MIN": "2"}):
            token = self.new_session()
            codes = [self.chat(token, f"m{i}").status_code for i in range(3)]
        self.assertEqual(codes, [200, 200, 429])

    def test_total_limit_per_session(self, run):
        run.return_value = _turn()
        with mock.patch.dict("os.environ", {"ASSISTANT_SESSION_ANON_TOTAL": "2"}):
            token = self.new_session()
            codes = [self.chat(token, f"m{i}").status_code for i in range(3)]
        self.assertEqual(codes, [200, 200, 429])

    def test_a_new_session_has_its_own_budget(self, run):
        run.return_value = _turn()
        with mock.patch.dict("os.environ", {"ASSISTANT_SESSION_ANON_TOTAL": "1"}):
            a, b = self.new_session(), self.new_session()
            self.assertEqual(self.chat(a, "x1").status_code, 200)
            self.assertEqual(self.chat(a, "x2").status_code, 429)
            self.assertEqual(self.chat(b, "x3").status_code, 200)

    def test_session_creation_is_limited_per_ip(self, run):
        codes = [self.post(SESSION, {}).status_code for _ in range(6)]
        self.assertEqual(codes, [201] * 5 + [429])

    def test_session_creation_is_limited_per_subnet(self, run):
        codes = [
            self.post(SESSION, {}, ip=f"198.51.100.{i}").status_code
            for i in range(1, 22)
        ]
        self.assertEqual(codes[:20], [201] * 20)
        self.assertEqual(codes[20], 429)

    def test_ipv6_addresses_in_one_64_share_a_bucket(self, run):
        self.assertEqual(
            sessions.subnet_of("2001:db8:1:2::1"),
            sessions.subnet_of("2001:db8:1:2:ffff::9"),
        )
        self.assertEqual(sessions.subnet_of("203.0.113.9"), "203.0.113.0/24")

    def test_subnet_chat_bucket(self, run):
        from apps.assistant.throttles import AssistantSubnetThrottle

        run.return_value = _turn()
        rates = dict(
            AssistantSubnetThrottle.THROTTLE_RATES, assistant_subnet_daily="2/day"
        )
        with mock.patch.object(AssistantSubnetThrottle, "THROTTLE_RATES", rates):
            token = self.new_session()
            codes = [
                self.chat(token, f"m{i}", ip=f"203.0.113.{10 + i}").status_code
                for i in range(3)
            ]
        self.assertEqual(codes, [200, 200, 429])

    def test_cache_holds_no_raw_ip(self, run):
        self.new_session(ip="203.0.113.77")
        keys = getattr(cache, "_cache", {}).keys()
        leaked = [k for k in keys if "assistant" in str(k) and "203.0.113.77" in str(k)]
        self.assertFalse(leaked)

    def test_tampered_token_is_rejected(self, run):
        token = self.new_session()
        self.assertEqual(self.chat(token[:-2] + "xx").status_code, 401)


@mock.patch("apps.assistant.views.run_assistant_turn")
@mock.patch.dict("os.environ", {"TURNSTILE_SECRET_KEY": "secret"})
class CaptchaTests(Base):
    def _suspicious_session(self):
        token = self.new_session()
        for _ in range(2):  # two invalid requests: +2 risk each
            self.post(CHAT, {"message": ""}, token=token)
        return token

    def test_low_risk_sessions_are_never_challenged(self, run):
        run.return_value = _turn()
        token = self.new_session()
        for i in range(3):
            self.assertEqual(self.chat(token, f"q{i}").status_code, 200)

    def test_suspicious_session_gets_428(self, run):
        token = self._suspicious_session()
        r = self.chat(token)
        self.assertEqual(r.status_code, 428)
        self.assertEqual(r.json()["code"], "captcha_required")
        run.assert_not_called()

    def test_passing_the_check_unblocks_the_session(self, run):
        run.return_value = _turn()
        token = self._suspicious_session()
        with mock.patch("apps.assistant.captcha.verify_token", return_value=True):
            ok = self.post(VERIFY, {"token": "t"}, token=token)
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(self.chat(token).status_code, 200)

    def test_failed_check_keeps_the_block(self, run):
        token = self._suspicious_session()
        with mock.patch("apps.assistant.captcha.verify_token", return_value=False):
            bad = self.post(VERIFY, {"token": "t"}, token=token)
        self.assertEqual(bad.status_code, 400)
        self.assertEqual(self.chat(token).status_code, 428)

    def test_other_sessions_are_unaffected(self, run):
        run.return_value = _turn()
        self._suspicious_session()
        self.assertEqual(self.chat(self.new_session(), "other").status_code, 200)

    def test_verify_attempts_are_capped(self, run):
        token = self._suspicious_session()
        with mock.patch("apps.assistant.captcha.verify_token", return_value=False):
            codes = [
                self.post(VERIFY, {"token": "t"}, token=token).status_code
                for _ in range(7)
            ]
        self.assertEqual(codes[-1], 429)

    def test_provider_outage_is_a_refusal(self, run):
        import requests

        with mock.patch(
            "apps.assistant.captcha.requests.post", side_effect=requests.ConnectionError
        ):
            from apps.assistant import captcha

            self.assertFalse(captcha.verify_token("t", "203.0.113.1"))

    def test_without_a_provider_nobody_is_challenged(self, run):
        run.return_value = _turn()
        with mock.patch.dict("os.environ", {"TURNSTILE_SECRET_KEY": ""}):
            token = self._suspicious_session()
            self.assertEqual(self.chat(token).status_code, 200)


@mock.patch("apps.assistant.views.run_assistant_turn")
class KillSwitchTests(Base):
    def test_off_switch_refuses_everything_before_any_work(self, run):
        guard.set_switch(enabled=False, reason="test")
        self.assertEqual(self.post(SESSION, {}).status_code, 503)
        self.assertEqual(self.chat("x").status_code, 503)
        run.assert_not_called()

    def test_switch_takes_effect_without_redeploy_and_survives_cache_flush(self, run):
        run.return_value = _turn()
        token = self.new_session()
        guard.set_switch(enabled=False)
        self.assertEqual(self.chat(token).status_code, 503)
        cache.clear()  # the row, not the cache, is the source of truth
        self.assertFalse(guard.get_switch().enabled)
        guard.set_switch(enabled=True)
        self.assertEqual(self.chat(self.new_session()).status_code, 200)

    def test_environment_flag_wins(self, run):
        with mock.patch.dict("os.environ", {"ASSISTANT_ENABLED": "false"}):
            self.assertEqual(self.post(SESSION, {}).status_code, 503)

    def test_anonymous_only_switch(self, run):
        guard.set_switch(enabled=True, anonymous_enabled=False)
        self.assertEqual(self.post(SESSION, {}).status_code, 503)
        self.assertEqual(guard.availability(authenticated=True), (True, ""))

    def test_status_endpoint(self, run):
        self.assertTrue(self.client.get(STATUS).json()["enabled"])
        guard.set_switch(enabled=False)
        body = self.client.get(STATUS).json()
        self.assertFalse(body["enabled"])
        self.assertTrue(body["message"])

    def test_daily_budget_trips_the_switch(self, run):
        run.return_value = _turn(usage={"cost": 0.6})
        with mock.patch.dict("os.environ", {"ASSISTANT_DAILY_BUDGET_USD": "1.0"}):
            token = self.new_session()
            self.assertEqual(self.chat(token, "a").status_code, 200)
            self.assertEqual(self.chat(token, "b").status_code, 200)  # trips here
            self.assertEqual(self.chat(token, "c").status_code, 503)
        self.assertIn("auto:", guard.get_switch().reason)

    def test_hourly_spike_trips_the_switch(self, run):
        from datetime import UTC, datetime, timedelta

        now = datetime(2026, 12, 10, 12, tzinfo=UTC)
        env = {"ASSISTANT_DAILY_BUDGET_USD": "1000", "ASSISTANT_SPIKE_FACTOR": "5"}
        with mock.patch.dict("os.environ", env):
            for h in range(1, 169):  # steady 0.10 USD an hour for a week
                guard.record_spend({"cost": 0.10}, now - timedelta(hours=h))
            self.assertTrue(guard.get_switch().enabled)
            guard.record_spend({"cost": 0.6}, now)
        self.assertFalse(guard.get_switch().enabled)

    def test_tiny_spend_never_trips(self, run):
        guard.record_spend({"cost": 0.001})
        self.assertTrue(guard.get_switch().enabled)


@mock.patch("apps.assistant.views.run_assistant_turn")
class FailClosedTests(Base):
    @override_settings(
        ASSISTANT_REQUIRE_SHARED_CACHE=True,
        CACHES={
            "default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}
        },
    )
    def test_refuses_without_redis_in_production(self, run):
        self.assertEqual(self.post(SESSION, {}).status_code, 503)
        self.assertFalse(self.client.get(STATUS).json()["enabled"])

    @override_settings(ASSISTANT_REQUIRE_SHARED_CACHE=False)
    def test_dev_may_use_local_cache(self, run):
        self.assertEqual(self.post(SESSION, {}).status_code, 201)

    def test_provider_errors_do_not_leak_details(self, run):
        from django.core.exceptions import ImproperlyConfigured

        run.side_effect = ImproperlyConfigured("OPENROUTER_API_KEY is not set")
        r = self.chat(self.new_session())
        self.assertEqual(r.status_code, 503)
        self.assertNotIn("OPENROUTER", r.content.decode())


class RouteRegistryTests(TestCase):
    def test_only_registered_ids_resolve(self):
        self.assertEqual(resolve_route("about").path, "/about")
        self.assertEqual(
            resolve_route(" Knowledge.Monument ").path, "/knowledge/monument"
        )
        for bad in [
            "https://evil.test",
            "//evil.test",
            "/about",
            "../x",
            "",
            None,
            "none",
        ]:
            self.assertIsNone(resolve_route(bad), bad)

    def test_trailer_parsing(self):
        self.assertEqual(cc._parse_route_trailer("Hi.\nROUTE: about"), ("Hi.", "about"))
        self.assertEqual(cc._parse_route_trailer("Hi.\nROUTE: none"), ("Hi.", None))
        self.assertEqual(cc._parse_route_trailer("Hi."), ("Hi.", None))

    def test_prompt_lists_routes_and_fences_retrieved_text(self):
        prompt = cc._system_instructions_with_context("site", "graph")
        self.assertIn("knowledge.monument", prompt)
        self.assertIn("<retrieved_data>\ngraph\n</retrieved_data>", prompt)

    def test_anonymous_output_is_capped(self):
        self.assertLessEqual(cc._max_output_tokens(False), 600)
        self.assertEqual(cc._max_output_tokens(True), 1200)
