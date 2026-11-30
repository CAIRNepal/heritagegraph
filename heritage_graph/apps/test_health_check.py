"""Tests for the public /health/ endpoint (real DB check)."""

from __future__ import annotations

from unittest import mock

from django.db import OperationalError, connection
from django.test import TestCase
from rest_framework.test import APIClient

SECRET = "FATAL: password authentication failed for user hg_admin at db.internal:5432"


class HealthEndpointTests(TestCase):
    def test_ok_when_db_reachable(self):
        res = self.client.get("/health/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), {"status": "ok"})

    def test_unauthenticated_with_bad_credentials_still_ok(self):
        res = APIClient().get("/health/", HTTP_AUTHORIZATION="Bearer garbage")
        self.assertEqual(res.status_code, 200)

    def test_unavailable_when_db_broken(self):
        with mock.patch.object(
            connection, "cursor", side_effect=OperationalError(SECRET)
        ):
            res = self.client.get("/health/")
        self.assertEqual(res.status_code, 503)
        self.assertEqual(res.json(), {"status": "unavailable"})

    def test_unavailable_when_query_raises(self):
        with mock.patch.object(connection, "cursor", side_effect=RuntimeError(SECRET)):
            res = self.client.get("/health/")
        self.assertEqual(res.status_code, 503)

    def test_body_leaks_no_exception_text(self):
        with mock.patch.object(
            connection, "cursor", side_effect=OperationalError(SECRET)
        ):
            res = self.client.get("/health/")
        body = res.content.decode()
        for fragment in ("hg_admin", "db.internal", "password", "FATAL"):
            self.assertNotIn(fragment, body)

    def test_failed_connection_is_closed_so_next_call_recovers(self):
        with (
            mock.patch.object(
                connection, "cursor", side_effect=OperationalError(SECRET)
            ),
            mock.patch.object(connection, "close") as close,
        ):
            self.assertEqual(self.client.get("/health/").status_code, 503)
        close.assert_called()
        self.assertEqual(self.client.get("/health/").status_code, 200)

    def test_head_supported(self):
        self.assertEqual(self.client.head("/health/").status_code, 200)
