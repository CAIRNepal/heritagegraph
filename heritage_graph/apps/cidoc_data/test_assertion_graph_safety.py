"""A claim nobody accepted never changes the public graph. Test data."""

import tempfile
from unittest import mock

from apps.cidoc_data.models import (
    ArchitecturalStructure,
    DataSource,
    Deity,
    HeritageAssertion,
    Location,
)
from apps.graph.kg_engine.engine import KnowledgeGraphEngine
from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from django.test import override_settings
from rest_framework.test import APITestCase

URL = "/api/v1/cidoc/assertions/"


def _ct(model):
    return ContentType.objects.get_for_model(model)


class AssertionGraphSafetyTest(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.user = get_user_model().objects.create_user(
            username="plain", email="p@example.org"
        )
        cls.source = DataSource.objects.create(name="Test source", source_type="web")
        cls.deity = Deity.objects.create(name="Test Deity", status="accepted")
        cls.place = Location.objects.create(name="Test Place", status="accepted")
        # The place link of this structure is stated by its column alone.
        cls.structure = ArchitecturalStructure.objects.create(
            name="Test Temple",
            structure_type="temple",
            status="accepted",
            has_current_location=cls.place,
        )

    def setUp(self):
        media = tempfile.TemporaryDirectory()
        self.addCleanup(media.cleanup)
        override = override_settings(MEDIA_ROOT=media.name)
        override.enable()
        self.addCleanup(override.disable)
        self.store = mock.MagicMock()

    def synced(self):
        """RDF sync on, writing to a recording store; on-commit hooks run."""
        engine = KnowledgeGraphEngine(self.store)
        patches = (
            override_settings(RDF_SYNC_ENABLED=True),
            mock.patch(
                "apps.graph.kg_engine.engine.get_kg_engine", return_value=engine
            ),
        )
        for p in patches:
            p.__enter__()
            self.addCleanup(p.__exit__, None, None, None)
        return self.captureOnCommitCallbacks(execute=True)

    def fields(self, prop="relationship.invokes_deity", target=None, **extra):
        target = target or self.deity
        return {
            "content_type": _ct(ArchitecturalStructure),
            "object_id": self.structure.pk,
            "object_content_type": _ct(type(target)),
            "object_object_id": target.pk,
            "asserted_property": prop,
            "confidence": "likely",
            "source": self.source,
            "reconciliation_status": "accepted",
            **extra,
        }

    def claim(self, *args, **extra):
        return HeritageAssertion.objects.create(**self.fields(*args, **extra))

    def post(self, prop, target=None, **extra):
        row = self.fields(prop, target)
        data = {
            **row,
            "content_type": row["content_type"].pk,
            "object_content_type": row["object_content_type"].pk,
            "source": str(self.source.pk),
            **extra,
        }
        self.client.force_authenticate(self.user)
        with self.synced():
            response = self.client.post(URL, data, format="json")
        self.assertEqual(response.status_code, 201, response.content)
        return response

    def public_deletes(self):
        return [c for c in self.store.update.call_args_list if "DELETE" in c.args[0]]

    def test_a_proposal_under_another_spelling_touches_nothing(self):
        self.claim()
        for prop in (
            "relationship.invokesDeity",
            "relationship.relationship.invokes_deity",
            "relationship.invokes_deity",
        ):
            with self.subTest(prop=prop):
                self.post(prop)
                self.assertEqual(self.store.method_calls, [])

    def test_a_proposal_for_a_column_link_touches_nothing(self):
        self.post("relationship.has_current_location", self.place)
        self.assertEqual(self.store.method_calls, [])

    def test_a_proposed_event_claim_cannot_write_into_a_named_graph(self):
        self.client.force_authenticate(self.user)
        with self.synced():
            response = self.client.post(
                URL,
                {
                    "content_type": _ct(ArchitecturalStructure).pk,
                    "object_id": self.structure.pk,
                    "asserted_property": "was_produced_by",
                    "asserted_value": "",
                    "named_graph": "https://example.org/test/graph/public",
                    "source": str(self.source.pk),
                },
                format="json",
            )
        self.assertEqual(response.status_code, 403, response.content)
        self.assertEqual(self.store.method_calls, [])

    def test_rejecting_or_deleting_a_proposal_touches_nothing(self):
        row = self.claim(reconciliation_status="pending")
        with self.synced():
            row.reconciliation_status = "rejected"
            row.save()
            row.delete()
        self.assertEqual(self.store.method_calls, [])

    def test_rejecting_another_spelling_keeps_the_stated_edge(self):
        self.claim()
        other = self.claim("relationship.invokesDeity")
        with self.synced():
            other.reconciliation_status = "rejected"
            other.save()
        self.assertEqual(self.public_deletes(), [])

    def test_rejecting_a_claim_keeps_the_edge_the_column_states(self):
        row = self.claim("relationship.has_current_location", self.place)
        with self.synced():
            row.reconciliation_status = "rejected"
            row.save()
        self.assertEqual(self.public_deletes(), [])

    def test_a_withdrawn_claim_nothing_else_states_leaves_the_graph(self):
        for status in ("rejected", "superseded"):
            with self.subTest(status=status):
                row = self.claim()
                self.store.reset_mock()
                with self.synced():
                    row.reconciliation_status = status
                    row.save()
                self.assertTrue(self.public_deletes())

    def test_a_deleted_accepted_claim_leaves_the_graph(self):
        row = self.claim()
        with self.synced():
            row.delete()
        self.assertTrue(self.public_deletes())
