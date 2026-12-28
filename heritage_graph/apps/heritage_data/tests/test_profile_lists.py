"""Search, filter and order on the lists behind a person's profile."""

from datetime import timedelta

from apps.heritage_data.models import Comments, ReviewDecision
from django.test import override_settings
from django.utils import timezone

from .test_security_phase0a import _TMP, CLEAN, DATA, Phase0ABase, rows


@override_settings(OXIGRAPH_STORE_PATH=_TMP, RDF_SYNC_ENABLED=False)
class ProfileListTests(Phase0ABase):
    def setUp(self):
        super().setUp()
        self.accepted = self.make_entity(self.contributor, "accepted", "Public one")
        self.pending = self.make_entity(
            self.contributor, "pending_review", "Pending one"
        )
        for days_ago, verdict in enumerate(("accept", "escalate")):
            decision = ReviewDecision.objects.create(
                entity=self.accepted,
                reviewer=self.reviewer,
                verdict=verdict,
                feedback="x",
            )
            # Rows made in the same clock tick would have no defined order.
            ReviewDecision.objects.filter(pk=decision.pk).update(
                created_at=timezone.now() - timedelta(days=days_ago)
            )
        ReviewDecision.objects.create(
            entity=self.pending, reviewer=self.reviewer, verdict="accept", feedback="x"
        )

    def reviews(self, **params):
        resp = self.client.get(
            f"{CLEAN}/review-decisions-profile/",
            {"reviewer": str(self.reviewer.pk), **params},
        )
        self.assertEqual(resp.status_code, 200)
        return rows(resp)

    def test_reviews_filter_by_verdict_without_widening_visibility(self):
        self.anon()
        found = self.reviews(verdict="accept")
        self.assertEqual([r["entity_id"] for r in found], [str(self.accepted.pk)])
        # The hidden record cannot be found by searching for its name either.
        self.assertNotIn(
            str(self.pending.pk),
            {r["entity_id"] for r in self.reviews(search=self.pending.name)},
        )

    def test_reviews_order_by_date(self):
        self.anon()
        newest = [r["verdict"] for r in self.reviews()]
        oldest = [r["verdict"] for r in self.reviews(ordering="created_at")]
        self.assertEqual(newest, ["accept", "escalate"])
        self.assertEqual(oldest, ["escalate", "accept"])

    def test_comments_search_stays_within_readable_records(self):
        for entity, text in (
            (self.accepted, "carved lintel"),
            (self.accepted, "roof tiles"),
            (self.pending, "carved secret"),
        ):
            Comments.objects.create(
                user=self.contributor, submission=entity, comment=text
            )
        self.anon()
        resp = self.client.get(
            f"{DATA}/comments/",
            {"user_id": str(self.contributor.pk), "search": "carved"},
        )
        self.assertEqual([c["comment"] for c in rows(resp)], ["carved lintel"])
