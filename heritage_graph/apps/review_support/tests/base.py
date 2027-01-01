from apps.heritage_data.models import (
    CulturalEntity,
    ReviewDecision,
    ReviewerRole,
    Revision,
)
from django.contrib.auth import get_user_model
from django.test import override_settings
from rest_framework.test import APITestCase

User = get_user_model()
BASE = "/api/v1/data/review-support/"

# A caste or guthi membership link is enough to need two reviewers.
SENSITIVE = {"_links": [{"slot": "member_of", "target": "cidoc_data.Guthi", "id": 1}]}


@override_settings(RDF_SYNC_ENABLED=False)
class SupportTestCase(APITestCase):
    def setUp(self):
        self.author = self.user("author")
        self.member = self.user("member")
        self.first = self.user("first", "community_reviewer")
        self.second = self.user("second", "domain_expert")
        self.third = self.user("third", "community_reviewer")
        self.curator = self.user("curator", "expert_curator")

    def user(self, name, role=None, **extra):
        user = User.objects.create_user(
            username=name, email=f"{name}@example.com", password="pw", **extra
        )
        if role:
            ReviewerRole.objects.create(user=user, role=role)
        return user

    def record(
        self, name="Record", *, sensitive=False, status="pending_review", by=None
    ):
        by = by or self.author
        entity = CulturalEntity.objects.create(
            name=name, category="other", status=status, contributor=by
        )
        revision = Revision.objects.create(
            entity=entity,
            data={
                "name": name,
                "date": "1846",
                "source_citation": "Field notes",
                **(SENSITIVE if sensitive else {}),
            },
            revision_number=1,
            created_by=by,
        )
        entity.current_revision = revision
        entity.save(update_fields=["current_revision"])
        return entity

    def url(self, entity, tail=""):
        return f"{BASE}{entity.entity_id}/{tail}"

    def as_(self, user):
        self.client.force_authenticate(user)
        return self.client

    def decision(self, entity, user, verdict, **extra):
        return ReviewDecision.objects.create(
            entity=entity,
            reviewer=user,
            revision_reviewed=entity.current_revision,
            verdict=verdict,
            **extra,
        )

    def approve_first(self, entity):
        """The first approval, through the real review endpoint."""
        response = self.as_(self.first).post(
            f"/api/v1/data/api/review-workspace/{entity.entity_id}/decide/",
            {"verdict": "accept", "feedback": "Secret verdict note"},
            format="json",
        )
        self.assertEqual(response.status_code, 202, response.content)
        return ReviewDecision.objects.get(entity=entity, reviewer=self.first)
