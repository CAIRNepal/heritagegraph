"""Reviewed translation workflow (ADR 0003): nothing is published until a reviewer accepts it.

Seams: the HTTP API. What matters: a suggestion, human or machine, changes
nothing on the record; only another reviewer's acceptance writes it; stale
or invalid suggestions are refused; anonymous and ordinary users cannot decide.
"""

from unittest import mock

from apps.cidoc_data.models import Deity
from django.contrib.auth import get_user_model
from django.test import override_settings
from rest_framework.test import APITestCase

User = get_user_model()
BASE = "/api/v1/translations/suggestions/"


class TranslationReviewTest(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.author = User.objects.create_user("author", password="x")
        cls.other = User.objects.create_user("other", password="x")
        cls.reviewer = User.objects.create_user("reviewer", password="x", is_staff=True)
        cls.reviewer2 = User.objects.create_user("reviewer2", password="x", is_staff=True)
        cls.deity = Deity.objects.create(
            name="Test Deity", description="An old deity.", status="accepted"
        )
        cls.hidden = Deity.objects.create(
            name="Secret", description="Hidden", status="accepted", access_tier="restricted"
        )
        cls.draft = Deity.objects.create(name="Draft", description="Not yet", status="draft")
        cls.ref = f"hg-deity-{cls.deity.pk}"

    def as_user(self, user):
        self.client.force_authenticate(user)

    def suggest(self, **over):
        body = {"ref": self.ref, "slot": "description", "language": "tr", "text": "Eski bir tanrı."}
        body.update(over)
        return self.client.post(BASE, body, format="json")

    # -- suggesting --------------------------------------------------------

    def test_anonymous_cannot_suggest_or_list(self):
        self.assertEqual(self.client.post(BASE, {}, format="json").status_code, 403)
        self.assertEqual(self.client.get(BASE).status_code, 403)

    def test_a_suggestion_waits_and_changes_nothing_on_the_record(self):
        self.as_user(self.author)
        r = self.suggest()
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()["status"], "pending")
        self.assertEqual(r.json()["origin"], "human")
        self.assertEqual(r.json()["source_text"], "An old deity.")
        self.deity.refresh_from_db()
        self.assertEqual(self.deity.translations, {})
        public = self.client.get(f"/api/v1/cidoc/public/records/{self.ref}/").json()
        self.assertEqual(public["translations"], {})

    def test_bad_requests_are_refused_with_a_code(self):
        self.as_user(self.author)
        cases = {
            "bad_slot": {"slot": "name"},
            "bad_language": {"language": "xx"},
            "same_language": {"language": "en"},
            "not_found": {"ref": "hg-deity-999999"},
        }
        for code, over in cases.items():
            r = self.suggest(**over)
            self.assertEqual(r.json().get("code"), code, (code, r.content))

    def test_only_published_public_records_can_be_translated(self):
        self.as_user(self.author)
        for row in (self.hidden, self.draft):
            r = self.suggest(ref=f"hg-deity-{row.pk}")
            self.assertEqual(r.status_code, 404, row.name)

    # -- deciding ----------------------------------------------------------

    def test_ordinary_user_cannot_accept(self):
        self.as_user(self.author)
        sid = self.suggest().json()["id"]
        self.as_user(self.other)
        self.assertEqual(self.client.post(f"{BASE}{sid}/accept/").status_code, 403)

    def test_author_cannot_review_their_own_suggestion_even_as_staff(self):
        self.as_user(self.reviewer)
        sid = self.suggest().json()["id"]
        r = self.client.post(f"{BASE}{sid}/accept/")
        self.assertEqual(r.status_code, 403)
        self.assertEqual(r.json()["code"], "own_suggestion")

    def test_another_reviewer_accepts_and_it_is_published(self):
        self.as_user(self.author)
        sid = self.suggest().json()["id"]
        self.as_user(self.reviewer)
        r = self.client.post(f"{BASE}{sid}/accept/", {"note": "Checked."}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()["status"], "accepted")
        self.assertEqual(r.json()["reviewed_by"], "reviewer")
        self.deity.refresh_from_db()
        self.assertEqual(self.deity.translations, {"description": {"tr": "Eski bir tanrı."}})
        public = self.client.get(f"/api/v1/cidoc/public/records/{self.ref}/").json()
        self.assertEqual(public["translations"], {"description": {"tr": "Eski bir tanrı."}})
        self.assertEqual(public["paragraphs_by_language"]["tr"][0]["text"], "Eski bir tanrı.")

    def test_a_decision_is_final(self):
        self.as_user(self.author)
        sid = self.suggest().json()["id"]
        self.as_user(self.reviewer)
        self.assertEqual(self.client.post(f"{BASE}{sid}/reject/").status_code, 200)
        again = self.client.post(f"{BASE}{sid}/accept/")
        self.assertEqual(again.status_code, 409)
        self.assertEqual(again.json()["code"], "not_pending")
        self.deity.refresh_from_db()
        self.assertEqual(self.deity.translations, {})

    def test_stale_suggestion_is_refused_when_the_source_changed(self):
        self.as_user(self.author)
        sid = self.suggest().json()["id"]
        Deity.objects.filter(pk=self.deity.pk).update(description="A rewritten text.")
        self.as_user(self.reviewer)
        r = self.client.post(f"{BASE}{sid}/accept/")
        self.assertEqual(r.status_code, 409)
        self.assertEqual(r.json()["code"], "source_changed")
        self.deity.refresh_from_db()
        self.assertEqual(self.deity.translations, {})

    def test_accepting_keeps_other_languages(self):
        Deity.objects.filter(pk=self.deity.pk).update(translations={"description": {"ne": "पुरानो देवता"}})
        self.as_user(self.author)
        sid = self.suggest().json()["id"]
        self.as_user(self.reviewer)
        self.client.post(f"{BASE}{sid}/accept/")
        self.deity.refresh_from_db()
        self.assertEqual(
            self.deity.translations["description"], {"ne": "पुरानो देवता", "tr": "Eski bir tanrı."}
        )

    # -- the queue ---------------------------------------------------------

    def test_reviewers_see_the_queue_and_others_only_their_own(self):
        self.as_user(self.author)
        self.suggest()
        self.as_user(self.other)
        self.assertEqual(self.client.get(BASE).json(), [])
        self.as_user(self.author)
        self.assertEqual(len(self.client.get(BASE).json()), 1)
        self.as_user(self.reviewer)
        self.assertEqual(len(self.client.get(BASE).json()), 1)
        self.assertEqual(self.client.get(BASE, {"status": "bogus"}).status_code, 400)

    # -- machine drafts ----------------------------------------------------

    @override_settings(MACHINE_TRANSLATION_MODEL="")
    def test_machine_is_unavailable_without_a_model(self):
        self.as_user(self.author)
        r = self.client.post(
            f"{BASE}machine/", {"ref": self.ref, "slot": "description", "language": "tr"}, format="json"
        )
        self.assertEqual(r.status_code, 503)
        self.assertEqual(r.json()["code"], "machine_unavailable")

    @override_settings(MACHINE_TRANSLATION_MODEL="test/model")
    def test_machine_draft_is_pending_and_never_published(self):
        self.as_user(self.author)
        with mock.patch(
            "apps.assistant.services.openrouter.openrouter_chat_completion",
            return_value=("Eski bir tanrı.", {}),
        ) as call:
            r = self.client.post(
                f"{BASE}machine/",
                {"ref": self.ref, "slot": "description", "language": "tr"},
                format="json",
            )
        self.assertEqual(r.status_code, 201, r.content)
        body = r.json()
        self.assertEqual((body["origin"], body["engine"], body["status"]), ("machine", "test/model", "pending"))
        self.assertEqual(call.call_args.kwargs["user_assistant_messages"][0]["content"], "An old deity.")
        self.deity.refresh_from_db()
        self.assertEqual(self.deity.translations, {})
        # The person who asked for the draft cannot publish it; another reviewer can.
        self.as_user(self.author)
        self.assertEqual(self.client.post(f"{BASE}{body['id']}/accept/").status_code, 403)
        self.as_user(self.reviewer2)
        self.assertEqual(self.client.post(f"{BASE}{body['id']}/accept/").status_code, 200)
        self.deity.refresh_from_db()
        self.assertEqual(self.deity.translations, {"description": {"tr": "Eski bir tanrı."}})

    @override_settings(MACHINE_TRANSLATION_MODEL="test/model")
    def test_machine_failure_is_a_503_and_stores_nothing(self):
        from apps.translation_review.models import TranslationSuggestion

        self.as_user(self.author)
        with mock.patch(
            "apps.assistant.services.openrouter.openrouter_chat_completion",
            side_effect=RuntimeError("boom"),
        ):
            r = self.client.post(
                f"{BASE}machine/",
                {"ref": self.ref, "slot": "description", "language": "tr"},
                format="json",
            )
        self.assertEqual(r.status_code, 503)
        self.assertEqual(TranslationSuggestion.objects.count(), 0)
