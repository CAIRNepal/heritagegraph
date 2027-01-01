"""The admin workspace pages under /platform-admin/."""

from datetime import timedelta
from unittest import mock

from apps.assistant.models import AssistantSwitch
from apps.cidoc_data.models import (
    DataSource,
    HeritageAssertion,
    KumariTenure,
    Person,
)
from apps.dataset_submissions.models import DatasetSubmission, DatasetSubmissionEvent
from apps.graph.models import RDFSyncOutbox
from apps.heritage_data.models import (
    Activity,
    CulturalEntity,
    ReviewDecision,
    ReviewerRole,
    ReviewFlag,
    Revision,
)
from apps.search.models import SearchQueryLog
from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

User = get_user_model()
BASE = "/data/platform-admin/insights/"


class Base(TestCase):
    @classmethod
    def setUpTestData(cls):
        def user(name, **extra):
            return User.objects.create_user(
                username=name, email=f"{name}@example.test", password="x", **extra
            )

        cls.staff = user("staffer", is_staff=True)
        cls.curator = user("curator")
        cls.expert = user("expert")
        cls.plain = user("plain")
        ReviewerRole.objects.create(user=cls.curator, role="expert_curator")
        ReviewerRole.objects.create(
            user=cls.expert, role="domain_expert", expertise_areas=["monument"]
        )

    def setUp(self):
        cache.clear()

    def client_for(self, user=None):
        client = APIClient()
        if user is not None:
            client.force_authenticate(user)
        return client

    def get(self, path, user, **params):
        res = self.client_for(user).get(BASE + path, params)
        self.assertEqual(res.status_code, 200, res.content)
        self.assertNotIn("@example.test", res.content.decode())
        return res.data

    def assert_curator_gate(self, path):
        self.assertIn(self.client_for().get(BASE + path).status_code, (401, 403))
        for user in (self.plain, self.expert):
            self.assertEqual(
                self.client_for(user).get(BASE + path).status_code, 403, user
            )
        for user in (self.curator, self.staff):
            self.assertEqual(
                self.client_for(user).get(BASE + path).status_code, 200, user
            )

    def assert_staff_gate(self, path):
        self.assertIn(self.client_for().get(BASE + path).status_code, (401, 403))
        for user in (self.plain, self.expert, self.curator):
            self.assertEqual(
                self.client_for(user).get(BASE + path).status_code, 403, user
            )
        self.assertEqual(self.client_for(self.staff).get(BASE + path).status_code, 200)

    def entity(self, name="Patan gate", status="pending_review", **extra):
        extra.setdefault("contributor", self.plain)
        return CulturalEntity.objects.create(
            name=name,
            description="d",
            category=extra.pop("category", "monument"),
            status=status,
            **extra,
        )


class FlagInboxTests(Base):
    def test_gate_order_filter_and_resolve(self):
        self.assert_curator_gate("flags/")
        entity = self.entity()
        low = ReviewFlag.objects.create(
            entity=entity, flag_type="low_confidence", flagged_by=self.plain
        )
        sensitive = ReviewFlag.objects.create(
            entity=entity, flag_type="sensitive_content", flagged_by=self.plain
        )
        data = self.get("flags/", self.curator)
        self.assertEqual(
            [r["id"] for r in data["results"]], [str(sensitive.pk), str(low.pk)]
        )
        self.assertEqual(data["by_type"]["sensitive_content"], 1)
        data = self.get("flags/", self.curator, type="low_confidence")
        self.assertEqual(data["count"], 1)
        res = self.client_for(self.curator).post(
            f"/data/review-flags/{low.pk}/resolve/"
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(self.get("flags/", self.curator)["count"], 1)
        self.assertEqual(self.get("flags/", self.curator, state="resolved")["count"], 1)


class SourceTests(Base):
    def setUp(self):
        super().setUp()
        self.source = DataSource.objects.create(name="Chronicle", source_type="book")
        self.cited = Person.objects.create(
            name="Cited", status="accepted", source=self.source
        )
        self.bare = Person.objects.create(
            name="Bare",
            status="accepted",
            media=[{"url": "https://example.org/a.jpg"}],
        )
        Person.objects.create(name="Draft", status="pending_review")

    def test_gaps(self):
        self.assert_curator_gate("source-gaps/")
        data = self.get("source-gaps/", self.curator)
        self.assertEqual([r["name"] for r in data["results"]], ["Bare"])
        self.assertEqual(
            data["results"][0]["url"], f"/knowledge/person/view/{self.bare.pk}"
        )
        self.assertEqual(data["totals"], {"records": 1, "sources": 1, "images": 1})
        sources = self.get("source-gaps/", self.curator, kind="sources")
        self.assertEqual(sources["results"][0]["name"], "Chronicle")
        images = self.get("source-gaps/", self.curator, kind="images")
        self.assertEqual(images["results"][0]["missing_images"], 1)
        res = self.client_for(self.staff).get(BASE + "source-gaps/", {"kind": "x"})
        self.assertEqual(res.status_code, 400)

    def test_private_records_are_not_published_gaps(self):
        KumariTenure.objects.create(name="Private tenure", status="accepted")
        names = [r["name"] for r in self.get("source-gaps/", self.staff)["results"]]
        self.assertEqual(names, ["Bare"])

    def test_removal_preview(self):
        self.assert_curator_gate("sources/")
        path = f"sources/{self.source.pk}/citations/"
        self.assert_curator_gate(path)
        HeritageAssertion.objects.create(
            content_type=ContentType.objects.get_for_model(Person),
            object_id=self.cited.pk,
            asserted_property="birth_date",
            asserted_value="1700",
            source=self.source,
        )
        listing = self.get("sources/", self.curator, search="chron")
        self.assertEqual(listing["results"][0]["cited_by"], 2)
        data = self.get(path, self.curator)
        self.assertEqual([r["name"] for r in data["records"]], ["Cited"])
        self.assertEqual(data["claim_count"], 1)
        self.source.refresh_from_db()
        self.assertIsNone(self.source.removed_at)


class PublicationTests(Base):
    def row(self, **extra):
        return RDFSyncOutbox.objects.create(
            operation=RDFSyncOutbox.Operation.DELETE_SUBJECT,
            subject_uri="https://example.org/x",
            last_error="store down",
            **extra,
        )

    def test_gate_counts_and_retry(self):
        self.assert_staff_gate("publication/")
        waiting, failed = self.row(), self.row(attempts=2)
        data = self.get("publication/", self.staff)
        self.assertEqual(data["counts"], {"failed": 1, "waiting": 1})
        only = self.get("publication/", self.staff, state="failed")
        self.assertEqual([r["id"] for r in only["results"]], [str(failed.pk)])

        url = f"{BASE}publication/{waiting.pk}/retry/"
        self.assertIn(self.client_for().post(url).status_code, (401, 403))
        self.assertEqual(self.client_for(self.curator).post(url).status_code, 403)
        with mock.patch("apps.graph.kg_engine.outbox._process_row", return_value=False):
            res = self.client_for(self.staff).post(url)
        self.assertFalse(res.data["ok"])
        self.assertEqual(res.data["row"]["attempts"], 1)
        with mock.patch("apps.graph.kg_engine.outbox._process_row", return_value=True):
            res = self.client_for(self.staff).post(url)
        self.assertTrue(res.data["ok"])
        # A row that has landed cannot be replayed.
        self.assertEqual(self.client_for(self.staff).post(url).status_code, 404)


class DatasetLedgerTests(Base):
    def test_gate_and_rows(self):
        from apps.heritage_data.reviewer_roles import sync_review_groups
        from django.contrib.auth.models import Group

        Group.objects.get_or_create(name="Moderators")
        # A curator who is not a moderator may not read dataset submissions.
        self.assertEqual(
            self.client_for(self.curator).get(BASE + "datasets/").status_code, 403
        )
        sync_review_groups(self.curator, "expert_curator")
        self.curator = User.objects.get(pk=self.curator.pk)
        self.assert_curator_gate("datasets/")
        sub = DatasetSubmission.objects.create(
            contributor=self.plain,
            title="Temples",
            institution="CAIR",
            licence="https://creativecommons.org/licenses/by/4.0/",
            sha256="a" * 64,
            triple_count=12,
        )
        DatasetSubmissionEvent.objects.create(
            submission=sub, actor=self.plain, to_status="SUBMITTED"
        )
        data = self.get("datasets/", self.curator)
        row = data["results"][0]
        self.assertEqual((row["triple_count"], row["rows_created"]), (12, 0))
        self.assertEqual(row["rows_supported"], 0)
        self.assertEqual(row["uploader"]["username"], "plain")
        self.assertEqual(len(row["events"]), 1)


class BottleneckAndCoverageTests(Base):
    def test_bottlenecks(self):
        self.assert_curator_gate("bottlenecks/")
        old = self.entity("Old")
        Activity.objects.create(entity=old, user=self.plain, activity_type="submitted")
        Activity.objects.filter(entity=old).update(
            created_at=timezone.now() - timedelta(days=40)
        )
        mine = self.entity("Stuck", contributor=self.expert)
        revision = Revision.objects.create(
            entity=mine, revision_number=1, data={}, created_by=self.expert
        )
        for reviewer in (self.staff, self.curator):
            ReviewDecision.objects.create(
                entity=mine,
                reviewer=reviewer,
                revision_reviewed=revision,
                verdict="accept",
            )
        data = self.get("bottlenecks/", self.curator)
        self.assertEqual(data["totals"], {"waiting": 2, "ageing": 1, "no_reviewer": 1})
        stuck = self.get("bottlenecks/", self.curator, only="no_reviewer")
        self.assertEqual([r["name"] for r in stuck["results"]], ["Stuck"])

    def test_coverage(self):
        self.assert_curator_gate("coverage/")
        self.entity("R", category="ritual")
        ReviewerRole.objects.filter(user=self.expert).update(
            created_at=timezone.now() - timedelta(days=200)
        )
        data = self.get("coverage/", self.curator)
        self.assertEqual(data["areas"][0]["category"], "ritual")
        self.assertEqual(
            [r["person"]["username"] for r in data["inactive"]], ["expert"]
        )
        self.assertEqual([p["username"] for p in data["no_areas"]], ["curator"])


class ContributorHistoryTests(Base):
    def test_gate_and_counts(self):
        path = f"contributors/{self.plain.pk}/"
        self.assert_curator_gate(path)
        entity = self.entity()
        ReviewFlag.objects.create(
            entity=entity, flag_type="other", flagged_by=self.expert
        )
        data = self.get(path, self.staff)
        self.assertEqual(data["contributions"], {"pending_review": 1})
        self.assertEqual(data["flags"]["open_on_their_work"], 1)
        self.assertEqual(data["terms"]["accepted_version"], "")
        self.assertEqual(data["datasets"], {})
        # Not a moderator: no dataset figures.
        self.assertIsNone(self.get(path, self.curator)["datasets"])


class SearchDemandTests(Base):
    def test_only_repeated_zero_result_queries(self):
        self.assert_staff_gate("search-demand/")
        for _ in range(5):
            SearchQueryLog.objects.create(query="kumari house")
            SearchQueryLog.objects.create(query="one afternoon")
        SearchQueryLog.objects.create(query="rare")
        SearchQueryLog.objects.create(query="found", result_count=3)
        first = SearchQueryLog.objects.filter(query="kumari house").first()
        SearchQueryLog.objects.filter(pk=first.pk).update(
            created_at=timezone.now() - timedelta(days=2)
        )
        data = self.get("search-demand/", self.staff)
        self.assertEqual([r["query"] for r in data["results"]], ["kumari house"])
        self.assertEqual(data["results"][0]["searches"], 5)


class AIControlTests(Base):
    def test_staff_only_and_switch(self):
        self.assert_staff_gate("ai/")
        body = {"enabled": False, "anonymous_enabled": True, "reason": "Maintenance"}
        url = BASE + "ai/"
        self.assertIn(
            self.client_for().post(url, body, format="json").status_code, (401, 403)
        )
        self.assertEqual(
            self.client_for(self.curator).post(url, body, format="json").status_code,
            403,
        )
        res = self.client_for(self.staff).post(url, body, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertFalse(res.data["enabled"])
        self.assertEqual(AssistantSwitch.objects.get().reason, "Maintenance")
        bad = self.client_for(self.staff).post(url, {"enabled": "no"}, format="json")
        self.assertEqual(bad.status_code, 400)
