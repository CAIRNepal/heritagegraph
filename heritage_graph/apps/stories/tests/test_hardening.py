# ruff: noqa: E501  (long literal sentences are the test data)
"""Dedupe, ceiling, play abuse, adapters, schedule and route coverage (spec 010)."""

import json
import logging
import threading
import time
from unittest import mock, skipIf

import anthropic
import httpx
from apps.cidoc_data.models import ArchitecturalStructure, HeritageAssertion, Person
from apps.stories import maintenance, narrate, providers, service
from apps.stories.models import Story
from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from django.core.cache import cache
from django.db import connection
from django.test import TransactionTestCase
from django.urls import get_resolver
from rest_framework.test import APIClient, APITestCase
from rest_framework.throttling import SimpleRateThrottle

REAL_ANTHROPIC = anthropic.Anthropic
HOUSE_ENV = {
    "OPENROUTER_API_KEY": "sk-house",
    "OPENROUTER_MODEL_STANDARD": "m/std",
    "OPENROUTER_MODEL_FAST": "m/fast",
    "STORY_HOUSE_DAILY_USD": "5",
}


def one_sentence(user, **_kw):
    body = json.loads(user)
    fid = body["facts"][0]["id"]
    text = json.dumps(
        {
            "title": "t",
            "sentences": [{"text": "Hard Temple is a place.", "facts": [fid]}],
        }
    )
    return providers.Completion(text, 400, 120, 0.0004)


def make_temple():
    return ArchitecturalStructure.objects.create(
        name="Hard Temple",
        access_tier="public",
        construction_date="1702",
        description="A temple used in a test.",
    )


class InFlightDedupeTest(TransactionTestCase):
    def setUp(self):
        cache.clear()
        self.ref = f"hg-structure-{make_temple().pk}"

    def test_a_second_request_during_generation_gets_the_telling_not_a_call(self):
        """Deterministic form: the second request arrives while the first holds the lock."""
        calls, inner = [], []

        def during(provider, model, key, system, user, max_tokens, **kw):
            calls.append(1)
            narrator = narrate.Narrator("house", "openrouter", "m/fast", "sk-house")
            # The lock is held now; a concurrent request must not call the model.
            inner.append(service.tell(self.ref, narrator=narrator))
            return one_sentence(user)

        narrator = narrate.Narrator("house", "openrouter", "m/fast", "sk-house")
        with (
            mock.patch.dict("os.environ", HOUSE_ENV),
            mock.patch.object(providers, "complete", side_effect=during),
            mock.patch.object(service, "POLL_SECONDS", 0.01),
        ):
            story, created = service.tell(self.ref, narrator=narrator)
        self.assertEqual(len(calls), 1)
        self.assertTrue(created)
        self.assertEqual(inner[0][0].pk, story.pk)
        self.assertFalse(inner[0][1])
        self.assertIsNone(
            cache.get(service._tell_lock_key(self.ref, story.plan, story.facts_hash))
        )

    @skipIf(connection.vendor == "sqlite", "threads need a database with row locks")
    def test_concurrent_first_tells_make_one_model_call(self):
        calls = []

        def slow(provider, model, key, system, user, max_tokens, **kw):
            calls.append(1)
            time.sleep(0.6)  # the others arrive while this one is generating
            return one_sentence(user)

        results, errors = [], []

        def worker():
            from django.db import connection

            try:
                narrator = narrate.Narrator("house", "openrouter", "m/fast", "sk-house")
                results.append(service.tell(self.ref, narrator=narrator))
            except Exception as exc:  # noqa: BLE001
                errors.append(exc)
            finally:
                connection.close()

        with (
            mock.patch.dict("os.environ", HOUSE_ENV),
            mock.patch.object(providers, "complete", side_effect=slow),
            mock.patch.object(service, "POLL_SECONDS", 0.05),
        ):
            threads = [threading.Thread(target=worker) for _ in range(3)]
            for t in threads:
                t.start()
            for t in threads:
                t.join(30)
        self.assertEqual(errors, [])
        self.assertEqual(len(calls), 1)
        self.assertEqual(len(results), 3)
        self.assertEqual({s.slug for s, _ in results}, {Story.objects.get().slug})
        self.assertEqual(
            sorted(created for _, created in results), [False, False, True]
        )

    def test_house_narrator_does_not_call_a_model_when_the_lock_cannot_be_taken(self):
        narrator = narrate.Narrator("house", "openrouter", "m/fast", "sk-house")
        with (
            mock.patch.dict("os.environ", HOUSE_ENV),
            mock.patch.object(cache, "add", side_effect=ConnectionError("redis down")),
            mock.patch.object(providers, "complete") as call,
        ):
            story, created = service.tell(self.ref, narrator=narrator)
        call.assert_not_called()
        self.assertEqual(story.narrator, "template")
        self.assertTrue(created)

    def test_a_visitors_own_key_still_works_when_the_lock_is_unavailable(self):
        narrator = narrate.Narrator("byok", "openai", "gpt-4o-mini", "k")
        with (
            mock.patch.object(cache, "add", side_effect=ConnectionError("redis down")),
            mock.patch.object(
                providers, "complete", side_effect=lambda *a, **k: one_sentence(a[4])
            ),
        ):
            story, _ = service.tell(self.ref, narrator=narrator)
        self.assertEqual(story.narrator, "byok")


class CeilingTest(APITestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        temple = make_temple()
        maker = Person.objects.create(name="Some Maker", access_tier="public")
        HeritageAssertion.objects.create(
            content_type=ContentType.objects.get_for_model(temple),
            object_id=temple.pk,
            object_content_type=ContentType.objects.get_for_model(maker),
            object_object_id=maker.pk,
            asserted_property="relationship.commissioned_by",
            reconciliation_status="accepted",
            confidence="certain",
        )
        self.ref = f"hg-structure-{temple.pk}"
        self.hdr = {"HTTP_X_HG_NARRATOR_KEY": "sk-visitor"}
        self.narrator = {"provider": "openai", "model": "gpt-4o-mini"}

    def tell(self, **extra):
        body = {"subject_ref": self.ref, "narrator": self.narrator, **extra}
        return self.client.post(
            "/api/v1/stories/tell/", body, format="json", **self.hdr
        )

    def test_a_telling_that_would_cross_the_ceiling_is_refused_before_any_call(self):
        with mock.patch.object(providers, "complete") as call:
            r = self.tell(ceiling_usd=0.05, spent_usd=0.0499999)
        call.assert_not_called()
        self.assertEqual(r.status_code, 402, r.content)
        self.assertEqual(r.json()["code"], "ceiling")
        self.assertGreater(r.json()["estimate_usd"], 0)
        self.assertEqual(Story.objects.count(), 0)

    def test_within_the_ceiling_it_goes_ahead(self):
        with mock.patch.object(
            providers, "complete", side_effect=lambda *a, **k: one_sentence(a[4])
        ):
            r = self.tell(ceiling_usd=0.05, spent_usd=0.0)
        self.assertEqual(r.status_code, 201, r.content)

    def test_expensive_unknown_model_is_priced_high_so_a_small_ceiling_stops_it(self):
        self.narrator = {"provider": "openai", "model": "some-unlisted-model"}
        with mock.patch.object(providers, "complete") as call:
            r = self.tell(ceiling_usd=0.001, spent_usd=0)
        call.assert_not_called()
        self.assertEqual(r.status_code, 402)

    def test_bad_numbers_are_refused(self):
        for bad in (
            {"ceiling_usd": -1},
            {"ceiling_usd": "nan"},
            {"ceiling_usd": "inf"},
            {"ceiling_usd": 1e9},
            {"spent_usd": -0.1},
            {"spent_usd": "abc"},
            {"ceiling_usd": 0.05, "spent_usd": "nan"},
        ):
            with mock.patch.object(providers, "complete") as call:
                r = self.tell(**bad)
            call.assert_not_called()
            self.assertEqual(r.status_code, 400, bad)

    def test_chapters_take_the_same_ceiling(self):
        with mock.patch.object(
            providers, "complete", side_effect=lambda *a, **k: one_sentence(a[4])
        ):
            slug = self.tell().json()["slug"]
        story = Story.objects.get(slug=slug)
        self.assertGreaterEqual(len(story.plan["beats"]), 2)
        with mock.patch.object(providers, "complete") as call:
            r = self.client.post(
                f"/api/v1/stories/{slug}/chapters/2/",
                {"narrator": self.narrator, "ceiling_usd": 0.01, "spent_usd": 0.01},
                format="json",
                **self.hdr,
            )
        call.assert_not_called()
        self.assertEqual(r.status_code, 402, r.content)
        self.assertEqual(r.json()["code"], "ceiling")

    def test_pricing_covers_every_provider_default_model(self):
        listed = providers._pricing()["models"]
        for pid, prov in providers.registry().items():
            model = prov["default_model"]
            bare = model.rsplit("/", 1)[-1]
            self.assertTrue(model in listed or bare in listed, f"{pid}: {model}")

    def test_unknown_model_logs_at_info_and_uses_the_ceiling_price(self):
        providers._UNPRICED_LOGGED.discard("zz-new-model")
        with self.assertLogs("apps.stories.providers", logging.INFO) as logs:
            price = providers.price_for("zz-new-model")
        self.assertEqual(price, providers._pricing()["default"])
        self.assertTrue(any("zz-new-model" in m for m in logs.output))
        self.assertGreater(price["input"], providers.price_for("gpt-4o-mini")["input"])


class PlayedAbuseTest(APITestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        ref = f"hg-structure-{make_temple().pk}"
        self.client.post("/api/v1/stories/tell/", {"subject_ref": ref}, format="json")
        self.story = Story.objects.get()
        self.url = f"/api/v1/stories/{self.story.slug}/played/"

    def test_one_count_per_caller_per_story_per_day(self):
        for _ in range(5):
            self.assertEqual(self.client.post(self.url).status_code, 204)
        self.story.refresh_from_db()
        self.assertEqual(self.story.play_count, 1)
        # Another caller counts.
        self.client.post(self.url, REMOTE_ADDR="203.0.113.9")
        self.story.refresh_from_db()
        self.assertEqual(self.story.play_count, 2)

    def test_the_route_is_throttled(self):
        rates = {**SimpleRateThrottle.THROTTLE_RATES, "story_played": "3/hour"}
        with mock.patch.dict(SimpleRateThrottle.THROTTLE_RATES, rates):
            codes = [self.client.post(self.url).status_code for _ in range(5)]
        self.assertEqual(codes, [204, 204, 204, 429, 429])

    def test_nothing_is_counted_when_the_shared_cache_is_down(self):
        with mock.patch.object(cache, "add", side_effect=ConnectionError("down")):
            self.assertEqual(self.client.post(self.url).status_code, 204)
        self.story.refresh_from_db()
        self.assertEqual(self.story.play_count, 0)


# --- provider adapters over mocked HTTP -----------------------------------

SECRET = "sk-ADAPTER-SECRET-123456"
CHAPTER = {"title": "t", "sentences": [{"text": "Hello.", "facts": ["f1"]}]}


def _openai_reply(**extra):
    return {
        "id": "x",
        "object": "chat.completion",
        "created": 1,
        "model": "gpt-4o-mini",
        "choices": [
            {
                "index": 0,
                "finish_reason": "stop",
                "message": {"role": "assistant", "content": json.dumps(CHAPTER)},
            }
        ],
        "usage": {
            "prompt_tokens": 1000,
            "completion_tokens": 100,
            "total_tokens": 1100,
            "prompt_tokens_details": {"cached_tokens": 600},
            **extra,
        },
    }


class AdapterTest(APITestCase):
    def serve(self, handler):
        """Route both SDKs through ``handler`` instead of the network."""
        from openai import OpenAI

        http = httpx.Client(transport=httpx.MockTransport(handler))

        def oa(prov, key, *, base_url=None):
            return OpenAI(
                base_url=base_url or prov["base_url"],
                api_key=key,
                http_client=http,
                max_retries=0,
            )

        real = REAL_ANTHROPIC
        patches = [
            mock.patch.object(providers, "_openai_client", oa),
            mock.patch.object(
                anthropic,
                "Anthropic",
                lambda **kw: real(**{**kw, "http_client": http}),
            ),
        ]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)

    def run_complete(self, provider, model="m", **kw):
        return providers.complete(
            provider, model, SECRET, "SYSTEM", "USER", 350, lens_note="LENS", **kw
        )

    def test_openai_compatible_request_shape_and_parsing(self):
        seen = {}

        def handler(request):
            seen["url"] = str(request.url)
            seen["auth"] = request.headers["authorization"]
            seen["body"] = json.loads(request.content)
            return httpx.Response(200, json=_openai_reply())

        self.serve(handler)
        out = self.run_complete("openai", "gpt-4o-mini")
        self.assertTrue(seen["url"].endswith("/v1/chat/completions"))
        self.assertEqual(seen["auth"], f"Bearer {SECRET}")
        body = seen["body"]
        self.assertEqual(body["max_tokens"], 350)
        self.assertEqual(body["messages"][0]["role"], "system")
        # The fixed prefix is first and byte-identical from call to call.
        self.assertEqual(body["messages"][0]["content"], "SYSTEM\n\nLENS")
        self.assertEqual(body["messages"][1], {"role": "user", "content": "USER"})
        self.assertEqual(body["response_format"]["type"], "json_schema")
        self.assertEqual(json.loads(out.text), CHAPTER)
        self.assertEqual((out.tokens_in, out.tokens_out, out.cached), (1000, 100, 600))
        self.assertAlmostEqual(
            out.cost, providers.cost_usd("gpt-4o-mini", 1000, 100, 600), places=9
        )

    def test_json_object_providers_and_reported_cost(self):
        seen = {}

        def handler(request):
            seen["body"] = json.loads(request.content)
            return httpx.Response(200, json=_openai_reply(cost=0.00123))

        self.serve(handler)
        out = self.run_complete("openrouter", "openai/gpt-4o-mini", base_url=None)
        self.assertEqual(seen["body"]["response_format"], {"type": "json_object"})
        self.assertEqual(out.cost, 0.00123)  # the provider's own figure wins

    def test_anthropic_request_shape_and_parsing(self):
        seen = {}

        def handler(request):
            seen["url"] = str(request.url)
            seen["key"] = request.headers["x-api-key"]
            seen["body"] = json.loads(request.content)
            return httpx.Response(
                200,
                json={
                    "id": "msg_1",
                    "type": "message",
                    "role": "assistant",
                    "model": "claude-haiku-5-5",
                    "stop_reason": "tool_use",
                    "stop_sequence": None,
                    "content": [
                        {
                            "type": "tool_use",
                            "id": "t1",
                            "name": "tell_chapter",
                            "input": CHAPTER,
                        }
                    ],
                    "usage": {
                        "input_tokens": 900,
                        "output_tokens": 80,
                        "cache_read_input_tokens": 500,
                    },
                },
            )

        self.serve(handler)
        out = self.run_complete("anthropic", "claude-haiku-5-5")
        self.assertTrue(seen["url"].endswith("/v1/messages"))
        self.assertEqual(seen["key"], SECRET)
        body = seen["body"]
        self.assertEqual(body["max_tokens"], 350)
        self.assertEqual(
            body["system"],
            [
                {
                    "type": "text",
                    "text": "SYSTEM",
                    "cache_control": {"type": "ephemeral"},
                },
                {
                    "type": "text",
                    "text": "LENS",
                    "cache_control": {"type": "ephemeral"},
                },
            ],
        )
        self.assertEqual(body["tool_choice"], {"type": "tool", "name": "tell_chapter"})
        self.assertEqual(body["messages"], [{"role": "user", "content": "USER"}])
        self.assertEqual(json.loads(out.text), CHAPTER)
        self.assertEqual((out.tokens_in, out.tokens_out, out.cached), (900, 80, 500))

    def test_errors_map_to_codes_and_the_key_stays_out_of_logs_and_exceptions(self):
        cases = {
            401: ("bad_key", {"error": {"message": f"bad key {SECRET}"}}),
            402: ("no_credit", {"error": {"message": f"pay up {SECRET}"}}),
            429: ("busy", {"error": {"message": "slow down"}}),
            404: ("bad_model", {"error": {"message": "no such model"}}),
            500: ("unavailable", {"error": {"message": f"oops {SECRET}"}}),
        }
        for provider in ("openai", "anthropic"):
            for status, (code, payload) in cases.items():
                self.serve(
                    lambda request, s=status, p=payload: httpx.Response(s, json=p)
                )
                with self.assertLogs("apps.stories.providers", logging.WARNING) as logs:
                    with self.assertRaises(providers.NarratorError) as ctx:
                        self.run_complete(provider)
                self.assertEqual(ctx.exception.code, code, f"{provider} {status}")
                shown = " ".join(
                    logs.output
                    + [str(ctx.exception), ctx.exception.message, repr(ctx.exception)]
                )
                self.assertNotIn(SECRET, shown)
                self.assertIsNone(ctx.exception.__cause__)

    def test_empty_or_unusable_output_is_bad_output(self):
        empty = _openai_reply()
        empty["choices"][0]["message"]["content"] = ""
        self.serve(lambda request: httpx.Response(200, json=empty))
        with self.assertRaises(providers.NarratorError) as ctx:
            self.run_complete("openai")
        self.assertEqual(ctx.exception.code, "bad_output")

        self.serve(
            lambda request: httpx.Response(
                200,
                json={
                    "id": "m",
                    "type": "message",
                    "role": "assistant",
                    "model": "x",
                    "stop_reason": "end_turn",
                    "stop_sequence": None,
                    "content": [{"type": "text", "text": "hi"}],
                    "usage": {"input_tokens": 1, "output_tokens": 1},
                },
            )
        )
        with self.assertRaises(providers.NarratorError) as ctx:
            self.run_complete("anthropic")
        self.assertEqual(ctx.exception.code, "bad_output")


# --- schedule and pre-telling order ---------------------------------------


class ScheduleTest(APITestCase):
    def test_beat_runs_both_story_tasks(self):
        from django.conf import settings

        tasks = {v["task"] for v in settings.CELERY_BEAT_SCHEDULE.values()}
        self.assertEqual(
            tasks,
            {
                "apps.stories.tasks.refresh_stories",
                "apps.stories.tasks.pretell_stories",
            },
        )
        from apps.stories import tasks as story_tasks

        for name in tasks:
            self.assertEqual(name, f"apps.stories.tasks.{name.rsplit('.', 1)[1]}")
            self.assertTrue(hasattr(story_tasks, name.rsplit(".", 1)[1]))

    def test_pretelling_prefers_played_subjects_then_newest(self):
        cache.clear()
        old = make_temple()
        new = ArchitecturalStructure.objects.create(name="Newest", access_tier="public")
        old_ref, new_ref = f"hg-structure-{old.pk}", f"hg-structure-{new.pk}"
        # A template telling of the older record that people play.
        service.tell(old_ref, template_only=True)
        Story.objects.filter(subject_ref=old_ref).update(play_count=9)
        refs = maintenance.pretell_candidates(5)
        self.assertEqual(refs[0], old_ref)
        self.assertIn(new_ref, refs)
        self.assertEqual(len(refs), len(set(refs)))


# --- route coverage (anonymous and forbidden) -----------------------------

ROUTE_COVERAGE = {
    "api/v1/stories/": ("LibraryAccessTest", "GET"),
    "api/v1/stories/tell/": ("LibraryAccessTest", "POST"),
    "api/v1/stories/plan/": ("LibraryAccessTest", "GET"),
    "api/v1/stories/providers/": ("LibraryAccessTest", "GET"),
    "api/v1/stories/narrator/check/": ("LibraryAccessTest", "POST"),
    "api/v1/stories/<slug:slug>/": ("LibraryAccessTest", "GET"),
    "api/v1/stories/<slug:slug>/played/": ("PlayedAbuseTest", "POST"),
    "api/v1/stories/<slug:slug>/withdraw/": ("LibraryAccessTest", "POST"),
    "api/v1/stories/<slug:slug>/chapters/<int:n>/": ("LibraryAccessTest", "POST"),
}


class LibraryAccessTest(APITestCase):
    def setUp(self):
        cache.clear()
        self.anon = APIClient()
        self.temple = make_temple()
        self.hidden = ArchitecturalStructure.objects.create(
            name="Zhidden Temple", access_tier="restricted"
        )
        self.ref = f"hg-structure-{self.temple.pk}"
        self.anon.post(
            "/api/v1/stories/tell/", {"subject_ref": self.ref}, format="json"
        )
        self.story = Story.objects.get()
        User = get_user_model()
        self.member = User.objects.create_user(
            username="member", email="m@example.org", password="x"
        )
        self.curator = User.objects.create_user(
            username="cur", email="c@example.org", password="x", is_staff=True
        )

    def test_every_stories_route_is_listed_here(self):
        routes = set()

        def walk(patterns, prefix=""):
            for p in patterns:
                if hasattr(p, "url_patterns"):
                    walk(p.url_patterns, prefix + str(p.pattern))
                else:
                    full = prefix + str(p.pattern)
                    if full.startswith("api/v1/stories/"):
                        routes.add(full)

        walk(get_resolver().url_patterns)
        self.assertEqual(routes, set(ROUTE_COVERAGE))

    def test_anonymous_reads_are_public_and_published_only(self):
        self.assertEqual(self.anon.get("/api/v1/stories/").status_code, 200)
        self.assertEqual(
            self.anon.get(f"/api/v1/stories/{self.story.slug}/").status_code, 200
        )
        self.assertEqual(self.anon.get("/api/v1/stories/providers/").status_code, 200)
        plan = self.anon.get("/api/v1/stories/plan/", {"subject_ref": self.ref})
        self.assertEqual(plan.status_code, 200)
        hidden = f"hg-structure-{self.hidden.pk}"
        self.assertEqual(
            self.anon.get("/api/v1/stories/plan/", {"subject_ref": hidden}).status_code,
            404,
        )
        self.assertEqual(
            self.anon.post(
                "/api/v1/stories/tell/", {"subject_ref": hidden}, format="json"
            ).status_code,
            404,
        )
        Story.objects.filter(pk=self.story.pk).update(status="withdrawn")
        self.assertEqual(
            self.anon.get(f"/api/v1/stories/{self.story.slug}/").status_code, 404
        )
        self.assertEqual(
            self.anon.post(
                f"/api/v1/stories/{self.story.slug}/chapters/1/", {}, format="json"
            ).status_code,
            404,
        )

    def test_anonymous_cannot_use_a_model_route_without_a_key(self):
        r = self.anon.post(
            "/api/v1/stories/narrator/check/", {"provider": "openai"}, format="json"
        )
        self.assertEqual(r.status_code, 401)
        self.assertEqual(r.json()["code"], "bad_key")

    def test_withdraw_is_forbidden_to_anonymous_and_members(self):
        url = f"/api/v1/stories/{self.story.slug}/withdraw/"
        self.assertIn(self.anon.post(url).status_code, (401, 403))
        member = APIClient()
        member.force_authenticate(self.member)
        self.assertEqual(member.post(url).status_code, 403)
        self.story.refresh_from_db()
        self.assertEqual(self.story.status, "published")
        cur = APIClient()
        cur.force_authenticate(self.curator)
        self.assertEqual(cur.post(url).status_code, 200)
