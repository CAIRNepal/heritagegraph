"""Read-only data inventory and legacy-submission export helpers (issue #62).

Everything here issues SELECT/COUNT through the ORM only. `read_only_guard`
additionally makes any write statement raise, so a future edit cannot silently
turn these commands into writers. No Redis, Celery or Oxigraph access.
"""

import hashlib
import json
import re
from contextlib import contextmanager
from pathlib import Path

from django.apps import apps
from django.contrib.auth import get_user_model
from django.core import serializers
from django.db import connection
from django.db.models import Count

_WRITE_SQL = re.compile(
    r"^\s*(INSERT|UPDATE|DELETE|REPLACE|DROP|ALTER|CREATE|TRUNCATE|GRANT|REVOKE)\b",
    re.IGNORECASE,
)

LEGACY_SUBMISSION_MODELS = (
    "Submission",
    "SubmissionVersion",
    "Moderation",
    "SubmissionEditSuggestion",
)
MANIFEST_NAME = "manifest.json"


class WriteAttempted(RuntimeError):
    """Raised when a write statement is attempted inside read_only_guard."""


@contextmanager
def read_only_guard():
    def wrapper(execute, sql, params, many, context):
        if _WRITE_SQL.match(str(sql)):
            raise WriteAttempted(f"write statement blocked: {str(sql)[:80]}")
        return execute(sql, params, many, context)

    with connection.execute_wrapper(wrapper):
        yield


def _heritage_model(name):
    return apps.get_model("heritage_data", name)


def _by_field(model, field):
    rows = (
        model._base_manager.values_list(field).annotate(n=Count("pk")).order_by(field)
    )
    return {str(value): n for value, n in rows}


def _table_counts():
    counts = {}
    for model in apps.get_models(include_auto_created=True):
        if model._meta.proxy or not model._meta.managed:
            continue
        counts[model._meta.db_table] = model._base_manager.count()
    return dict(sorted(counts.items()))


def _null_or_blank_flags():
    flags = {}
    for model in apps.get_models():
        if model._meta.proxy or not model._meta.managed:
            continue
        field_names = {f.name for f in model._meta.get_fields()}
        entry = {}
        if "contributor" in field_names:
            entry["null_contributor"] = model._base_manager.filter(
                contributor__isnull=True
            ).count()
        if "status" in field_names:
            entry["null_or_blank_status"] = (
                model._base_manager.filter(status__isnull=True).count()
                + model._base_manager.filter(status="").count()
            )
        if entry:
            flags[model._meta.db_table] = entry
    return flags


def build_inventory():
    """Return the full inventory dict. Pure reads."""
    user_model = get_user_model()
    entity = _heritage_model("CulturalEntity")
    project = _heritage_model("Project")
    with read_only_guard():
        legacy = {
            name: _heritage_model(name)._base_manager.count()
            for name in (*LEGACY_SUBMISSION_MODELS, "Comments")
        }
        return {
            "tables": _table_counts(),
            "legacy": {
                "rows": legacy,
                "submission_by_status": _by_field(
                    _heritage_model("Submission"), "status"
                ),
            },
            "public_contributions_by_status": _by_field(
                _heritage_model("PublicContribution"), "status"
            ),
            "cultural_entities_by_status": _by_field(entity, "status"),
            "revisions": {
                "total": _heritage_model("Revision")._base_manager.count(),
                "entities_without_revision": entity._base_manager.filter(
                    revisions__isnull=True
                ).count(),
            },
            "null_or_blank": _null_or_blank_flags(),
            "projects_by_state": _by_field(project, "state"),
            "forks": {
                "fork_rows_by_status": _by_field(
                    _heritage_model("Fork"), "fork_status"
                ),
                "entities_with_parent": entity._base_manager.filter(
                    parent_entity__isnull=False
                ).count(),
                "projects_forked": project._base_manager.filter(
                    forked_from__isnull=False
                ).count(),
            },
            "users": {
                "total": user_model._base_manager.count(),
                "active": user_model._base_manager.filter(is_active=True).count(),
                "staff": user_model._base_manager.filter(is_staff=True).count(),
                "superusers": user_model._base_manager.filter(
                    is_superuser=True
                ).count(),
            },
        }


def format_inventory(inv):
    lines = []

    def section(title, mapping):
        lines.append(f"\n== {title} ==")
        for key, value in mapping.items():
            if isinstance(value, dict):
                value = ", ".join(f"{k}={v}" for k, v in value.items()) or "-"
            lines.append(f"  {key}: {value}")

    section("Legacy submission data (flagged)", inv["legacy"]["rows"])
    section(
        "Legacy submissions by status",
        inv["legacy"]["submission_by_status"] or {"(none)": 0},
    )
    section(
        "PublicContribution (anonymous QR) by status",
        inv["public_contributions_by_status"] or {"(none)": 0},
    )
    section(
        "CulturalEntity by status", inv["cultural_entities_by_status"] or {"(none)": 0}
    )
    section("Revisions", inv["revisions"])
    section("Null contributor / blank status", inv["null_or_blank"])
    section("Projects by state", inv["projects_by_state"] or {"(none)": 0})
    section("Forks", inv["forks"])
    section("Users", inv["users"])
    section("All tables (row counts)", inv["tables"])
    return "\n".join(lines).lstrip("\n")


# ---- legacy submission export ------------------------------------------------


def _sha256(path):
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def live_legacy_counts():
    with read_only_guard():
        return {
            _heritage_model(n)._meta.db_table: _heritage_model(n)._base_manager.count()
            for n in LEGACY_SUBMISSION_MODELS
        }


def export_legacy_submissions(out_dir):
    """Write one JSONL file per legacy table plus manifest.json into out_dir."""
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    if (out / MANIFEST_NAME).exists():
        raise FileExistsError(
            f"{out / MANIFEST_NAME} already exists; refusing to overwrite"
        )
    tables = {}
    with read_only_guard():
        for name in LEGACY_SUBMISSION_MODELS:
            model = _heritage_model(name)
            table = model._meta.db_table
            filename = f"{table}.jsonl"
            written = 0
            with open(out / filename, "w", encoding="utf-8", newline="\n") as fh:
                for obj in model._base_manager.order_by("pk").iterator():
                    fh.write(serializers.serialize("json", [obj])[1:-1] + "\n")
                    written += 1
            tables[table] = {
                "file": filename,
                "rows": written,
                "sha256": _sha256(out / filename),
            }
    combined = hashlib.sha256(
        "".join(f"{t}:{tables[t]['sha256']}\n" for t in sorted(tables)).encode()
    ).hexdigest()
    manifest = {
        "kind": "legacy_submission_export",
        "tables": tables,
        "checksum_sha256": combined,
    }
    (out / MANIFEST_NAME).write_text(
        json.dumps(manifest, indent=2, sort_keys=True), encoding="utf-8"
    )
    return manifest


def verify_legacy_export(out_dir):
    """Compare manifest to files on disk and live DB. Returns a list of problems."""
    out = Path(out_dir)
    manifest = json.loads((out / MANIFEST_NAME).read_text(encoding="utf-8"))
    live = live_legacy_counts()
    problems = []
    for table, info in manifest["tables"].items():
        path = out / info["file"]
        if not path.exists():
            problems.append(f"{table}: file {info['file']} missing")
            continue
        if _sha256(path) != info["sha256"]:
            problems.append(f"{table}: file checksum mismatch")
        with open(path, encoding="utf-8") as fh:
            lines = sum(1 for line in fh if line.strip())
        if lines != info["rows"]:
            problems.append(
                f"{table}: file has {lines} rows, manifest says {info['rows']}"
            )
        if live.get(table) != info["rows"]:
            problems.append(
                f"{table}: live DB has {live.get(table)} rows, manifest says {info['rows']}"
            )
    return problems
