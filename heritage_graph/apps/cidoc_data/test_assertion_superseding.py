"""A replacement takes effect when it is accepted, and not before. Test data."""

import tempfile
from unittest import mock

from apps.cidoc_data import identity_services
from apps.cidoc_data import public_catalog as catalog
from apps.cidoc_data.identity_constants import IDENTITY_SAME_REFERENT_PROPERTY
from apps.cidoc_data.models import (
    ArchitecturalStructure,
    Deity,
    EntityCluster,
    HeritageAssertion,
)
from apps.graph.kg_engine.engine import KnowledgeGraphEngine
from django.contrib.contenttypes.models import ContentType
from django.test import TestCase, override_settings


def _ct(model):
    return ContentType.objects.get_for_model(model)


class SupersedingTest(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.structure = ArchitecturalStructure.objects.create(
            name="Test Temple", structure_type="temple", status="accepted"
        )
        cls.deity = Deity.objects.create(name="Test Deity", status="accepted")

    def setUp(self):
        # Retiring a claim with RDF sync on writes a retraction file.
        media = tempfile.TemporaryDirectory()
        self.addCleanup(media.cleanup)
        override = override_settings(MEDIA_ROOT=media.name)
        override.enable()
        self.addCleanup(override.disable)

    def claim(self, **extra):
        fields = {
            "content_type": _ct(ArchitecturalStructure),
            "object_id": self.structure.pk,
            "object_content_type": _ct(Deity),
            "object_object_id": self.deity.pk,
            "asserted_property": "relationship.invokes_deity",
            "reconciliation_status": "accepted",
            "confidence": "likely",
        }
        with self.captureOnCommitCallbacks(execute=True):
            return HeritageAssertion.objects.create(**(fields | extra))

    def shown(self):
        kind = catalog.KIND_BY_KEY["structure"]
        return [
            r["source_citation"] for r in catalog.relations_for(kind, self.structure)
        ]

    def status(self, row):
        return HeritageAssertion.objects.get(pk=row.pk).reconciliation_status

    def test_a_pending_replacement_changes_nothing(self):
        old = self.claim(source_citation="old")
        self.claim(
            source_citation="new", supersedes=old, reconciliation_status="pending"
        )
        self.assertEqual(self.shown(), ["old"])
        self.assertEqual(self.status(old), "accepted")

    def test_an_accepted_replacement_is_the_one_shown(self):
        old = self.claim(source_citation="old")
        self.claim(source_citation="new", supersedes=old)
        self.assertEqual(self.shown(), ["new"])
        self.assertEqual(self.status(old), "superseded")

    def test_a_replacement_accepted_later_takes_effect_then(self):
        old = self.claim(source_citation="old")
        new = self.claim(
            source_citation="new", supersedes=old, reconciliation_status="pending"
        )
        new.reconciliation_status = "accepted"
        with self.captureOnCommitCallbacks(execute=True):
            new.save()
        self.assertEqual(self.shown(), ["new"])
        self.assertEqual(self.status(old), "superseded")

    def test_the_replaced_claim_leaves_the_public_graph(self):
        old = self.claim(source_citation="old")
        engine = mock.MagicMock()
        with (
            override_settings(RDF_SYNC_ENABLED=True),
            mock.patch(
                "apps.graph.kg_engine.engine.get_kg_engine", return_value=engine
            ),
        ):
            self.claim(source_citation="new", supersedes=old)
        removed = [c.args[0].pk for c in engine.unpublish_assertion.call_args_list]
        self.assertEqual(removed, [old.pk])

    def public_deletes(self, assertion):
        store = mock.MagicMock()
        with override_settings(RDF_SYNC_ENABLED=True):
            KnowledgeGraphEngine(store).unpublish_assertion(assertion)
        return [c for c in store.update.call_args_list if "DELETE" in c.args[0]]

    def test_an_edge_another_accepted_claim_states_stays_in_the_graph(self):
        first = self.claim(source_citation="first")
        second = self.claim(source_citation="second")
        first.reconciliation_status = "superseded"
        first.save()
        self.assertEqual(self.public_deletes(first), [])
        second.reconciliation_status = "superseded"
        second.save()
        self.assertTrue(self.public_deletes(second))


class MembershipSupersedingTest(TestCase):
    """The identity layer reads the same replacement chain."""

    def setUp(self):
        self.structure = ArchitecturalStructure.objects.create(
            name="Test Temple", structure_type="temple", status="accepted"
        )

    def member(self, **extra):
        cluster = EntityCluster.objects.create(
            canonical_label="Test", type_scope="architecturalstructure"
        )
        fields = {
            "content_type": _ct(ArchitecturalStructure),
            "object_id": self.structure.pk,
            "asserted_property": IDENTITY_SAME_REFERENT_PROPERTY,
            "entity_cluster": cluster,
            "reconciliation_status": "accepted",
            "confidence": "certain",
        }
        with self.captureOnCommitCallbacks(execute=True):
            return HeritageAssertion.objects.create(**(fields | extra))

    def active(self):
        return [
            row.pk
            for row in identity_services.active_memberships_for_subject(
                _ct(ArchitecturalStructure), self.structure.pk
            )
        ]

    def test_a_pending_replacement_keeps_the_membership_active(self):
        old = self.member()
        self.member(supersedes=old, reconciliation_status="pending")
        self.assertEqual(self.active(), [old.pk])

    def test_importers_find_a_membership_that_replaced_another(self):
        from apps.cidoc_data.danam_import.materialize import _ensure_identity_cluster

        new = self.member(supersedes=self.member())
        clusters = EntityCluster.objects.count()
        _ensure_identity_cluster(self.structure, "Test", {}, dry_run=False)
        self.assertEqual(EntityCluster.objects.count(), clusters)
        self.assertEqual(self.active(), [new.pk])

    def test_bootstrap_counts_a_replacement_as_membership(self):
        from django.core.management import call_command

        self.member(supersedes=self.member())
        clusters = EntityCluster.objects.count()
        with self.captureOnCommitCallbacks(execute=True):
            call_command("bootstrap_identity_clusters", stdout=mock.MagicMock())
        self.assertEqual(EntityCluster.objects.count(), clusters)
