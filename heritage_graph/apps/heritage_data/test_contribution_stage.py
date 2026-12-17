"""Every raw status of every contribution family maps to a contributor stage."""

from apps.dataset_submissions.models import SubmissionStatus
from django.test import SimpleTestCase

from .contribution_stage import (
    Stage,
    dataset_stage,
    entity_stage,
    photo_stage,
    relationship_stage,
)
from .models import CulturalEntity, RelationshipProposal


class EntityStageTest(SimpleTestCase):
    def test_every_wrapper_status_has_a_stage(self):
        for raw, _label in CulturalEntity.STATUS_CHOICES:
            self.assertNotEqual(entity_stage(raw), Stage.UNKNOWN, raw)

    def test_changes_requested_needs_the_contributor(self):
        self.assertEqual(entity_stage("pending_revision"), Stage.NEEDS_YOU)

    def test_known_values(self):
        expected = {
            "draft": Stage.DRAFT,
            "pending_review": Stage.IN_REVIEW,
            "accepted": Stage.PUBLISHED,
            "merged": Stage.PUBLISHED,
            "rejected": Stage.NOT_ACCEPTED,
            "superseded": Stage.SUPERSEDED,
        }
        for raw, stage in expected.items():
            self.assertEqual(entity_stage(raw), stage, raw)

    def test_legacy_null_is_published(self):
        self.assertEqual(entity_stage(None), Stage.PUBLISHED)
        self.assertEqual(entity_stage(""), Stage.PUBLISHED)

    def test_unknown_is_never_shown_as_pending(self):
        stage = entity_stage("some_future_status")
        self.assertEqual(stage, Stage.UNKNOWN)
        self.assertNotEqual(stage, Stage.IN_REVIEW)


class RelationshipStageTest(SimpleTestCase):
    def test_every_status_has_a_stage(self):
        for raw, _label in RelationshipProposal.STATUS_CHOICES:
            self.assertNotEqual(relationship_stage(raw), Stage.UNKNOWN, raw)

    def test_known_values(self):
        self.assertEqual(relationship_stage("submitted"), Stage.IN_REVIEW)
        self.assertEqual(relationship_stage("approved"), Stage.PUBLISHED)
        self.assertEqual(relationship_stage("withdrawn"), Stage.WITHDRAWN)

    def test_unknown(self):
        self.assertEqual(relationship_stage("???"), Stage.UNKNOWN)


class DatasetStageTest(SimpleTestCase):
    def test_every_status_has_a_stage(self):
        for raw in SubmissionStatus.values:
            self.assertNotEqual(dataset_stage(raw), Stage.UNKNOWN, raw)

    def test_validation_failure_needs_the_contributor(self):
        self.assertEqual(dataset_stage("VALIDATION_FAILED"), Stage.NEEDS_YOU)

    def test_import_failure_is_not_the_contributors_problem(self):
        self.assertEqual(dataset_stage("IMPORT_FAILED"), Stage.PROCESSING)

    def test_unknown(self):
        self.assertEqual(dataset_stage("???"), Stage.UNKNOWN)


class PhotoStageTest(SimpleTestCase):
    def stage(self, *, withdrawn=False, published=False, record="accepted"):
        return photo_stage(
            withdrawn=withdrawn, in_published_version=published, record_status=record
        )

    def test_withdrawn_wins(self):
        self.assertEqual(self.stage(withdrawn=True, published=True), Stage.WITHDRAWN)

    def test_in_a_published_version(self):
        self.assertEqual(self.stage(published=True), Stage.PUBLISHED)

    def test_waiting_while_the_records_change_is_pending(self):
        self.assertEqual(self.stage(record="pending_review"), Stage.IN_REVIEW)

    def test_decided_without_reaching_a_version(self):
        self.assertEqual(self.stage(record="accepted"), Stage.NOT_ACCEPTED)
