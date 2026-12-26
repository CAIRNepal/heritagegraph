"""
Load and cache the effective ontology registry from LinkML YAML (see ontology_builder).
"""

from __future__ import annotations

import hashlib
import logging
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from django.conf import settings

logger = logging.getLogger(__name__)

_CACHE: dict[str, Any] | None = None
_CACHE_KEY: tuple | None = None
_CACHE_LOCK = threading.RLock()


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    h.update(path.read_bytes())
    return h.hexdigest()[:64]


def _schema_path() -> Path:
    raw = getattr(settings, "HERITAGEGRAPH_SCHEMA_PATH", None) or ""
    p = Path(raw) if raw else Path(settings.BASE_DIR) / "ontology" / "HeritageGraph.yaml"
    return p


def _extension_path() -> Path | None:
    raw = getattr(settings, "HERITAGEGRAPH_SCHEMA_EXTENSION_PATH", None) or ""
    if not raw.strip():
        return None
    p = Path(raw)
    return p if p.is_file() else None


def _source_fingerprint() -> tuple:
    """
    Path, mtime and size of every file the build may read. Building takes about a
    second, so callers must be able to tell that nothing changed without building.
    """
    schema_path = _schema_path()
    base = Path(settings.BASE_DIR)
    paths = {schema_path}
    for directory in (
        schema_path.parent,
        schema_path.parent.parent / "tools",
        base / "tools",
        base.parent / "tools",
    ):
        paths.update(directory.glob("*.yaml"))
    ext = _extension_path()
    if ext:
        paths.add(ext)

    entries = []
    for path in sorted(paths):
        try:
            stat = path.stat()
        except OSError:
            continue
        entries.append((str(path), stat.st_mtime_ns, stat.st_size))
    return (str(schema_path), str(ext or ""), tuple(entries))


def build_fresh_payload() -> dict[str, Any]:
    # Import lazily so the schema endpoint can still serve last-known-good DB rows
    # even when LinkML dependencies are not installed in the runtime environment.
    from apps.cidoc_data.ontology_builder import (
        build_registry_document,
        build_registry_jsonschema_blob,
        compute_schema_version,
        load_contribute_hub_payload,
        load_semantic_patterns_payload,
    )

    schema_path = _schema_path()
    if not schema_path.is_file():
        raise FileNotFoundError(f"HeritageGraph schema not found: {schema_path}")
    ext = _extension_path()
    doc = build_registry_document(schema_path, extension_path=ext)
    classes = doc["classes"]
    enums = doc["enums"]
    version = compute_schema_version(schema_path, ext, classes, enums)
    # tools/ sits next to ontology/ at the repo root. In development.py BASE_DIR is
    # heritage_graph/, so BASE_DIR/tools is wrong — resolve from the schema path.
    _tools_dir = schema_path.parent.parent / "tools"
    if not _tools_dir.is_dir():
        candidate = Path(settings.BASE_DIR) / "tools"
        if candidate.is_dir():
            _tools_dir = candidate
        else:
            parent_tools = Path(settings.BASE_DIR).parent / "tools"
            if parent_tools.is_dir():
                _tools_dir = parent_tools
    ui_classmap_path = _tools_dir / "ui-classmap.yaml"
    contribute_hub_path = _tools_dir / "contribute-hub.yaml"
    core_parts = [schema_path.read_bytes(), b"\n"]
    if ui_classmap_path.is_file():
        core_parts.append(ui_classmap_path.read_bytes())
    if contribute_hub_path.is_file():
        core_parts.extend((b"\n", contribute_hub_path.read_bytes()))
    ui_pres_path = _tools_dir / "ui-presentation.yaml"
    if ui_pres_path.is_file():
        core_parts.extend((b"\n", ui_pres_path.read_bytes()))
    semantic_patterns_path = _tools_dir / "semantic-patterns.yaml"
    if semantic_patterns_path.is_file():
        core_parts.extend((b"\n", semantic_patterns_path.read_bytes()))
    core_hash = hashlib.sha256(b"".join(core_parts)).hexdigest()[:64]
    contribute_hub = load_contribute_hub_payload(contribute_hub_path)
    semantic_patterns = load_semantic_patterns_payload(semantic_patterns_path)
    registry_jsonschema = build_registry_jsonschema_blob(classes)
    return {
        "schema_version": version,
        "core_hash": core_hash,
        "extension_hash": _sha256_file(ext) if ext else None,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "tenant_id": None,
        "degraded": False,
        "classes": classes,
        "enums": enums,
        "contribute_hub": contribute_hub,
        "semantic_patterns": semantic_patterns,
        "registry_jsonschema": registry_jsonschema,
    }


def get_effective_registry_payload(*, tenant=None) -> dict[str, Any]:
    """
    Return API registry document. Single-tenant: *tenant* ignored.
    Uses an in-process cache; rebuilds when a source file changes.
    """
    global _CACHE, _CACHE_KEY
    key = _source_fingerprint()
    cached, cached_key = _CACHE, _CACHE_KEY
    if cached is not None and cached_key == key:
        return cached

    # One build at a time: parallel requests on a cold cache wait for the first.
    with _CACHE_LOCK:
        if _CACHE is not None and _CACHE_KEY == key:
            return _CACHE
        try:
            fresh = build_fresh_payload()
        except Exception as exc:
            logger.exception("Failed to build ontology registry from YAML: %s", exc)
            return _last_known_good_or_raise()
        _CACHE = fresh
        _CACHE_KEY = key
        return fresh


def _last_known_good_or_raise() -> dict[str, Any]:
    from apps.cidoc_data.models import SchemaRegistry

    row = SchemaRegistry.objects.order_by("-created_at").first()
    if row and row.registry_json:
        payload = dict(row.registry_json)
        payload.setdefault("degraded", True)
        return payload
    raise RuntimeError("No schema cache available and YAML load failed")


def invalidate_registry_cache() -> None:
    global _CACHE, _CACHE_KEY
    with _CACHE_LOCK:
        _CACHE = None
        _CACHE_KEY = None
