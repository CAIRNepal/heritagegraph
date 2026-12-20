"""Saved tellings (spec 010 D9).

A ``Story`` is one telling of one subject through one lens at one length. The
cache key is ``(subject_ref, lens, length, facts_hash, prompt_version)``:
without the model, so one good telling serves everyone. Stale and withdrawn
rows are kept for history; only one live row may exist per key.
"""

import uuid

from django.conf import settings
from django.db import models
from django.db.models import Q


class Story(models.Model):
    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        PUBLISHED = "published", "Published"
        STALE = "stale", "Stale"
        WITHDRAWN = "withdrawn", "Withdrawn"

    class Narrator(models.TextChoices):
        TEMPLATE = "template", "Template"
        HOUSE = "house", "House narrator"
        BYOK = "byok", "Visitor's own model"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    slug = models.SlugField(max_length=160, unique=True)
    subject_ref = models.CharField(max_length=80, db_index=True)
    subject_label = models.CharField(max_length=300)
    subject_class = models.CharField(max_length=80)
    subject_category = models.CharField(max_length=40, blank=True)
    cover = models.CharField(max_length=500, blank=True)
    lens = models.CharField(max_length=40, default="default")
    length = models.CharField(max_length=20, default="standard")
    plan = models.JSONField(default=dict)
    packet = models.JSONField(default=dict)
    facts_hash = models.CharField(max_length=64, db_index=True)
    fact_ids = models.JSONField(default=list)
    prompt_version = models.CharField(max_length=40, blank=True, default="")
    narrator = models.CharField(
        max_length=20, choices=Narrator.choices, default=Narrator.TEMPLATE
    )
    provider = models.CharField(max_length=40, blank=True)
    model = models.CharField(max_length=120, blank=True)
    parent = models.ForeignKey(
        "self",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="branches",
    )
    via_predicate = models.CharField(max_length=120, blank=True)
    status = models.CharField(
        max_length=20, choices=Status.choices, default=Status.PUBLISHED
    )
    tokens_in = models.IntegerField(default=0)
    tokens_out = models.IntegerField(default=0)
    cost_usd = models.DecimalField(max_digits=10, decimal_places=6, default=0)
    play_count = models.IntegerField(default=0)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="stories",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "story"
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=[
                    "subject_ref",
                    "lens",
                    "length",
                    "facts_hash",
                    "prompt_version",
                ],
                condition=Q(status__in=["draft", "published"]),
                name="story_cache_key",
            )
        ]

    def __str__(self) -> str:
        return self.slug


class StoryChapter(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    story = models.ForeignKey(Story, on_delete=models.CASCADE, related_name="chapters")
    order = models.PositiveSmallIntegerField()
    title = models.CharField(max_length=200)
    beat = models.CharField(max_length=40, blank=True)
    question = models.CharField(max_length=200, blank=True)
    # [{text, facts[], mentions[{ref, label, start, end}], tone}]
    segments = models.JSONField(default=list)
    # Mention markup stripped and numbers expanded for speech.
    spoken_text = models.TextField(blank=True)
    narrator = models.CharField(
        max_length=20, choices=Story.Narrator.choices, default=Story.Narrator.TEMPLATE
    )
    model = models.CharField(max_length=120, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "story_chapter"
        ordering = ["story_id", "order"]
        constraints = [
            models.UniqueConstraint(
                fields=["story", "order"], name="story_chapter_order"
            )
        ]
