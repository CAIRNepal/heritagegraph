import pytest

from heritagegraph_cli.runs import convert

rdflib = pytest.importorskip("rdflib")

TTL = b"""@prefix hg: <https://w3id.org/heritagegraph/> .
@prefix crm: <http://www.cidoc-crm.org/cidoc-crm/> .
@prefix geo: <http://www.opengis.net/ont/geosparql#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
<https://example.org/e/nyatapola> a hg:ArchitecturalStructure ; rdfs:label "Nyatapola" ;
    crm:P55_has_current_location <https://example.org/e/square> ; hg:hasArchitecturalStyle hg:Pagoda .
<https://api.heritagegraph.cair-nepal.org/monument/12> a hg:BuddhistMonument ; rdfs:label "Swayambhu" .
<https://example.org/e/42> a crm:E21_Person ; rdfs:label "Bhupatindra Malla" .
<https://example.org/e/square> a crm:E53_Place ; rdfs:label "Taumadhi" ; geo:asWKT "POINT(85.4 27.6)" .
"""
RESOURCE = "https://cair-nepal.org/heritagegraph/resource/"


def test_conversion_keeps_what_the_catalog_shows_and_reports_the_rest():
    graph, report = convert.convert(convert.load(TTL, "turtle"))
    targets = {r["to"] for r in report["records"]}
    assert targets == {
        RESOURCE + "structure/nyatapola",
        RESOURCE + "monument/12",  # an existing record keeps its number
        RESOURCE + "person/new-42",  # a local number must not claim record 42
    }
    assert [d["label"] for d in report["left_out"]] == ["Taumadhi"]
    text = graph.serialize(format="nt")
    assert "w3id.org" not in text and "example.org" not in text
    assert "POINT(85.4 27.6)" in text and "Taumadhi" in text and '"Pagoda"' in text


def test_dry_run_uploads_nothing(hg, server, tmp_path):
    source = tmp_path / "set.ttl"
    source.write_bytes(TTL)
    code, out, _ = hg("submit", str(source), "--dry-run", "--json")
    assert code == 0
    assert len(out["data"]["records"]) == 3
    assert [r.method for r in server.requests] == ["GET"]


def test_upload_needs_confirmation_then_sends(hg, server, tmp_path):
    source = tmp_path / "set.ttl"
    source.write_bytes(TTL)
    server.add("POST", "/api/v1/data/dataset-submissions/", {"id": "abc", "status": "PENDING_REVIEW"}, 201)
    args = ["submit", str(source), "--institution", "CAIR-Nepal", "--licence", "cc-by", "--json"]
    assert hg(*args)[0] == 2
    code, out, _ = hg(*args, "--yes")
    assert code == 0 and out["data"]["submission"]["id"] == "abc"
    body = server.requests[-1].content
    assert b"creativecommons.org/licenses/by/4.0/" in body and RESOURCE.encode() in body


def test_restricted_subjects_stay_local():
    data = TTL.replace(b'"Swayambhu"', b'"Swayambhu" ; hg:accessRights "restricted"')
    _, report = convert.convert(convert.load(data, "turtle"))
    assert report["restricted_left_out"] == 1
    assert "Swayambhu" in [d["label"] for d in report["left_out"]]
