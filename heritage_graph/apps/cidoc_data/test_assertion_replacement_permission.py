"""Only reviewers may state that one assertion replaces another. Test data."""

from apps.cidoc_data.models import ArchitecturalStructure, Deity, HeritageAssertion
from apps.heritage_data.models import ReviewerRole
from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from rest_framework.test import APITestCase

URL = "/api/v1/cidoc/assertions/"


class AssertionReplacementPermissionTest(APITestCase):
    @classmethod
    def setUpTestData(cls):
        User = get_user_model()
        cls.user = User.objects.create_user(username="plain", email="p@example.org")
        cls.reviewer = User.objects.create_user(
            username="reviewer", email="r@example.org"
        )
        ReviewerRole.objects.create(
            user=cls.reviewer, role="community_reviewer", is_active=True
        )
        structure = ArchitecturalStructure.objects.create(
            name="Test Temple", structure_type="temple", status="accepted"
        )
        deity = Deity.objects.create(name="Test Deity", status="accepted")
        cls.ends = {
            "content_type": ContentType.objects.get_for_model(structure).pk,
            "object_id": structure.pk,
            "object_content_type": ContentType.objects.get_for_model(deity).pk,
            "object_object_id": deity.pk,
            "asserted_property": "relationship.invokes_deity",
        }
        cls.accepted = HeritageAssertion.objects.create(
            content_type_id=cls.ends["content_type"],
            object_id=structure.pk,
            object_content_type_id=cls.ends["object_content_type"],
            object_object_id=deity.pk,
            asserted_property=cls.ends["asserted_property"],
            reconciliation_status="accepted",
            confidence="certain",
        )

    def post(self, **extra):
        from apps.cidoc_data.models import DataSource

        source = DataSource.objects.create(name="Test source", source_type="web")
        with self.captureOnCommitCallbacks(execute=True):
            return self.client.post(
                URL,
                {
                    **self.ends,
                    "source": str(source.pk),
                    "confidence": "likely",
                    **extra,
                },
                format="json",
            )

    def status_of_accepted(self):
        return HeritageAssertion.objects.get(pk=self.accepted.pk).reconciliation_status

    def test_an_ordinary_user_cannot_replace_an_accepted_claim(self):
        self.client.force_authenticate(self.user)
        response = self.post(supersedes=str(self.accepted.pk))
        self.assertEqual(response.status_code, 403, response.content)
        self.assertEqual(self.status_of_accepted(), "accepted")
        self.assertEqual(HeritageAssertion.objects.count(), 1)

    def test_an_ordinary_user_can_still_propose(self):
        self.client.force_authenticate(self.user)
        response = self.post()
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.json()["reconciliation_status"], "pending")

    def test_an_ordinary_user_cannot_add_it_by_update(self):
        self.client.force_authenticate(self.user)
        mine = self.post().json()["id"]
        response = self.client.patch(
            f"{URL}{mine}/", {"supersedes": str(self.accepted.pk)}, format="json"
        )
        self.assertEqual(response.status_code, 403, response.content)
        self.assertEqual(self.status_of_accepted(), "accepted")

    def test_a_reviewer_can_replace(self):
        self.client.force_authenticate(self.reviewer)
        response = self.post(
            supersedes=str(self.accepted.pk), reconciliation_status="accepted"
        )
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(self.status_of_accepted(), "superseded")

    def test_an_anonymous_visitor_cannot(self):
        response = self.post(supersedes=str(self.accepted.pk))
        self.assertIn(response.status_code, (401, 403))
        self.assertEqual(self.status_of_accepted(), "accepted")
