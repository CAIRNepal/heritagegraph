"""Search tables. They are derived data: every row can be rebuilt from the
published catalog with ``manage.py search_reindex``. Postgres stays the source
of truth.
"""

import uuid

from django.conf import settings
from django.db import models

from .fields import EmbeddingField, TsVectorField

EMBEDDING_DIMENSIONS = getattr(settings, "SEARCH_EMBEDDING_DIMENSIONS", 1024)


class SearchSuggestion(models.Model):
    """One name a record goes by. Autocomplete reads only this table."""

    SOURCES = [
        ("name", "Name"),
        ("alias", "Alias"),
        ("label", "Language label"),
        ("curated", "Curated by an editor"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    label = models.CharField(max_length=300)
    normalized = models.CharField(max_length=300)
    kind = models.CharField(max_length=32)
    object_id = models.CharField(max_length=64)
    lang = models.CharField(max_length=8, blank=True)
    source = models.CharField(max_length=16, choices=SOURCES, default="name")
    is_primary = models.BooleanField(default=False)
    weight = models.IntegerField(
        default=0, help_text="Curator boost; higher sorts first."
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "search_suggestion"
        ordering = ["-weight", "label"]
        constraints = [
            models.UniqueConstraint(
                fields=["kind", "object_id", "normalized"],
                name="search_suggestion_unique_name",
            )
        ]
        indexes = [
            models.Index(fields=["kind", "object_id"], name="search_sugg_target")
        ]

    def __str__(self):
        return f"{self.label} ({self.kind})"


class SearchDocument(models.Model):
    """One row per published record, for ranked full-text search and facets."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    kind = models.CharField(max_length=32)
    object_id = models.CharField(max_length=64)
    category = models.CharField(max_length=32)
    title = models.CharField(max_length=300)
    title_norm = models.CharField(max_length=300)
    aliases_norm = models.TextField(blank=True)
    body = models.TextField(blank=True)
    body_norm = models.TextField(blank=True)
    place = models.CharField(max_length=200, blank=True)
    place_norm = models.CharField(max_length=200, blank=True)
    type = models.CharField(max_length=100, blank=True)
    year_start = models.IntegerField(null=True, blank=True)
    year_end = models.IntegerField(null=True, blank=True)
    facets = models.JSONField(default=dict, blank=True)
    search_vector = TsVectorField(null=True, blank=True, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "search_document"
        ordering = ["title_norm"]
        constraints = [
            models.UniqueConstraint(
                fields=["kind", "object_id"], name="search_document_unique_record"
            )
        ]
        indexes = [
            models.Index(fields=["category", "kind"], name="search_doc_category"),
            models.Index(fields=["year_start", "year_end"], name="search_doc_years"),
        ]

    def __str__(self):
        return f"{self.title} ({self.kind})"


class SearchChunk(models.Model):
    """A passage of a record with its embedding, for semantic retrieval."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    kind = models.CharField(max_length=32)
    object_id = models.CharField(max_length=64)
    field = models.CharField(
        max_length=32, help_text="card, description, note, biography ..."
    )
    lang = models.CharField(max_length=8, blank=True)
    text = models.TextField()
    embedding = EmbeddingField(dimensions=EMBEDDING_DIMENSIONS, null=True, blank=True)
    model_name = models.CharField(max_length=100)
    content_hash = models.CharField(max_length=64)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "search_chunk"
        ordering = ["kind", "object_id", "field"]
        constraints = [
            models.UniqueConstraint(
                fields=["kind", "object_id", "field"], name="search_chunk_unique_field"
            )
        ]

    def __str__(self):
        return f"{self.kind}/{self.object_id}/{self.field}"


class SearchQueryLog(models.Model):
    """What was searched and what it found. No user, no IP, no prompt text."""

    CHANNELS = [("web", "Web"), ("assistant", "Assistant"), ("mcp", "MCP")]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    query = models.CharField(max_length=80)
    channel = models.CharField(max_length=16, choices=CHANNELS, default="web")
    kind = models.CharField(max_length=32, blank=True)
    result_count = models.IntegerField(default=0)
    clicked_ref = models.CharField(max_length=80, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "search_query_log"
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["created_at"], name="search_log_created")]

    def __str__(self):
        return f"{self.channel}: {self.query} ({self.result_count})"
