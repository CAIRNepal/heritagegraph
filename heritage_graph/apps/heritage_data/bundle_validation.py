"""Validation of a ``06_contribution_bundle/`` folder uploaded by a contributor.

Pure module: no database, no storage. ``validate`` takes ``{filename: bytes}`` and
returns a :class:`ValidationResult`; ``files_from_zip`` is the safe front-end for
a zipped bundle.

The ``checksums`` map inside ``bundle.json`` is *unsigned*. It detects accidental
corruption and partial edits of single files, nothing more: whoever builds a
bundle can also rewrite the map. It is not proof of authenticity.
"""

from __future__ import annotations

import hashlib
import io
import json
import zipfile
from dataclasses import dataclass, field

from django.conf import settings

ALLOWED_FILES = frozenset(
    {
        "bundle.json",
        "contribution-graph.nq",
        "provenance.ttl",
        "manifest.json",
        "evidence.json",
        "rights.json",
        "diff_report.json",
        "shacl_report.json",
    }
)

MAX_MEMBERS = 20
DEFAULT_MAX_UNCOMPRESSED = 100 * 1024 * 1024
DEFAULT_MAX_QUADS = 500_000
DEFAULT_MAX_UPLOAD = 25 * 1024 * 1024
_READ_CHUNK = 64 * 1024


def max_uncompressed_bytes() -> int:
    return int(
        getattr(settings, "BUNDLE_MAX_UNCOMPRESSED_BYTES", DEFAULT_MAX_UNCOMPRESSED)
    )


def max_upload_bytes() -> int:
    return int(getattr(settings, "BUNDLE_MAX_UPLOAD_BYTES", DEFAULT_MAX_UPLOAD))


def max_quads() -> int:
    return int(getattr(settings, "BUNDLE_MAX_QUADS", DEFAULT_MAX_QUADS))


def _mb(n: int) -> str:
    return f"{n / (1024 * 1024):.0f} MB" if n >= 1024 * 1024 else f"{n} bytes"


def err(code: str, message: str, file: str | None = None) -> dict:
    out = {"code": code, "message": message}
    if file:
        out["file"] = file
    return out


class BundleError(Exception):
    def __init__(self, errors: list[dict]):
        super().__init__("; ".join(e["message"] for e in errors))
        self.errors = errors


@dataclass
class ValidationResult:
    errors: list[dict] = field(default_factory=list)
    summary: dict = field(default_factory=dict)
    bundle_id: str = ""
    named_graph: str = ""

    @property
    def ok(self) -> bool:
        return not self.errors


def _unsafe_name(name: str) -> bool:
    return (
        not name
        or name.startswith(("/", "\\"))
        or "/" in name
        or "\\" in name
        or ".." in name
        or ":" in name
        or "\0" in name
    )


def files_from_zip(data: bytes) -> dict[str, bytes]:
    """Read a flat zip into ``{name: bytes}`` or raise :class:`BundleError`."""
    limit = max_uncompressed_bytes()
    try:
        zf = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile:
        raise BundleError(
            [err("invalid_zip", "The upload is not a valid .zip archive.")]
        )
    with zf:
        infos = [i for i in zf.infolist() if not i.is_dir()]
        if len(infos) > MAX_MEMBERS:
            raise BundleError(
                [
                    err(
                        "too_many_files",
                        f"The archive holds {len(infos)} files; a bundle has at most "
                        f"{MAX_MEMBERS}.",
                    )
                ]
            )
        problems = []
        for info in infos:
            mode = (info.external_attr >> 16) & 0o170000
            if _unsafe_name(info.filename) or mode == 0o120000:
                problems.append(
                    err(
                        "unsafe_path",
                        f"Archive entry '{info.filename}' is not allowed: files must "
                        "sit at the top level of the archive, with no folders, '..', "
                        "absolute paths or symlinks.",
                        info.filename,
                    )
                )
        if problems:
            raise BundleError(problems)
        if sum(i.file_size for i in infos) > limit:
            raise BundleError(
                [err("too_large", f"The archive expands to more than {_mb(limit)}.")]
            )
        files: dict[str, bytes] = {}
        total = 0
        for info in infos:
            buf = bytearray()
            try:
                with zf.open(info) as fh:
                    while chunk := fh.read(_READ_CHUNK):
                        buf += chunk
                        total += len(chunk)
                        if total > limit:
                            raise BundleError(
                                [
                                    err(
                                        "too_large",
                                        "The archive expands to more than "
                                        f"{_mb(limit)}.",
                                    )
                                ]
                            )
            except (zipfile.BadZipFile, RuntimeError, NotImplementedError):
                raise BundleError(
                    [
                        err(
                            "invalid_zip",
                            f"'{info.filename}' could not be read.",
                            info.filename,
                        )
                    ]
                )
            files[info.filename] = bytes(buf)
        return files


def _sensitivity_summary(raw: bytes) -> tuple[dict, bool]:
    """Count entities per sensitivity level in ``rights.json`` (tolerant of shape)."""
    try:
        doc = json.loads(raw)
    except ValueError:
        return {}, False
    restricted = (
        bool(doc.get("restricted_distribution")) if isinstance(doc, dict) else False
    )
    entries: list = []
    if isinstance(doc, list):
        entries = doc
    elif isinstance(doc, dict):
        for key in ("entities", "items", "rights"):
            val = doc.get(key)
            if isinstance(val, list):
                entries = val
                break
            if isinstance(val, dict):
                entries = list(val.values())
                break
        else:
            entries = [
                v for v in doc.values() if isinstance(v, dict) and "sensitivity" in v
            ]
    counts: dict[str, int] = {}
    for entry in entries:
        if isinstance(entry, dict):
            level = str(entry.get("sensitivity") or "unspecified")
            counts[level] = counts.get(level, 0) + 1
    return counts, restricted


def _check_nquads(raw: bytes, named_graph: str, errors: list[dict], name: str) -> int:
    from rdflib import Dataset, URIRef

    if not raw.strip():
        errors.append(
            err("empty_graph", f"{name} is empty: a bundle must contain data.", name)
        )
        return 0
    cap = max_quads()
    lines = sum(
        1 for ln in raw.splitlines() if ln.strip() and not ln.lstrip().startswith(b"#")
    )
    if lines > cap:
        errors.append(
            err(
                "too_many_quads", f"{name} has {lines} quads; the limit is {cap}.", name
            )
        )
        return lines
    try:
        ds = Dataset()
        ds.parse(data=raw, format="nquads")
    except Exception as exc:  # rdflib raises assorted parser errors
        errors.append(
            err(
                "invalid_nquads", f"{name} is not valid N-Quads: {str(exc)[:200]}", name
            )
        )
        return 0
    count = 0
    outside = 0
    expected = URIRef(named_graph)
    for _s, _p, _o, g in ds.quads((None, None, None, None)):
        count += 1
        gid = getattr(g, "identifier", g)
        if gid != expected:
            outside += 1
    if count == 0:
        errors.append(err("empty_graph", f"{name} contains no quads.", name))
    if outside:
        errors.append(
            err(
                "quad_outside_named_graph",
                f"{outside} quad(s) in {name} are not in the declared named graph "
                f"<{named_graph}> (including any triples without a graph).",
                name,
            )
        )
    return count


def validate(files: dict[str, bytes]) -> ValidationResult:
    result = ValidationResult()
    errors = result.errors
    if not files:
        errors.append(err("empty_bundle", "No files were uploaded."))
        return result

    total = sum(len(v) for v in files.values())
    if total > max_uncompressed_bytes():
        errors.append(
            err(
                "too_large",
                f"The bundle is larger than {_mb(max_uncompressed_bytes())}.",
            )
        )
        return result
    if len(files) > MAX_MEMBERS:
        errors.append(
            err(
                "too_many_files",
                f"{len(files)} files uploaded; a bundle has at most {MAX_MEMBERS}.",
            )
        )
        return result

    for name in sorted(files):
        if name not in ALLOWED_FILES:
            errors.append(
                err(
                    "unexpected_file",
                    f"'{name}' is not part of a contribution bundle. Allowed files: "
                    f"{', '.join(sorted(ALLOWED_FILES))}.",
                    name,
                )
            )

    if "bundle.json" not in files:
        errors.append(
            err(
                "missing_bundle_json",
                "bundle.json is missing; it describes the bundle.",
                "bundle.json",
            )
        )
        return result

    meta = None
    try:
        meta = json.loads(files["bundle.json"])
    except ValueError:
        errors.append(
            err("invalid_bundle_json", "bundle.json is not valid JSON.", "bundle.json")
        )
    if meta is not None:
        missing = []
        if not isinstance(meta, dict):
            missing = ["bundle_id", "run_id", "named_graph", "checksums"]
        else:
            for key in ("bundle_id", "run_id", "named_graph"):
                if not isinstance(meta.get(key), str) or not meta[key].strip():
                    missing.append(key)
            if not isinstance(meta.get("checksums"), dict):
                missing.append("checksums")
        if missing:
            errors.append(
                err(
                    "invalid_bundle_json",
                    "bundle.json is missing or has invalid field(s): "
                    + ", ".join(missing)
                    + ".",
                    "bundle.json",
                )
            )
            meta = None
    if meta is None:
        return result

    result.bundle_id = meta["bundle_id"].strip()
    result.named_graph = meta["named_graph"].strip()
    checksums: dict = meta["checksums"]

    for name, data in sorted(files.items()):
        if name == "bundle.json":
            continue
        expected = checksums.get(name)
        if expected is None:
            errors.append(
                err(
                    "uncovered_file",
                    f"{name} is not listed in the checksums of bundle.json.",
                    name,
                )
            )
        elif str(expected).lower() != hashlib.sha256(data).hexdigest():
            errors.append(
                err(
                    "checksum_mismatch",
                    f"{name} does not match its SHA-256 in bundle.json; it was changed "
                    "after the bundle was built.",
                    name,
                )
            )

    nq_name = "contribution-graph.nq"
    quad_count = 0
    if nq_name not in files:
        errors.append(
            err(
                "missing_graph",
                f"{nq_name} is missing; a bundle must contain data.",
                nq_name,
            )
        )
    else:
        quad_count = _check_nquads(files[nq_name], result.named_graph, errors, nq_name)

    counts, restricted = ({}, False)
    if "rights.json" in files:
        counts, restricted = _sensitivity_summary(files["rights.json"])

    result.summary = {
        "named_graph": result.named_graph,
        "quad_count": quad_count,
        "sensitivity_counts": counts,
        "restricted_distribution": restricted,
        "has_shacl_report": "shacl_report.json" in files,
        "has_diff_report": "diff_report.json" in files,
        "files": sorted(files),
    }
    return result
