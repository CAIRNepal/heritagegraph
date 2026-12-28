"""The user directory behind /platform-admin/users."""

from apps.heritage_data.models import ReviewerRole
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.test import TestCase
from rest_framework.test import APIClient

User = get_user_model()
USERS = "/data/api/platform-admin/users/"
ASSIGN = "/data/api/reviewer-roles/assign/"


class PlatformAdminUsersTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        def user(name, **extra):
            return User.objects.create_user(
                username=name, email=f"{name}@example.test", password="x", **extra
            )

        cls.staff = user("staffer", is_staff=True)
        cls.curator = user("curator")
        cls.expert = user("expert")
        cls.lapsed = user("lapsed")
        cls.grouped = user("grouped")
        cls.plain = user("plain")
        cls.closed = user("closed", is_active=False)
        ReviewerRole.objects.create(user=cls.curator, role="expert_curator")
        ReviewerRole.objects.create(
            user=cls.expert, role="domain_expert", expertise_areas=["architecture"]
        )
        ReviewerRole.objects.create(
            user=cls.lapsed, role="expert_curator", is_active=False
        )
        for name in ("Reviewers", "Moderators"):
            cls.grouped.groups.add(Group.objects.get_or_create(name=name)[0])

    def client_for(self, user):
        client = APIClient()
        client.force_authenticate(user)
        return client

    def names(self, access):
        res = self.client_for(self.curator).get(USERS, {"access": access})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["count"], len(res.data["results"]))
        return {row["username"] for row in res.data["results"]}

    def test_only_staff_and_curators_can_list(self):
        self.assertIn(APIClient().get(USERS).status_code, (401, 403))
        self.assertEqual(self.client_for(self.plain).get(USERS).status_code, 403)
        self.assertEqual(self.client_for(self.expert).get(USERS).status_code, 403)
        self.assertEqual(self.client_for(self.staff).get(USERS).status_code, 200)

    def test_access_filter(self):
        # "grouped" is in both groups and must still be listed once.
        self.assertEqual(self.names("reviewer"), {"curator", "expert", "grouped"})
        self.assertEqual(self.names("curator"), {"curator"})
        self.assertEqual(self.names("staff"), {"staffer"})
        self.assertEqual(self.names("inactive"), {"closed"})
        self.assertEqual(len(self.names("nonsense")), User.objects.count())

    def test_changing_the_role_keeps_expertise(self):
        client = self.client_for(self.curator)
        body = {"user_id": str(self.expert.id), "role": "community_reviewer"}
        res = client.post(ASSIGN, body, format="json")
        self.assertEqual(res.status_code, 200)
        role = ReviewerRole.objects.get(user=self.expert)
        self.assertEqual(role.role, "community_reviewer")
        self.assertEqual(role.expertise_areas, ["architecture"])

        client.post(ASSIGN, {**body, "expertise_areas": []}, format="json")
        role.refresh_from_db()
        self.assertEqual(role.expertise_areas, [])

    def test_plain_user_cannot_assign(self):
        body = {"user_id": str(self.plain.id), "role": "expert_curator"}
        res = self.client_for(self.plain).post(ASSIGN, body, format="json")
        self.assertEqual(res.status_code, 403)
