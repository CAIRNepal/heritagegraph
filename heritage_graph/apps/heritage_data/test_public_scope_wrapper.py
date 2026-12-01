"""The wrapper layer is not more public than the record it wraps; emails stay private (#95).

``CulturalEntity`` wrappers, their revisions, activities, history and fork tree carry
the whole record JSON, so they follow the typed record's visibility. Email addresses
are only ever shown to platform staff and to the person they belong to.

Run:
    cd heritage_graph
    DJANGO_ENV=development python manage.py test apps.heritage_data.test_public_scope_wrapper
"""

from __future__ import annotations

from apps.cidoc_data.models import Person
from apps.heritage_data.models import (
    CulturalEntity,
    Organization,
    OrganizationMembership,
    Project,
    ProjectEntity,
    ProjectMembership,
    ReviewerRole,
    Revision,
)
from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from django.test import TestCase
from rest_framework.test import APIClient

User = get_user_model()
SECRET = "SECRET-PRIVATE-RECORD"
OWNER_EMAIL = "owner@example.com"


def _user(name, **kw):
    return User.objects.create_user(
        username=name, email=f"{name}@example.com", password="x", **kw
    )


class WrapperBase(TestCase):
    def setUp(self):
        self.anon = APIClient()
        self.owner = _user("owner")
        self.other = _user("other")
        self.reviewer = _user("reviewer")
        ReviewerRole.objects.create(user=self.reviewer, role="community_reviewer")
        self.staff = _user("staffer", is_staff=True)

        self.pub_person = Person.objects.create(
            name="Public Person", status="accepted", visibility="public"
        )
        self.priv_person = Person.objects.create(
            name=SECRET, status="accepted", visibility="private"
        )
        self.public_wrapper = self._wrapper(self.pub_person, "Public Person")
        self.private_wrapper = self._wrapper(self.priv_person, SECRET)
        self.standalone = CulturalEntity.objects.create(
            name="Standalone Entity",
            status="accepted",
            category="other",
            contributor=self.owner,
        )

    def _wrapper(self, person, name):
        wrapper = CulturalEntity.objects.create(
            name=name,
            status="accepted",
            category="other",
            contributor=self.owner,
            cidoc_content_type=ContentType.objects.get_for_model(Person),
            cidoc_object_id=person.pk,
        )
        Revision.objects.create(
            entity=wrapper,
            data={"name": name},
            revision_number=1,
            created_by=self.owner,
        )
        return wrapper

    def client_for(self, user):
        client = APIClient()
        client.force_authenticate(user)
        return client

    def ids(self, client, path, **params):
        resp = client.get(path, params)
        self.assertEqual(resp.status_code, 200, resp.content[:300])
        body = resp.json()
        rows = body["results"] if isinstance(body, dict) else body
        return {str(r.get("entity_id") or r.get("entity") or r.get("id")) for r in rows}


class WrapperFollowsRecordVisibilityTests(WrapperBase):
    def test_anonymous_list_hides_a_wrapper_whose_record_is_private(self):
        ids = self.ids(self.anon, "/data/cultural-entities/")
        self.assertIn(str(self.public_wrapper.entity_id), ids)
        self.assertIn(
            str(self.standalone.entity_id), ids, "unlinked entities are unaffected"
        )
        self.assertNotIn(str(self.private_wrapper.entity_id), ids)

    def test_anonymous_detail_of_a_private_records_wrapper_is_404(self):
        resp = self.anon.get(
            f"/data/cultural-entities/{self.private_wrapper.entity_id}/"
        )
        self.assertEqual(resp.status_code, 404)
        self.assertNotIn(SECRET.encode(), resp.content)

    def test_revisions_and_activities_follow_the_record(self):
        for path in ("/data/revisions/", "/data/activities/"):
            resp = self.anon.get(path)
            self.assertEqual(resp.status_code, 200, path)
            self.assertNotIn(SECRET.encode(), resp.content, path)

    def test_another_member_is_treated_like_anonymous(self):
        ids = self.ids(self.client_for(self.other), "/data/cultural-entities/")
        self.assertNotIn(str(self.private_wrapper.entity_id), ids)

    def test_the_contributor_still_sees_their_own_work(self):
        # Existing contract: a contributor's own non-public work shows with all=1.
        ids = self.ids(self.client_for(self.owner), "/data/cultural-entities/", all="1")
        self.assertIn(str(self.private_wrapper.entity_id), ids)

    def test_staff_list_and_reviewer_detail_still_work(self):
        ids = self.ids(self.client_for(self.staff), "/data/cultural-entities/")
        self.assertIn(str(self.private_wrapper.entity_id), ids)
        detail = self.client_for(self.reviewer).get(
            f"/data/cultural-entities/{self.private_wrapper.entity_id}/"
        )
        self.assertEqual(detail.status_code, 200, detail.content[:300])

    def test_filtering_by_contributor_cannot_widen_the_public_set(self):
        ids = self.ids(
            self.anon, "/data/cultural-entities/", contributor=str(self.owner.id)
        )
        self.assertNotIn(str(self.private_wrapper.entity_id), ids)

    def test_publishing_the_record_makes_the_wrapper_visible(self):
        self.priv_person.visibility = "public"
        self.priv_person.save(update_fields=["visibility"])
        ids = self.ids(self.anon, "/data/cultural-entities/")
        self.assertIn(str(self.private_wrapper.entity_id), ids)

    def test_unpublishing_the_record_hides_the_wrapper_again(self):
        self.pub_person.visibility = "private"
        self.pub_person.save(update_fields=["visibility"])
        ids = self.ids(self.anon, "/data/cultural-entities/")
        self.assertNotIn(str(self.public_wrapper.entity_id), ids)


class ForkLineageTests(WrapperBase):
    def test_a_fork_tree_does_not_reveal_a_hidden_root_or_sibling(self):
        child = CulturalEntity.objects.create(
            name="Public Child",
            status="accepted",
            category="other",
            contributor=self.owner,
            parent_entity=self.private_wrapper,
            root_entity=self.private_wrapper,
            cidoc_content_type=ContentType.objects.get_for_model(Person),
            cidoc_object_id=self.pub_person.pk,
        )
        hidden_sibling = CulturalEntity.objects.create(
            name=f"{SECRET} sibling",
            status="accepted",
            category="other",
            contributor=self.owner,
            parent_entity=self.private_wrapper,
            root_entity=self.private_wrapper,
            cidoc_content_type=ContentType.objects.get_for_model(Person),
            cidoc_object_id=self.priv_person.pk,
        )

        resp = self.anon.get(f"/data/cultural-entities/{child.entity_id}/lineage/")

        self.assertEqual(resp.status_code, 200, resp.content[:300])
        body = resp.json()
        self.assertEqual(
            body["entity_id"], str(child.entity_id), "tree starts at the asked entity"
        )
        self.assertNotIn(SECRET.encode(), resp.content)
        self.assertNotIn(str(hidden_sibling.entity_id).encode(), resp.content)


class ForkTreeShapeTests(WrapperBase):
    """Hidden roots, descendants and siblings in a fork tree."""

    def _node(self, name, person, parent=None, root=None):
        return CulturalEntity.objects.create(
            name=name,
            status="accepted",
            category="other",
            contributor=self.owner,
            parent_entity=parent,
            root_entity=root,
            cidoc_content_type=ContentType.objects.get_for_model(Person),
            cidoc_object_id=person.pk,
        )

    def _lineage(self, client, entity):
        resp = client.get(f"/data/cultural-entities/{entity.entity_id}/lineage/")
        self.assertEqual(resp.status_code, 200, resp.content[:300])
        return resp

    def _names(self, node):
        found = [node["name"]]
        for child in node.get("children", []):
            found += self._names(child)
        return found

    def test_hidden_descendants_of_a_visible_node_are_omitted(self):
        root = self._node("Tree Root", self.pub_person)
        child = self._node("Tree Child", self.pub_person, root, root)
        self._node(f"{SECRET} grandchild", self.priv_person, child, root)

        names = self._names(self._lineage(self.anon, root).json())

        self.assertEqual(names, ["Tree Root", "Tree Child"])

    def test_a_visible_leaf_under_a_hidden_middle_node_is_not_reachable(self):
        root = self._node("Tree Root", self.pub_person)
        middle = self._node(f"{SECRET} middle", self.priv_person, root, root)
        self._node("Orphaned Leaf", self.pub_person, middle, root)

        resp = self._lineage(self.anon, root)

        self.assertEqual(self._names(resp.json()), ["Tree Root"])
        self.assertNotIn(SECRET.encode(), resp.content)

    def test_reviewers_and_the_contributor_see_the_whole_tree(self):
        root = self._node("Tree Root", self.pub_person)
        middle = self._node(f"{SECRET} middle", self.priv_person, root, root)
        self._node("Leaf", self.pub_person, middle, root)

        for user in (self.reviewer, self.owner):
            with self.subTest(user=user.username):
                names = self._names(self._lineage(self.client_for(user), root).json())
                self.assertEqual(len(names), 3)

    def test_the_tree_is_identical_to_the_entity_endpoints_visibility(self):
        """Everything the lineage shows, the caller could also open directly."""
        root = self._node("Tree Root", self.pub_person)
        shown = self._node("Shown Child", self.pub_person, root, root)
        hidden = self._node(f"{SECRET} child", self.priv_person, root, root)

        names = self._names(self._lineage(self.anon, root).json())

        self.assertIn(shown.name, names)
        self.assertEqual(
            self.anon.get(f"/data/cultural-entities/{hidden.entity_id}/").status_code,
            404,
        )
        self.assertNotIn(hidden.name, names)


class ProjectEntityListTests(WrapperBase):
    def setUp(self):
        super().setUp()
        self.project_owner = _user("projectowner")
        self.member = _user("projectmember")
        self.project = Project.objects.create(
            slug="mixed", title="Mixed", owner=self.project_owner, visibility="public"
        )
        ProjectMembership.objects.create(
            project=self.project, user=self.member, role="editor"
        )
        for wrapper in (self.public_wrapper, self.private_wrapper):
            ProjectEntity.objects.create(
                project=self.project, entity=wrapper, added_by=self.project_owner
            )

    def _entity_names(self, client):
        resp = client.get(f"/data/projects/{self.project.slug}/")
        self.assertEqual(resp.status_code, 200, resp.content[:300])
        return {e["entity_name"] for e in resp.json()["entities"]}

    def test_a_public_project_does_not_list_a_private_records_entity(self):
        names = self._entity_names(self.anon)
        self.assertEqual(names, {"Public Person"})

    def test_a_non_member_sees_the_same_as_anonymous(self):
        self.assertEqual(
            self._entity_names(self.client_for(self.other)), {"Public Person"}
        )

    def test_project_membership_alone_does_not_reveal_a_private_records_entity(self):
        # Decision A (#95) supersedes the earlier "members keep seeing" rule.
        for user in (self.member, self.project_owner):
            with self.subTest(user=user.username):
                self.assertEqual(
                    self._entity_names(self.client_for(user)), {"Public Person"}
                )


class EmailPrivacyTests(WrapperBase):
    def setUp(self):
        super().setUp()
        self.org = Organization.objects.create(name="Test Org", owner=self.owner)
        OrganizationMembership.objects.create(
            user=self.owner, organization=self.org, role="admin"
        )
        OrganizationMembership.objects.create(
            user=self.other, organization=self.org, role="member"
        )
        self.project = Project.objects.create(
            slug="open-project",
            title="Open Project",
            owner=self.owner,
            visibility="public",
        )
        ProjectMembership.objects.create(
            project=self.project, user=self.other, role="editor"
        )

    def test_anonymous_cannot_list_organization_members(self):
        resp = self.anon.get(f"/data/organizations/{self.org.pk}/members/")
        self.assertIn(resp.status_code, (401, 403))
        self.assertNotIn(b"@example.com", resp.content)

    def test_a_public_project_exposes_no_member_or_owner_emails(self):
        resp = self.anon.get(f"/data/projects/{self.project.slug}/")
        self.assertEqual(resp.status_code, 200, resp.content[:300])
        self.assertNotIn(b"@example.com", resp.content)
        self.assertIn(b"owner", resp.content, "usernames are still shown")

    # The organization endpoints crash on an unrelated `member_count` annotation
    # before they reach the serializer, so the email rule is tested on it directly.
    def _members(self, viewer):
        from apps.heritage_data.serializers import OrganizationMemberSerializer
        from django.contrib.auth.models import AnonymousUser
        from rest_framework.test import APIRequestFactory

        request = APIRequestFactory().get("/")
        request.user = viewer if viewer is not None else AnonymousUser()
        memberships = self.org.members.select_related("user")
        data = OrganizationMemberSerializer(
            memberships, many=True, context={"request": request}
        ).data
        return {m["username"]: m for m in data}

    def test_org_members_have_no_emails_for_anonymous(self):
        self.assertTrue(all("email" not in m for m in self._members(None).values()))

    def test_another_member_does_not_get_other_peoples_emails(self):
        by_name = self._members(self.other)
        self.assertNotIn("email", by_name["owner"])
        self.assertEqual(
            by_name["other"].get("email"), "other@example.com", "your own is yours"
        )

    def test_staff_still_see_emails(self):
        by_name = self._members(self.staff)
        self.assertEqual(
            {m["email"] for m in by_name.values()}, {OWNER_EMAIL, "other@example.com"}
        )

    def test_a_serializer_without_a_request_never_shows_an_email(self):
        from apps.heritage_data.serializers import OrganizationMemberSerializer

        data = OrganizationMemberSerializer(self.org.members.all(), many=True).data
        self.assertTrue(all("email" not in m for m in data))
