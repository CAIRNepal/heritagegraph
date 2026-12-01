"""Anonymous leakage matrix for assertions, identity clusters and revisions (#95).

The central publication policy decides what a caller may see of a record; these
surfaces describe records, so they must not show more than the record does. In
particular contributor identity (``contributed_by`` can be an email address) is never
returned to anyone but the contributor and reviewers.

Run:
    cd heritage_graph
    DJANGO_ENV=development python manage.py test apps.cidoc_data.test_public_scope_leakage
"""

from __future__ import annotations

from apps.cidoc_data.identity_constants import IDENTITY_SAME_REFERENT_PROPERTY
from apps.cidoc_data.models import (
    ArchitecturalStructure,
    EntityCluster,
    HeritageAssertion,
    Person,
    PersonRevision,
)
from apps.heritage_data.models import ReviewerRole
from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from django.test import TestCase
from rest_framework.test import APIClient

User = get_user_model()

OWNER_EMAIL = "owner@example.com"
SECRET = "SECRET-PRIVATE-NAME"


def _user(name, **kw):
    return User.objects.create_user(
        username=name, email=f"{name}@example.com", password="x", **kw
    )


def _person(name, **kw):
    kw.setdefault("status", "accepted")
    return Person.objects.create(name=name, **kw)


def _assertion(subject, *, content="a claim", obj=None, **kw):
    kw.setdefault("reconciliation_status", "accepted")
    kw.setdefault("contributed_by", OWNER_EMAIL)
    extra = {}
    if obj is not None:
        extra = {
            "object_content_type": ContentType.objects.get_for_model(obj),
            "object_object_id": obj.pk,
        }
    return HeritageAssertion.objects.create(
        content_type=ContentType.objects.get_for_model(subject),
        object_id=subject.pk,
        assertion_content=content,
        asserted_property=kw.pop("asserted_property", "note"),
        asserted_value="v",
        confidence="likely",
        **extra,
        **kw,
    )


def _member(cluster, subject):
    return _assertion(
        subject,
        content=f"member of {cluster.canonical_label}",
        asserted_property=IDENTITY_SAME_REFERENT_PROPERTY,
        entity_cluster=cluster,
    )


class LeakageBase(TestCase):
    def setUp(self):
        self.anon = APIClient()
        self.owner = _user("owner")
        self.other = _user("other")
        self.reviewer = _user("reviewer")
        ReviewerRole.objects.create(user=self.reviewer, role="community_reviewer")
        self.public = _person("Public Person", visibility="public")
        self.public2 = _person("Public Person Two", visibility="public")
        self.private = _person(SECRET, visibility="private")

    def as_user(self, user):
        client = APIClient()
        client.force_authenticate(user)
        return client

    def assertNoEmail(self, response):
        self.assertNotIn(OWNER_EMAIL.encode(), response.content, response.content[:300])


class AssertionLeakageTests(LeakageBase):
    def setUp(self):
        super().setUp()
        self.visible = _assertion(self.public, content="visible claim")
        self.about_private = _assertion(self.private, content="claim about secret")
        self.pending = _assertion(
            self.public, content="pending claim", reconciliation_status="pending"
        )
        self.private_object = _assertion(
            self.public, content="links to a secret", obj=self.private
        )
        self.test_seed = _assertion(
            self.public, content="seeded", contributed_by="test-seed"
        )

    def _ids(self, client, **params):
        resp = client.get("/cidoc/assertions/", params)
        self.assertEqual(resp.status_code, 200, resp.content[:300])
        return {row["id"] for row in resp.json()["results"]}

    def test_anonymous_sees_only_accepted_assertions_about_public_records(self):
        self.assertEqual(self._ids(self.anon), {str(self.visible.id)})

    def test_filters_cannot_widen_what_anonymous_sees(self):
        for params in (
            {"status": "pending"},
            {"entity_type": "person", "entity_id": self.private.pk},
            {"entity_id": self.private.pk},
        ):
            with self.subTest(params=params):
                ids = self._ids(self.anon, **params)
                self.assertTrue(ids <= {str(self.visible.id)})

    def test_retrieve_of_a_hidden_assertion_is_404(self):
        for hidden in (self.about_private, self.pending, self.private_object):
            resp = self.anon.get(f"/cidoc/assertions/{hidden.id}/")
            self.assertEqual(resp.status_code, 404, hidden.assertion_content)

    def test_contributor_email_is_never_returned_to_anonymous(self):
        resp = self.anon.get("/cidoc/assertions/")
        self.assertNoEmail(resp)
        row = next(r for r in resp.json()["results"] if r["id"] == str(self.visible.id))
        self.assertEqual(row["contributed_by"], "")
        self.assertNoEmail(self.anon.get(f"/cidoc/assertions/{self.visible.id}/"))

    def test_another_member_does_not_see_the_email_either(self):
        resp = self.as_user(self.other).get("/cidoc/assertions/")
        self.assertNoEmail(resp)
        self.assertEqual(
            {r["id"] for r in resp.json()["results"]}, {str(self.visible.id)}
        )

    def test_the_contributor_sees_their_own_assertions_and_identity(self):
        client = self.as_user(self.owner)
        # Their contributed_by is their email: they may see it, including pending.
        owner_assertion = _assertion(
            self.public,
            content="mine",
            contributed_by="owner@example.com",
            reconciliation_status="pending",
        )
        resp = client.get(f"/cidoc/assertions/{owner_assertion.id}/")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["contributed_by"], OWNER_EMAIL)

    def test_reviewers_see_everything_with_contributor(self):
        resp = self.as_user(self.reviewer).get("/cidoc/assertions/")
        ids = {r["id"] for r in resp.json()["results"]}
        for a in (self.visible, self.about_private, self.pending, self.private_object):
            self.assertIn(str(a.id), ids)
        row = next(r for r in resp.json()["results"] if r["id"] == str(self.visible.id))
        self.assertEqual(row["contributed_by"], OWNER_EMAIL)

    def test_nested_assertions_in_a_public_record_are_filtered_and_redacted(self):
        structure = ArchitecturalStructure.objects.create(
            name="Public Stupa", status="accepted", visibility="public"
        )
        _assertion(structure, content="shown")
        _assertion(structure, content="pending one", reconciliation_status="pending")
        _assertion(structure, content="about secret", obj=self.private)

        resp = self.anon.get(f"/cidoc/contribute/structures/{structure.id}/")

        self.assertEqual(resp.status_code, 200, resp.content[:300])
        contents = {a["assertion_content"] for a in resp.json()["assertions"]}
        self.assertEqual(contents, {"shown"})
        self.assertNoEmail(resp)
        self.assertNotIn(SECRET.encode(), resp.content)


class ClusterAndIdentityLeakageTests(LeakageBase):
    def setUp(self):
        super().setUp()
        self.open_cluster = EntityCluster.objects.create(
            canonical_label="Open Cluster", type_scope="person"
        )
        _member(self.open_cluster, self.public)
        _member(self.open_cluster, self.public2)
        self.mixed_cluster = EntityCluster.objects.create(
            canonical_label=f"{SECRET} alias", type_scope="person"
        )
        _member(self.mixed_cluster, self.public)
        _member(self.mixed_cluster, self.private)
        self.empty_cluster = EntityCluster.objects.create(
            canonical_label="No Members", type_scope="person"
        )

    def test_anonymous_lists_only_clusters_whose_members_are_all_public(self):
        resp = self.anon.get("/cidoc/entity-clusters/")
        self.assertEqual(resp.status_code, 200, resp.content[:300])
        ids = {r["id"] for r in resp.json()["results"]}
        self.assertEqual(ids, {str(self.open_cluster.id)})
        self.assertNotIn(SECRET.encode(), resp.content)

    def test_a_hidden_cluster_is_404_and_so_are_its_sub_resources(self):
        for suffix in ("", "members/"):
            resp = self.anon.get(
                f"/cidoc/entity-clusters/{self.mixed_cluster.id}/{suffix}"
            )
            self.assertEqual(resp.status_code, 404, suffix)

    def test_members_of_a_visible_cluster_are_listed_without_leaking_titles(self):
        resp = self.anon.get(f"/cidoc/entity-clusters/{self.open_cluster.id}/members/")
        self.assertEqual(resp.status_code, 200)
        titles = {m["display_title"] for m in resp.json()["members"]}
        self.assertEqual(titles, {"Public Person", "Public Person Two"})

    def test_cluster_audit_trail_is_for_reviewers_only(self):
        url = f"/cidoc/entity-clusters/{self.open_cluster.id}/audit/"
        self.assertIn(self.anon.get(url).status_code, (401, 403))
        self.assertIn(self.as_user(self.other).get(url).status_code, (401, 403))
        self.assertEqual(self.as_user(self.reviewer).get(url).status_code, 200)

    def test_identity_summary_omits_hidden_clusters_and_contributor(self):
        resp = self.anon.get(
            "/cidoc/identity-summary/",
            {"entity_type": "person", "entity_id": self.public.pk},
        )
        self.assertEqual(resp.status_code, 200, resp.content[:300])
        body = resp.json()
        self.assertEqual(
            {c["cluster_id"] for c in body["clusters"]}, {str(self.open_cluster.id)}
        )
        self.assertNotIn(SECRET.encode(), resp.content)
        self.assertNoEmail(resp)

    def test_identity_summary_of_a_private_record_is_404(self):
        resp = self.anon.get(
            "/cidoc/identity-summary/",
            {"entity_type": "person", "entity_id": self.private.pk},
        )
        self.assertEqual(resp.status_code, 404)
        self.assertNotIn(SECRET.encode(), resp.content)

    def test_reviewers_still_see_the_full_identity_picture(self):
        client = self.as_user(self.reviewer)
        listing = client.get("/cidoc/entity-clusters/")
        self.assertIn(
            str(self.mixed_cluster.id), {r["id"] for r in listing.json()["results"]}
        )
        summary = client.get(
            "/cidoc/identity-summary/",
            {"entity_type": "person", "entity_id": self.private.pk},
        )
        self.assertEqual(summary.status_code, 200)


class PersonRevisionLeakageTests(LeakageBase):
    def setUp(self):
        super().setUp()
        self.rev_public = PersonRevision.objects.create(
            person=self.public,
            snapshot={"name": "Public Person"},
            user=OWNER_EMAIL,
            action="update",
        )
        self.rev_private = PersonRevision.objects.create(
            person=self.private,
            snapshot={"name": SECRET},
            user=OWNER_EMAIL,
            action="create",
        )

    def test_anonymous_sees_revisions_of_public_people_without_the_user(self):
        resp = self.anon.get("/cidoc/person_revisions/")
        self.assertEqual(resp.status_code, 200, resp.content[:300])
        rows = resp.json()["results"] if isinstance(resp.json(), dict) else resp.json()
        self.assertEqual(
            {r["revision_id"] for r in rows}, {self.rev_public.revision_id}
        )
        self.assertIsNone(rows[0]["user"])
        self.assertNotIn(SECRET.encode(), resp.content)
        self.assertNoEmail(resp)

    def test_a_private_persons_revision_is_404_to_anonymous(self):
        resp = self.anon.get(f"/cidoc/person_revisions/{self.rev_private.revision_id}/")
        self.assertEqual(resp.status_code, 404)

    def test_reviewers_see_all_revisions_and_who_made_them(self):
        resp = self.as_user(self.reviewer).get("/cidoc/person_revisions/")
        rows = resp.json()["results"] if isinstance(resp.json(), dict) else resp.json()
        self.assertEqual(
            {r["revision_id"] for r in rows},
            {self.rev_public.revision_id, self.rev_private.revision_id},
        )
        self.assertEqual({r["user"] for r in rows}, {OWNER_EMAIL})
