"""The server's upload checks, run on this computer before anything is sent.

Mirrors ``apps/dataset_submissions/validation.py``: size, Turtle parse, triple
count, resource namespace and SHACL. A file passes when it parses, has no SHACL
violations and no namespace errors. The server still checks every upload; this
only saves sending a file it would turn down. Records that already exist and the
catalog preview need the database, so they stay on the server.
"""

from __future__ import annotations

import hashlib
import re
from collections import Counter

from ..client.http import Client
from ..core import config, errors
from ..core.errors import HgError
from ..core.output import note
from .convert import PLATFORM_HG, private_subjects, rdflib_module

SHAPES_ROUTE = "data/dataset-submissions/shapes/"
# The server's settings, used when its rules do not say.
MAX_TRIPLES = 500_000
NAMESPACE_ALIASES = ["https://w3id.org/heritagegraph/"]
_BAD_IRI_CHARS = re.compile(r'[\s\x00-\x1f\x7f<>"{}|\\^`]')
INSTALL_PYSHACL = 'uv tool install "heritagegraph-cli[runs]"'


def _local_name(iri: str) -> str:
    return re.split(r"[#/]", iri.rstrip("/#"))[-1]


def _cache_path(host: str):
    return config.config_dir() / "cache" / f"shapes-{hashlib.sha256(host.encode()).hexdigest()[:16]}.ttl"


def _parse_shapes(text: str):
    """The shapes graph, or None when the text is not a SHACL shapes document."""
    rdflib = rdflib_module()
    try:
        graph = rdflib.Graph().parse(data=text, format="turtle")
    except Exception:  # noqa: BLE001 - rdflib raises many types
        return None
    shape = rdflib.URIRef("http://www.w3.org/ns/shacl#NodeShape")
    return graph if (None, rdflib.RDF.type, shape) in graph else None


def load_shapes(host: str):
    """The server's shapes, else the copy saved last time, else None (said out loud)."""
    path = _cache_path(host)
    try:
        text = Client(host, anonymous=True).get(SHAPES_ROUTE)
        graph = _parse_shapes(text) if isinstance(text, str) else None
        problem = "it did not send a shapes document"
    except HgError as exc:
        graph, problem = None, exc.message
    if graph is not None:
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8")
        except OSError as exc:
            note(f"Could not save the shapes for offline use: {exc}")
        return graph
    try:
        cached = _parse_shapes(path.read_text(encoding="utf-8"))
    except OSError:
        cached = None
    if cached is not None:
        note(f"Could not fetch the shapes ({problem}); using the copy saved earlier.")
        return cached
    note(f"Could not fetch the shapes ({problem}) and none are saved, so the SHACL check was NOT run.")
    return None


def _apply_aliases(graph, aliases) -> None:
    """Rewrite alias namespaces to the platform's own, as the server does before checking."""
    rdflib = rdflib_module()

    def rename(term):
        if isinstance(term, rdflib.URIRef):
            for alias in aliases:
                if term.startswith(alias):
                    return rdflib.URIRef(PLATFORM_HG + term[len(alias) :])
        return term

    changes = []
    for triple in graph:
        renamed = tuple(rename(t) for t in triple)
        if renamed != triple:
            changes.append((triple, renamed))
    for old, _ in changes:
        graph.remove(old)
    for _, new in changes:
        graph.add(new)


def namespace_errors(graph, resource_ns: str) -> list[dict]:
    rdflib = rdflib_module()
    found = []
    for subject in sorted({s for s in graph.subjects() if not isinstance(s, rdflib.BNode)}, key=str):
        iri, message = str(subject), ""
        if not isinstance(subject, rdflib.URIRef):
            message = "Subject is not an IRI"
        elif not iri.startswith(resource_ns) or len(iri) == len(resource_ns):
            message = f"Subject is outside the HeritageGraph resource namespace {resource_ns}"
        elif _BAD_IRI_CHARS.search(iri):
            message = (
                "Subject IRI contains a character that is not allowed (whitespace, control characters, "
                'backslash or any of < > " { } | ^ `)'
            )
        if message:
            found.append({"subject": iri, "message": message})
    return found


def shacl_violations(graph, shapes) -> list[dict]:
    """Every violation, with the server's pyshacl options and de-duplication."""
    import pyshacl  # lazy: optional, and slow to import

    rdflib = rdflib_module()
    sh = rdflib.Namespace("http://www.w3.org/ns/shacl#")
    conforms, results, _ = pyshacl.validate(
        graph,
        shacl_graph=shapes,
        inference="none",
        do_owl_imports=False,
        abort_on_first=False,
        advanced=False,
        inplace=False,
    )
    violations: dict[tuple, dict] = {}
    for node in results.subjects(rdflib.RDF.type, sh.ValidationResult):
        focus = results.value(node, sh.focusNode)
        path = results.value(node, sh.resultPath)
        component = results.value(node, sh.sourceConstraintComponent)
        value = results.value(node, sh.value)
        severity = results.value(node, sh.resultSeverity)
        message = results.value(node, sh.resultMessage)
        if component == sh.MinCountConstraintComponent and path is not None:
            text = f"Missing required property {_local_name(str(path))}"
        else:
            text = str(message) if message is not None else "Constraint violated"
        violations.setdefault(
            (str(focus), str(path), str(component)),
            {
                "focus_node": str(focus) if focus is not None else None,
                "path": str(path) if path is not None else None,
                "message": text,
                "severity": _local_name(str(severity)) if severity is not None else "Violation",
                "value": str(value) if value is not None else None,
            },
        )
    found = sorted(violations.values(), key=lambda v: (v["focus_node"] or "", v["path"] or ""))
    if not conforms and not found:
        raise RuntimeError("pyshacl reported non-conformance without any result")
    return found


def check(turtle: bytes, rules: dict, host: str) -> dict:
    """Check the bytes that would be uploaded.

    ``conforms`` is False when the server would turn the file down, None when
    something could not be checked here (``not_checked`` says what and why).
    """
    report = {
        "conforms": False,
        "parse": {"ok": False, "error": None, "line": None},
        "counts": {"triples": 0, "subjects": 0},
        "shacl": {"violations": []},
        "namespace_errors": [],
        "problems": [],  # the file as a whole: size, parse, triple count
        "not_checked": [],
    }
    max_bytes = rules.get("max_bytes")
    if max_bytes and len(turtle) > max_bytes:
        report["problems"].append(
            f"The file is {len(turtle) / 1048576:.1f} MB; one upload may be at most {max_bytes / 1048576:.1f} MB."
        )
        return report
    rdflib = rdflib_module()
    try:
        graph = rdflib.Graph().parse(data=turtle, format="turtle")
    except Exception as exc:  # noqa: BLE001 - rdflib raises many types
        report["parse"]["error"] = str(exc)
        report["problems"].append(f"The file is not valid Turtle: {exc}")
        return report
    report["parse"]["ok"] = True
    max_triples = rules.get("max_triples") or MAX_TRIPLES
    if len(graph) > max_triples:
        report["problems"].append(f"The file has more than {max_triples:,} triples.")
        return report
    _apply_aliases(graph, rules.get("accepted_namespaces", NAMESPACE_ALIASES))
    # The server leaves private records out before it checks anything.
    private = private_subjects(graph)
    if private:
        for triple in [t for t in graph if t[0] in private or t[2] in private]:
            graph.remove(triple)
    report["private_left_out"] = len(private)
    report["counts"] = {"triples": len(graph), "subjects": len(set(graph.subjects()))}
    report["namespace_errors"] = namespace_errors(graph, rules["resource_ns"])
    try:
        import pyshacl  # noqa: F401
    except ImportError:
        note(f"pyshacl is not installed, so the SHACL check was NOT run. Install it with: {INSTALL_PYSHACL}")
        report["not_checked"].append("shacl: pyshacl is not installed")
    else:
        shapes = load_shapes(host)
        if shapes is None:
            report["not_checked"].append("shacl: the shapes are not available")
        else:
            try:
                report["shacl"]["violations"] = shacl_violations(graph, shapes)
            except Exception as exc:  # noqa: BLE001 - the server checks it anyway
                note(f"The SHACL check could not run here: {type(exc).__name__}: {exc}")
                report["not_checked"].append(f"shacl: {type(exc).__name__}: {exc}")
    if report["namespace_errors"] or report["shacl"]["violations"]:
        report["conforms"] = False
    else:
        report["conforms"] = None if report["not_checked"] else True
    return report


def summary(report: dict) -> list[str]:
    """One line per kind of problem, with how often and one example."""
    lines = list(report["problems"])
    groups: Counter = Counter()
    examples: dict = {}
    for v in report["shacl"]["violations"]:
        key = (_local_name(v["path"]) if v["path"] else "record", v["message"])
        groups[key] += 1
        examples.setdefault(key, v["focus_node"])
    for (path, message), count in groups.most_common():
        lines.append(f"{count} x {path}: {message} (for example {examples[path, message]})")
    outside = report["namespace_errors"]
    if outside:
        lines.append(f"{len(outside)} x {outside[0]['message']} (for example {outside[0]['subject']})")
    return lines


def enforce(report: dict) -> None:
    """Stop when the server would turn the file down."""
    if report["conforms"] is not False:
        return
    lines = summary(report)
    for line in lines:
        note(f"  {line}")
    raise HgError(
        "The dataset fails the upload checks; nothing was uploaded.",
        code="checks_failed",
        exit_code=errors.CHECKS_FAILED,
        hint="Fix the records listed above. --json gives every problem.",
        details={
            "summary": lines,
            "shacl": report["shacl"]["violations"],
            "namespace_errors": report["namespace_errors"],
        },
    )
