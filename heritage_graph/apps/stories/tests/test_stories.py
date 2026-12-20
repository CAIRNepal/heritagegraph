from apps.cidoc_data.models import ArchitecturalStructure
from apps.stories import grammar, packet, plan, template, transitions
from apps.stories.models import Story
from django.contrib.auth import get_user_model
from django.core.cache import cache
from rest_framework.test import APIClient, APITestCase

User = get_user_model()


class GrammarTest(APITestCase):
    def test_aliases_resolve_to_grammar_keys(self):
        self.assertEqual(grammar.canonical("took_place_at"), "P7_took_place_at")
        self.assertIsNotNone(grammar.relation("invokes_deity"))
        self.assertIsNone(grammar.relation("not_a_predicate"))
        self.assertFalse(grammar.is_narrative("instance_of"))

    def test_lens_walks_up_to_entity(self):
        self.assertEqual(grammar.arc_for("Pati")[0], "default")
        _, arc = grammar.arc_for("Something unknown")
        self.assertEqual(arc[0], "identity")
        self.assertEqual(
            grammar.arc_for("Architectural structure", "history")[0], "history"
        )
        self.assertEqual(grammar.arc_for("Festival", "history")[0], "default")

    def test_every_lens_beat_exists(self):
        for arcs in grammar.GRAMMAR["lenses"].values():
            for beats in arcs.values():
                for b in beats:
                    self.assertIn(b, grammar.BEATS)


class TemplateTest(APITestCase):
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
                "confidence": "certain",
                "sources": [],
            },
        ],
        "sources": [],
    }

    def test_plan_and_tellings_are_bound_to_facts(self):
        the_plan = plan.build_plan(self.PACKET, "default", "standard")
        beats = [b["beat"] for b in the_plan["beats"]]
        self.assertEqual(beats[0], "identity")
        self.assertIn("belief", beats)
        self.assertIn("making", beats)
        ids = {f["id"] for f in self.PACKET["facts"]}
        chapters = template.tell(self.PACKET, the_plan)
        for c in chapters:
            for seg in c["segments"]:
                if seg["tone"] != "gap":
                    self.assertTrue(seg["facts"])
                    self.assertTrue(set(seg["facts"]) <= ids)

    def test_mention_offsets_point_at_the_label(self):
        chapters = template.tell(
            self.PACKET, plan.build_plan(self.PACKET, "default", "standard")
        )
        seen = 0
        for c in chapters:
            for seg in c["segments"]:
                for m in seg["mentions"]:
                    self.assertEqual(seg["text"][m["start"] : m["end"]], m["label"])
                    seen += 1
        self.assertEqual(seen, 1)  # only the linkable person

    def test_years_are_spoken(self):
        self.assertEqual(template.spoken("in 1702."), "in seventeen oh two.")
        self.assertEqual(template.spoken("in 1850"), "in eighteen fifty")
        self.assertEqual(template.spoken("in 1900"), "in nineteen hundred")
        self.assertEqual(template.spoken("in 2005"), "in two thousand oh five")

    def test_missing_beats_become_gaps(self):
        only_identity = {**self.PACKET, "facts": self.PACKET["facts"][:1]}
        the_plan = plan.build_plan(only_identity, "default", "standard")
        self.assertTrue(the_plan["gaps"])
        last = template.tell(only_identity, the_plan)[-1]
        self.assertEqual(last["segments"][-1]["tone"], "gap")

    def test_hash_ignores_key_order_but_not_content(self):
        a = packet.facts_hash(self.PACKET)
        b = packet.facts_hash(
            {
                "sources": [],
                "facts": self.PACKET["facts"],
                "subject": self.PACKET["subject"],
            }
        )
        self.assertEqual(a, b)
        changed = {**self.PACKET, "facts": self.PACKET["facts"][:2]}
        self.assertNotEqual(a, packet.facts_hash(changed))


class ApiTest(APITestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.public = ArchitecturalStructure.objects.create(
            name="Test Temple",
            access_tier="public",
            construction_date="1702",
            description="A temple used in a test.",
        )
        self.hidden = ArchitecturalStructure.objects.create(
            name="Zleak Hidden", access_tier="restricted"
        )

    def _ref(self, obj):
        return f"hg-structure-{obj.pk}"

    def test_tell_saves_and_reuses(self):
        r = self.client.post(
            "/api/v1/stories/tell/",
            {"subject_ref": self._ref(self.public)},
            format="json",
        )
        self.assertIn(r.status_code, (200, 201), r.content)
        slug = r.json()["slug"]
        self.assertEqual(r.json()["narrator"], "template")
        again = self.client.post(
            "/api/v1/stories/tell/",
            {"subject_ref": self._ref(self.public)},
            format="json",
        )
        self.assertEqual(again.status_code, 200)
        self.assertEqual(again.json()["slug"], slug)
        self.assertEqual(Story.objects.count(), 1)

    def test_hidden_or_unknown_records_are_not_told(self):
        for ref in (self._ref(self.hidden), "hg-structure-999999", "Q99999999"):
            r = self.client.post(
                "/api/v1/stories/tell/", {"subject_ref": ref}, format="json"
            )
            self.assertEqual(r.status_code, 404, ref)
        self.assertNotIn("Zleak", str(Story.objects.all().values()))

    def test_bad_input_is_refused(self):
        for body in (
            {"subject_ref": "../etc/passwd"},
            {"subject_ref": "hg-structure-1", "length": "epic"},
            {"subject_ref": "hg-structure-1", "via_predicate": "bogus"},
            {"subject_ref": "hg-structure-1", "parent": "A B"},
        ):
            r = self.client.post("/api/v1/stories/tell/", body, format="json")
            self.assertEqual(r.status_code, 400, body)

    def test_library_and_detail_are_public_and_published_only(self):
        self.client.post(
            "/api/v1/stories/tell/",
            {"subject_ref": self._ref(self.public)},
            format="json",
        )
        story = Story.objects.get()
        listing = self.client.get("/api/v1/stories/").json()["results"]
        self.assertEqual([s["slug"] for s in listing], [story.slug])
        self.assertEqual(
            self.client.get(f"/api/v1/stories/{story.slug}/").status_code, 200
        )
        transitions.withdraw(story)
        self.assertEqual(
            self.client.get(f"/api/v1/stories/{story.slug}/").status_code, 404
        )
        self.assertEqual(self.client.get("/api/v1/stories/").json()["results"], [])

    def test_plan_saves_nothing(self):
        r = self.client.get(
            "/api/v1/stories/plan/", {"subject_ref": self._ref(self.public)}
        )
        self.assertEqual(r.status_code, 200)
        self.assertIn("facts_hash", r.json())
        self.assertEqual(Story.objects.count(), 0)

    def test_withdraw_needs_a_curator(self):
        self.client.post(
            "/api/v1/stories/tell/",
            {"subject_ref": self._ref(self.public)},
            format="json",
        )
        slug = Story.objects.get().slug
        url = f"/api/v1/stories/{slug}/withdraw/"
        self.assertIn(self.client.post(url).status_code, (401, 403))
        user = User.objects.create_user(username="plain", password="x", email="p@x.org")
        self.client.force_authenticate(user)
        self.assertEqual(self.client.post(url).status_code, 403)
        staff = User.objects.create_user(
            username="staff", password="x", email="s@x.org", is_staff=True
        )
        self.client.force_authenticate(staff)
        self.assertEqual(self.client.post(url).status_code, 200)
        self.assertEqual(self.client.post(url).status_code, 409)

    def test_changed_facts_stale_the_old_telling(self):
        self.client.post(
            "/api/v1/stories/tell/",
            {"subject_ref": self._ref(self.public)},
            format="json",
        )
        old = Story.objects.get()
        self.public.construction_date = "1708"
        self.public.save()
        r = self.client.post(
            "/api/v1/stories/tell/",
            {"subject_ref": self._ref(self.public)},
            format="json",
        )
        self.assertEqual(r.status_code, 201)
        old.refresh_from_db()
        self.assertEqual(old.status, "stale")
        self.assertEqual(Story.objects.filter(status="published").count(), 1)

    def test_play_count(self):
        self.client.post(
            "/api/v1/stories/tell/",
            {"subject_ref": self._ref(self.public)},
            format="json",
        )
        story = Story.objects.get()
        self.assertEqual(
            self.client.post(f"/api/v1/stories/{story.slug}/played/").status_code, 204
        )
        story.refresh_from_db()
        self.assertEqual(story.play_count, 1)
        self.assertEqual(
            self.client.post("/api/v1/stories/nope/played/").status_code, 404
        )


class TransitionTest(APITestCase):
    def test_withdrawn_is_final(self):
        s = Story.objects.create(
            slug="x",
            subject_ref="Q1",
            subject_label="X",
            subject_class="Monument",
            facts_hash="h",
        )
        transitions.withdraw(s)
        with self.assertRaises(transitions.InvalidTransition):
            transitions.publish(s)


class ConfidenceAndCareTest(APITestCase):
    def test_non_certain_facts_are_hedged_with_offsets_kept(self):
        fact = {
            "id": "f1",
            "s": "r",
            "p": "commissioned_by",
            "dir": "out",
            "o": "hg-person-2",
            "o_label": "Bhupatindra Malla",
            "when": "",
            "confidence": "likely",
            "sources": [],
        }
        pk = {
            "subject": {"ref": "r", "label": "Nyatapola", "class": "Monument"},
            "facts": [fact],
            "sources": [],
        }
        seg = template.hedged(template.sentence_for(fact, pk), "likely")
        self.assertTrue(seg["text"].startswith("Records suggest Nyatapola"))
        m = seg["mentions"][0]
        self.assertEqual(seg["text"][m["start"] : m["end"]], "Bhupatindra Malla")

    def test_record_with_care_labels_is_not_narrated(self):
        from apps.stories import service

        obj = ArchitecturalStructure.objects.create(
            name="Sacred",
            access_tier="public",
            care_labels=["https://localcontexts.org/labels/tk-secret-sacred/"],
        )
        with self.assertRaises(service.UnknownSubject):
            service.prepare(f"hg-structure-{obj.pk}", "default", "standard")
