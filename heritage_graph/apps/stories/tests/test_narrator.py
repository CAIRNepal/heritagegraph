"""Validator, narrator, budget, chapters and key hygiene (spec 010 phases 3 and 5)."""

import json
import logging
from unittest import mock

from apps.cidoc_data.models import ArchitecturalStructure
from apps.stories import budget, narrate, providers, service
from apps.stories.models import Story
from apps.stories.validator import check_chapter
from django.core.cache import cache
from django.test import override_settings
from rest_framework.test import APIClient, APITestCase

PACKET = {
    "subject": {
        "ref": "hg-monument-1",
        "label": "Nyatapola",
        "class": "Monument",
        "category": "monuments",
        "image": "",
    },
    "facts": [
        {
            "id": "f1",
            "s": "hg-monument-1",
            "p": "attribute",
            "label": "Built",
            "value": "1702",
            "when": "1702",
            "confidence": "certain",
            "sources": [],
        },
        {
            "id": "f2",
            "s": "hg-monument-1",
            "p": "commissioned_by",
            "dir": "out",
            "o": "hg-person-2",
            "o_label": "Bhupatindra Malla",
            "o_class": "Person",
            "when": "",
            "confidence": "certain",
            "sources": [],
        },
        {
            "id": "f3",
            "s": "hg-monument-1",
            "p": "dedicated_to",
            "dir": "out",
            "o": "",
            "o_label": "Siddhi Lakshmi",
            "o_class": "",
            "when": "",
            "confidence": "likely",
            "sources": [],
        },
    ],
    "sources": [],
}


def sent(text, *facts):
    return {"text": text, "facts": list(facts)}


def run(*sentences, gaps=None):
    return check_chapter({"title": "x", "sentences": list(sentences)}, PACKET, gaps)


class ValidatorTest(APITestCase):
    def test_a_good_chapter_passes_and_mentions_are_rendered_from_ids(self):
        r = run(
            sent(
                "{{hg-person-2|Bhupatindra Malla}} commissioned the temple in 1702.",
                "f1",
                "f2",
            )
        )
        self.assertTrue(r.ok, r.errors)
        seg = r.segments[0]
        m = seg["mentions"][0]
        self.assertEqual(seg["text"][m["start"] : m["end"]], "Bhupatindra Malla")
        self.assertNotIn("{{", seg["text"])

    def test_each_rule_rejects(self):
        bad = {
            "no fact": sent("Nyatapola stands there."),
            "unknown fact": sent("Nyatapola stands there.", "f9"),
            "unknown mention": sent("{{hg-person-9|Someone}} built it in 1702.", "f1"),
            "wrong name": sent(
                "{{hg-person-2|Bhupatindra}} built it in 1702.", "f1", "f2"
            ),
            "invented year": sent("Nyatapola was built in 1708.", "f1"),
            "number not cited": sent("It has 5 roofs.", "f1"),
            "unhedged likely": sent("Nyatapola is dedicated to Siddhi Lakshmi.", "f3"),
            "banned word": sent("Nyatapola is a timeless temple built in 1702.", "f1"),
            "superlative": sent(
                "Nyatapola is the tallest temple, built in 1702.", "f1"
            ),
            "invented name": sent("It was designed by Rajesh Sharma in 1702.", "f1"),
            "html": sent("Nyatapola <b>stands</b> there in 1702.", "f1"),
            "link": sent("See http://x.org for Nyatapola in 1702.", "f1"),
            "too long": sent("Nyatapola " + "stands tall " * 40, "f1"),
        }
        for name, s in bad.items():
            self.assertFalse(run(s).ok, name)

    def test_hedged_likely_fact_passes(self):
        self.assertTrue(
            run(
                sent("Records suggest Nyatapola is dedicated to Siddhi Lakshmi.", "f3")
            ).ok
        )

    def test_gap_sentence_only_when_given(self):
        gap = "No record we hold names the carpenters."
        self.assertTrue(run(sent(gap), gaps=[gap]).ok)
        self.assertFalse(run(sent(gap), gaps=[]).ok)
        self.assertFalse(
            run(
                sent(
                    "Anything else at all.",
                ),
                gaps=[gap],
            ).ok
        )

    def test_shapes_that_are_not_sentences_are_rejected(self):
        for out in (
            None,
            [],
            {"sentences": "x"},
            {"sentences": []},
            {"sentences": [1]},
        ):
            self.assertFalse(check_chapter(out, PACKET).ok)


def completion(text, cost=0.0004):
    return providers.Completion(text, 400, 120, cost)


GOOD = json.dumps(
    {
        "title": "t",
        "sentences": [
            sent(
                "{{hg-person-2|Bhupatindra Malla}} commissioned Nyatapola in 1702.",
                "f1",
                "f2",
            )
        ],
    }
)
BAD = json.dumps(
    {"title": "t", "sentences": [sent("It is a timeless place built in 1702.", "f1")]}
)
HOUSE_ENV = {
    "OPENROUTER_API_KEY": "sk-house",
    "OPENROUTER_MODEL_STANDARD": "m/std",
    "OPENROUTER_MODEL_FAST": "m/fast",
}


class NarrateTest(APITestCase):
    def setUp(self):
        cache.clear()
        self.plan = {
            "lens": "default",
            "length": "standard",
            "gaps": [],
            "beats": [
                {
                    "beat": "making",
                    "title": "Who made it",
                    "kind": "people",
                    "facts": ["f1", "f2"],
                }
            ],
        }
        self.narr = narrate.Narrator("byok", "openai", "gpt-4o-mini", "k")

    def test_valid_output_is_used(self):
        with mock.patch.object(providers, "complete", return_value=completion(GOOD)):
            r = narrate.generate_chapter(PACKET, self.plan, 0, self.narr)
        self.assertFalse(r.fell_back)
        self.assertEqual(r.narrator, "byok")
        self.assertIn(
            "1702", r.chapter["spoken_text"].replace("seventeen oh two", "1702")
        )

    def test_one_repair_then_ok(self):
        with mock.patch.object(
            providers, "complete", side_effect=[completion(BAD), completion(GOOD)]
        ) as call:
            r = narrate.generate_chapter(PACKET, self.plan, 0, self.narr)
        self.assertEqual(call.call_count, 2)
        self.assertFalse(r.fell_back)
        self.assertIn("failed", call.call_args_list[1].args[4])

    def test_two_failures_fall_back_to_template(self):
        with mock.patch.object(
            providers, "complete", return_value=completion(BAD)
        ) as call:
            r = narrate.generate_chapter(PACKET, self.plan, 0, self.narr)
        self.assertEqual(call.call_count, 2)
        self.assertTrue(r.fell_back)
        self.assertEqual(r.narrator, "template")
        self.assertTrue(r.chapter["segments"])

    def test_output_cap_is_fixed_by_the_server(self):
        with mock.patch.object(
            providers, "complete", return_value=completion(GOOD)
        ) as call:
            narrate.generate_chapter(PACKET, self.plan, 0, self.narr)
        self.assertEqual(call.call_args.args[5], narrate.MAX_CHAPTER_TOKENS)

    def test_garbage_json_is_a_failure_not_a_crash(self):
        with mock.patch.object(
            providers, "complete", return_value=completion("not json")
        ):
            r = narrate.generate_chapter(PACKET, self.plan, 0, self.narr)
        self.assertTrue(r.fell_back)


@override_settings(ASSISTANT_REQUIRE_SHARED_CACHE=False)
class BudgetTest(APITestCase):
    def setUp(self):
        cache.clear()

    def test_house_stops_at_the_daily_cap(self):
        with mock.patch.dict("os.environ", {"STORY_HOUSE_DAILY_USD": "0.001"}):
            self.assertTrue(budget.house_state()[0])
            budget.record(0.002)
            ok, why = budget.house_state()
        self.assertFalse(ok)
        self.assertIn("resting", why)

    def test_zero_cap_means_no_house_narrator(self):
        with mock.patch.dict("os.environ", {"STORY_HOUSE_DAILY_USD": "0"}):
            self.assertFalse(budget.house_state()[0])

    def test_pretelling_has_its_own_cap(self):
        with mock.patch.dict("os.environ", {"STORY_PRETELL_MONTHLY_USD": "0.001"}):
            budget.record(0.002, pretelling=True)
            self.assertFalse(budget.house_state(pretelling=True)[0])
            self.assertTrue(budget.house_state()[0])


@override_settings(ASSISTANT_REQUIRE_SHARED_CACHE=False)
class ApiNarratorTest(APITestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.obj = ArchitecturalStructure.objects.create(
            name="Test Temple",
            access_tier="public",
            construction_date="1702",
            description="A temple used in a test.",
        )
        self.ref = f"hg-structure-{self.obj.pk}"

    def _good_for_packet(self):
        def fake(
            provider, model, key, system, user, max_tokens, base_url=None, lens_note=""
        ):
            body = json.loads(user)
            fid = body["facts"][0]["id"]
            return completion(
                json.dumps(
                    {
                        "title": "t",
                        "sentences": [
                            {"text": "Test Temple is a place.", "facts": [fid]}
                        ],
                    }
                )
            )

        return fake

    def tell(self, **extra):
        return self.client.post(
            "/api/v1/stories/tell/",
            {"subject_ref": self.ref, **extra.pop("body", {})},
            format="json",
            **extra,
        )

    def test_no_key_and_no_house_gives_a_template_story(self):
        with mock.patch.dict("os.environ", {"OPENROUTER_API_KEY": ""}):
            r = self.tell()
        self.assertEqual(r.json()["narrator"], "template")

    def test_house_narrator_words_chapter_one_then_the_rest_on_demand(self):
        env = {**HOUSE_ENV, "STORY_HOUSE_DAILY_USD": "1"}
        with (
            mock.patch.dict("os.environ", env),
            mock.patch.object(
                providers, "complete", side_effect=self._good_for_packet()
            ),
        ):
            r = self.tell()
            self.assertEqual(r.json()["narrator"], "house")
            slug = r.json()["slug"]
            self.assertEqual(len(r.json()["chapters"]), 1)
            self.assertEqual(r.json()["chapters"][0]["narrator"], "house")
            total = r.json()["chapter_count"]
            if total > 1:
                c = self.client.post(
                    f"/api/v1/stories/{slug}/chapters/2/", {}, format="json"
                )
                self.assertEqual(c.status_code, 200, c.content)
                self.assertTrue(c.json()["saved"])
                again = self.client.post(
                    f"/api/v1/stories/{slug}/chapters/2/", {}, format="json"
                )
                self.assertEqual(again.json()["chapter"]["order"], 2)
            # Second visitor: the library answers, no more model calls.
            with mock.patch.object(providers, "complete") as none:
                r2 = self.tell()
            none.assert_not_called()
            self.assertEqual(r2.status_code, 200)
            self.assertEqual(r2.json()["slug"], slug)
        self.assertEqual(Story.objects.filter(narrator="house").count(), 1)

    def test_chapter_out_of_range_and_unknown_story(self):
        slug = self.tell().json()["slug"]
        self.assertEqual(
            self.client.post(
                f"/api/v1/stories/{slug}/chapters/99/", {}, format="json"
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.post(
                "/api/v1/stories/nope/chapters/1/", {}, format="json"
            ).status_code,
            404,
        )

    def test_byok_telling_is_saved_for_everyone_and_the_key_goes_nowhere(self):
        secret = "sk-SECRET-VALUE-123456"
        records = []

        class Grab(logging.Handler):
            def emit(self, record):
                records.append(record.getMessage())

        h = Grab()
        logging.getLogger().addHandler(h)
        try:
            with (
                mock.patch.dict("os.environ", {"OPENROUTER_API_KEY": ""}),
                mock.patch.object(
                    providers, "complete", side_effect=self._good_for_packet()
                ) as call,
            ):
                r = self.client.post(
                    "/api/v1/stories/tell/",
                    {
                        "subject_ref": self.ref,
                        "narrator": {"provider": "openai", "model": "gpt-4o-mini"},
                    },
                    format="json",
                    HTTP_X_HG_NARRATOR_KEY=secret,
                )
        finally:
            logging.getLogger().removeHandler(h)
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()["narrator"], "byok")
        self.assertEqual(call.call_args.args[2], secret)  # used for the call
        story = Story.objects.get()
        blob = json.dumps(list(Story.objects.values()), default=str)
        for place in (
            blob,
            r.content.decode(),
            " ".join(records),
            str(cache._cache) if hasattr(cache, "_cache") else "",
        ):
            self.assertNotIn(secret, place)
        # Anyone else now gets the saved telling without a key.
        again = self.tell()
        self.assertEqual(again.json()["slug"], story.slug)

    def test_provider_errors_are_translated_and_the_key_is_not_echoed(self):
        secret = "sk-LEAK-ME-987654"

        class Boom(Exception):
            status_code = 401

            def __str__(self):
                return f"Incorrect API key provided: {secret}"

        with mock.patch.object(providers, "_openai", side_effect=Boom()):
            r = self.client.post(
                "/api/v1/stories/tell/",
                {"subject_ref": self.ref, "narrator": {"provider": "openai"}},
                format="json",
                HTTP_X_HG_NARRATOR_KEY=secret,
            )
        self.assertEqual(r.status_code, 401)
        self.assertEqual(r.json()["code"], "bad_key")
        self.assertNotIn(secret, r.content.decode())
        self.assertEqual(Story.objects.count(), 0)

    def test_unknown_provider_or_model_is_refused_before_any_call(self):
        for narrator in (
            {"provider": "evil"},
            {"provider": "openai", "model": "../x y"},
        ):
            with mock.patch.object(providers, "complete") as call:
                r = self.client.post(
                    "/api/v1/stories/tell/",
                    {"subject_ref": self.ref, "narrator": narrator},
                    format="json",
                    HTTP_X_HG_NARRATOR_KEY="k",
                )
            self.assertEqual(r.status_code, 400)
            call.assert_not_called()

    def test_providers_endpoint_lists_house_state_and_prices(self):
        with mock.patch.dict("os.environ", {"OPENROUTER_API_KEY": ""}):
            r = self.client.get("/api/v1/stories/providers/")
        self.assertEqual(r.status_code, 200)
        self.assertFalse(r.json()["house"]["available"])
        ids = {p["id"] for p in r.json()["providers"]}
        self.assertTrue({"openai", "anthropic", "gemini", "openrouter"} <= ids)

    def test_check_needs_a_key_and_lists_models(self):
        no = self.client.post(
            "/api/v1/stories/narrator/check/", {"provider": "openai"}, format="json"
        )
        self.assertEqual(no.status_code, 401)
        with mock.patch.object(providers, "list_models", return_value=["gpt-4o-mini"]):
            ok = self.client.post(
                "/api/v1/stories/narrator/check/",
                {"provider": "openai"},
                format="json",
                HTTP_X_HG_NARRATOR_KEY="k",
            )
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(ok.json()["models"][0]["id"], "gpt-4o-mini")
        self.assertGreater(ok.json()["estimate_per_story_usd"], 0)

    def test_branch_gets_an_opening_line_and_parent_link(self):
        parent = self.client.post(
            "/api/v1/stories/tell/", {"subject_ref": self.ref}, format="json"
        ).json()
        ps = Story.objects.get(slug=parent["slug"])
        ps.packet["facts"].append(
            {
                "id": "f99",
                "s": self.ref,
                "p": "commissioned_by",
                "dir": "out",
                "o": "hg-person-77",
                "o_label": "Some Founder",
                "o_class": "Person",
                "when": "",
                "confidence": "certain",
                "sources": [],
            }
        )
        child = Story(subject_ref="hg-person-77", subject_label="Some Founder")
        line = service.opening_line(ps, child, "commissioned_by")
        self.assertEqual(
            line,
            f"You heard that {ps.subject_label} was commissioned by Some Founder. "
            "This is the story of Some Founder.",
        )

    def test_model_calls_are_throttled(self):
        from rest_framework.throttling import SimpleRateThrottle

        other = ArchitecturalStructure.objects.create(
            name="Other Temple", access_tier="public", construction_date="1800"
        )
        rates = {**SimpleRateThrottle.THROTTLE_RATES, "assistant_anon": "1/min"}
        with (
            mock.patch.dict(SimpleRateThrottle.THROTTLE_RATES, rates),
            mock.patch.object(
                providers, "complete", side_effect=self._good_for_packet()
            ),
        ):
            hdr = {"HTTP_X_HG_NARRATOR_KEY": "k"}
            n = {"provider": "openai"}
            a = self.client.post(
                "/api/v1/stories/tell/",
                {"subject_ref": self.ref, "narrator": n},
                format="json",
                **hdr,
            )
            b = self.client.post(
                "/api/v1/stories/tell/",
                {"subject_ref": f"hg-structure-{other.pk}", "narrator": n},
                format="json",
                **hdr,
            )
        self.assertEqual(a.status_code, 201)
        self.assertEqual(b.status_code, 429)

    def _multi_beat_story(self):
        return Story.objects.create(
            slug="multi",
            subject_ref="hg-monument-1",
            subject_label="Nyatapola",
            subject_class="Monument",
            facts_hash="h",
            prompt_version=narrate.PROMPT_VERSION,
            narrator="house",
            packet=PACKET,
            plan={
                "lens": "default",
                "length": "standard",
                "gaps": [],
                "beats": [
                    {
                        "beat": "identity",
                        "title": "What it is",
                        "kind": "identity",
                        "facts": ["f1"],
                    },
                    {
                        "beat": "making",
                        "title": "Who made it",
                        "kind": "people",
                        "facts": ["f2"],
                    },
                    {
                        "beat": "belief",
                        "title": "Who it is for",
                        "kind": "belief",
                        "facts": ["f3"],
                    },
                ],
            },
        )

    def test_later_chapters_are_worded_on_demand_and_saved_once(self):
        story = self._multi_beat_story()
        reply = json.dumps(
            {
                "title": "t",
                "sentences": [
                    {
                        "text": "{{hg-person-2|Bhupatindra Malla}} commissioned it.",
                        "facts": ["f2"],
                    }
                ],
            }
        )
        env = {**HOUSE_ENV, "STORY_HOUSE_DAILY_USD": "1"}
        with (
            mock.patch.dict("os.environ", env),
            mock.patch.object(
                providers, "complete", return_value=completion(reply)
            ) as call,
        ):
            a = self.client.post(
                f"/api/v1/stories/{story.slug}/chapters/2/", {}, format="json"
            )
            b = self.client.post(
                f"/api/v1/stories/{story.slug}/chapters/2/", {}, format="json"
            )
        self.assertEqual(call.call_count, 1)
        self.assertTrue(a.json()["saved"])
        self.assertEqual(a.json()["chapter"]["narrator"], "house")
        self.assertEqual(
            b.json()["chapter"]["segments"], a.json()["chapter"]["segments"]
        )
        self.assertEqual(story.chapters.count(), 1)

    def test_spent_budget_gives_a_template_chapter_that_is_not_saved(self):
        story = self._multi_beat_story()
        with (
            mock.patch.dict("os.environ", {**HOUSE_ENV, "STORY_HOUSE_DAILY_USD": "0"}),
            mock.patch.object(providers, "complete") as call,
        ):
            r = self.client.post(
                f"/api/v1/stories/{story.slug}/chapters/3/", {}, format="json"
            )
        call.assert_not_called()
        self.assertFalse(r.json()["saved"])
        self.assertEqual(r.json()["chapter"]["narrator"], "template")
        self.assertEqual(story.chapters.count(), 0)

    def test_chapters_past_the_house_cap_are_not_worded_by_the_house(self):
        story = self._multi_beat_story()
        story.plan["beats"] = story.plan["beats"] * 3  # 9 beats
        story.save()
        n = narrate.HOUSE_CHAPTER_CAP + 1
        url = f"/api/v1/stories/{story.slug}/chapters/{n}/"
        env = {**HOUSE_ENV, "STORY_HOUSE_DAILY_USD": "1"}
        with (
            mock.patch.dict("os.environ", env),
            mock.patch.object(providers, "complete") as call,
        ):
            r = self.client.post(
                url,
                {},
                format="json",
            )
        call.assert_not_called()
        self.assertFalse(r.json()["saved"])


@override_settings(ASSISTANT_REQUIRE_SHARED_CACHE=False)
class MaintenanceTest(APITestCase):
    def setUp(self):
        cache.clear()
        self.obj = ArchitecturalStructure.objects.create(
            name="Upkeep Temple", access_tier="public", construction_date="1702"
        )
        self.ref = f"hg-structure-{self.obj.pk}"

    def test_changed_facts_stale_it_and_unpublished_withdraws_it(self):
        from apps.stories import maintenance

        with mock.patch.dict("os.environ", {"OPENROUTER_API_KEY": ""}):
            story, _ = service.tell(self.ref)
        self.assertEqual(maintenance.refresh_stories().stale, 0)
        self.obj.construction_date = "1710"
        self.obj.save()
        self.assertEqual(maintenance.refresh_stories().stale, 1)
        story.refresh_from_db()
        self.assertEqual(story.status, "stale")
        # A stale story still plays, labelled.
        r = self.client.get(f"/api/v1/stories/{story.slug}/")
        self.assertTrue(r.json()["stale"])

    def test_a_record_made_restricted_is_withdrawn_and_hidden(self):
        from apps.stories import maintenance

        with mock.patch.dict("os.environ", {"OPENROUTER_API_KEY": ""}):
            story, _ = service.tell(self.ref)
        self.obj.access_tier = "restricted"
        self.obj.save()
        self.assertEqual(maintenance.refresh_stories().withdrawn, 1)
        self.assertEqual(
            self.client.get(f"/api/v1/stories/{story.slug}/").status_code, 404
        )

    def test_pretell_stops_when_the_house_cannot_speak(self):
        from apps.stories import maintenance

        with mock.patch.dict("os.environ", {"OPENROUTER_API_KEY": ""}):
            self.assertEqual(maintenance.pretell(5), 0)


@override_settings(ASSISTANT_REQUIRE_SHARED_CACHE=False)
class ChoiceAndUsageTest(APITestCase):
    def setUp(self):
        cache.clear()
        self.obj = ArchitecturalStructure.objects.create(
            name="Choice Temple", access_tier="public", construction_date="1702"
        )
        self.ref = f"hg-structure-{self.obj.pk}"

    def test_template_choice_makes_no_model_call_even_with_a_house_narrator(self):
        env = {**HOUSE_ENV, "STORY_HOUSE_DAILY_USD": "1"}
        with (
            mock.patch.dict("os.environ", env),
            mock.patch.object(providers, "complete") as call,
        ):
            r = self.client.post(
                "/api/v1/stories/tell/",
                {"subject_ref": self.ref, "narrator": {"provider": "template"}},
                format="json",
            )
        call.assert_not_called()
        self.assertEqual(r.json()["narrator"], "template")

    def test_plan_carries_the_prompt_for_browser_tellings(self):
        r = self.client.get("/api/v1/stories/plan/", {"subject_ref": self.ref})
        p = r.json()["prompt"]
        self.assertEqual(p["version"], narrate.PROMPT_VERSION)
        self.assertIn("Reply with JSON only", p["system"])
        self.assertEqual(p["max_tokens"], narrate.MAX_CHAPTER_TOKENS)

    def test_a_byok_telling_reports_what_it_cost(self):
        def fake(
            provider, model, key, system, user, max_tokens, base_url=None, lens_note=""
        ):
            fid = json.loads(user)["facts"][0]["id"]
            return completion(
                json.dumps(
                    {
                        "title": "t",
                        "sentences": [
                            {"text": "Choice Temple is a place.", "facts": [fid]}
                        ],
                    }
                ),
                cost=0.0123,
            )

        with (
            mock.patch.dict("os.environ", {"OPENROUTER_API_KEY": ""}),
            mock.patch.object(providers, "complete", side_effect=fake),
        ):
            r = self.client.post(
                "/api/v1/stories/tell/",
                {"subject_ref": self.ref, "narrator": {"provider": "openai"}},
                format="json",
                HTTP_X_HG_NARRATOR_KEY="k",
            )
        self.assertAlmostEqual(r.json()["cost_usd"], 0.0123, places=4)


class PlanTemplateTest(APITestCase):
    def test_plan_includes_the_plain_telling(self):
        obj = ArchitecturalStructure.objects.create(
            name="Plan Temple", access_tier="public", construction_date="1702"
        )
        r = self.client.get(
            "/api/v1/stories/plan/", {"subject_ref": f"hg-structure-{obj.pk}"}
        )
        chapters = r.json()["template"]
        self.assertEqual(len(chapters), len(r.json()["plan"]["beats"]))
        self.assertTrue(chapters[0]["segments"])
