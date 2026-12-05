"""Phase 0A containment: DataSource mutation and contributor-controlled workflow.

Real HTTP requests against the DRF routes, asserting both the response and the
stored state (CIDOC row, wrapper CulturalEntity, Revision history).
"""

from apps.cidoc_data.models import DataSource, Person
from apps.cidoc_data.testing_helpers import publish_as_reviewer
from apps.heritage_data.models import CulturalEntity, ReviewerRole, Revision
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.contrib.contenttypes.models import ContentType
from django.test import override_settings
from rest_framework.test import APITestCase

User = get_user_model()

PERSONS = "/api/v1/cidoc/persons/"
SOURCES = "/api/v1/cidoc/data_sources/"


def _make_user(name, **extra):
    return User.objects.create_user(
        username=name, email=f"{name}@example.com", password="pw", **extra
    )


def _wrapper_for(instance):
    ct = ContentType.objects.get_for_model(type(instance))
    return CulturalEntity.objects.get(
        cidoc_content_type=ct, cidoc_object_id=instance.pk
    )


@override_settings(RDF_SYNC_ENABLED=False, CONTRIBUTOR_TERMS_REQUIRED=False)
class DataSourceMutationTest(APITestCase):
    """Finding 2: only the uploader or a privileged user may edit/delete."""

    def setUp(self):
        self.uploader = _make_user("uploader")
        self.other = _make_user("other")
        self.staff = _make_user("staffer", is_staff=True)
        self.superuser = _make_user("root", is_superuser=True)
        self.reviewer = _make_user("reviewer")
        ReviewerRole.objects.create(user=self.reviewer, role="community_reviewer")
        self.moderator = _make_user("moderator")
        self.moderator.groups.add(Group.objects.create(name="Moderators"))
        self.source = DataSource.objects.create(
            name="Original",
            source_type="web",
            contributed_by=self.uploader,
        )
        self.url = f"{SOURCES}{self.source.pk}/"

    def _name(self):
        self.source.refresh_from_db()
        return self.source.name

    def test_anonymous_cannot_mutate(self):
        for resp in (
            self.client.patch(self.url, {"name": "Hacked"}, format="json"),
            self.client.delete(self.url),
        ):
            self.assertIn(resp.status_code, (401, 403))
        self.assertEqual(self._name(), "Original")
        self.assertTrue(DataSource.objects.filter(pk=self.source.pk).exists())

    def test_non_owner_cannot_patch_put_or_delete(self):
        self.client.force_authenticate(user=self.other)
        body = {"name": "Hacked", "source_type": "web"}
        self.assertEqual(
            self.client.patch(self.url, body, format="json").status_code, 403
        )
        self.assertEqual(
            self.client.put(self.url, body, format="json").status_code, 403
        )
        self.assertEqual(self.client.delete(self.url).status_code, 403)
        self.assertEqual(self._name(), "Original")
        self.assertTrue(DataSource.objects.filter(pk=self.source.pk).exists())

    def test_owner_can_patch_and_delete(self):
        self.client.force_authenticate(user=self.uploader)
        resp = self.client.patch(self.url, {"name": "Renamed"}, format="json")
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertEqual(self._name(), "Renamed")
        self.assertEqual(self.client.delete(self.url).status_code, 204)
        self.assertFalse(DataSource.objects.filter(pk=self.source.pk).exists())

    def test_privileged_users_can_patch(self):
        for user in (self.staff, self.superuser, self.reviewer, self.moderator):
            self.client.force_authenticate(user=user)
            resp = self.client.patch(
                self.url, {"name": f"by-{user.username}"}, format="json"
            )
            self.assertEqual(resp.status_code, 200, (user.username, resp.content))
            self.assertEqual(self._name(), f"by-{user.username}")

    def test_privileged_user_can_delete(self):
        self.client.force_authenticate(user=self.staff)
        self.assertEqual(self.client.delete(self.url).status_code, 204)

    def test_legacy_source_without_uploader_is_privileged_only(self):
        orphan = DataSource.objects.create(name="Orphan", source_type="web")
        url = f"{SOURCES}{orphan.pk}/"
        self.client.force_authenticate(user=self.other)
        self.assertEqual(
            self.client.patch(url, {"name": "x"}, format="json").status_code, 403
        )
        self.assertEqual(self.client.delete(url).status_code, 403)
        self.client.force_authenticate(user=self.staff)
        self.assertEqual(
            self.client.patch(url, {"name": "ok"}, format="json").status_code, 200
        )

    def test_sensitive_tier_stays_hidden_from_non_privileged_even_for_owner_mutation(
        self,
    ):
        sensitive = DataSource.objects.create(
            name="Sacred",
            source_type="web",
            access_tier="sensitive_indigenous",
            contributed_by=self.other,
        )
        url = f"{SOURCES}{sensitive.pk}/"
        # Visibility rule unchanged: a plain user (even the uploader) gets 404
        # from the queryset filter, so cannot retrieve-then-mutate.
        self.client.force_authenticate(user=self.other)
        self.assertEqual(self.client.get(url).status_code, 404)
        self.assertEqual(
            self.client.patch(url, {"name": "x"}, format="json").status_code, 404
        )
        self.assertEqual(self.client.delete(url).status_code, 404)
        sensitive.refresh_from_db()
        self.assertEqual(sensitive.name, "Sacred")
        self.client.force_authenticate(user=self.staff)
        self.assertEqual(self.client.get(url).status_code, 200)

    def test_read_and_create_behaviour_unchanged(self):
        # Anonymous and non-owners can still read public sources.
        self.assertEqual(self.client.get(self.url).status_code, 200)
        self.client.force_authenticate(user=self.other)
        self.assertEqual(self.client.get(self.url).status_code, 200)
        self.assertEqual(self.client.get(SOURCES).status_code, 200)
        # Anonymous create still refused; authenticated create still allowed.
        self.client.force_authenticate(user=None)
        resp = self.client.post(
            SOURCES, {"name": "n", "source_type": "web"}, format="json"
        )
        self.assertIn(resp.status_code, (401, 403))
        self.client.force_authenticate(user=self.other)
        resp = self.client.post(
            SOURCES, {"name": "New", "source_type": "web"}, format="json"
        )
        self.assertEqual(resp.status_code, 201, resp.content)
        created = DataSource.objects.get(pk=resp.json()["id"])
        self.assertEqual(created.contributed_by_id, self.other.pk)

    def test_owner_cannot_reassign_uploader(self):
        self.client.force_authenticate(user=self.uploader)
        resp = self.client.patch(
            self.url, {"contributed_by": self.other.pk}, format="json"
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        self.source.refresh_from_db()
        self.assertEqual(self.source.contributed_by_id, self.uploader.pk)


@override_settings(RDF_SYNC_ENABLED=False, CONTRIBUTOR_TERMS_REQUIRED=False)
class WorkflowFieldForgeryTest(APITestCase):
    """Finding 3: status/contributor/protection are not contributor-controlled."""

    def setUp(self):
        self.owner = _make_user("owner")
        self.victim = _make_user("victim")
        self.other = _make_user("other")
        self.staff = _make_user("staffer", is_staff=True)
        self.client.force_authenticate(user=self.owner)

    def _create(self, **extra):
        body = {"name": "Test Person", "source_citation": "A book.", **extra}
        resp = self.client.post(PERSONS, body, format="json")
        self.assertEqual(resp.status_code, 201, resp.content)
        return Person.objects.get(pk=resp.json()["id"])

    def _publish(self, person):
        _wrapper_for(person).accept_contribution(self.staff, "ok")
        publish_as_reviewer(person, self.staff)
        self.assertEqual(person.status, "accepted")

    # -- create ---------------------------------------------------------

    def test_create_ignores_forged_status_and_contributor(self):
        person = self._create(status="accepted", contributor="victim")
        self.assertEqual(person.status, "pending_review")
        self.assertEqual(person.contributor, "owner")
        self.assertEqual(_wrapper_for(person).status, "pending_review")
        self.assertEqual(_wrapper_for(person).contributor_id, self.owner.pk)

    def test_create_may_set_protection(self):
        # No registry form sends these today, but raising protection on create
        # is harmless and an API client may legitimately do it.
        person = self._create(
            access_tier="community_only",
            care_labels=["https://localcontexts.org/label/tk-c"],
        )
        self.assertEqual(person.access_tier, "community_only")
        self.assertEqual(person.care_labels, ["https://localcontexts.org/label/tk-c"])

    # -- unpublished row ------------------------------------------------

    def test_patch_cannot_publish_unpublished_row(self):
        person = self._create()
        resp = self.client.patch(
            f"{PERSONS}{person.pk}/", {"status": "accepted"}, format="json"
        )
        self.assertIn(resp.status_code, (200, 400), resp.content)
        person.refresh_from_db()
        self.assertEqual(person.status, "pending_review")
        self.assertEqual(_wrapper_for(person).status, "pending_review")

    def test_put_cannot_publish_or_reassign_unpublished_row(self):
        person = self._create()
        resp = self.client.put(
            f"{PERSONS}{person.pk}/",
            {
                "name": "Test Person",
                "source_citation": "A book.",
                "status": "accepted",
                "contributor": "victim",
            },
            format="json",
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        person.refresh_from_db()
        self.assertEqual(person.status, "pending_review")
        self.assertEqual(person.contributor, "owner")
        self.assertEqual(_wrapper_for(person).status, "pending_review")

    def test_patch_cannot_reassign_contributor(self):
        person = self._create()
        self.client.patch(
            f"{PERSONS}{person.pk}/", {"contributor": "victim"}, format="json"
        )
        person.refresh_from_db()
        self.assertEqual(person.contributor, "owner")

    def test_forged_fields_do_not_reach_revision_history(self):
        person = self._create()
        self.client.patch(
            f"{PERSONS}{person.pk}/",
            {"name": "Edited", "status": "accepted", "contributor": "victim"},
            format="json",
        )
        latest = _wrapper_for(person).get_latest_revision()
        self.assertEqual(latest.data["name"], "Edited")
        self.assertEqual(latest.data.get("status"), "pending_review")
        self.assertEqual(latest.data.get("contributor"), "owner")

    # -- published row --------------------------------------------------

    def test_forged_fields_on_published_row_do_not_change_row_or_revision(self):
        person = self._create()
        self._publish(person)
        resp = self.client.patch(
            f"{PERSONS}{person.pk}/",
            {"name": "Proposed", "status": "accepted", "contributor": "victim"},
            format="json",
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        person.refresh_from_db()
        wrapper = _wrapper_for(person)
        self.assertEqual(person.name, "Test Person")  # row untouched
        self.assertEqual(person.status, "accepted")
        self.assertEqual(person.contributor, "owner")
        self.assertEqual(wrapper.status, "pending_review")  # re-review queued
        latest = wrapper.get_latest_revision()
        self.assertEqual(latest.data["name"], "Proposed")
        self.assertNotEqual(latest.data.get("contributor"), "victim")

    def test_staff_edit_also_cannot_forge_status(self):
        person = self._create()
        self.client.force_authenticate(user=self.staff)
        resp = self.client.patch(
            f"{PERSONS}{person.pk}/", {"status": "accepted"}, format="json"
        )
        self.assertIn(resp.status_code, (200, 400), resp.content)
        person.refresh_from_db()
        self.assertEqual(person.status, "pending_review")

    # -- protection tier ------------------------------------------------

    def test_owner_cannot_lower_access_tier_or_drop_care_labels(self):
        label = "https://localcontexts.org/label/tk-c"
        person = self._create(access_tier="community_only", care_labels=[label])
        resp = self.client.patch(
            f"{PERSONS}{person.pk}/", {"access_tier": "public"}, format="json"
        )
        self.assertEqual(resp.status_code, 400, resp.content)
        resp = self.client.patch(
            f"{PERSONS}{person.pk}/", {"care_labels": []}, format="json"
        )
        self.assertEqual(resp.status_code, 400, resp.content)
        person.refresh_from_db()
        self.assertEqual(person.access_tier, "community_only")
        self.assertEqual(person.care_labels, [label])

    def test_owner_cannot_lower_tier_of_published_row_via_staged_edit(self):
        person = self._create()
        self._publish(person)
        # A curator later protects the published record (the dual-review gate
        # means a protected record cannot be published in a single accept).
        Person.objects.filter(pk=person.pk).update(access_tier="restricted")
        before = Revision.objects.filter(entity=_wrapper_for(person)).count()
        resp = self.client.patch(
            f"{PERSONS}{person.pk}/", {"access_tier": "public"}, format="json"
        )
        self.assertEqual(resp.status_code, 400, resp.content)
        self.assertEqual(
            Revision.objects.filter(entity=_wrapper_for(person)).count(), before
        )
        self.assertEqual(_wrapper_for(person).status, "accepted")

    def test_owner_may_raise_protection_and_resend_unchanged_values(self):
        person = self._create(access_tier="restricted")
        resp = self.client.patch(
            f"{PERSONS}{person.pk}/",
            {"access_tier": "restricted", "description": "same tier resent"},
            format="json",
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        resp = self.client.patch(
            f"{PERSONS}{person.pk}/",
            {"access_tier": "sensitive_indigenous"},
            format="json",
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        person.refresh_from_db()
        self.assertEqual(person.access_tier, "sensitive_indigenous")

    def test_staff_may_lower_protection(self):
        person = self._create(access_tier="community_only")
        self.client.force_authenticate(user=self.staff)
        resp = self.client.patch(
            f"{PERSONS}{person.pk}/", {"access_tier": "public"}, format="json"
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        person.refresh_from_db()
        self.assertEqual(person.access_tier, "public")

    # -- ownership and legitimate edits ---------------------------------

    def test_non_owner_and_anonymous_cannot_edit_or_delete(self):
        person = self._create()
        url = f"{PERSONS}{person.pk}/"
        self.client.force_authenticate(user=self.other)
        self.assertEqual(
            self.client.patch(url, {"name": "x"}, format="json").status_code, 403
        )
        self.assertEqual(self.client.delete(url).status_code, 403)
        self.client.force_authenticate(user=None)
        self.assertIn(
            self.client.patch(url, {"name": "x"}, format="json").status_code, (401, 403)
        )
        person.refresh_from_db()
        self.assertEqual(person.name, "Test Person")

    def test_legitimate_edit_still_works_and_appends_revision(self):
        person = self._create()
        wrapper = _wrapper_for(person)
        before = Revision.objects.filter(entity=wrapper).count()
        resp = self.client.patch(
            f"{PERSONS}{person.pk}/",
            {"name": "Better Name", "status": "pending_review", "contributor": "owner"},
            format="json",
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        person.refresh_from_db()
        self.assertEqual(person.name, "Better Name")
        self.assertEqual(person.status, "pending_review")
        self.assertEqual(Revision.objects.filter(entity=wrapper).count(), before + 1)

    def test_reviewer_accept_path_still_publishes(self):
        person = self._create()
        self._publish(person)
        self.assertEqual(_wrapper_for(person).status, "accepted")

    # -- contribute/* alias viewsets ------------------------------------

    def test_contribute_alias_viewset_strips_forged_fields(self):
        resp = self.client.post(
            "/api/v1/cidoc/contribute/deities/",
            {"name": "Alias Deity", "source_citation": "A book.", "status": "accepted"},
            format="json",
        )
        self.assertEqual(resp.status_code, 201, resp.content)
        from apps.cidoc_data.models import Deity

        deity = Deity.objects.get(pk=resp.json()["id"])
        self.assertEqual(deity.status, "pending_review")
        resp = self.client.patch(
            f"/api/v1/cidoc/contribute/deities/{deity.pk}/",
            {"status": "accepted", "contributor": "victim"},
            format="json",
        )
        deity.refresh_from_db()
        self.assertEqual(deity.status, "pending_review")
        self.assertEqual(deity.contributor, "owner")

    # -- revert endpoint ------------------------------------------------

    def test_revert_is_reviewer_only(self):
        person = self._create()
        url = f"/api/v1/cidoc/persons/{person.pk}/revert/"
        body = {"revision_number": 1}
        self.client.force_authenticate(user=None)
        self.assertIn(
            self.client.post(url, body, format="json").status_code, (401, 403)
        )
        self.client.force_authenticate(user=self.owner)
        self.assertEqual(self.client.post(url, body, format="json").status_code, 403)
        self.client.force_authenticate(user=self.other)
        self.assertEqual(self.client.post(url, body, format="json").status_code, 403)
