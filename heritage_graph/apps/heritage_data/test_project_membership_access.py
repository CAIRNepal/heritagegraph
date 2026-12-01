"""Project membership never grants access to private or restricted records (#95, A).

Covers every project path that carries record data: the project detail's entity
list, the project entity endpoint, the project graph and the assertion history,
for anonymous callers, non-members, members, owners, the record's contributor,
reviewers and staff. Also pins decision B: owners see member usernames, not emails.

Run:
    cd heritage_graph
    DJANGO_ENV=development python manage.py test apps.heritage_data.test_project_membership_access
"""

from __future__ import annotations

from apps.cidoc_data.models import HeritageAssertion, Person
from apps.heritage_data.models import (
    CulturalEntity,
    Project,
    ProjectEntity,
    ProjectMembership,
    ReviewerRole,
)
from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from django.test import TestCase
from rest_framework.test import APIClient

User = get_user_model()
SECRET = "SECRET-PRIVATE-RECORD"


def _user(name, **kw):
    return User.objects.create_user(
        username=name, email=f"{name}@example.com", password="x", **kw
    )


class ProjectAccessBase(TestCase):
    visibility = "public"

    def setUp(self):
        self.anon = APIClient()
        self.contributor = _user("contributor")
        self.project_owner = _user("projectowner")
        self.member = _user("projectmember")
        self.outsider = _user("outsider")
        self.reviewer = _user("reviewer")
        ReviewerRole.objects.create(user=self.reviewer, role="community_reviewer")
        self.staff = _user("staffer", is_staff=True)

        self.project = Project.objects.create(
            slug="proj",
            title="Proj",
            owner=self.project_owner,
            visibility=self.visibility,
        )
        ProjectMembership.objects.create(
            project=self.project, user=self.member, role="editor"
        )
        ProjectMembership.objects.create(
            project=self.project, user=self.project_owner, role="owner"
        )
        self.public_person = Person.objects.create(
            name="Public Person", status="accepted", visibility="public"
        )
        self.private_person = Person.objects.create(
            name=SECRET, status="accepted", visibility="private"
        )
        ct = ContentType.objects.get_for_model(Person)
        self.links = {}
        for person, name in (
            (self.public_person, "Public Person"),
            (self.private_person, SECRET),
        ):
            wrapper = CulturalEntity.objects.create(
                name=name,
                status="accepted",
                category="other",
                contributor=self.contributor,
                cidoc_content_type=ct,
                cidoc_object_id=person.pk,
            )
            self.links[name] = ProjectEntity.objects.create(
                project=self.project, entity=wrapper, added_by=self.project_owner
            )
            HeritageAssertion.objects.create(
                content_type=ct,
                object_id=person.pk,
                asserted_property="name",
                asserted_value=name,
                reconciliation_status="accepted",
                confidence="certain",
                project_id=self.project.pk,
                contributed_by=str(self.contributor.pk),
            )

    def client_for(self, user):
        client = APIClient()
        client.force_authenticate(user)
        return client

    def entity_names(self, client):
        resp = client.get(f"/data/projects/{self.project.slug}/entities/")
        self.assertEqual(resp.status_code, 200, resp.content[:300])
        body = resp.json()
        rows = body["results"] if isinstance(body, dict) else body
        return {r["entity_name"] for r in rows}

    def graph_labels(self, client):
        resp = client.get(f"/data/projects/{self.project.slug}/graph/")
        self.assertEqual(resp.status_code, 200, resp.content[:300])
        return {n["label"] for n in resp.json()["nodes"]}

    def history_values(self, client):
        resp = client.get(
            "/data/project-assertion-history/", {"project_slug": self.project.slug}
        )
        self.assertEqual(resp.status_code, 200, resp.content[:300])
        return {r["asserted_value"] for r in resp.json()["results"]}


class ProjectPathsHidePrivateRecordsTests(ProjectAccessBase):
    BOTH = {"Public Person", SECRET}
    ONLY_PUBLIC = {"Public Person"}

    def test_entity_endpoint_for_members_owner_and_outsiders(self):
        for user in (self.member, self.project_owner, self.outsider):
            with self.subTest(user=user.username):
                self.assertEqual(
                    self.entity_names(self.client_for(user)), self.ONLY_PUBLIC
                )

    def test_entity_endpoint_for_reviewer_and_staff(self):
        # Reviewers and staff reach private records through the central policy,
        # not through project membership.
        for user in (self.reviewer, self.staff):
            with self.subTest(user=user.username):
                self.assertEqual(self.entity_names(self.client_for(user)), self.BOTH)

    def test_the_contributor_who_is_also_a_member_sees_their_own_record(self):
        ProjectMembership.objects.create(
            project=self.project, user=self.contributor, role="editor"
        )
        self.assertEqual(
            self.entity_names(self.client_for(self.contributor)), self.BOTH
        )

    def test_project_detail_entity_list(self):
        for user, expected in (
            (self.member, self.ONLY_PUBLIC),
            (self.project_owner, self.ONLY_PUBLIC),
            (self.reviewer, self.BOTH),
        ):
            with self.subTest(user=user.username):
                resp = self.client_for(user).get(f"/data/projects/{self.project.slug}/")
                self.assertEqual(resp.status_code, 200, resp.content[:300])
                names = {e["entity_name"] for e in resp.json()["entities"]}
                self.assertEqual(names, expected)

    def test_project_graph(self):
        for user in (self.member, self.project_owner):
            with self.subTest(user=user.username):
                self.assertEqual(
                    self.graph_labels(self.client_for(user)), self.ONLY_PUBLIC
                )
        self.assertEqual(self.graph_labels(self.client_for(self.reviewer)), self.BOTH)

    def test_assertion_history(self):
        for user in (self.member, self.project_owner):
            with self.subTest(user=user.username):
                self.assertEqual(
                    self.history_values(self.client_for(user)), self.ONLY_PUBLIC
                )
        self.assertEqual(self.history_values(self.client_for(self.staff)), self.BOTH)

    def test_a_member_cannot_open_the_private_wrapper_by_id(self):
        wrapper = self.links[SECRET].entity
        resp = self.client_for(self.member).get(
            f"/data/cultural-entities/{wrapper.entity_id}/"
        )
        self.assertEqual(resp.status_code, 404)

    def test_publishing_the_record_makes_it_appear_for_members(self):
        self.private_person.visibility = "public"
        self.private_person.save(update_fields=["visibility"])
        self.assertEqual(self.entity_names(self.client_for(self.member)), self.BOTH)


class PrivateProjectTests(ProjectAccessBase):
    visibility = "private"

    def test_membership_still_unlocks_the_project_but_not_private_records(self):
        self.assertEqual(
            self.entity_names(self.client_for(self.member)), {"Public Person"}
        )

    def test_a_non_member_cannot_open_a_private_project(self):
        resp = self.client_for(self.outsider).get(
            f"/data/projects/{self.project.slug}/"
        )
        self.assertEqual(resp.status_code, 404)


class OwnerSeesUsernamesNotEmailsTests(ProjectAccessBase):
    def test_owner_sees_member_usernames_but_no_emails(self):
        resp = self.client_for(self.project_owner).get(
            f"/data/projects/{self.project.slug}/"
        )
        self.assertEqual(resp.status_code, 200, resp.content[:300])
        body = resp.content.decode()
        self.assertNotIn("projectmember@example.com", body)
        self.assertIn("projectmember", body)

    def test_a_user_sees_their_own_email(self):
        resp = self.client_for(self.member).get(f"/data/projects/{self.project.slug}/")
        body = resp.content.decode()
        self.assertIn("projectmember@example.com", body)
        self.assertNotIn("projectowner@example.com", body)

    def test_staff_may_see_emails(self):
        resp = self.client_for(self.staff).get(f"/data/projects/{self.project.slug}/")
        self.assertIn(b"projectmember@example.com", resp.content)

    def test_anonymous_sees_no_emails(self):
        resp = self.anon.get(f"/data/projects/{self.project.slug}/")
        self.assertNotIn(b"@example.com", resp.content)
