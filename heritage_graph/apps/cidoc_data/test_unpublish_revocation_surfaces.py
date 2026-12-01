"""Unpublishing revokes anonymous access on every HTTP surface at once (#95).

A reviewer publishes a person, the test checks that an anonymous caller can reach it
through the record API, list, search, discovery and the wrapper entity; the reviewer
then unpublishes it and every one of them must stop returning it.

Run:
    cd heritage_graph
    DJANGO_ENV=development python manage.py test apps.cidoc_data.test_unpublish_revocation_surfaces
"""

from __future__ import annotations

from apps.cidoc_data.models import Person
from apps.cidoc_data.testing_helpers import publish_as_reviewer, set_visibility_as
from apps.heritage_data.models import CulturalEntity, ReviewerRole
from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from django.test import TestCase
from rest_framework.test import APIClient

User = get_user_model()
NAME = "Revocable Zorbazaar"


class RevocationAcrossSurfacesTests(TestCase):
    def setUp(self):
        self.anon = APIClient()
        self.reviewer = User.objects.create_user(
            username="reviewer", email="r@example.com", password="x"
        )
        ReviewerRole.objects.create(user=self.reviewer, role="community_reviewer")
        self.person = Person.objects.create(name=NAME, status="accepted")
        self.wrapper = CulturalEntity.objects.create(
            name=NAME,
            status="accepted",
            category="other",
            contributor=self.reviewer,
            cidoc_content_type=ContentType.objects.get_for_model(Person),
            cidoc_object_id=self.person.pk,
        )

    def surfaces(self):
        """Which surfaces currently return the record to an anonymous caller."""
        found = set()
        if self.anon.get(f"/cidoc/persons/{self.person.pk}/").status_code == 200:
            found.add("detail")
        rows = self.anon.get("/cidoc/persons/").json()
        rows = rows["results"] if isinstance(rows, dict) else rows
        if any(r.get("name") == NAME for r in rows):
            found.add("list")
        if NAME.encode() in self.anon.get("/cidoc/search/", {"q": "Zorbazaar"}).content:
            found.add("search")
        disc = self.anon.get("/cidoc/discovery/", {"type": "persons", "q": "Zorbazaar"})
        if NAME.encode() in disc.content:
            found.add("discovery")
        wrapper = self.anon.get(f"/data/cultural-entities/{self.wrapper.entity_id}/")
        if wrapper.status_code == 200:
            found.add("wrapper")
        return found

    ALL = {"detail", "list", "search", "discovery", "wrapper"}

    def test_a_private_record_is_on_no_surface(self):
        self.assertEqual(self.surfaces(), set())

    def test_publishing_then_unpublishing_toggles_every_surface(self):
        publish_as_reviewer(self.person, self.reviewer)
        self.assertEqual(self.surfaces(), self.ALL)

        for target in ("private", "restricted"):
            with self.subTest(unpublish_to=target):
                publish_as_reviewer(self.person, self.reviewer)
                response = set_visibility_as(self.reviewer, self.person, target)
                self.assertEqual(response.status_code, 200, response.content[:300])
                self.assertEqual(self.surfaces(), set())

    def test_republishing_restores_access(self):
        publish_as_reviewer(self.person, self.reviewer)
        set_visibility_as(self.reviewer, self.person, "private")
        self.assertEqual(self.surfaces(), set())
        publish_as_reviewer(self.person, self.reviewer)
        self.assertEqual(self.surfaces(), self.ALL)
