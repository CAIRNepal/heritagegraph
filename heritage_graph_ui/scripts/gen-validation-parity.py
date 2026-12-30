"""Record what the server's validator says about a set of Turtle files.

The browser check (src/lib/dataset-submission/local-check) and `hg submit` are
tested against this record. Re-run after changing validation.py, turtle.py or
the shapes, with a Python that has the backend's requirements:

    python heritage_graph_ui/scripts/gen-validation-parity.py
"""

import base64
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
APP = ROOT / "heritage_graph" / "apps" / "dataset_submissions"
OUT = ROOT / "heritage_graph_ui/src/lib/dataset-submission/local-check/__tests__/parity.json"
HG = "https://cair-nepal.org/heritagegraph/"
RULES = {
    "resource_ns": HG + "resource/",
    "accepted_namespaces": ["https://w3id.org/heritagegraph/"],
    "max_bytes": 20 * 1024 * 1024,
    "max_triples": 500_000,
}

sys.path.insert(0, str(ROOT / "heritage_graph"))

from django.conf import settings  # noqa: E402

settings.configure(
    HERITAGE_NAMESPACE=HG,
    HERITAGE_NAMESPACE_ALIASES=RULES["accepted_namespaces"],
    HERITAGE_RESOURCE_NS=RULES["resource_ns"],
    DATASET_MAX_TRIPLES=RULES["max_triples"],
    DATASET_PARSE_TIMEOUT_SECONDS=120,
    DATASET_SHAPES_PATH="",
)

from apps.dataset_submissions import validation  # noqa: E402
from apps.dataset_submissions.exceptions import NotTurtle  # noqa: E402

PREFIXES = f"""@prefix hg: <{HG}> .
@prefix hgr: <{HG}resource/> .
@prefix crm: <http://www.cidoc-crm.org/cidoc-crm/> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
"""
GOOD = 'hgr:x a hg:Deity ; rdfs:label "Bhairab" .\n'


def variants() -> dict[str, bytes]:
    cases = {f"fixture:{p.name}": p.read_bytes() for p in sorted((APP / "tests/fixtures").glob("*.ttl"))}

    def add(name: str, body: str, prefixes: str = PREFIXES):
        cases[name] = (prefixes + body).encode("utf-8")

    add("good", GOOD)
    add("missing label", "hgr:x a hg:Deity .\n")
    add("wrong namespace", '<https://example.org/x> a hg:Deity ; rdfs:label "x" .\n')
    add("unsupported class", 'hgr:x a crm:E12_Production ; rdfs:label "x" .\n')
    # More records of one unsupported class than the JS engine's default re-check limit.
    add("many unsupported", "".join(f'hgr:p{i} a crm:E12_Production ; rdfs:label "p" .\n' for i in range(120)))
    add("syntax error", 'hgr:x a hg:Deity ;\n  rdfs:label "x"\nhgr:y a hg:Deity .\n')
    add("truncated", 'hgr:x a hg:Deity ; rdfs:label "x" ; \n')
    add("unknown prefix", "hgr:x a nope:Thing .\n")
    add("literal where an IRI is needed", 'hgr:x a hg:ArchitecturalStructure ; rdfs:label "x" ; crm:P55_has_current_location "square" .\n')
    add("subclass of a shaped class", 'hg:Palace rdfs:subClassOf hg:ArchitecturalStructure .\nhgr:x a hg:Palace ; crm:P55_has_current_location "square" .\n')
    add("alias namespace", '<https://w3id.org/heritagegraph/resource/x> a <https://w3id.org/heritagegraph/Deity> ; rdfs:label "x" .\n')
    add("relative subject", '<x> a hg:Deity ; rdfs:label "x" .\n')
    add("bare namespace subject", f'<{HG}resource/> a hg:Deity ; rdfs:label "x" .\n')
    add("bad character in subject", f'<{HG}resource/a\\u007Cb> a hg:Deity ; rdfs:label "x" .\n')
    add("no-break space in subject", f'<{HG}resource/a\u00a0b> a hg:Deity ; rdfs:label "x" .\n')
    add("blank node record", '[] a hg:Deity ; rdfs:label "x" .\n')
    add("duplicate triples", GOOD + GOOD)
    add("sparql prefix", 'PREFIX x: <http://example.org/>\n' + GOOD)
    add("long string and numbers", 'hgr:x a hg:Deity ; rdfs:label """two\nlines""" ; hg:height 3.5, 2, true ; .\n')
    add("unicode", 'hgr:Çatalhöyük a hg:Deity ; rdfs:label "भैरव"@ne .\n')
    add("space in object IRI", 'hgr:x a hg:Deity ; rdfs:label "x" ; rdfs:seeAlso <http://example.org/a b> .\n')
    add("pipe in object IRI", 'hgr:x a hg:Deity ; rdfs:label "x" ; rdfs:seeAlso <http://example.org/a|b> .\n')
    add("forbidden characters in web addresses", 'hgr:x a hg:Deity ; rdfs:label "see <a b>" ; rdfs:seeAlso <http://example.org/a b>, <http://example.org/{a}\\u007Cb> . # <c d>\n')
    add("space in subject", f'<{HG}resource/a b> a hg:Deity ; rdfs:label "x" .\n')
    add("newline in string", 'hgr:x a hg:Deity ; rdfs:label "a\nb" .\n')
    add("missing final full stop", 'hgr:x a hg:Deity ; rdfs:label "x"')
    add("dot in local name", 'hgr:a.b a hg:Deity ; rdfs:label "x" .\n')
    add("slash in local name", 'hgr:a\\/b a hg:Deity ; rdfs:label "x" .\n')
    add("unescaped slash in local name", 'hgr:deity/x a hg:Deity ; rdfs:label "x" .\n')
    add("named graph", "hgr:g { " + GOOD + "}\n")
    cases["byte order mark"] = b"\xef\xbb\xbf" + (PREFIXES + GOOD).encode()
    cases["not utf-8"] = (PREFIXES + 'hgr:x a hg:Deity ; rdfs:label "').encode() + b'\xe9" .\n'
    cases["json-ld"] = b'{"@id": "x"}'
    cases["rdf/xml"] = b'<?xml version="1.0"?><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"/>'
    return cases


def server(data: bytes) -> dict:
    ctx = validation.ValidationContext(data=data, report=validation.new_report(), budget=120)
    try:
        validation.parse_step(ctx)
    except NotTurtle:
        return {"verdict": "notTurtle"}
    if ctx.stop:
        return {"verdict": "parse", "line": ctx.report["parse"]["line"]}
    for step in (validation.count_step, validation.shacl_step, validation.namespace_step):
        step(ctx)
    ctx.report["conforms"] = validation._conforms(ctx.report)
    # Relative IRIs resolve against the working directory; record a fixed one.
    here = Path.cwd().as_uri() + "/"
    for error in ctx.report["namespace_errors"]:
        error["subject"] = error["subject"].replace(here, "file:///upload/")

    def stable(value):
        # Blank node labels differ between libraries and runs.
        return "_:" if value and not (":" in value) else value

    violations = [
        {**v, "focus_node": stable(v["focus_node"]), "value": stable(v["value"])} if v["focus_node"] else v
        for v in ctx.report["shacl"]["violations"]
    ]
    return {
        "verdict": "passed" if ctx.report["conforms"] else "failed",
        "counts": ctx.report["counts"],
        "violations": violations,
        "namespace_errors": ctx.report["namespace_errors"],
    }


def main() -> None:
    record = {
        "rules": RULES,
        "cases": [
            {"name": name, "base64": base64.b64encode(data).decode(), "server": server(data)}
            for name, data in variants().items()
        ],
    }
    OUT.write_text(json.dumps(record, indent=1, sort_keys=True) + "\n", encoding="utf-8", newline="\n")
    for case in record["cases"]:
        print(f"{case['server']['verdict']:10} {case['name']}")


if __name__ == "__main__":
    main()
