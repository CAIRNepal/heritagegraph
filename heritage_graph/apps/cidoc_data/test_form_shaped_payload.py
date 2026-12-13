"""Contribute forms post only the registry slots they render.

`test_registry_contribution_matrix` builds payloads from what the serializer
demands, so it cannot see a required column the form never collects. These
tests post exactly what the Tradition and Event forms send: name, the `note`
slot (shown as "published with the record as its description") and a source.
"""

from apps.cidoc_data.models import Event, Tradition
from django.contrib.auth import get_user_model
from rest_framework import status
from rest_framework.test import APITestCase

User = get_user_model()


class FormShapedPayloadTest(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username="form-contributor", email="f@example.com", password="pw"
        )
        self.client.force_authenticate(user=self.user)

    def _post(self, endpoint, **extra):
        payload = {"name": "Form record", "source_citation": "Field visit, 2026"}
        payload.update(extra)
        return self.client.post(endpoint, payload, format="json")

    def test_tradition_note_becomes_description(self):
        resp = self._post("/cidoc/traditions/", note="Practised in Bhaktapur.")
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED, resp.content)
        row = Tradition.objects.get(pk=resp.json()["id"])
        self.assertEqual(row.description, "Practised in Bhaktapur.")
        self.assertEqual(resp.json()["note"], "Practised in Bhaktapur.")

    def test_tradition_without_note_is_accepted(self):
        resp = self._post("/cidoc/traditions/")
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED, resp.content)
        self.assertEqual(Tradition.objects.get(pk=resp.json()["id"]).description, "")

    def test_explicit_description_wins_over_note(self):
        resp = self._post(
            "/cidoc/traditions/", description="Explicit.", note="From the form."
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED, resp.content)
        self.assertEqual(
            Tradition.objects.get(pk=resp.json()["id"]).description, "Explicit."
        )

    def test_event_form_payload_gets_defaults(self):
        resp = self._post("/cidoc/events/", note="A one-off event.")
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED, resp.content)
        row = Event.objects.get(pk=resp.json()["id"])
        self.assertEqual(row.description, "A one-off event.")
        self.assertEqual(row.type, "historical")
        self.assertEqual(row.recurrence, "one_time")

    def test_event_keeps_values_it_is_given(self):
        resp = self._post("/cidoc/events/", type="festival", recurrence="annual")
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED, resp.content)
        row = Event.objects.get(pk=resp.json()["id"])
        self.assertEqual((row.type, row.recurrence), ("festival", "annual"))

    def test_anonymous_cannot_post(self):
        self.client.force_authenticate(user=None)
        resp = self._post("/cidoc/traditions/", note="x")
        self.assertIn(resp.status_code, (401, 403))
