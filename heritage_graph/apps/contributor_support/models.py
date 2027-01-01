"""Consent, visibility and capture data that sits beside a contribution.

Nothing here adds fields to existing models, and none of it is projected into
the public graph or the search index.
"""

from __future__ import annotations

import uuid

from apps.cidoc_data.models import ACCESS_TIER_CHOICES
from apps.heritage_data.gallery_media import gallery_storage
from django.conf import settings
from django.contrib.contenttypes.models import ContentType
from django.db import models

REVIEW_STATUSES = [
    ("pending", "Waiting for review"),
    ("approved", "Approved"),
    ("rejected", "Not approved"),
]


class Base(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class VisibilityChoice(Base):
    """Who may see a record. Append-only: the newest row is the current choice."""

    entity = models.ForeignKey(
        "heritage_data.CulturalEntity",
        on_delete=models.CASCADE,
        related_name="visibility_choices",
    )
    tier = models.CharField(max_length=32, choices=ACCESS_TIER_CHOICES)
    reason = models.CharField(max_length=300, blank=True)
    set_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+"
    )

    class Meta:
        db_table = "contributor_support_visibility"
        ordering = ["-created_at"]


class OralAccount(Base):
    """Who told something, how they know it, and what they agreed to."""

    HOW_KNOWN = [
        ("witnessed", "They saw it"),
        ("told", "They were told it"),
        ("family_tradition", "A family tradition"),
        ("guthi_tradition", "A guthi tradition"),
    ]
    AGREED_TO = [
        ("publish", "It may be published with the record"),
        ("review_only", "Only reviewers may see it"),
    ]
    NAMING = [("named", "Name them"), ("anonymous", "Do not name them")]

    entity = models.ForeignKey(
        "heritage_data.CulturalEntity",
        on_delete=models.CASCADE,
        related_name="oral_accounts",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+"
    )
    speaker_name = models.CharField(max_length=200, blank=True)
    how_known = models.CharField(max_length=32, choices=HOW_KNOWN)
    place = models.CharField(max_length=200, blank=True)
    told_when = models.CharField(max_length=100, blank=True)
    # Blank means unanswered, which is treated as the most protective answer.
    agreed_to = models.CharField(max_length=32, choices=AGREED_TO, blank=True)
    naming = models.CharField(max_length=16, choices=NAMING, blank=True)

    class Meta:
        db_table = "contributor_support_oral_account"
        ordering = ["created_at"]


class SupportPhoto(Base):
    """A photograph for a field note, sighting or inscription.

    Only a re-encoded JPEG without metadata is stored, so no copy anywhere
    carries the location a phone writes into the file.
    """

    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+"
    )
    file = models.FileField(upload_to="contributor_support/", storage=gallery_storage)
    sha256 = models.CharField(max_length=64)
    license = models.CharField(max_length=200, blank=True)
    credit = models.CharField(max_length=255, blank=True)
    consent_basis = models.CharField(max_length=32, blank=True)
    alt_text = models.CharField(max_length=500, blank=True)

    class Meta:
        db_table = "contributor_support_photo"
        ordering = ["-created_at"]


class RecordPhotoAttachment(Base):
    """A photo sent with a record that has not been accepted yet."""

    entity = models.ForeignKey(
        "heritage_data.CulturalEntity",
        on_delete=models.CASCADE,
        related_name="photo_attachments",
    )
    media = models.OneToOneField(
        "heritage_data.Media", on_delete=models.CASCADE, related_name="+"
    )

    class Meta:
        db_table = "contributor_support_record_photo"
        ordering = ["created_at"]


class Inscription(Base):
    """An inscription cited for a record: what the stone says, then a reading of it."""

    entity = models.ForeignKey(
        "heritage_data.CulturalEntity",
        on_delete=models.CASCADE,
        related_name="inscriptions",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+"
    )
    photo = models.ForeignKey(
        SupportPhoto, on_delete=models.PROTECT, null=True, blank=True, related_name="+"
    )
    position = models.CharField(max_length=300)
    script = models.CharField(max_length=100, blank=True)
    lines = models.JSONField(default=list)
    reading = models.TextField(blank=True)
    status = models.CharField(max_length=16, choices=REVIEW_STATUSES, default="pending")
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+"
    )

    class Meta:
        db_table = "contributor_support_inscription"
        ordering = ["created_at"]


class FieldNote(Base):
    """A photo, a place and a sentence, kept private until made into a record."""

    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+"
    )
    text = models.CharField(max_length=500)
    place_text = models.CharField(max_length=200, blank=True)
    latitude = models.FloatField(null=True, blank=True)
    longitude = models.FloatField(null=True, blank=True)
    location_exact = models.BooleanField(default=False)
    photo = models.ForeignKey(
        SupportPhoto, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    entity = models.ForeignKey(
        "heritage_data.CulturalEntity",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )

    class Meta:
        db_table = "contributor_support_field_note"
        ordering = ["-created_at"]


class Sighting(Base):
    """One observation of a ritual or festival on one date. Not proof of more."""

    observer = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+"
    )
    content_type = models.ForeignKey(ContentType, on_delete=models.CASCADE)
    object_id = models.PositiveIntegerField()
    observed_on = models.DateField()
    place_text = models.CharField(max_length=200, blank=True)
    note = models.CharField(max_length=500)
    photo = models.ForeignKey(
        SupportPhoto, on_delete=models.PROTECT, null=True, blank=True, related_name="+"
    )
    status = models.CharField(max_length=16, choices=REVIEW_STATUSES, default="pending")
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+"
    )

    class Meta:
        db_table = "contributor_support_sighting"
        ordering = ["-observed_on", "-created_at"]
        indexes = [models.Index(fields=["content_type", "object_id", "status"])]
