"""The reviewer dashboard must answer for a reviewer who has a role.

It used to serialize the reviewer role to a dict and then serialize that dict
again; ``UserSerializer`` hides the email from non-staff, so the second pass
raised ``KeyError('email')`` and every reviewer got a 500.

Run:
    cd heritage_graph
    PYTHONUTF8=1 python manage.py test apps.heritage_data.tests.test_reviewer_dashboard
"""

from apps.heritage_data.models import ReviewerRole
from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase

User = get_user_model()
URL = "/api/v1/data/api/reviewer-dashboard/"


class ReviewerDashboardTests(APITestCase):
    def setUp(self):
        self.reviewer = User.objects.create_user(
            username="rev", email="rev@example.com", password="pw"
        )
        ReviewerRole.objects.create(
            user=self.reviewer, role="community_reviewer", is_active=True
        )

    def test_a_reviewer_with_a_role_gets_the_dashboard_not_a_500(self):
        self.client.force_authenticate(self.reviewer)
        r = self.client.get(URL)
        self.assertEqual(r.status_code, 200, r.content)
        role = r.data["reviewer_role"]
        self.assertEqual(role["role"], "community_reviewer")
        self.assertTrue(role["is_active"])
        self.assertEqual(role["user"]["username"], "rev")

    def test_the_role_does_not_reveal_the_email_to_a_non_staff_reviewer(self):
        self.client.force_authenticate(self.reviewer)
        r = self.client.get(URL)
        self.assertNotIn("email", r.data["reviewer_role"]["user"])

    def test_staff_without_a_role_get_the_dashboard_with_no_role(self):
        staff = User.objects.create_user(
            username="st", email="st@example.com", password="pw", is_staff=True
        )
        self.client.force_authenticate(staff)
        r = self.client.get(URL)
        self.assertEqual(r.status_code, 200, r.content)
        self.assertIsNone(r.data["reviewer_role"])

    def test_staff_with_a_role_see_the_email(self):
        staff = User.objects.create_user(
            username="st", email="st@example.com", password="pw", is_staff=True
        )
        ReviewerRole.objects.create(user=staff, role="expert_curator", is_active=True)
        self.client.force_authenticate(staff)
        r = self.client.get(URL)
        self.assertEqual(r.data["reviewer_role"]["user"]["email"], "st@example.com")

    def test_a_contributor_is_refused(self):
        other = User.objects.create_user(username="c", email="c@example.com", password="pw")
        self.client.force_authenticate(other)
        self.assertEqual(self.client.get(URL).status_code, 403)
