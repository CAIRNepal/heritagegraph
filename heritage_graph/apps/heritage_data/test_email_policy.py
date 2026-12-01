"""One email-visibility policy for every serializer (#95, reconciles #107 and #110).

Only platform staff and the user themself see an email address. Anonymous callers,
ordinary users, project owners and organization owners see usernames only.

Run:
    cd heritage_graph
    DJANGO_ENV=development python manage.py test apps.heritage_data.test_email_policy
"""

from __future__ import annotations

from apps.heritage_data.models import (
    Organization,
    OrganizationMembership,
    Project,
    ProjectMembership,
)
from apps.heritage_data.permissions import may_see_user_email, redact_user_email
from django.contrib.auth import get_user_model
from django.contrib.auth.models import AnonymousUser
from django.test import SimpleTestCase, TestCase
from rest_framework.test import APIClient

User = get_user_model()


def _user(name, **kw):
    return User.objects.create_user(
        username=name, email=f"{name}@example.com", password="x", **kw
    )


class PolicyFunctionTests(SimpleTestCase):
    class _U:
        def __init__(self, pk, staff=False, auth=True):
            self.pk, self.is_staff, self.is_authenticated = pk, staff, auth

    def test_rule(self):
        target = self._U(1)
        self.assertFalse(may_see_user_email(None, target))
        self.assertFalse(may_see_user_email(AnonymousUser(), target))
        self.assertFalse(may_see_user_email(self._U(2), target))
        self.assertTrue(may_see_user_email(self._U(1), target), "self")
        self.assertTrue(may_see_user_email(self._U(3, staff=True), target))

    def test_accepts_a_request_like_object(self):
        class Req:
            user = self._U(3, staff=True)

        self.assertTrue(may_see_user_email(Req(), self._U(1)))

    def test_redact_drops_the_key(self):
        self.assertEqual(
            redact_user_email({"email": "x", "a": 1}, None, self._U(1)), {"a": 1}
        )


class EndpointEmailTests(TestCase):
    def setUp(self):
        self.owner = _user("theowner")
        self.member = _user("themember")
        self.other = _user("someoneelse")
        self.staff = _user("thestaff", is_staff=True)
        self.project = Project.objects.create(
            slug="p", title="P", owner=self.owner, visibility="public"
        )
        ProjectMembership.objects.create(
            project=self.project, user=self.owner, role="owner"
        )
        ProjectMembership.objects.create(
            project=self.project, user=self.member, role="editor"
        )
        self.org = Organization.objects.create(name="Org", owner=self.owner)
        OrganizationMembership.objects.create(
            user=self.owner, organization=self.org, role="admin"
        )
        OrganizationMembership.objects.create(
            user=self.member, organization=self.org, role="member"
        )

    def client_for(self, user=None):
        client = APIClient()
        if user is not None:
            client.force_authenticate(user)
        return client

    def bodies(self, user):
        client = self.client_for(user)
        project = client.get("/data/projects/p/").content.decode()
        org = client.get(f"/data/organizations/{self.org.pk}/").content.decode()
        return project, org

    def assertSees(self, user, visible, hidden):
        for surface, body in zip(("project", "organization"), self.bodies(user)):
            for name in visible:
                self.assertIn(f"{name}@example.com", body, f"{surface}: {name}")
            for name in hidden:
                self.assertNotIn(f"{name}@example.com", body, f"{surface}: {name}")
            for name in visible + hidden:
                self.assertIn(name, body, f"{surface} shows the username {name}")

    ALL = ["theowner", "themember"]

    def test_anonymous_sees_no_emails(self):
        self.assertSees(None, [], self.ALL)

    def test_an_ordinary_user_sees_no_one_elses(self):
        self.assertSees(self.other, [], self.ALL)

    def test_the_project_and_organization_owner_sees_only_their_own(self):
        self.assertSees(self.owner, ["theowner"], ["themember"])

    def test_a_member_sees_only_their_own(self):
        self.assertSees(self.member, ["themember"], ["theowner"])

    def test_staff_see_them_all(self):
        self.assertSees(self.staff, self.ALL, [])
