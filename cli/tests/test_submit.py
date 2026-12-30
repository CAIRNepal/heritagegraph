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
    assert [r.method for r in server.requests] == ["GET", "GET"]  # the rules and the shapes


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


PLACE_RULES = {"place_classes": {"http://www.cidoc-crm.org/cidoc-crm/E53_Place": "location"}}


def test_a_place_with_a_platform_address_is_a_record_when_the_server_takes_places():
    data = TTL.replace(b"https://example.org/e/square", (RESOURCE + "location/square").encode())
    graph, report = convert.convert(convert.load(data, "turtle"), PLACE_RULES)
    assert RESOURCE + "location/square" in {r["to"] for r in report["records"]}
    assert report["left_out"] == []
    # A server that does not say so gets what it got before.
    _, report = convert.convert(convert.load(data, "turtle"), {"place_classes": {}})
    assert [d["label"] for d in report["left_out"]] == ["Taumadhi"]


def test_restricted_subjects_stay_local():
    data = TTL.replace(b'"Swayambhu"', b'"Swayambhu" ; hg:accessRights "restricted"')
    _, report = convert.convert(convert.load(data, "turtle"))
    assert report["restricted_left_out"] == 1
    assert "Swayambhu" in [d["label"] for d in report["left_out"]]


TURKISH = b"""@prefix hg: <https://w3id.org/heritagegraph/> .
@prefix crm: <http://www.cidoc-crm.org/cidoc-crm/> .
@prefix geo: <http://www.opengis.net/ont/geosparql#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
<https://example.org/tr/cami> a hg:ReligiousStructure ; rdfs:label "Ulu Camii"@tr ;
    crm:P55_has_current_location <https://example.org/tr/place> ;
    crm:P108i_was_produced_by <https://example.org/tr/production> ;
    hg:mentionedInSource <https://example.org/tr/source> ;
    owl:sameAs <http://www.wikidata.org/entity/Q1> .
<https://example.org/tr/place> a crm:E53_Place ; geo:asWKT "POINT(32.5 37.9)" ;
    crm:P89_falls_within <https://example.org/tr/district> .
<https://example.org/tr/district> a crm:E53_Place ; rdfs:label "Meram"@tr ;
    crm:P89_falls_within <https://example.org/tr/province> .
<https://example.org/tr/province> a crm:E53_Place ; rdfs:label "Konya"@tr .
<https://example.org/tr/production> a crm:E12_Production ; crm:P4_has_time-span <https://example.org/tr/span> .
<https://example.org/tr/span> a crm:E52_Time-Span ;
    crm:P82a_begin_of_the_begin "1201-01-01T00:00:00" ; crm:P82b_end_of_the_end "1300-12-31T23:59:59" .
<https://example.org/tr/source> a hg:DataSource ; rdfs:label "Konya open data" ;
    hg:sourceUrl "https://example.org/camiler.csv" ; hg:generatedAtTime "2026-12-15T09:00:00" .
"""


def test_conversion_keeps_source_place_date_and_narrower_class():
    graph, report = convert.convert(convert.load(TURKISH, "turtle"))
    assert report["published_as_parent_class"] == {"ReligiousStructure": 1}
    assert report["links_left_out"] == {}
    values = {(str(p).rsplit("/", 1)[-1].rsplit("#", 1)[-1], str(o)) for _, p, o in graph}
    assert ("source", "Konya open data. retrieved 2026-12-15. https://example.org/camiler.csv") in values
    assert ("source", "http://www.wikidata.org/entity/Q1") in values
    assert ("spatial", "Meram, Konya") in values
    assert ("created", "1201/1300") in values
    types = {str(o).rsplit("/", 1)[-1] for o in graph.objects(None, rdflib.RDF.type)}
    assert types == {"ArchitecturalStructure", "ReligiousStructure"}
    # Only the record itself is a subject: the helper nodes are flattened into it.
    assert len(set(graph.subjects())) == 1


def test_country_is_sent_with_the_upload(hg, server, tmp_path):
    source = tmp_path / "set.ttl"
    source.write_bytes(TURKISH)
    server.add("POST", "/api/v1/data/dataset-submissions/", {"id": "1", "status": "PENDING_REVIEW"}, 201)
    hg("submit", str(source), "--title", "t", "--institution", "i", "--licence", "cc0",
       "--country", "tr", "-y")  # fmt: skip
    body = [r for r in server.requests if r.method == "POST"][0]
    assert b'name="country"\r\n\r\nTR' in body.content
