"""The bring-your-own-key context endpoint: a grounded prompt, never a model call.

Run:
    cd heritage_graph
    DJANGO_ENV=development python manage.py test apps.assistant.test_context
"""

from unittest import mock

from apps.assistant import stories
from apps.assistant.routes import story_mode_route
from apps.assistant.services import chat_completion as cc
from apps.assistant.test_security import Base

CONTEXT = "/api/v1/assistant/context/"
PATCH = "apps.assistant.services.chat_completion"
SOURCES = [{"id": "Q42", "type": "monument", "title": "Nyatapola"}]


@mock.patch(f"{PATCH}.openrouter_chat_completion")
class ContextEndpointTests(Base):
    def context(self, token, body):
        return self.post(CONTEXT, body, token=token)

    def test_grounded_prompt_and_route_tables_without_a_model_call(self, llm):
        token = self.new_session()
        with mock.patch(
            f"{PATCH}.build_graph_context", return_value=("Nyatapola text", SOURCES)
        ):
            r = self.context(
                token, {"message": "Nyatapola?", "context": {"surface": "public"}}
            )
        self.assertEqual(r.status_code, 200, r.content)
        body = r.json()
        self.assertIn("Nyatapola text", body["system"])
        self.assertIn("ROUTE:", body["system"])
        self.assertIsNone(body["notice"])
        self.assertEqual(body["sources"], SOURCES)
        self.assertEqual(body["routes"]["stories"]["path"], "/stories")
        self.assertEqual(body["routes"]["record:Q42"]["path"], "/heritage/Q42")
        self.assertEqual(body["routes"]["tell:Q42"]["path"], "/stories?tell=Q42")
        self.assertTrue(body["stories"])
        llm.assert_not_called()

    def test_needs_a_session(self, llm):
        r = self.context(None, {"message": "hi"})
        self.assertEqual(r.status_code, 401)
        llm.assert_not_called()

    def test_counts_against_the_session_budget(self, llm):
        token = self.new_session()
        with mock.patch(f"{PATCH}.build_graph_context", return_value=("x", [])):
            first = self.context(token, {"message": "one"}).json()
            second = self.context(token, {"message": "two"}).json()
        self.assertEqual(
            second["session"]["remaining"], first["session"]["remaining"] - 1
        )

    def test_rejects_a_client_history(self, llm):
        token = self.new_session()
        r = self.context(token, {"messages": [{"role": "user", "content": "hi"}]})
        self.assertEqual(r.status_code, 400)

    def test_story_turn_carries_its_own_actions(self, llm):
        story = stories.all_stories()[0]
        token = self.new_session()
        with mock.patch(f"{PATCH}.build_graph_context", return_value=("x", [])):
            r = self.context(
                token, {"message": "Go on", "story": {"id": story.story_id, "step": 1}}
            )
        body = r.json()
        self.assertEqual(body["story"]["id"], story.story_id)
        # No published record for the step: a notice and the step's listing page.
        self.assertTrue(body["notice"])
        self.assertEqual(body["system"], "")
        self.assertEqual(body["actions"][0]["path"], story.steps[0].route.path)
        self.assertNotIn("routes", body)


class StoryModeRouteTests(Base):
    def test_tell_trailer_needs_a_retrieved_ref(self):
        prepared = cc.PreparedTurn("s", [], SOURCES)
        good = cc.finish_turn("Here.\nSTORY: none\nROUTE: tell:Q42", prepared)
        self.assertEqual(good.route.path, "/stories?tell=Q42")
        bad = cc.finish_turn("Here.\nSTORY: none\nROUTE: tell:Q99", prepared)
        self.assertIsNone(bad.route)
        self.assertTrue(bad.route_miss)

    def test_story_mode_route_checks_the_ref_shape(self):
        self.assertIsNone(story_mode_route("https://evil.example", "x"))
        self.assertIsNone(story_mode_route("Q1&x=1", "x"))
        self.assertEqual(
            story_mode_route("hg-monument-3", "").path, "/stories?tell=hg-monument-3"
        )


class CorsTests(Base):
    def test_browser_may_send_the_session_header(self):
        """A cross-origin widget (the UI on :3000, the API on :8000) is blocked
        unless the preflight allows the session header."""
        for path in ("chat/", "context/", "session/verify/"):
            r = self.client.options(
                f"/api/v1/assistant/{path}",
                HTTP_ORIGIN="http://localhost:3000",
                HTTP_ACCESS_CONTROL_REQUEST_METHOD="POST",
                HTTP_ACCESS_CONTROL_REQUEST_HEADERS="content-type,x-hg-chat-session",
            )
            allowed = r.headers.get("Access-Control-Allow-Headers", "")
            self.assertIn("x-hg-chat-session", allowed, path)
