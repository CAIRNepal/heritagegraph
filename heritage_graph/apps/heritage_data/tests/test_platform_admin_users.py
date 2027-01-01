"""The user directory behind /platform-admin/users."""

from apps.heritage_data.models import ReviewerRole
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.test import TestCase
from rest_framework.test import APIClient

User = get_user_model()
USERS = "/data/api/platform-admin/users/"
ROLES = "/data/api/reviewer-roles/"
ASSIGN = f"{ROLES}assign/"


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
        for name in ("Contributors", "Reviewers", "Moderators"):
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

    def test_summary_counts_match_the_filters(self):
        self.lapsed.groups.add(Group.objects.get(name="Reviewers"))
        self.assertIn(APIClient().get(f"{USERS}summary/").status_code, (401, 403))
        self.assertEqual(
            self.client_for(self.expert).get(f"{USERS}summary/").status_code, 403
        )
        client = self.client_for(self.curator)
        with self.assertNumQueries(1):
            counts = client.get(f"{USERS}summary/").data
        self.assertEqual(counts.pop("all"), User.objects.count())
        self.assertEqual(counts, {name: len(self.names(name)) for name in counts})
        self.assertEqual(self.names("leftover"), {"lapsed"})
        found = client.get(f"{USERS}summary/", {"search": "lapsed"}).data
        self.assertEqual((found["all"], found["staff"]), (1, 0))

    def test_list_queries_do_not_grow_with_reviewers(self):
        from django.db import connection
        from django.test.utils import CaptureQueriesContext

        client = self.client_for(self.staff)
        with CaptureQueriesContext(connection) as before:
            client.get(USERS)
        for n in range(4):
            extra = User.objects.create_user(
                username=f"more{n}", email=f"more{n}@example.test"
            )
            ReviewerRole.objects.create(
                user=extra, role="expert_curator", assigned_by=self.curator
            )
        with self.assertNumQueries(len(before)):
            client.get(USERS)


class ReviewerRoleChangeTests(TestCase):
    """Access changes, their group sync and the lockout guards, on every route."""

    @classmethod
    def setUpTestData(cls):
        cls.reviewers = Group.objects.get_or_create(name="Reviewers")[0]
        cls.moderators = Group.objects.get_or_create(name="Moderators")[0]

        def user(name, role=None, **extra):
            account = User.objects.create_user(
                username=name, email=f"{name}@example.test", **extra
            )
            if role:
                ReviewerRole.objects.create(user=account, role=role)
                account.groups.add(cls.reviewers)
                if role != "community_reviewer":
                    account.groups.add(cls.moderators)
            return account

        cls.staff = user("staffer", is_staff=True)
        cls.curator = user("curator", "expert_curator")
        cls.expert = user("expert", "domain_expert")
        cls.plain = user("plain")

    def client_for(self, user):
        client = APIClient()
        # Fetched again: the cached reviewer_role would hide a change.
        client.force_authenticate(User.objects.get(pk=user.pk))
        return client

    def role_url(self, user, suffix=""):
        return f"{ROLES}{ReviewerRole.objects.get(user=user).pk}/{suffix}"

    def groups(self, user):
        return set(user.groups.values_list("name", flat=True))

    def lowering_requests(self, client, user):
        """Every route that can take the curator role away from ``user``."""
        url = self.role_url(user)
        return {
            "revoke": client.post(f"{url}revoke/"),
            "assign": client.post(
                ASSIGN,
                {"user_id": str(user.pk), "role": "community_reviewer"},
                format="json",
            ),
            "patch role": client.patch(url, {"role": "domain_expert"}, format="json"),
            "patch active": client.patch(url, {"is_active": False}, format="json"),
            "put": client.put(
                url, {"role": "expert_curator", "is_active": False}, format="json"
            ),
            "delete": client.delete(url),
        }

    def test_revoke_needs_a_role_manager(self):
        url = self.role_url(self.expert, "revoke/")
        self.assertIn(APIClient().post(url).status_code, (401, 403))
        for user in (self.plain, self.expert):
            self.assertEqual(self.client_for(user).post(url).status_code, 403)
        self.assertTrue(ReviewerRole.objects.get(user=self.expert).is_active)
        self.assertEqual(self.client_for(self.staff).post(url).status_code, 200)

    def test_revoke_closes_access_and_assign_restores_it(self):
        client = self.client_for(self.curator)
        ReviewerRole.objects.filter(user=self.expert).update(expertise_areas=["ritual"])
        res = client.post(self.role_url(self.expert, "revoke/"))
        self.assertFalse(res.data["is_active"])
        self.assertEqual(self.groups(self.expert), set())

        res = client.post(
            ASSIGN,
            {"user_id": str(self.expert.pk), "role": "domain_expert"},
            format="json",
        )
        self.assertEqual(res.status_code, 200)
        role = ReviewerRole.objects.get(user=self.expert)
        self.assertTrue(role.is_active)
        self.assertEqual(role.expertise_areas, ["ritual"])
        self.assertEqual(role.assigned_by, self.curator)
        self.assertEqual(self.groups(self.expert), {"Reviewers", "Moderators"})

    def test_revoke_clears_groups_left_by_an_earlier_removal(self):
        ReviewerRole.objects.filter(user=self.expert).update(is_active=False)
        res = self.client_for(self.curator).post(self.role_url(self.expert, "revoke/"))
        self.assertEqual(res.status_code, 200)
        self.assertEqual(self.groups(self.expert), set())

    def test_groups_follow_every_route(self):
        client = self.client_for(self.curator)
        url = self.role_url(self.expert)
        client.patch(url, {"role": "community_reviewer"}, format="json")
        self.assertEqual(self.groups(self.expert), {"Reviewers"})
        client.patch(url, {"is_active": False}, format="json")
        self.assertEqual(self.groups(self.expert), set())
        client.patch(url, {"role": "domain_expert", "is_active": True}, format="json")
        self.assertEqual(self.groups(self.expert), {"Reviewers", "Moderators"})
        self.assertEqual(client.delete(url).status_code, 204)
        self.assertEqual(self.groups(self.expert), set())
        self.assertFalse(ReviewerRole.objects.filter(user=self.expert).exists())

    def test_nobody_lowers_their_own_role(self):
        # A second curator, so this is about "self" and not about the last one.
        ReviewerRole.objects.filter(user=self.expert).update(role="expert_curator")
        client = self.client_for(self.curator)
        for route, res in self.lowering_requests(client, self.curator).items():
            with self.subTest(route):
                self.assertEqual(res.status_code, 403)
                self.assertIn("your own", res.data["detail"])
        role = ReviewerRole.objects.get(user=self.curator)
        self.assertEqual((role.role, role.is_active), ("expert_curator", True))
        self.assertEqual(self.groups(self.curator), {"Reviewers", "Moderators"})

    def test_last_curator_stays(self):
        client = self.client_for(self.staff)
        # A curator whose account is closed cannot step in.
        closed = User.objects.create_user(
            username="closed", email="closed@example.test", is_active=False
        )
        ReviewerRole.objects.create(user=closed, role="expert_curator")
        for route, res in self.lowering_requests(client, self.curator).items():
            with self.subTest(route):
                self.assertEqual(res.status_code, 409)
                self.assertIn("only active expert curator", res.data["detail"])

        ReviewerRole.objects.filter(user=self.expert).update(role="expert_curator")
        res = client.post(self.role_url(self.curator, "revoke/"))
        self.assertEqual(res.status_code, 200)

    def test_own_expertise_can_still_change(self):
        res = self.client_for(self.curator).patch(
            self.role_url(self.curator), {"expertise_areas": ["ritual"]}, format="json"
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["expertise_areas"], ["ritual"])

    def test_lock_is_reported_to_the_ui(self):
        def lock(viewer, target):
            row = self.client_for(viewer).get(f"{USERS}{target.pk}/").data
            return row["reviewer_role"]["lock"]

        self.assertEqual(lock(self.curator, self.curator), "self")
        self.assertEqual(lock(self.staff, self.curator), "last_curator")
        self.assertIsNone(lock(self.curator, self.expert))

    def test_post_to_the_collection_is_refused_clearly(self):
        body = {"role": "domain_expert"}
        res = self.client_for(self.curator).post(ROLES, body, format="json")
        self.assertEqual(res.status_code, 405)
        self.assertIn("assign", res.data["detail"])
        res = self.client_for(self.plain).post(ROLES, body, format="json")
        self.assertEqual(res.status_code, 403)
