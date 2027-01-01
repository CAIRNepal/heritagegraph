"""Who may read review flags, and which records may be flagged."""

from apps.heritage_data.models import CulturalEntity, ReviewerRole, ReviewFlag
from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase

URL = "/api/v1/data/review-flags/"


class ReviewFlagAccessTest(APITestCase):
    def setUp(self):
        make = get_user_model().objects.create_user
        self.author, self.reporter, self.other, self.reviewer = (
            make(username=name, email=f"{name}@example.org", password="x")
            for name in ("author", "reporter", "other", "reviewer")
        )
        ReviewerRole.objects.create(user=self.reviewer, role="community_reviewer")
        self.public = self.record("accepted")
        self.flag = ReviewFlag.objects.create(
            entity=self.public,
            flagged_by=self.reporter,
            flag_type="sensitive_content",
            reason="Names a living person",
        )

    def record(self, status):
        return CulturalEntity.objects.create(
            name=f"{status} record",
            category="monument",
            contributor=self.author,
            status=status,
        )

    def ids(self, user):
        self.client.force_authenticate(user)
        body = self.client.get(URL).json()
        return [row["id"] for row in body.get("results", body)] if user else body

    def test_reviewers_see_every_flag_and_reporters_their_own(self):
        self.assertEqual(len(self.ids(self.reviewer)), 1)
        self.assertEqual(len(self.ids(self.reporter)), 1)
        self.assertEqual(self.ids(self.other), [])

    def test_another_persons_flag_cannot_be_opened(self):
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.get(f"{URL}{self.flag.pk}/").status_code, 404)

    def test_anonymous_is_refused(self):
        self.client.force_authenticate(None)
        self.assertIn(self.client.get(URL).status_code, (401, 403))

    def test_only_a_readable_record_can_be_flagged(self):
        self.client.force_authenticate(self.other)
        for record, expected in ((self.public, 201), (self.record("draft"), 400)):
            response = self.client.post(
                URL,
                {"entity": str(record.pk), "flag_type": "other", "reason": "x"},
                format="json",
            )
            self.assertEqual(response.status_code, expected, response.content)
