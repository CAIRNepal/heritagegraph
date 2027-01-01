"""Anonymous and non-reviewers are refused on every endpoint."""

import uuid

from apps.heritage_data.models import ReviewDecision

from .base import BASE, SupportTestCase

ENDPOINTS = [
    ("get", ""),
    ("post", "interest/"),
    ("delete", "interest/"),
    ("get", "experts/"),
    ("post", "escalations/"),
    ("get", "claims/"),
    ("put", "claims/"),
    ("get", "reasons/"),
    ("post", "settlement/"),
    ("post", "follow/"),
    ("delete", "follow/"),
]


class AccessTest(SupportTestCase):
    def _all(self, entity):
        decision = self.decision(entity, self.first, "escalate")
        for method, tail in ENDPOINTS:
            yield method, self.url(entity, tail)
        yield "get", f"{BASE}assigned/"
        yield "put", f"{BASE}decisions/{decision.pk}/reason/"

    def test_anonymous_is_refused_everywhere(self):
        for method, url in self._all(self.record()):
            response = getattr(self.client, method)(url)
            self.assertEqual(response.status_code, 401, f"{method} {url}")

    def test_a_non_reviewer_is_refused_everywhere_even_the_contributor(self):
        for method, url in self._all(self.record()):
            for user in (self.member, self.author):
                response = getattr(self.as_(user), method)(url)
                self.assertEqual(response.status_code, 403, f"{method} {url}")
        self.assertEqual(ReviewDecision.objects.count(), 1)

    def test_a_draft_or_unknown_record_is_not_found(self):
        draft = self.record(status="draft")
        self.assertEqual(self.as_(self.first).get(self.url(draft)).status_code, 404)
        missing = f"{BASE}{uuid.uuid4()}/"
        self.assertEqual(self.client.get(missing).status_code, 404)
