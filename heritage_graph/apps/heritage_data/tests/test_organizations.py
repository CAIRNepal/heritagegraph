"""Organization endpoints end to end (#106): member_count + email privacy."""

from __future__ import annotations

from apps.heritage_data.models import Organization, OrganizationMembership
from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

User = get_user_model()
ORGS = "/data/organizations/"


def _user(name, **kw):
    return User.objects.create_user(
        username=name, email=f"{name}@example.com", password="x", **kw
    )


class OrganizationEndpointTests(TestCase):
    def setUp(self):
        self.owner = _user("owner")
        self.member = _user("member")
        self.staff = _user("staffer", is_staff=True)
        self.org = Organization.objects.create(name="Org A", owner=self.owner)
        OrganizationMembership.objects.create(
            user=self.owner, organization=self.org, role="admin"
        )
        OrganizationMembership.objects.create(
            user=self.member, organization=self.org, role="member"
        )

    def client_for(self, user=None):
        c = APIClient()
        if user:
            c.force_authenticate(user)
        return c

    def rows(self, resp):
        body = resp.json()
        return body["results"] if isinstance(body, dict) and "results" in body else body

    def test_list_returns_member_count(self):
        resp = self.client_for().get(ORGS)
        self.assertEqual(resp.status_code, 200, resp.content[:300])
        self.assertEqual(self.rows(resp)[0]["member_count"], 2)

    def test_detail_returns_member_count_and_members(self):
        resp = self.client_for().get(f"{ORGS}{self.org.pk}/")
        self.assertEqual(resp.status_code, 200, resp.content[:300])
        body = resp.json()
        self.assertEqual(body["member_count"], 2)
        self.assertEqual({m["username"] for m in body["members"]}, {"owner", "member"})

    def test_members_endpoint_works(self):
        resp = self.client_for(self.member).get(f"{ORGS}{self.org.pk}/members/")
        self.assertEqual(resp.status_code, 200, resp.content[:300])
        self.assertEqual(len(resp.json()), 2)

    def test_my_organizations_works(self):
        resp = self.client_for(self.member).get(f"{ORGS}my_organizations/")
        self.assertEqual(resp.status_code, 200, resp.content[:300])
        self.assertEqual(resp.json()[0]["member_count"], 2)

    def test_member_count_property_without_annotation(self):
        self.assertEqual(Organization.objects.get(pk=self.org.pk).member_count, 2)

    def _emails(self, client):
        body = client.get(f"{ORGS}{self.org.pk}/").json()
        detail = {m["username"]: m.get("email") for m in body["members"]}
        resp = client.get(f"{ORGS}{self.org.pk}/members/")
        if resp.status_code != 200:  # the members action requires login
            return (detail,)
        return (detail, {m["username"]: m.get("email") for m in resp.json()})

    def test_members_endpoint_requires_login(self):
        resp = self.client_for().get(f"{ORGS}{self.org.pk}/members/")
        self.assertIn(resp.status_code, (401, 403))

    def test_anonymous_sees_no_emails(self):
        for emails in self._emails(self.client_for()):
            self.assertEqual(set(emails.values()), {None})

    def test_owner_sees_usernames_but_not_members_emails(self):
        for emails in self._emails(self.client_for(self.owner)):
            self.assertEqual(set(emails), {"owner", "member"})
            self.assertEqual(emails["member"], None)
            self.assertEqual(emails["owner"], "owner@example.com")  # own email

    def test_member_sees_only_their_own_email(self):
        for emails in self._emails(self.client_for(self.member)):
            self.assertEqual(emails["member"], "member@example.com")
            self.assertEqual(emails["owner"], None)

    def test_staff_sees_emails(self):
        for emails in self._emails(self.client_for(self.staff)):
            self.assertEqual(emails["member"], "member@example.com")
            self.assertEqual(emails["owner"], "owner@example.com")

    def test_join_response_hides_nobody_elses_email(self):
        newbie = _user("newbie")
        resp = self.client_for(newbie).post(f"{ORGS}{self.org.pk}/join/")
        self.assertEqual(resp.status_code, 201, resp.content[:300])
        self.assertEqual(resp.json()["email"], "newbie@example.com")
