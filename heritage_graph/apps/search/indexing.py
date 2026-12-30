"""Build and maintain the search tables from the published catalog.

Only records that pass the publication gate are indexed. Rows are removed when
a record leaves the published state. The gate is applied again at query time
(see ``services``), so a stale row can never expose a record.
"""

from __future__ import annotations

import logging
import re
from typing import Any, Iterable

from apps.cidoc_data import public_catalog as cat
from django.db import connection, transaction

from . import versioning
from .dates import combine, parse_years
from .models import SearchDocument, SearchSuggestion
from .normalize import normalize

logger = logging.getLogger(__name__)

ALIAS_FIELDS = ("aliases", "alternate_names")
EXTRA_BODY_FIELDS = ("biography", "occupation", "religious_tradition")
DATE_LABELS = ("Built", "When", "Born", "Died", "Created", "Began", "Years")
#: Dating columns under a label that other kinds use for the source's own wording
#: ("Date" is ``date_text`` on an object, which may count in another era).
DATE_FIELDS = ("publication_date",)
MAX_BODY_CHARS = 4000
_SPLIT = re.compile(r"[,;|\n]")


def _clean(value: Any) -> str:
    return " ".join(str(value or "").split())


def _aliases(obj: Any) -> list[str]:
    out: list[str] = []
    for field in ALIAS_FIELDS:
        raw = getattr(obj, field, "") or ""
        out.extend(_clean(p) for p in _SPLIT.split(str(raw)))
    return [a for a in out if a]


def suggestion_rows(kind: cat.Kind, obj: Any) -> list[dict[str, Any]]:
    """Every distinct name a record goes by, the main name first."""
    name = _clean(getattr(obj, "name", ""))
    candidates: list[tuple[str, str, str, bool]] = []
    if name:
        candidates.append((name, "name", "", True))
    candidates += [(a, "alias", "", False) for a in _aliases(obj)]
    labels = obj.labels if isinstance(getattr(obj, "labels", None), dict) else {}
    for lang, value in labels.items():
        if _clean(value):
            candidates.append((_clean(value), "label", str(lang)[:8], False))

    rows: list[dict[str, Any]] = []
    seen: set[str] = set()
    for label, source, lang, primary in candidates:
        norm = normalize(label)
        if not norm or norm in seen:
            continue
        seen.add(norm)
        rows.append(
            {
                "label": label[:300],
                "normalized": norm[:300],
                "source": source,
                "lang": lang,
                "is_primary": primary,
            }
        )
    return rows


def _body(kind: cat.Kind, obj: Any) -> str:
    fields = dict.fromkeys([*kind.search, *kind.summary_fields, *EXTRA_BODY_FIELDS])
    skip = {"name", kind.location_field}
    parts = [
        _clean(getattr(obj, f, "")) for f in fields if f not in skip and hasattr(obj, f)
    ]
    return " ".join(p for p in parts if p)[:MAX_BODY_CHARS]


def _years(kind: cat.Kind, obj: Any) -> tuple[int, int] | None:
    ranges = []
    for field, label in kind.facts:
        if label in DATE_LABELS or field in DATE_FIELDS:
            parsed = parse_years(_clean(getattr(obj, field, "")))
            if parsed:
                ranges.append(parsed)
    return combine(ranges)


def document_row(
    kind: cat.Kind, obj: Any, names: list[dict[str, Any]]
) -> dict[str, Any]:
    title = _clean(getattr(obj, "name", "")) or str(obj.pk)
    place = _clean(getattr(obj, kind.location_field, "")) if kind.location_field else ""
    type_ = _clean(cat.type_of(kind, obj))
    years = _years(kind, obj)
    body = _body(kind, obj)
    return {
        "category": kind.category,
        "title": title[:300],
        "title_norm": normalize(title)[:300],
        "aliases_norm": " ".join(r["normalized"] for r in names if not r["is_primary"]),
        "body": body,
        "body_norm": normalize(body),
        "place": place[:200],
        # Place and type words are searchable as one weight-B field.
        "place_norm": normalize(f"{place} {type_}")[:200],
        "type": type_[:100],
        "year_start": years[0] if years else None,
        "year_end": years[1] if years else None,
        "facets": {"place": place, "type": type_},
    }


def _write_vector(**lookup) -> None:
    if connection.vendor != "postgresql":
        return
    from django.contrib.postgres.search import SearchVector

    SearchDocument.objects.filter(**lookup).update(
        search_vector=SearchVector(
            "title_norm", "aliases_norm", weight="A", config="simple"
        )
        + SearchVector("place_norm", weight="B", config="simple")
        + SearchVector("body_norm", weight="C", config="simple")
    )


def remove_record(kind_key: str, pk: Any) -> None:
    oid = str(pk)
    SearchDocument.objects.filter(kind=kind_key, object_id=oid).delete()
    SearchSuggestion.objects.filter(kind=kind_key, object_id=oid).exclude(
        source="curated"
    ).delete()
    versioning.bump()


@transaction.atomic
def index_record(kind: cat.Kind, obj: Any, *, bump: bool = True) -> bool:
    """Write the rows for one record. Returns False when it is not published."""
    oid = str(obj.pk)
    is_published = cat.published(kind).filter(pk=obj.pk).exists()
    if not is_published:
        SearchDocument.objects.filter(kind=kind.key, object_id=oid).delete()
        SearchSuggestion.objects.filter(kind=kind.key, object_id=oid).delete()
        if bump:
            versioning.bump()
        return False

    names = suggestion_rows(kind, obj)
    curated = set(
        SearchSuggestion.objects.filter(
            kind=kind.key, object_id=oid, source="curated"
        ).values_list("normalized", flat=True)
    )
    SearchSuggestion.objects.filter(kind=kind.key, object_id=oid).exclude(
        source="curated"
    ).delete()
    SearchSuggestion.objects.bulk_create(
        [
            SearchSuggestion(kind=kind.key, object_id=oid, **row)
            for row in names
            if row["normalized"] not in curated
        ]
    )
    doc, _ = SearchDocument.objects.update_or_create(
        kind=kind.key, object_id=oid, defaults=document_row(kind, obj, names)
    )
    _write_vector(pk=doc.pk)
    if bump:
        versioning.bump()
    return True


@transaction.atomic
def index_records(kind: cat.Kind, objs: list[Any]) -> None:
    """``index_record`` for many records of one kind, with a few queries in all."""
    published = set(
        cat.published(kind)
        .filter(pk__in=[obj.pk for obj in objs])
        .values_list("pk", flat=True)
    )
    ids = [str(obj.pk) for obj in objs]
    live = [str(obj.pk) for obj in objs if obj.pk in published]
    hidden = [str(obj.pk) for obj in objs if obj.pk not in published]
    SearchDocument.objects.filter(kind=kind.key, object_id__in=hidden).delete()
    SearchSuggestion.objects.filter(kind=kind.key, object_id__in=hidden).delete()

    stored = SearchSuggestion.objects.filter(kind=kind.key, object_id__in=ids)
    curated = set(
        stored.filter(source="curated").values_list("object_id", "normalized")
    )
    stored.exclude(source="curated").delete()
    suggestions: list[SearchSuggestion] = []
    documents: list[SearchDocument] = []
    defaults: dict[str, Any] = {}
    for obj in objs:
        if obj.pk not in published:
            continue
        oid = str(obj.pk)
        names = suggestion_rows(kind, obj)
        suggestions.extend(
            SearchSuggestion(kind=kind.key, object_id=oid, **row)
            for row in names
            if (oid, row["normalized"]) not in curated
        )
        defaults = document_row(kind, obj, names)
        documents.append(SearchDocument(kind=kind.key, object_id=oid, **defaults))
    SearchSuggestion.objects.bulk_create(suggestions)
    if documents:
        SearchDocument.objects.bulk_create(
            documents,
            update_conflicts=True,
            unique_fields=["kind", "object_id"],
            update_fields=[*defaults, "updated_at"],
        )
        _write_vector(kind=kind.key, object_id__in=live)
    versioning.bump()


MISSING_BATCH = 500


def index_missing(
    kinds: Iterable[str] | None = None, *, dry_run: bool = False
) -> dict[str, int]:
    """Index the published records that have no row, such as those of an import
    that stopped after its commit. Returns ``{kind key: records}``; other rows
    are left as they are.
    """
    wanted = set(kinds) if kinds else None
    found: dict[str, int] = {}
    for kind in cat.KINDS:
        if wanted is not None and kind.key not in wanted:
            continue
        indexed = set(
            SearchDocument.objects.filter(kind=kind.key).values_list(
                "object_id", flat=True
            )
        )
        missing = [
            pk
            for pk in cat.published(kind).values_list("pk", flat=True).iterator()
            if str(pk) not in indexed
        ]
        if not missing:
            continue
        found[kind.key] = len(missing)
        if dry_run:
            continue
        for start in range(0, len(missing), MISSING_BATCH):
            chunk = missing[start : start + MISSING_BATCH]
            index_records(kind, list(kind.model.objects.filter(pk__in=chunk)))
    return found


def reindex(
    kinds: Iterable[str] | None = None, *, dry_run: bool = False
) -> dict[str, dict[str, int]]:
    """Rebuild the index for the given kind keys (default all).

    Rows for records that are no longer published are deleted. With
    ``dry_run`` nothing is written; the counts say what would happen.
    """
    wanted = set(kinds) if kinds else None
    report: dict[str, dict[str, int]] = {}
    for kind in cat.KINDS:
        if wanted is not None and kind.key not in wanted:
            continue
        indexed = removed = 0
        live: set[str] = set()
        for obj in cat.published(kind).iterator(chunk_size=500):
            live.add(str(obj.pk))
            indexed += 1
            if not dry_run:
                index_record(kind, obj, bump=False)
        stale = SearchDocument.objects.filter(kind=kind.key).exclude(object_id__in=live)
        removed = stale.count()
        if not dry_run:
            stale_ids = list(stale.values_list("object_id", flat=True))
            stale.delete()
            SearchSuggestion.objects.filter(
                kind=kind.key, object_id__in=stale_ids
            ).exclude(source="curated").delete()
        report[kind.key] = {"indexed": indexed, "removed": removed}
    if not dry_run:
        versioning.bump()
    return report
