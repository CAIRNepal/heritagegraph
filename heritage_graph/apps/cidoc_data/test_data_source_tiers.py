"""DataSource access tiers for anonymous and member callers (#95, slice 3).

Only the ``sensitive_indigenous`` tier used to be hidden from non-curators, so
``org_only`` and ``community_only`` sources (with their file URL, citation and IIIF
manifest) were readable by anyone. Now non-curators see public-tier sources and
their own uploads (never the sensitive tier, as before); curators see every tier.

Run:
    cd heritage_graph
    DJANGO_ENV=development python manage.py test apps.cidoc_data.test_data_source_tiers
"""

from __future__ import annotations

from apps.cidoc_data.models import DataSource
from apps.heritage_data.models import ReviewerRole
from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

User = get_user_model()

TIERS = ("public", "org_only", "community_only", "sensitive_indigenous")
MANIFEST = {"@context": "iiif", "label": "manifest"}


def _user(name, **kw):
    return User.objects.create_user(
        username=name, email=f"{name}@example.com", password="x", **kw
    )


class DataSourceTierTests(TestCase):
    def setUp(self):
        self.anon = APIClient()
        self.uploader = _user("uploader")
        self.other = _user("other")
        self.reviewer = _user("reviewer")
        ReviewerRole.objects.create(user=self.reviewer, role="community_reviewer")
        self.staff = _user("staffer", is_staff=True)
        self.sources = {
            tier: DataSource.objects.create(
                name=f"Source {tier}",
                source_type="archival",
                access_tier=tier,
                contributed_by=self.uploader,
                iiif_manifest=MANIFEST,
            )
            for tier in TIERS
        }
        self.third_party = DataSource.objects.create(
            name="Someone else's community source",
            source_type="archival",
            access_tier="community_only",
            contributed_by=self.other,
        )

    def client_for(self, user):
        client = APIClient()
        client.force_authenticate(user)
        return client

    def names(self, client, **params):
        resp = client.get("/cidoc/data_sources/", params)
        self.assertEqual(resp.status_code, 200, resp.content[:300])
        body = resp.json()
        rows = body["results"] if isinstance(body, dict) else body
        return {r["name"] for r in rows}

    def test_anonymous_sees_only_public_tier_sources(self):
        self.assertEqual(self.names(self.anon), {"Source public"})

    def test_the_tier_filter_cannot_widen_what_anonymous_sees(self):
        for tier in ("org_only", "community_only", "sensitive_indigenous"):
            with self.subTest(tier=tier):
                self.assertEqual(self.names(self.anon, access_tier=tier), set())

    def test_non_public_sources_are_404_to_anonymous_including_the_manifest(self):
        for tier in ("org_only", "community_only", "sensitive_indigenous"):
            source = self.sources[tier]
            with self.subTest(tier=tier):
                self.assertEqual(
                    self.anon.get(f"/cidoc/data_sources/{source.pk}/").status_code, 404
                )
                self.assertEqual(
                    self.anon.get(
                        f"/cidoc/data_sources/{source.pk}/manifest/"
                    ).status_code,
                    404,
                )

    def test_a_public_sources_manifest_is_still_served(self):
        resp = self.anon.get(
            f"/cidoc/data_sources/{self.sources['public'].pk}/manifest/"
        )
        self.assertEqual(resp.status_code, 200, resp.content[:300])

    def test_another_member_is_treated_like_anonymous(self):
        self.assertEqual(
            self.names(self.client_for(self.other)),
            {"Source public", "Someone else's community source"},
            "a member sees public sources and their own uploads, nothing else",
        )

    def test_the_uploader_sees_their_own_uploads_except_the_sensitive_tier(self):
        names = self.names(self.client_for(self.uploader))
        self.assertEqual(
            names, {f"Source {t}" for t in TIERS if t != "sensitive_indigenous"}
        )

    def test_curators_see_every_tier(self):
        everything = {f"Source {t}" for t in TIERS} | {
            "Someone else's community source"
        }
        for user in (self.reviewer, self.staff):
            with self.subTest(user=user.username):
                self.assertEqual(self.names(self.client_for(user)), everything)

    def test_a_non_uploader_cannot_fetch_anothers_restricted_source(self):
        resp = self.client_for(self.other).get(
            f"/cidoc/data_sources/{self.sources['org_only'].pk}/"
        )
        self.assertEqual(resp.status_code, 404)
