"""Core flows must work with the graph store, cache broker and worker ABSENT.

Every test runs with the optional-service switches in their "absent" state and
with ``socket.connect`` / ``requests`` instrumented: any attempt to reach an RDF
endpoint, a Redis broker or any other network peer is recorded and fails the
test. Celery is not eager, so a ``.delay`` that tried to reach a broker would
be caught.
"""

from __future__ import annotations

import socket
from unittest import mock

import requests
from apps.cidoc_data.models import Location
from apps.heritage_data import contributor_terms
from apps.heritage_data.models import (
    CulturalEntity,
    Project,
    ProjectMembership,
    ReviewerRole,
    Revision,
)
from django.contrib.auth import get_user_model
from django.test import SimpleTestCase, override_settings
from rest_framework import status
from rest_framework.test import APITestCase

from task_dispatch import safe_delay

User = get_user_model()

ABSENT = dict(
    RDF_SYNC_ENABLED=False,
    RDF_ENDPOINT_URL="",
    RDF_QUERY_URL="",
    ASYNC_TASKS_ENABLED=False,
    CELERY_TASK_ALWAYS_EAGER=False,
    CELERY_BROKER_URL="redis://127.0.0.1:1/0",
    OCR_ENABLED=False,
)


class _NetworkGuard:
    """Record (and refuse) every outbound socket / HTTP connection attempt."""

    def __init__(self) -> None:
        self.attempts: list[str] = []

    def __enter__(self):
        def _sock(self_, address, *a, **k):
            self.attempts.append(f"socket {address!r}")
            raise OSError("network disabled by test")

        def _http(self_, method, url, *a, **k):
            self.attempts.append(f"http {method} {url}")
            raise requests.ConnectionError("network disabled by test")

        self._patches = [
            mock.patch.object(socket.socket, "connect", _sock),
            mock.patch.object(socket.socket, "connect_ex", _sock),
            mock.patch.object(requests.sessions.Session, "request", _http),
        ]
        for p in self._patches:
            p.start()
        return self

    def __exit__(self, *exc):
        for p in self._patches:
            p.stop()


@override_settings(**ABSENT)
class CoreLoopWithoutOptionalServicesTests(APITestCase):
    def setUp(self):
        self.contributor = User.objects.create_user(
            username="core_contrib", email="core-c@example.com", password="pw"
        )
        self.reviewer = User.objects.create_user(
            username="core_reviewer",
            email="core-r@example.com",
            password="pw",
            is_staff=True,
        )
        ReviewerRole.objects.create(
            user=self.reviewer, role="expert_curator", is_active=True
        )
        contributor_terms.accept(self.contributor)

    def test_contribute_review_accept_public_read(self):
        label = "Core Loop Stupa"
        with _NetworkGuard() as net:
            self.client.force_authenticate(user=self.contributor)
            with self.captureOnCommitCallbacks(execute=True):
                resp = self.client.post(
                    "/api/v1/cidoc/locations/",
                    {
                        "source_citation": "Test fixture source.",
                        "name": label,
                        "description": "Core loop without optional services.",
                        "type": "archaeological_site",
                        "current_status": "preserved",
                    },
                    format="json",
                )
            self.assertEqual(resp.status_code, status.HTTP_201_CREATED, resp.content)
            loc_id = resp.json()["id"]

            loc = Location.objects.get(pk=loc_id)
            self.assertEqual(loc.status, "pending_review")
            entity = CulturalEntity.objects.get(name=label)
            self.assertEqual(entity.status, "pending_review")
            self.assertTrue(Revision.objects.filter(entity=entity).exists())

            self.client.force_authenticate(user=self.reviewer)
            with self.captureOnCommitCallbacks(execute=True):
                decide = self.client.post(
                    f"/api/v1/data/api/review-workspace/{entity.entity_id}/decide/",
                    {
                        "verdict": "accept",
                        "feedback": "accept",
                        "conflict_handling": "not_applicable",
                    },
                    format="json",
                )
            self.assertEqual(decide.status_code, status.HTTP_201_CREATED, decide.content)
            entity.refresh_from_db()
            loc.refresh_from_db()
            self.assertEqual(entity.status, "accepted")
            self.assertEqual(loc.status, "accepted")

            # Accepting is not publishing: until a reviewer publishes it, an
            # anonymous reader cannot see the record.
            self.assertEqual(loc.visibility, "private")
            self.client.force_authenticate(user=None)
            hidden = self.client.get(f"/api/v1/cidoc/locations/{loc_id}/")
            self.assertEqual(hidden.status_code, 404, hidden.content)

            self.client.force_authenticate(user=self.reviewer)
            with self.captureOnCommitCallbacks(execute=True):
                publish = self.client.post(
                    f"/api/v1/cidoc/locations/{loc_id}/set-visibility/",
                    {"visibility": "public"},
                    format="json",
                )
            self.assertEqual(publish.status_code, 200, publish.content)

            self.client.force_authenticate(user=None)
            listing = self.client.get("/api/v1/cidoc/locations/", {"search": label})
            self.assertEqual(listing.status_code, 200, listing.content)
            self.assertTrue(
                any(
                    r.get("id") == loc_id and r.get("status") == "accepted"
                    for r in listing.json().get("results", [])
                )
            )
            detail = self.client.get(f"/api/v1/cidoc/locations/{loc_id}/")
            self.assertEqual(detail.status_code, 200, detail.content)
            self.assertEqual(detail.json()["name"], label)

            disc = self.client.get("/api/v1/cidoc/discovery/")
            self.assertEqual(disc.status_code, 200, disc.content)
            self.assertIn("counts", disc.json())

        self.assertEqual(net.attempts, [], "core flow attempted network access")

    def test_project_create_and_membership(self):
        with _NetworkGuard() as net:
            self.client.force_authenticate(user=self.contributor)
            created = self.client.post(
                "/api/v1/data/projects/",
                {"slug": "core-project", "title": "Core Project"},
                format="json",
            )
            self.assertEqual(created.status_code, 201, created.content)
            project = Project.objects.get(slug="core-project")
            self.assertEqual(project.owner_id, self.contributor.pk)
            self.assertTrue(
                ProjectMembership.objects.filter(
                    project=project,
                    user=self.contributor,
                    role=ProjectMembership.ROLE_OWNER,
                ).exists()
            )

            added = self.client.post(
                "/api/v1/data/projects/core-project/memberships/",
                {"user_id": str(self.reviewer.pk), "role": ProjectMembership.ROLE_VIEWER},
                format="json",
            )
            self.assertEqual(added.status_code, 201, added.content)
            self.assertTrue(
                ProjectMembership.objects.filter(
                    project=project, user=self.reviewer
                ).exists()
            )
            members = self.client.get("/api/v1/data/projects/core-project/memberships/")
            self.assertEqual(members.status_code, 200, members.content)
        self.assertEqual(net.attempts, [], "project flow attempted network access")


@override_settings(**ABSENT)
class OptionalEndpointsReturn503Tests(APITestCase):
    def test_optional_graph_endpoints_report_not_configured(self):
        sparql = "SELECT%20*%20WHERE%20%7B%3Fs%20%3Fp%20%3Fo%7D"
        with _NetworkGuard() as net:
            for path in (
                "/api/v1/cidoc/kg/stats/",
                "/api/v1/cidoc/kg/graph/",
                "/api/v1/cidoc/kg/neighborhood/?uri=https://cair-nepal.org/heritagegraph/resource/x",
                f"/api/v1/cidoc/sparql/?query={sparql}",
                f"/sparql/?query={sparql}",
                "/lod/resource/tradition/37",
            ):
                resp = self.client.get(path)
                self.assertEqual(resp.status_code, 503, f"{path}: {resp.status_code}")
                self.assertIn(b"optional service not configured", resp.content.lower())
            # The VoID description is a static file: served with no store at all.
            self.assertEqual(self.client.get("/lod/dataset/").status_code, 200)
            post = self.client.post(
                "/api/v1/cidoc/kg/query/",
                {"query": "SELECT * WHERE { ?s ?p ?o }"},
                format="json",
            )
            self.assertEqual(post.status_code, 503)
        self.assertEqual(net.attempts, [])

    @override_settings(RDF_SYNC_ENABLED=True)
    def test_enabled_endpoints_are_not_blocked(self):
        # With the switch on, the guard must step aside (store may be empty).
        resp = self.client.get("/api/v1/cidoc/kg/stats/")
        self.assertNotEqual(resp.status_code, 503, resp.content)


@override_settings(**ABSENT)
class SafeDelayTests(SimpleTestCase):
    def test_disabled_never_touches_task_or_network(self):
        task = mock.Mock()
        with _NetworkGuard() as net:
            self.assertIsNone(safe_delay(task, "a"))
        task.delay.assert_not_called()
        self.assertEqual(net.attempts, [])

    @override_settings(ASYNC_TASKS_ENABLED=True)
    def test_enabled_dispatches(self):
        task = mock.Mock()
        task.delay.return_value = "queued"
        self.assertEqual(safe_delay(task, "a", k=1), "queued")
        task.delay.assert_called_once_with("a", k=1)

    @override_settings(ASYNC_TASKS_ENABLED=True)
    def test_enabled_but_broker_down_is_swallowed(self):
        task = mock.Mock()
        task.delay.side_effect = ConnectionError("broker down")
        self.assertIsNone(safe_delay(task, "a"))

    @override_settings(CELERY_TASK_ALWAYS_EAGER=True)
    def test_eager_runs_inline_even_when_async_disabled(self):
        task = mock.Mock()
        safe_delay(task, "a")
        task.delay.assert_called_once_with("a")
