"""KG upkeep: the maintenance command and the sync health signal."""

import io
from datetime import timedelta
from unittest import mock

from apps.graph.models import RDFSyncOutbox
from apps.health_check import KG_OUTBOX_STALE_SECONDS, check_kg_sync
from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone


class KgMaintenanceCommandTest(TestCase):
    def test_one_pass_drains_then_purges(self):
        calls = []

        def fake(name, *args, **kwargs):
            calls.append((name, args))

        with mock.patch(
            "apps.graph.management.commands.kg_maintenance.call_command", fake
        ):
            call_command("kg_maintenance", stdout=io.StringIO())
        self.assertEqual(
            calls,
            [
                ("rdf_drain_outbox", ("--limit", "500")),
                ("kg_purge_orphans", ("--apply",)),
            ],
        )

    def test_failing_step_does_not_abort_the_pass(self):
        calls = []

        def fake(name, *args, **kwargs):
            calls.append(name)
            if name == "rdf_drain_outbox":
                raise RuntimeError("store down")

        with mock.patch(
            "apps.graph.management.commands.kg_maintenance.call_command", fake
        ):
            call_command("kg_maintenance", stdout=io.StringIO(), stderr=io.StringIO())
        self.assertEqual(calls, ["rdf_drain_outbox", "kg_purge_orphans"])


class KgSyncHealthTest(TestCase):
    @override_settings(RDF_SYNC_ENABLED=False)
    def test_sync_off_is_unhealthy(self):
        result = check_kg_sync()
        self.assertFalse(result["healthy"])
        self.assertIn("503", result["message"])

    @override_settings(RDF_SYNC_ENABLED=True)
    def test_empty_outbox_is_healthy(self):
        result = check_kg_sync()
        self.assertTrue(result["healthy"])
        self.assertEqual(result["outbox_pending"], 0)

    @override_settings(RDF_SYNC_ENABLED=True)
    def test_stale_backlog_is_unhealthy(self):
        row = RDFSyncOutbox.objects.create(
            operation=RDFSyncOutbox.Operation.DELETE_SUBJECT, subject_uri="x"
        )
        RDFSyncOutbox.objects.filter(pk=row.pk).update(
            created_at=timezone.now() - timedelta(seconds=KG_OUTBOX_STALE_SECONDS + 5)
        )
        result = check_kg_sync()
        self.assertFalse(result["healthy"])
        self.assertEqual(result["outbox_pending"], 1)
