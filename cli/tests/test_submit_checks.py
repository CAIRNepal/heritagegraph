"""The checks `hg submit` runs before anything is sent."""

import base64
import json
import sys
from pathlib import Path

import pytest

from heritagegraph_cli.runs import check

pytest.importorskip("pyshacl")

ROOT = Path(__file__).resolve().parents[2]
SHAPES = "\n".join(
    (ROOT / "ontology" / "shapes" / name).read_text(encoding="utf-8")
    for name in ("generated-heritagegraph-minimal-shacl.ttl", "dataset-profile-shacl.ttl")
)
# What the server's validator says about each file (see gen-validation-parity.py).
RECORDED = json.loads(
    (ROOT / "heritage_graph_ui/src/lib/dataset-submission/local-check/__tests__/parity.json").read_text("utf-8")
)
RULES_PATH = "/api/v1/data/dataset-submissions/rules/"
SHAPES_PATH = "/api/v1/data/dataset-submissions/shapes/"
UPLOAD_PATH = "/api/v1/data/dataset-submissions/"
PREFIXES = """@prefix hg: <https://cair-nepal.org/heritagegraph/> .
@prefix crm: <http://www.cidoc-crm.org/cidoc-crm/> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
"""
GOOD = PREFIXES + '<https://example.org/a> a hg:ArchitecturalStructure ; rdfs:label "Nyatapola" .\n'
# The platform's shapes want an IRI for a location, so this fails SHACL.
BAD = GOOD + '<https://example.org/a> crm:P55_has_current_location "the square" .\n'
UPLOAD = ["--institution", "CAIR-Nepal", "--licence", "cc-by", "--yes", "--json"]


def _file(tmp_path, text):
    path = tmp_path / "set.ttl"
    path.write_text(text, encoding="utf-8")
    return str(path)


@pytest.mark.parametrize("case", RECORDED["cases"], ids=lambda c: c["name"])
def test_verdict_matches_the_server(case, server):
    server.add("GET", SHAPES_PATH, SHAPES)
    report = check.check(base64.b64decode(case["base64"]), RECORDED["rules"], "https://api.test")
    expected = case["server"]
    if expected["verdict"] in ("parse", "notTurtle"):
        # A byte order mark and another RDF format are refused by the server's
        # own sniffing; what `hg` uploads is written by rdflib and has neither.
        if case["name"] in ("byte order mark", "json-ld", "rdf/xml", "named graph"):
            return
        assert report["conforms"] is False and not report["parse"]["ok"]
        return
    assert report["conforms"] is (expected["verdict"] == "passed")
    assert report["counts"] == expected["counts"]
    assert [(v["path"], v["message"]) for v in report["shacl"]["violations"]] == [
        (v["path"], v["message"]) for v in expected["violations"]
    ]
    assert len(report["namespace_errors"]) == len(expected["namespace_errors"])


def test_violations_stop_the_upload(hg, server, tmp_path):
    server.add("GET", SHAPES_PATH, SHAPES)
    code, out, err = hg("submit", _file(tmp_path, BAD), *UPLOAD)
    assert code == 7 and out["error"]["code"] == "checks_failed"
    assert out["error"]["details"]["shacl"][0]["focus_node"].endswith("/resource/structure/a")
    assert "1 x P55_has_current_location" in out["error"]["details"]["summary"][0]
    assert "POST" not in [r.method for r in server.requests]


def test_dry_run_reports_violations_and_skip_checks_does_not_waive_them(hg, server, tmp_path):
    server.add("GET", SHAPES_PATH, SHAPES)
    source = _file(tmp_path, BAD)
    assert hg("submit", source, "--dry-run")[0] == 7
    assert hg("submit", source, "--skip-checks", *UPLOAD)[0] == 7
    assert "POST" not in [r.method for r in server.requests]


def test_a_passing_dataset_is_reported_as_checked(hg, server, tmp_path):
    server.add("GET", SHAPES_PATH, SHAPES)
    code, out, _ = hg("submit", _file(tmp_path, GOOD), "--dry-run", "--json")
    assert code == 0 and out["data"]["checks"]["conforms"] is True


def test_saved_shapes_are_used_when_the_server_cannot_give_them(hg, server, tmp_path):
    server.add("GET", SHAPES_PATH, SHAPES)
    source = _file(tmp_path, BAD)
    hg("submit", source, "--dry-run")
    server.add("GET", SHAPES_PATH, "<html>nothing here</html>")
    code, _, err = hg("submit", source, "--dry-run")
    assert code == 7 and "saved earlier" in err


def test_without_shapes_there_is_no_pass(hg, server, tmp_path):
    code, out, err = hg("submit", _file(tmp_path, BAD), "--dry-run", "--json")
    assert code == 0 and out["data"]["checks"]["conforms"] is None
    assert out["data"]["checks"]["not_checked"]
    assert "NOT run" in err


def test_without_pyshacl_the_other_checks_still_run(hg, server, tmp_path, monkeypatch):
    monkeypatch.setitem(sys.modules, "pyshacl", None)
    code, out, err = hg("submit", _file(tmp_path, BAD), "--dry-run", "--json")
    assert code == 0 and out["data"]["checks"]["conforms"] is None
    assert check.INSTALL_PYSHACL in " ".join(err.split())  # the terminal wraps it


def test_a_file_over_the_limit_is_not_sent(hg, server, tmp_path):
    server.add("GET", RULES_PATH, {"max_bytes": 100})
    code, out, _ = hg("submit", _file(tmp_path, GOOD), *UPLOAD)
    assert code == 7 and "at most" in out["error"]["details"]["summary"][0]
    assert "POST" not in [r.method for r in server.requests]
