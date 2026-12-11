"""Column types that differ by database.

Search runs on PostgreSQL in production (``tsvector``, ``vector``) but the
default development and CI database is SQLite. These fields store a sensible
plain-text form on SQLite so migrations and the fallback backend still work.
"""

from __future__ import annotations

import json

from django.db import models


class TsVectorField(models.Field):
    """``tsvector`` on PostgreSQL, ``text`` elsewhere (unused there)."""

    def db_type(self, connection):
        return "tsvector" if connection.vendor == "postgresql" else "text"

    def get_internal_type(self):
        return "TextField"


def vector_extension_available(connection) -> bool:
    """True when the connected PostgreSQL has the pgvector extension installed."""
    if connection.vendor != "postgresql":
        return False
    with connection.cursor() as cur:
        cur.execute("SELECT 1 FROM pg_extension WHERE extname = 'vector'")
        return cur.fetchone() is not None


class EmbeddingField(models.Field):
    """A fixed-size embedding: ``vector(N)`` when pgvector is installed, else JSON text.

    Without pgvector the value is stored as JSON text and semantic search is
    off (``search.semantic.available()`` is False); keyword search is unaffected.
    """

    def __init__(self, *args, dimensions: int = 1024, **kwargs):
        self.dimensions = dimensions
        super().__init__(*args, **kwargs)

    def deconstruct(self):
        name, path, args, kwargs = super().deconstruct()
        kwargs["dimensions"] = self.dimensions
        return name, path, args, kwargs

    def db_type(self, connection):
        if vector_extension_available(connection):
            return f"vector({self.dimensions})"
        return "text"

    def get_internal_type(self):
        return "TextField"

    def get_db_prep_value(self, value, connection, prepared=False):
        if value is None:
            return None
        return "[" + ",".join(repr(float(x)) for x in value) + "]"

    def from_db_value(self, value, expression, connection):
        if value is None or isinstance(value, list):
            return value
        try:
            return json.loads(value)
        except (TypeError, ValueError):
            return None
