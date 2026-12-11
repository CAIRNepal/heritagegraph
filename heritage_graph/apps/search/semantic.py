"""Semantic retrieval with pgvector (optional).

Keyword search never depends on this module. Semantic search is on only when
``SEARCH_SEMANTIC_ENABLED`` is set, PostgreSQL has the pgvector extension and an
embedding provider key is configured; otherwise ``available()`` is False and
``retrieve(mode="hybrid")`` returns keyword results.

Embeddings are computed through OpenRouter's OpenAI-compatible endpoint. A
chunk is re-embedded only when its text or the model name changes.
"""

from __future__ import annotations

import hashlib
import logging
import os
from typing import Any, Iterable

from apps.cidoc_data import public_catalog as cat
from django.conf import settings
from django.db import connection

from .fields import vector_extension_available
from .models import SearchChunk, SearchDocument

logger = logging.getLogger(__name__)

BATCH = 32
MAX_CHUNK_CHARS = 1500
CHUNK_FIELDS = ("description", "note", "biography")


def model_name() -> str:
    return getattr(settings, "SEARCH_EMBEDDING_MODEL", "baai/bge-m3")


def available() -> bool:
    return bool(
        getattr(settings, "SEARCH_SEMANTIC_ENABLED", False)
        and os.environ.get("OPENROUTER_API_KEY")
        and vector_extension_available(connection)
    )


def embed(texts: list[str]) -> list[list[float]]:
    """Embeddings for ``texts`` in order. Raises on provider errors."""
    from apps.assistant.services.openrouter import _get_client

    client = _get_client()
    out = client.embeddings.create(model=model_name(), input=texts)
    vectors = [list(d.embedding) for d in sorted(out.data, key=lambda d: d.index)]
    dims = getattr(settings, "SEARCH_EMBEDDING_DIMENSIONS", 1024)
    if any(len(v) != dims for v in vectors):
        raise ValueError(f"Embedding model returned a size other than {dims}.")
    return vectors


def _fact_line(kind: cat.Kind, obj: Any) -> str:
    parts = [f"Name: {cat._text(obj.name)}", f"Kind: {kind.class_label}"]
    for field, label in kind.facts:
        value = cat._text(getattr(obj, field, ""))
        if value:
            parts.append(f"{label}: {value}")
    return ". ".join(parts)


def chunk_rows(kind: cat.Kind, obj: Any) -> list[tuple[str, str]]:
    """``(field, text)`` chunks: a metadata card, then long text fields."""
    rows = [("card", _fact_line(kind, obj))]
    for field in CHUNK_FIELDS:
        value = cat._text(getattr(obj, field, ""))
        if value:
            rows.append((field, value[:MAX_CHUNK_CHARS]))
    return rows


def _hash(text: str) -> str:
    return hashlib.sha256(f"{model_name()}\n{text}".encode()).hexdigest()


def index_embeddings(
    kinds: Iterable[str] | None = None, *, force: bool = False
) -> dict[str, int]:
    """Embed published records. Skips chunks whose text and model are unchanged."""
    stats = {"embedded": 0, "skipped": 0, "removed": 0}
    wanted = set(kinds) if kinds else None
    for kind in cat.KINDS:
        if wanted is not None and kind.key not in wanted:
            continue
        pending: list[tuple[str, str, str, str]] = []  # object_id, field, text, hash
        for obj in cat.published(kind).iterator(chunk_size=200):
            oid = str(obj.pk)
            current = {f: t for f, t in chunk_rows(kind, obj)}
            existing = {
                c.field: c.content_hash
                for c in SearchChunk.objects.filter(kind=kind.key, object_id=oid)
            }
            gone = set(existing) - set(current)
            if gone:
                stats["removed"] += SearchChunk.objects.filter(
                    kind=kind.key, object_id=oid, field__in=gone
                ).delete()[0]
            for field, text in current.items():
                h = _hash(text)
                if not force and existing.get(field) == h:
                    stats["skipped"] += 1
                else:
                    pending.append((oid, field, text, h))
        for i in range(0, len(pending), BATCH):
            batch = pending[i : i + BATCH]
            vectors = embed([b[2] for b in batch])
            for (oid, field, text, h), vec in zip(batch, vectors):
                SearchChunk.objects.update_or_create(
                    kind=kind.key,
                    object_id=oid,
                    field=field,
                    defaults={
                        "text": text,
                        "embedding": vec,
                        "model_name": model_name(),
                        "content_hash": h,
                    },
                )
                stats["embedded"] += 1
    return stats


def search(query: str, *, kinds: tuple[str, ...], limit: int = 30) -> list:
    """Hits ordered by cosine distance to the query. Published records only."""
    from . import services  # local import: services imports this module lazily

    vec = embed([query])[0]
    literal = "[" + ",".join(repr(float(x)) for x in vec) + "]"
    with connection.cursor() as cur:
        cur.execute(
            "SELECT kind, object_id, embedding <=> %s::vector AS d FROM search_chunk "
            "WHERE kind = ANY(%s) AND embedding IS NOT NULL ORDER BY d LIMIT %s",
            [literal, list(kinds), limit * 3],
        )
        rows = cur.fetchall()
    best: dict[tuple[str, str], float] = {}
    for kind, oid, dist in rows:
        best.setdefault((kind, oid), float(dist))
    docs = {
        (d.kind, d.object_id): d
        for d in SearchDocument.objects.filter(
            kind__in=kinds, object_id__in=[oid for _, oid in best]
        )
    }
    window = [
        (docs[key], 1.0 - dist)
        for key, dist in sorted(best.items(), key=lambda kv: kv[1])
        if key in docs
    ][:limit]
    return services._hits(window, [])
