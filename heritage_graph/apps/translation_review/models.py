import uuid

from django.conf import settings
from django.contrib.contenttypes.fields import GenericForeignKey
from django.contrib.contenttypes.models import ContentType
from django.db import models


class TranslationSuggestion(models.Model):
    """One proposed translation of one field of one published record (ADR 0003).

    Nothing a machine or a contributor proposes is published until a reviewer
    accepts it: acceptance is the only path that writes ``translations`` on the
    record (see ``transitions.accept``).
    """

    class Origin(models.TextChoices):
        HUMAN = "human", "Human"
        MACHINE = "machine", "Machine"

    class Status(models.TextChoices):
        PENDING = "pending", "Pending review"
        ACCEPTED = "accepted", "Accepted"
        REJECTED = "rejected", "Rejected"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    content_type = models.ForeignKey(ContentType, on_delete=models.CASCADE, related_name="+")
    object_id = models.CharField(max_length=64)
    target = GenericForeignKey("content_type", "object_id")
    slot = models.CharField(max_length=64, help_text="The translatable field, e.g. description.")
    language = models.CharField(max_length=16, help_text="Registered BCP-47 tag of the translation.")
    text = models.TextField()
    source_language = models.CharField(max_length=16, blank=True)
    source_text = models.TextField(
        help_text="The record's own text when this was proposed; acceptance is refused if it has changed."
    )
    origin = models.CharField(max_length=16, choices=Origin.choices)
    engine = models.CharField(max_length=120, blank=True, help_text="Model that produced a machine suggestion.")
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.PENDING)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        on_delete=models.SET_NULL,
        related_name="translation_suggestions",
    )
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="translation_reviews",
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)
    review_note = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "translation_suggestion"
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["status", "-created_at"]),
            models.Index(fields=["content_type", "object_id", "slot", "language"]),
        ]

    def __str__(self) -> str:
        return f"{self.content_type.model}:{self.object_id} {self.slot}[{self.language}] ({self.status})"
