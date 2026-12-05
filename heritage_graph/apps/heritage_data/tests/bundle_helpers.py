"""Builders for contribution-bundle test fixtures."""

import hashlib
import io
import json
import zipfile

GRAPH = "https://example.org/graph/contrib-1"
LABEL = "http://www.w3.org/2000/01/rdf-schema#label"
QUAD = f'<https://example.org/e/1> <{LABEL}> "Temple" <{GRAPH}> .\n'


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def make_bundle(
    *,
    nq: bytes | None = None,
    bundle_id: str = "bundle-1",
    named_graph: str = GRAPH,
    extra: dict | None = None,
    skip_checksum: tuple = (),
    drop: tuple = (),
) -> dict[str, bytes]:
    """Return a valid bundle as ``{filename: bytes}``."""
    files = {
        "contribution-graph.nq": QUAD.encode() if nq is None else nq,
        "provenance.ttl": b"# prov\n",
        "rights.json": json.dumps(
            {
                "restricted_distribution": True,
                "entities": [
                    {"id": "e1", "sensitivity": "public"},
                    {"id": "e2", "sensitivity": "restricted"},
                    {"id": "e3", "sensitivity": "public"},
                ],
            }
        ).encode(),
        "shacl_report.json": b"{}",
    }
    files.update(extra or {})
    for name in drop:
        files.pop(name, None)
    checksums = {n: sha(d) for n, d in files.items() if n not in skip_checksum}
    files["bundle.json"] = json.dumps(
        {
            "bundle_id": bundle_id,
            "run_id": "run-1",
            "named_graph": named_graph,
            "checksums": checksums,
        }
    ).encode()
    return files


def make_zip(files: dict[str, bytes], names: dict[str, str] | None = None) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for name, data in files.items():
            zf.writestr((names or {}).get(name, name), data)
    return buf.getvalue()
