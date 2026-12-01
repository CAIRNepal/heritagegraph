"""Shared test helpers for record visibility.

Accepting a contribution does not publish it: a reviewer makes the record public as
a separate, audited action. Tests that expect a record to be publicly served after
acceptance must perform that step through the real ``set-visibility`` endpoint, so
they exercise the actual authority instead of a shortcut.
"""

from __future__ import annotations

from django.urls import reverse
from rest_framework.test import APIClient


def set_visibility_as(user, instance, visibility, reason="test"):
    """POST to the real ``set-visibility`` action as ``user``; returns the response."""
    client = APIClient()
    client.force_authenticate(user=user)
    url = reverse(
        f"{instance._meta.model_name}-set-visibility", kwargs={"pk": instance.pk}
    )
    return client.post(url, {"visibility": visibility, "reason": reason}, format="json")


def publish_as_reviewer(instance, reviewer):
    """Make ``instance`` public the way a reviewer does, asserting it succeeded."""
    response = set_visibility_as(reviewer, instance, "public", "test publish")
    assert response.status_code == 200, response.content
    instance.refresh_from_db()
    return instance
