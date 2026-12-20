"""Record-level links and highlights (spec 008, D3 and phase 3).

Run:
    cd heritage_graph
    DJANGO_ENV=development python manage.py test apps.assistant.test_record_links
"""

import re
from pathlib import Path
from unittest import mock

from apps.assistant import anchors, stories
from apps.assistant.routes import RECORD_REF_RE, record_route, route_menu
from apps.assistant.services import chat_completion as cc
from apps.assistant.test_security import Base, _turn
from django.test import SimpleTestCase

PATCH = "apps.assistant.services.chat_completion"
CHAT = "/api/v1/assistant/chat/"
LANDING = Path(__file__).resolve().parents[3] / "heritage_graph_landing" / "src"

SOURCES = [
    {"id": "Q1", "type": "graph_monument", "title": "Pashupatinath Temple"},
    {"id": "Q2", "type": "graph_monument", "title": "Pashupati Area Development"},
    {"id": "hg-monument-7", "type": "graph_monument", "title": "Pashupatinath"},
    {"id": "hg-structure-3", "type": "graph_monument", "title": "Kathmandu"},
]


class RecordRouteTests(SimpleTestCase):
    def test_public_surface_links_any_valid_ref(self):
        for ref in ("Q123", "hg-monument-7", "hg-structure-12"):
            r = record_route(ref, "A record", "public")
            self.assertEqual(r.path, f"/heritage/{ref}")
            self.assertEqual(r.route_id, "record")
            self.assertEqual(r.params, (("ref", ref),))

    def test_dashboard_links_only_local_refs_of_known_kinds(self):
        self.assertEqual(
            record_route("hg-monument-7", "X", "dashboard").path, "/records/monument/7"
        )
        self.assertIsNone(record_route("Q123", "X", "dashboard"))
        self.assertIsNone(record_route("hg-structure-3", "X", "dashboard"))

    def test_no_surface_no_link(self):
        self.assertIsNone(record_route("Q123", "X", None))
        self.assertIsNone(record_route("Q123", "X", "elsewhere"))

    def test_a_ref_that_could_carry_a_url_or_path_is_refused(self):
        for bad in (
            "https://evil.test",
            "//evil.test",
            "Q1/../admin",
            "Q1?x=1",
            "hg-monument-7/extra",
            "q123",
            "Q0",
            "",
            None,
            ["Q1"],
        ):
            with self.subTest(ref=bad):
                self.assertIsNone(record_route(bad, "X", "public"))
        self.assertFalse(RECORD_REF_RE.match("Q1\n"))

    def test_the_label_is_trimmed_and_never_empty(self):
        self.assertEqual(record_route("Q1", "  ", "public").label, "this record")
        self.assertEqual(len(record_route("Q1", "x" * 500, "public").label), 120)

    def test_the_model_is_told_about_the_record_form(self):
        self.assertIn("record:<ref>", route_menu())


class PickRecordTests(SimpleTestCase):
    def test_exact_title_beats_a_partial_match(self):
        self.assertEqual(
            cc._pick_record("Pashupatinath", SOURCES)["id"], "hg-monument-7"
        )

    def test_a_whole_phrase_inside_a_title_counts(self):
        self.assertEqual(cc._pick_record("Pashupatinath Temple", SOURCES)["id"], "Q1")

    def test_a_loose_match_is_not_enough(self):
        self.assertIsNone(cc._pick_record("Pashupati", SOURCES[:1]))
        self.assertIsNone(cc._pick_record("Bhaktapur", SOURCES))
        self.assertIsNone(cc._pick_record("  ", SOURCES))

    def test_punctuation_and_case_do_not_matter(self):
        self.assertEqual(cc._pick_record("kathmandu!", SOURCES)["id"], "hg-structure-3")


class StoryRecordTurnTests(SimpleTestCase):
    def setUp(self):
        self.story = stories.get_story("pashupatinath")
        self.msgs = [{"role": "user", "content": "Tell me"}]

    def turn(self, step, sources, surface="public", text="Narration."):
        pos = {"id": self.story.story_id, "step": step}
        with (
            mock.patch(f"{PATCH}.build_graph_context", return_value=("x", sources)),
            mock.patch(f"{PATCH}.model_id_for_tier", return_value="m"),
            mock.patch(f"{PATCH}.openrouter_chat_completion", return_value=(text, {})),
        ):
            return cc.run_assistant_turn(self.msgs, story=pos, surface=surface)

    def test_the_step_links_to_the_record_and_points_at_its_anchors(self):
        r = self.turn(1, SOURCES)
        self.assertEqual(r.route.route_id, "record")
        self.assertEqual(r.route.path, "/heritage/hg-monument-7")
        self.assertEqual(
            [a.anchor_id for a in r.highlights], ["record-title", "record-history"]
        )

    def test_no_clear_record_falls_back_to_the_listing_and_no_highlight(self):
        r = self.turn(1, [SOURCES[1]])
        self.assertEqual(r.route, self.story.step(1).route)
        self.assertEqual(r.highlights, ())

    def test_an_unknown_surface_falls_back_to_the_listing(self):
        r = self.turn(1, SOURCES, surface=None)
        self.assertEqual(r.route, self.story.step(1).route)
        self.assertEqual(r.highlights, ())

    def test_the_dashboard_has_no_anchors_so_it_gets_no_highlights(self):
        r = self.turn(1, SOURCES, surface="dashboard")
        self.assertEqual(r.route.path, "/records/monument/7")
        self.assertEqual(r.highlights, ())

    def test_the_model_cannot_change_the_link(self):
        r = self.turn(1, SOURCES, text="Text\nROUTE: record:Q2")
        self.assertEqual(r.route.path, "/heritage/hg-monument-7")
        self.assertEqual(r.text, "Text")


class ModelChosenRecordTests(SimpleTestCase):
    def reply(self, raw, surface="public", sources=SOURCES):
        with (
            mock.patch(f"{PATCH}.build_graph_context", return_value=("x", sources)),
            mock.patch(f"{PATCH}.model_id_for_tier", return_value="m"),
            mock.patch(f"{PATCH}.openrouter_chat_completion", return_value=(raw, {})),
        ):
            return cc.run_assistant_turn(
                [{"role": "user", "content": "Where is it?"}], surface=surface
            )

    def test_a_ref_from_the_excerpts_is_linked(self):
        r = self.reply("Here.\nSTORY: none\nROUTE: record:Q1")
        self.assertEqual(r.route.path, "/heritage/Q1")
        self.assertEqual(r.route.label, "Pashupatinath Temple")
        self.assertFalse(r.route_miss)

    def test_a_well_formed_ref_that_was_not_retrieved_is_dropped(self):
        r = self.reply("Here.\nSTORY: none\nROUTE: record:Q999")
        self.assertIsNone(r.route)
        self.assertTrue(r.route_miss)

    def test_a_url_in_place_of_a_ref_is_dropped(self):
        r = self.reply("Here.\nSTORY: none\nROUTE: record:https://evil.test")
        self.assertIsNone(r.route)
        self.assertTrue(r.route_miss)

    def test_registered_routes_still_work(self):
        r = self.reply("Here.\nSTORY: none\nROUTE: knowledge.monument")
        self.assertEqual(r.route.path, "/knowledge/monument")


class ActionResponseTests(Base):
    def test_navigate_carries_params_and_highlights_follow(self):
        route = record_route("Q1", "Pashupatinath Temple", "public")
        turn = cc.AssistantTurnResult(
            "Story.",
            route,
            [],
            highlights=(anchors.resolve_anchor("record-where"),),
        )
        with mock.patch("apps.assistant.views.run_assistant_turn", return_value=turn):
            body = self.chat(self.new_session()).json()
        self.assertEqual(
            body["actions"],
            [
                {
                    "type": "navigate",
                    "route_id": "record",
                    "params": {"ref": "Q1"},
                    "path": "/heritage/Q1",
                    "label": "Pashupatinath Temple",
                },
                {
                    "type": "highlight",
                    "anchor_id": "record-where",
                    "label": "Where it is",
                },
            ],
        )
        self.assertEqual(body["nav"], "/heritage/Q1")

    def test_the_surface_in_the_context_reaches_the_turn(self):
        with mock.patch(
            "apps.assistant.views.run_assistant_turn", return_value=_turn()
        ) as run:
            r = self.post(
                CHAT,
                {"message": "hi", "context": {"surface": "public"}},
                token=self.new_session(),
            )
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(run.call_args.kwargs["surface"], "public")

    def test_no_context_means_no_surface(self):
        with mock.patch(
            "apps.assistant.views.run_assistant_turn", return_value=_turn()
        ) as run:
            self.chat(self.new_session())
        self.assertIsNone(run.call_args.kwargs["surface"])


class AnchorRegistryTests(SimpleTestCase):
    def test_lookup_respects_surface_and_rejects_the_unknown(self):
        self.assertIsNotNone(anchors.resolve_anchor("record-where", "public"))
        self.assertIsNone(anchors.resolve_anchor("record-where", "dashboard"))
        self.assertIsNone(anchors.resolve_anchor("#record-where"))
        self.assertIsNone(anchors.resolve_anchor("body > div"))
        self.assertIsNone(anchors.resolve_anchor(None))

    def test_ids_are_plain_slugs_never_selectors(self):
        for a in anchors.ANCHORS_BY_ID.values():
            self.assertRegex(a.anchor_id, r"^[a-z]+(?:-[a-z]+)*$")

    def test_every_story_anchor_is_registered_for_the_public_surface(self):
        for story in stories.all_stories():
            for step in story.steps:
                for a in step.anchors:
                    self.assertIsNotNone(anchors.resolve_anchor(a, "public"), a)

    def test_an_unregistered_story_anchor_is_refused(self):
        from django.core.exceptions import ImproperlyConfigured

        doc = {
            "id": "x",
            "title": "T",
            "summary": "S",
            "steps": [
                {
                    "title": "One",
                    "route_id": "home",
                    "query": "Q",
                    "anchors": ["div.secret"],
                }
            ],
        }
        with self.assertRaises(ImproperlyConfigured):
            stories.parse_story(doc, "t")


class LandingPageAgreesTests(SimpleTestCase):
    """The registry and the landing record page must not drift apart."""

    def setUp(self):
        if not LANDING.is_dir():
            self.skipTest("landing site sources are not present")

    def test_every_public_section_anchor_is_a_section_the_page_renders(self):
        layout = (LANDING / "lib" / "page-layout.ts").read_text(encoding="utf-8")
        keys = set(re.findall(r'key:\s*"([a-z-]+)"', layout))
        where = (LANDING / "components/imdb/sections/WhereSection.tsx").read_text(
            encoding="utf-8"
        )
        keys |= set(re.findall(r'<SectionFrame id="([a-z-]+)"', where))
        for a in anchors.ANCHORS_BY_ID.values():
            if "public" not in a.surfaces or a.anchor_id == "record-title":
                continue
            self.assertIn(a.anchor_id.removeprefix("record-"), keys, a.anchor_id)

    def test_the_page_marks_its_sections_and_its_title(self):
        frame = (LANDING / "components/imdb/sections/SectionFrame.tsx").read_text(
            encoding="utf-8"
        )
        hero = (LANDING / "components/imdb/RecordHero.tsx").read_text(encoding="utf-8")
        self.assertIn("data-hg-anchor={`record-${id}`}", frame)
        self.assertIn('data-hg-anchor="record-title"', hero)
