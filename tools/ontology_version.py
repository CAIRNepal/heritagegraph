#!/usr/bin/env python3
"""Show which HeritageGraph ontology the platform runs, in one place that cannot drift.

Inputs:

* ``ontology/ontology-lock.json``: the platform schema version and the upstream
  release (CAIRNepal/heritagegraphontology) it merges, with the pinned file and
  its sha256. Edit it when you pull a new upstream release.
* ``ontology/HeritageGraph.yaml``: the merged schema the forms, registry and RDF
  projection are generated from.
* ``heritage_graph_ui/src/lib/ontology/registry.generated.json``: the registry the
  contribute forms load.

Outputs (all generated; do not hand-edit):

* the block between ``<!-- ontology-version:start -->`` and
  ``<!-- ontology-version:end -->`` in ``README.md`` and ``ontology/README.md``;
* ``heritage_graph_ui/src/lib/ontology/__generated__/ontology-version.ts``, read by
  the contribute forms.

Usage:
    python tools/ontology_version.py           # write the outputs
    python tools/ontology_version.py --check   # CI: fail if anything is stale or inconsistent
    python tools/ontology_version.py --latest  # also ask GitHub for a newer upstream release
    python tools/ontology_version.py --latest --strict   # ... and fail if there is one
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LOCK = ROOT / "ontology" / "ontology-lock.json"
SCHEMA = ROOT / "ontology" / "HeritageGraph.yaml"
REGISTRY = ROOT / "heritage_graph_ui" / "src" / "lib" / "ontology" / "registry.generated.json"
TS_OUT = ROOT / "heritage_graph_ui" / "src" / "lib" / "ontology" / "__generated__" / "ontology-version.ts"
READMES = [ROOT / "README.md", ROOT / "ontology" / "README.md"]

START = "<!-- ontology-version:start -->"
END = "<!-- ontology-version:end -->"
BLOCK_RE = re.compile(re.escape(START) + r".*?" + re.escape(END), re.S)


def sha256_text(path: Path) -> str:
    """sha256 of a text file with line endings normalised, so a Windows checkout agrees with CI."""
    return hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()


def term_counts(text: str) -> dict[str, int]:
    """Number of classes, slots and enums the schema defines."""
    import yaml  # PyYAML ships with the LinkML toolchain the other generators use

    data = yaml.safe_load(text) or {}
    return {k: len(data.get(k) or {}) for k in ("classes", "slots", "enums")}


def schema_version_field(text: str) -> str:
    m = re.search(r"^version:\s*['\"]?([^'\"\s]+)", text, re.M)
    return m.group(1) if m else ""


def collect() -> tuple[dict, list[str]]:
    """Gather the facts and every inconsistency between the inputs."""
    errors: list[str] = []
    lock = json.loads(LOCK.read_text(encoding="utf-8"))
    up = lock["upstream"]
    schema_text = SCHEMA.read_text(encoding="utf-8").replace("\r\n", "\n")

    declared = schema_version_field(schema_text)
    if declared != lock["platform_version"]:
        errors.append(
            f"{SCHEMA.relative_to(ROOT)} says version {declared!r}, "
            f"{LOCK.relative_to(ROOT)} says {lock['platform_version']!r}: "
            "re-run tools/merge_ontology_upgrade.py, then make generate"
        )
    if f"HeritageGraph {up['version']} ontology release" not in schema_text:
        errors.append(
            f"{SCHEMA.relative_to(ROOT)} does not say it merges upstream {up['version']}: "
            "re-run tools/merge_ontology_upgrade.py"
        )

    pinned = ROOT / up["file"]
    if not pinned.is_file():
        errors.append(f"pinned upstream file {up['file']} is missing")
    else:
        actual = sha256_text(pinned)
        if actual != up["sha256"]:
            errors.append(f"{up['file']} sha256 is {actual}, lock pins {up['sha256']}")
        if schema_version_field(pinned.read_text(encoding="utf-8")) != up["version"]:
            errors.append(f"{up['file']} is not upstream version {up['version']}")

    registry_version = ""
    if REGISTRY.is_file():
        registry_version = json.loads(REGISTRY.read_text(encoding="utf-8")).get("schema_version", "")
    else:
        errors.append(f"{REGISTRY.relative_to(ROOT)} is missing: run make ontology")

    facts = {
        "platformVersion": lock["platform_version"],
        "upstreamVersion": up["version"],
        "upstreamTag": up["tag"],
        "upstreamCommit": up["commit"],
        "upstreamReleased": up.get("released", ""),
        "upstreamRepository": up["repository"],
        "upstreamDocumentation": up.get("documentation", ""),
        "schemaSha256": sha256_text(SCHEMA),
        "registrySchemaVersion": registry_version,
        **term_counts(schema_text),
    }
    return facts, errors


def readme_block(f: dict, readme: Path) -> str:
    repo = f["upstreamRepository"].rstrip("/")
    docs = f["upstreamDocumentation"]
    upstream = f"[{f['upstreamTag']}]({repo}/releases/tag/{f['upstreamTag']})"
    commit = f"[`{f['upstreamCommit'][:7]}`]({repo}/commit/{f['upstreamCommit']})"
    lines = [
        START,
        "<!-- Generated by tools/ontology_version.py from ontology/ontology-lock.json; "
        "run `make ontology-version`, do not edit by hand. -->",
        "",
        "| Ontology | Version |",
        "| --- | --- |",
        f"| Platform schema ([`ontology/HeritageGraph.yaml`]({rel(SCHEMA, readme)})) | **{f['platformVersion']}** |",
        f"| Upstream HeritageGraph release merged | {upstream} ({f['upstreamReleased']}), commit {commit} |",
        f"| Terms | {f['classes']} classes, {f['slots']} slots, {f['enums']} enumerations |",
        f"| Schema sha256 | `{f['schemaSha256'][:16]}` |",
        f"| Form registry version | `{f['registrySchemaVersion'][:16]}` |",
        "",
    ]
    if docs:
        lines.append(f"Upstream documentation: <{docs}>. ")
    lines += [
        "The contribute forms are generated from the same schema and show this version. "
        "`make check` fails when this table, the forms or the schema disagree.",
        END,
    ]
    return "\n".join(lines)


def ts_module(f: dict) -> str:
    body = json.dumps(f, indent=2, ensure_ascii=False)
    return (
        "// Generated by tools/ontology_version.py from ontology/ontology-lock.json. Do not edit.\n"
        "// Run `make ontology-version` after changing the ontology.\n\n"
        f"export const ONTOLOGY_VERSION = {body} as const;\n\n"
        "export type OntologyVersion = typeof ONTOLOGY_VERSION;\n"
    )


def rel(target: Path, readme: Path) -> str:
    return os.path.relpath(target, readme.parent).replace(os.sep, "/")


def rendered_readme(path: Path, block: str) -> str:
    text = path.read_text(encoding="utf-8")
    if START not in text:
        raise SystemExit(f"{path.relative_to(ROOT)} has no {START} … {END} markers")
    return BLOCK_RE.sub(lambda _m: block, text, count=1)


def latest_upstream(repo_url: str) -> str | None:
    api = repo_url.rstrip("/").replace("https://github.com/", "https://api.github.com/repos/") + "/releases/latest"
    req = urllib.request.Request(api, headers={"Accept": "application/vnd.github+json", "User-Agent": "ontology-version-check"})
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            return json.load(resp).get("tag_name")
    except (urllib.error.URLError, TimeoutError, ValueError) as exc:
        print(f"warning: could not read the latest upstream release: {exc}", file=sys.stderr)
        return None


def version_key(tag: str) -> tuple[int, ...]:
    return tuple(int(x) for x in re.findall(r"\d+", tag)[:3])


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--check", action="store_true", help="fail if outputs are stale or inputs disagree")
    ap.add_argument("--latest", action="store_true", help="report whether upstream has a newer release")
    ap.add_argument("--strict", action="store_true", help="with --latest, fail when a newer release exists")
    args = ap.parse_args()

    facts, errors = collect()
    outputs = {path: rendered_readme(path, readme_block(facts, path)) for path in READMES}
    outputs[TS_OUT] = ts_module(facts)

    status = 0
    if args.check:
        stale = [
            p
            for p, want in outputs.items()
            if not p.is_file() or p.read_text(encoding="utf-8").replace("\r\n", "\n") != want.replace("\r\n", "\n")
        ]
        for p in stale:
            errors.append(f"{p.relative_to(ROOT)} is out of date: run make ontology-version")
        if errors:
            print("Ontology version check failed:", file=sys.stderr)
            for e in errors:
                print(f"  - {e}", file=sys.stderr)
            status = 1
        else:
            print(f"Ontology version OK: platform {facts['platformVersion']}, upstream {facts['upstreamTag']}")
    else:
        if errors:
            for e in errors:
                print(f"error: {e}", file=sys.stderr)
            return 1
        for p, want in outputs.items():
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(want, encoding="utf-8", newline="\n")
            print(f"wrote {p.relative_to(ROOT)}")

    if args.latest:
        tag = latest_upstream(facts["upstreamRepository"])
        if tag and version_key(tag) > version_key(facts["upstreamTag"]):
            print(
                f"Upstream {tag} is newer than the merged {facts['upstreamTag']}. "
                "Pin it in ontology/upstream/, update ontology/ontology-lock.json, run "
                "tools/merge_ontology_upgrade.py and make generate."
            )
            if args.strict:
                status = 1
        elif tag:
            print(f"Upstream is current: latest release is {tag}.")
    return status


if __name__ == "__main__":
    raise SystemExit(main())
