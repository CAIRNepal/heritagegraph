"""GET my-work/: one read model of a contributor's own work."""

import uuid
from datetime import timedelta

from apps.cidoc_data.models import DataSource, Deity, RelationshipPredicate
from apps.dataset_submissions.models import DatasetSubmission
from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from django.core.cache import cache
from django.db import connection
from django.test import override_settings
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from .models import Activity, CulturalEntity, Media, RelationshipProposal

User = get_user_model()
URL = "/api/v1/data/my-work/"


@override_settings(RDF_SYNC_ENABLED=False)
class MyWorkTest(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.me = User.objects.create_user(
            username="me", email="me@example.com", password="pw"
        )
        cls.other = User.objects.create_user(
            username="other", email="o@example.com", password="pw"
        )
        cls.category = CulturalEntity.CATEGORY_CHOICES[0][0]
        cls.predicate = RelationshipPredicate.objects.create(
            code="built-by", label="was built by"
        )
        cls.source = DataSource.objects.create(name="S", source_type="archival")
        cls.deity = Deity.objects.create(name="Agni", status="accepted")
        cls.deity_ct = ContentType.objects.get_for_model(Deity)

    def setUp(self):
        cache.clear()  # the usual-wait figure is cached for an hour

    def entity(self, user=None, name="Temple", status_="pending_review"):
        return CulturalEntity.objects.create(
            name=name,
            description="d",
            category=self.category,
            status=status_,
            contributor=user or self.me,
        )

    def proposal(self, user=None, status_="submitted", comment=""):
        return RelationshipProposal.objects.create(
            author=user or self.me,
            status=status_,
            predicate=self.predicate,
            subject_entity_type="deity",
            subject_entity_id=self.deity.pk,
            object_entity_type="deity",
            object_entity_id=self.deity.pk,
            primary_source=self.source,
            moderator_comment=comment,
        )

    def dataset(self, user=None, status_="PENDING_REVIEW", title="Census"):
        return DatasetSubmission.objects.create(
            contributor=user or self.me,
            title=title,
            institution="I",
            licence="https://creativecommons.org/licenses/by/4.0/",
            sha256=uuid.uuid4().hex * 2,
            status=status_,
        )

    def photo(self, entity, user=None):
        return Media.objects.create(
            media_type="image",
            file="heritage_media/x.jpg",
            uploaded_by=user or self.me,
            cultural_entity=entity,
            record_content_type=self.deity_ct,
            record_object_id=self.deity.pk,
        )

    # access ---------------------------------------------------------------

    def test_anonymous_is_refused(self):
        self.assertIn(self.client.get(URL).status_code, (401, 403))

    def test_anonymous_detail_is_refused(self):
        e = self.entity()
        res = self.client.get(f"{URL}entity/{e.entity_id}/")
        self.assertIn(res.status_code, (401, 403))

    def test_only_my_own_work_is_listed(self):
        mine = self.entity(name="Mine")
        self.entity(user=self.other, name="Theirs")
        self.proposal(user=self.other)
        self.dataset(user=self.other)
        self.client.force_authenticate(self.me)
        titles = [i["title"] for i in self.client.get(URL).json()["results"]]
        self.assertEqual(titles, [mine.name])

    def test_someone_elses_item_is_not_found(self):
        theirs = self.entity(user=self.other)
        self.client.force_authenticate(self.me)
        res = self.client.get(f"{URL}entity/{theirs.entity_id}/")
        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)

    def test_bad_kind_and_bad_id_are_not_found(self):
        self.client.force_authenticate(self.me)
        self.assertEqual(self.client.get(f"{URL}nonsense/1/").status_code, 404)
        self.assertEqual(self.client.get(f"{URL}entity/not-a-uuid/").status_code, 404)
        self.assertEqual(self.client.get(f"{URL}photo/abc/").status_code, 404)

    # shape ----------------------------------------------------------------

    def test_every_family_appears_with_a_stage(self):
        e = self.entity(status_="pending_revision")
        self.proposal()
        self.dataset(status_="VALIDATION_FAILED")
        self.photo(self.entity(name="Record", status_="accepted"))
        self.client.force_authenticate(self.me)
        results = self.client.get(URL).json()["results"]
        kinds = {i["kind"] for i in results}
        self.assertEqual(kinds, {"entity", "relationship", "dataset", "photo"})
        by_kind = {i["kind"]: i for i in results if i["title"] != "Record"}
        self.assertEqual(by_kind["dataset"]["stage"], "needs_you")
        self.assertEqual(by_kind["photo"]["stage"], "not_accepted")
        entity_row = next(i for i in results if i["id"] == str(e.entity_id))
        self.assertEqual(entity_row["stage"], "needs_you")
        self.assertIsNotNone(entity_row["links"]["revise"])

    def test_relationship_reads_as_a_sentence(self):
        self.proposal()
        self.client.force_authenticate(self.me)
        row = self.client.get(URL).json()["results"][0]
        self.assertEqual(row["sentence"], "Agni — was built by — Agni")
        self.assertEqual(row["stage"], "in_review")

    def test_published_entity_links_to_the_live_page(self):
        e = self.entity(status_="accepted")
        self.client.force_authenticate(self.me)
        row = self.client.get(URL).json()["results"][0]
        self.assertEqual(row["stage"], "published")
        self.assertEqual(row["links"]["live"], f"/knowledge/entity/view/{e.entity_id}")

    def test_unknown_status_is_reported_as_unknown(self):
        self.entity(status_="mystery")
        self.client.force_authenticate(self.me)
        self.assertEqual(self.client.get(URL).json()["results"][0]["stage"], "unknown")

    # detail ---------------------------------------------------------------

    def test_entity_detail_has_a_timeline_oldest_first_and_full_feedback(self):
        e = self.entity(status_="pending_revision")
        long_note = "Please add a source. " * 40
        Activity.objects.create(
            entity=e, user=self.me, activity_type="submitted", comment=""
        )
        Activity.objects.create(
            entity=e,
            user=self.other,
            activity_type="changes_requested",
            comment=long_note,
        )
        self.client.force_authenticate(self.me)
        data = self.client.get(f"{URL}entity/{e.entity_id}/").json()
        self.assertEqual(
            [t["event"] for t in data["timeline"]], ["submitted", "changes_requested"]
        )
        self.assertEqual(data["latest_feedback"]["text"], long_note)

    def test_relationship_detail_carries_moderator_feedback(self):
        p = self.proposal(status_="rejected", comment="Not supported by the source.")
        self.client.force_authenticate(self.me)
        data = self.client.get(f"{URL}relationship/{p.pk}/").json()
        self.assertEqual(data["stage"], "not_accepted")
        self.assertEqual(
            data["latest_feedback"]["text"], "Not supported by the source."
        )

    def test_dataset_detail_timeline(self):
        d = self.dataset(status_="REJECTED")
        d.rejection_reason = "Wrong licence."
        d.save()
        self.client.force_authenticate(self.me)
        data = self.client.get(f"{URL}dataset/{d.pk}/").json()
        self.assertEqual(data["latest_feedback"]["text"], "Wrong licence.")
        self.assertEqual(data["links"]["detail"], f"/contribute/dataset/{d.pk}")

    # pagination -----------------------------------------------------------

    def make_mixed(self, n):
        now = timezone.now()
        made = []
        for i in range(n):
            e = self.entity(name=f"E{i}")
            p = self.proposal()
            d = self.dataset(title=f"D{i}")
            # give every row a distinct, known recency
            stamp = now - timedelta(minutes=3 * i)
            CulturalEntity.objects.filter(pk=e.pk).update(updated_at=stamp)
            RelationshipProposal.objects.filter(pk=p.pk).update(
                updated_at=stamp - timedelta(minutes=1)
            )
            DatasetSubmission.objects.filter(pk=d.pk).update(
                updated_at=stamp - timedelta(minutes=2)
            )
            made += [str(e.entity_id), str(p.pk), str(d.pk)]
        return made

    def test_pages_cover_everything_once_in_order(self):
        expected = self.make_mixed(5)  # 15 rows, strictly descending
        self.client.force_authenticate(self.me)
        seen, cursor = [], None
        for _ in range(10):
            res = self.client.get(
                URL, {"limit": 4, **({"cursor": cursor} if cursor else {})}
            )
            body = res.json()
            seen += [i["id"] for i in body["results"]]
            cursor = body["next"]
            if not cursor:
                break
        self.assertEqual(seen, expected)

    def test_ties_on_the_same_timestamp_are_not_lost_or_repeated(self):
        stamp = timezone.now()
        for i in range(3):
            self.entity(name=f"E{i}")
            self.dataset(title=f"D{i}")
        CulturalEntity.objects.update(updated_at=stamp)
        DatasetSubmission.objects.update(updated_at=stamp)
        self.client.force_authenticate(self.me)
        seen, cursor = [], None
        for _ in range(10):
            body = self.client.get(
                URL, {"limit": 2, **({"cursor": cursor} if cursor else {})}
            ).json()
            seen += [i["id"] for i in body["results"]]
            cursor = body["next"]
            if not cursor:
                break
        self.assertEqual(len(seen), 6)
        self.assertEqual(len(set(seen)), 6)

    # numbered pages ---------------------------------------------------------

    def test_numbered_pages_cover_everything_once_with_a_total(self):
        expected = self.make_mixed(4)  # 12 rows
        self.entity(user=self.other, name="Theirs")
        self.client.force_authenticate(self.me)
        seen = []
        for offset in (0, 5, 10):
            body = self.client.get(URL, {"limit": 5, "offset": offset}).json()
            self.assertEqual(body["count"], 12)
            self.assertIsNone(body["next"])
            seen += [i["id"] for i in body["results"]]
        self.assertEqual(seen, expected)
        beyond = self.client.get(URL, {"limit": 5, "offset": 50}).json()
        self.assertEqual((beyond["count"], beyond["results"]), (12, []))

    def test_numbered_pages_filter_by_stage_and_search(self):
        self.entity(name="Red temple", status_="pending_revision")
        self.entity(name="Blue temple", status_="accepted")
        self.dataset(title="Red census", status_="CHANGES_REQUESTED")
        self.photo(self.entity(name="Red shrine", status_="accepted"))
        self.proposal()  # "Agni - was built by - Agni"
        self.client.force_authenticate(self.me)
        body = self.client.get(URL, {"offset": 0, "stage": "needs_you"}).json()
        self.assertEqual(
            {i["title"] for i in body["results"]}, {"Red temple", "Red census"}
        )
        self.assertEqual(body["count"], 2)
        # Counts keep every stage, whichever filter is on.
        self.assertEqual(
            body["stage_counts"],
            {"needs_you": 2, "published": 2, "in_review": 1, "not_accepted": 1},
        )
        red = self.client.get(URL, {"offset": 0, "search": "red"}).json()
        self.assertEqual(red["count"], 4)
        agni = self.client.get(URL, {"offset": 0, "search": "built by"}).json()
        self.assertEqual([i["kind"] for i in agni["results"]], ["relationship"])

    def test_resubmitted_work_counts_as_in_review(self):
        waiting = self.entity(name="Waiting", status_="pending_revision")
        answered = self.entity(name="Answered", status_="pending_revision")
        start = timezone.now()

        def event(entity, kind, minute):
            activity = Activity.objects.create(
                entity=entity, user=self.other, activity_type=kind
            )
            Activity.objects.filter(pk=activity.pk).update(
                created_at=start + timedelta(minutes=minute)
            )

        event(waiting, "changes_requested", 1)
        event(answered, "changes_requested", 1)
        event(answered, "revised", 2)
        self.client.force_authenticate(self.me)
        body = self.client.get(URL, {"offset": 0, "stage": "needs_you"}).json()
        self.assertEqual([i["title"] for i in body["results"]], ["Waiting"])
        self.assertEqual(body["count"], 1)
        self.assertEqual(body["stage_counts"], {"needs_you": 1, "in_review": 1})
        # Asked again after the resubmission: back with the contributor.
        event(answered, "changes_requested", 3)
        body = self.client.get(URL, {"offset": 0, "stage": "needs_you"}).json()
        self.assertEqual(body["count"], 2)

    def test_numbered_pages_need_sign_in_and_a_numeric_offset(self):
        self.assertIn(self.client.get(URL, {"offset": 0}).status_code, (401, 403))
        self.client.force_authenticate(self.me)
        self.assertEqual(self.client.get(URL, {"offset": "x"}).status_code, 400)

    def test_bad_cursor_and_limit(self):
        self.client.force_authenticate(self.me)
        self.assertEqual(self.client.get(URL, {"cursor": "!!"}).status_code, 400)
        self.assertEqual(self.client.get(URL, {"limit": "x"}).status_code, 400)

    def test_query_count_does_not_grow_with_the_number_of_items(self):
        self.client.force_authenticate(self.me)
        self.make_mixed(2)
        self.client.get(URL, {"limit": 50})  # warms the cached usual-wait figure
        with CaptureQueriesContext(connection) as small:
            self.client.get(URL, {"limit": 50})
        self.make_mixed(6)
        with CaptureQueriesContext(connection) as large:
            self.client.get(URL, {"limit": 50})
        self.assertEqual(len(small), len(large))


@override_settings(RDF_SYNC_ENABLED=False)
class TypicalWaitTest(APITestCase):
    def setUp(self):
        cache.clear()
        self.me = User.objects.create_user(
            username="me", email="me@example.com", password="pw"
        )
        self.reviewer = User.objects.create_user(
            username="rev", email="rev@example.com", password="pw"
        )
        self.category = CulturalEntity.CATEGORY_CHOICES[0][0]

    def decided(self, count, days):
        now = timezone.now()
        for i in range(count):
            e = CulturalEntity.objects.create(
                name=f"E{i}",
                description="d",
                category=self.category,
                status="accepted",
                contributor=self.me,
            )
            sub = Activity.objects.create(
                entity=e, user=self.me, activity_type="submitted"
            )
            dec = Activity.objects.create(
                entity=e, user=self.reviewer, activity_type="accepted"
            )
            Activity.objects.filter(pk=sub.pk).update(
                created_at=now - timedelta(days=days + 1)
            )
            Activity.objects.filter(pk=dec.pk).update(
                created_at=now - timedelta(days=1)
            )

    def wait(self):
        self.client.force_authenticate(self.me)
        return self.client.get(URL).json()["typical_wait"]

    def test_too_few_decisions_show_nothing(self):
        self.decided(19, days=3)
        self.assertIsNone(self.wait())

    def test_enough_decisions_show_the_median(self):
        self.decided(20, days=3)
        self.assertEqual(self.wait(), {"days": 3, "sample": 20})

    def test_it_is_only_on_the_first_page(self):
        self.client.force_authenticate(self.me)
        CulturalEntity.objects.create(
            name="x", description="d", category=self.category, contributor=self.me
        )
        first = self.client.get(URL).json()
        self.assertIn("typical_wait", first)
