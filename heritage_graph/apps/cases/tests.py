"""Case files: who can read them, and the rules a case must keep (spec 012)."""

import copy
from unittest import mock

from apps.cases import loader
from django.contrib.auth import get_user_model
from django.test import SimpleTestCase
from rest_framework.test import APITestCase

BASE = "/api/v1/cases/"


def tiny_case(**over):
    case = {
        "slug": "tiny",
        "status": "in_review",
        "title": "Tiny",
        "date_label": "1846",
        "place": "Kathmandu",
        "summary": "s",
        "question": "q",
        "sources": [
            {
                "id": s,
                "title": s,
                "author": "x",
                "year": "1880",
                "standpoint": "p",
                "caution": "c",
                "access": "direct",
            }
            for s in ("a", "b")
        ],
        "people": [
            {
                "id": "p",
                "name": "P",
                "role": "r",
                "outcome": "o",
                "citations": [{"source": "a", "locator": "p. 1"}],
            }
        ],
        "sequence": [
            {
                "when": "w",
                "text": "t",
                "citations": [{"source": "a", "locator": "p. 1"}],
            }
        ],
        "claims": [
            {
                "id": "c",
                "text": "t",
                "assessment": "agreed",
                "reason": "r",
                "accounts": [
                    {"source": s, "stance": "supports", "locator": "p. 1", "says": "y"}
                    for s in ("a", "b")
                ],
            }
        ],
        "conclusion": [
            {"text": "t", "citations": [{"source": "a", "locator": "p. 1"}]}
        ],
    }
    case.update(over)
    return case


class CaseAccessTest(APITestCase):
    def setUp(self):
        cases = {
            "tiny": tiny_case(),
            "open": tiny_case(
                slug="open",
                status="published",
                review={"reviewed_by": "R", "reviewed_on": "2026-12-28"},
            ),
        }
        patcher = mock.patch.object(loader, "all_cases", return_value=cases)
        patcher.start()
        self.addCleanup(patcher.stop)
        users = get_user_model().objects
        self.member = users.create_user("m@example.org", username="member")
        self.staff = users.create_user("s@example.org", username="staff", is_staff=True)

    def slugs(self):
        return {c["slug"] for c in self.client.get(BASE).json()["results"]}

    def test_anonymous_and_members_see_published_cases_only(self):
        for user in (None, self.member):
            self.client.force_authenticate(user)
            self.assertEqual(self.slugs(), {"open"})
            self.assertEqual(self.client.get(f"{BASE}open/").status_code, 200)
            self.assertEqual(self.client.get(f"{BASE}tiny/").status_code, 404)

    def test_staff_see_cases_in_review(self):
        self.client.force_authenticate(self.staff)
        self.assertEqual(self.slugs(), {"open", "tiny"})
        self.assertEqual(self.client.get(f"{BASE}tiny/").json()["status"], "in_review")

    def test_missing_case_and_writes_are_refused(self):
        self.assertEqual(self.client.get(f"{BASE}nope/").status_code, 404)
        self.client.force_authenticate(self.staff)
        self.assertEqual(self.client.post(BASE, {}).status_code, 405)


class CaseRulesTest(SimpleTestCase):
    def broken(self, change):
        case = copy.deepcopy(tiny_case())
        change(case)
        with self.assertRaises(loader.CaseError):
            loader.validate(case)

    def test_the_tiny_case_is_valid(self):
        loader.validate(tiny_case())

    def test_publishing_needs_a_named_reviewer(self):
        self.broken(lambda c: c.update(status="published"))

    def test_every_claim_needs_a_known_source(self):
        self.broken(lambda c: c["claims"][0].update(accounts=[]))
        self.broken(lambda c: c["claims"][0]["accounts"][0].update(source="zzz"))
        self.broken(lambda c: c["claims"][0]["accounts"][0].pop("locator"))

    def test_the_assessment_must_match_the_accounts(self):
        self.broken(lambda c: c["claims"][0]["accounts"].pop())
        self.broken(
            lambda c: c["claims"][0]["accounts"][0].update(stance="contradicts")
        )
        self.broken(lambda c: c["claims"][0].update(assessment="contested"))

    def test_a_reported_source_says_where_it_is_reported(self):
        self.broken(lambda c: c["sources"][0].update(access="reported"))

    def test_shipped_cases_are_valid(self):
        loader.all_cases.cache_clear()
        self.assertIn("kot-1846", loader.all_cases())
