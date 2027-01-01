"""Read-only feeds over published data: a snapshot of the public graph, what
changed since a date, and which published records lack a fact.

Everything here is already public elsewhere; nothing widens visibility.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import tempfile
from pathlib import Path

from django.conf import settings
from django.utils import timezone

from apps.cidoc_data import public_catalog as cat
from apps.graph.kg_engine.partitions import GraphPartition
from apps.graph.kg_engine.store import KnowledgeGraphStore
from apps.search.models import SearchDocument

logger = logging.getLogger(__name__)

_EMAIL = re.compile(r"(?:mailto:)?[A-Za-z0-9._%+-]+(?:@|%40)[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}")
_ESCAPES = {"\\": "\\\\", '"': '\\"', "\n": "\\n", "\r": "\\r"}
MAX_ROWS = 500


class SnapshotUnavailable(Exception):
    pass


def _snapshot_dir() -> Path:
    root = getattr(settings, "GRAPH_SNAPSHOT_DIR", "") or os.path.join(tempfile.gettempdir(), "hg_snapshot")
    path = Path(root)
    path.mkdir(parents=True, exist_ok=True)
    return path


def _literal(term: dict) -> str:
    text = "".join(_ESCAPES.get(c, c) for c in _EMAIL.sub("[email removed]", term["value"]))
    if term.get("lang"):
        return f'"{text}"@{term["lang"]}'
    datatype = term.get("datatype")
    if datatype and datatype != "http://www.w3.org/2001/XMLSchema#string":
        return f'"{text}"^^<{datatype}>'
    return f'"{text}"'


def _lines():
    store = KnowledgeGraphStore()
    for subject, predicate, term in store.iter_named_graph_terms(GraphPartition.PUBLIC.uri()):
        if _EMAIL.search(subject) or (term["kind"] == "uri" and _EMAIL.search(term["value"])):
            continue  # an address never leaves in a dump
        node = f"_:{subject}" if "://" not in subject and not subject.startswith("urn:") else f"<{subject}>"
        if term["kind"] == "uri":
            obj = f"<{term['value']}>"
        elif term["kind"] == "bnode":
            obj = f"_:{term['value']}"
        else:
            obj = _literal(term)
        yield f"{node} <{predicate}> {obj} .\n"


def build_snapshot() -> dict:
    """Write the public graph as N-Triples and return its description."""
    directory = _snapshot_dir()
    digest, count = hashlib.sha256(), 0
    fd, tmp = tempfile.mkstemp(dir=directory, suffix=".tmp")
    with os.fdopen(fd, "wb") as handle:
        for line in _lines():
            data = line.encode("utf-8")
            handle.write(data)
            digest.update(data)
            count += 1
    if not count:
        os.unlink(tmp)
        raise SnapshotUnavailable("The public graph is empty or cannot be read.")
    info = {
        "format": "application/n-triples",
        "triples": count,
        "sha256": digest.hexdigest(),
        "size_bytes": os.path.getsize(tmp),
        "generated_at": timezone.now().isoformat(),
        "ontology_version": ontology_version(),
    }
    os.replace(tmp, directory / "public.nt")
    (directory / "public.json").write_text(json.dumps(info), encoding="utf-8")
    return info


def discard_snapshot() -> None:
    """Drop the cached dump, so the next request builds it from the store."""
    directory = _snapshot_dir()
    for name in ("public.nt", "public.json"):
        (directory / name).unlink(missing_ok=True)


def snapshot() -> tuple[dict, Path]:
    """The current snapshot, rebuilt when older than ``GRAPH_SNAPSHOT_MAX_AGE`` seconds."""
    directory = _snapshot_dir()
    path, meta = directory / "public.nt", directory / "public.json"
    max_age = getattr(settings, "GRAPH_SNAPSHOT_MAX_AGE", 3600)
    if path.is_file() and meta.is_file():
        if timezone.now().timestamp() - meta.stat().st_mtime < max_age:
            return json.loads(meta.read_text(encoding="utf-8")), path
    return build_snapshot(), path


def ontology_version() -> str:
    path = Path(settings.BASE_DIR).parent / "ontology" / "HeritageGraph.yaml"
    for candidate in (path, Path(__file__).resolve().parents[3] / "ontology" / "HeritageGraph.yaml"):
        if candidate.is_file():
            match = re.search(r"^version:\s*(\S+)", candidate.read_text(encoding="utf-8"), re.M)
            if match:
                return match.group(1)
    return ""


def _row(kind, obj) -> dict:
    return {
        "ref": f"hg-{kind.key}-{obj.pk}",
        "kind": kind.key,
        "name": obj.name,
        "url": f"/knowledge/{kind.key}/{obj.pk}",
    }


def _kinds(kind: str) -> list:
    if not kind:
        return list(cat.KINDS)
    if kind not in cat.KIND_BY_KEY:
        raise ValueError(f"Unknown kind '{kind}'.")
    return [cat.KIND_BY_KEY[kind]]


def changes(since, *, kind: str = "", limit: int = 100) -> list[dict]:
    """Published records indexed or re-indexed after ``since``, oldest first.

    Dates come from the search index, which is rewritten on every save; a full
    rebuild of the index therefore reports everything. A record that was taken
    down does not appear: compare snapshots for that.
    """
    wanted = {k.key: k for k in _kinds(kind)}
    documents = SearchDocument.objects.filter(updated_at__gt=since, kind__in=wanted).order_by("updated_at")
    found: list[dict] = []
    for doc in documents[: limit * 2]:
        k = wanted[doc.kind]
        obj = cat.published(k).filter(pk=doc.object_id).first()
        if obj is None:
            continue
        found.append(
            {
                **_row(k, obj),
                "change": "created" if doc.created_at > since else "updated",
                "updated_at": doc.updated_at.isoformat(),
            }
        )
    return found[:limit]


def gap_fields(kind) -> list[str]:
    fields = {f.name for f in kind.model._meta.fields}
    wanted = [name for name, _ in kind.facts] + [kind.location_field, kind.type_field, "point", "description"]
    return [f for f in dict.fromkeys(wanted) if f and f in fields]


def _blank(kind, obj, name: str) -> bool:
    # A record whose summary comes from another field (a note, a biography) does
    # not read as missing a description, so it is not reported as one.
    names = kind.summary_fields if name == "description" else (name,)
    return all(getattr(obj, n, None) in (None, "", [], {}) for n in names)


def gaps(*, kind: str, field: str = "", limit: int = 50) -> dict:
    """Published records of one kind that lack ``field`` (or any catalogue fact)."""
    if not kind:
        raise ValueError("Give a kind.")
    (k,) = _kinds(kind)
    allowed = gap_fields(k)
    if field and field not in allowed:
        raise ValueError("Unknown field. Choose one of: " + ", ".join(allowed))
    rows, counts = [], {name: 0 for name in ([field] if field else allowed)}
    for obj in cat.published(k).order_by("pk").iterator():
        missing = [n for n in counts if _blank(k, obj, n)]
        for name in missing:
            counts[name] += 1
        if missing and len(rows) < limit:
            rows.append({**_row(k, obj), "missing": missing})
    return {"kind": kind, "missing_counts": counts, "results": rows}
