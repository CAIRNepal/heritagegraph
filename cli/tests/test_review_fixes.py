"""Defects found in review of the Nepal import. All data is made up."""

import pytest

from heritagegraph_cli.core.errors import HgError
from heritagegraph_cli.runs import convert

RESOURCE = convert.DEFAULT_RULES["resource_ns"]
HEAD = """@prefix hg: <https://cair-nepal.org/heritagegraph/> .
@prefix crm: <http://www.cidoc-crm.org/cidoc-crm/> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix ex: <https://example.org/> .
"""
E22 = "crm:E22_Human-Made_Object"
MS = "crm:P2_has_type <https://example.org/type/object/manuscript>"


def run(body: str, rules: dict | None = None):
    return convert.convert(convert.load((HEAD + body).encode(), "turtle"), rules)


def span(name: str, begin: str, end: str, words: str = "") -> str:
    recorded = f' ; hg:recordedDate "{words}"' if words else ""
    return (
        f'ex:{name} crm:P82a_begin_of_the_begin "{begin}-01-01"^^xsd:date ; '
        f'crm:P82b_end_of_the_end "{end}-12-31"^^xsd:date{recorded} .\n'
    )


@pytest.mark.parametrize(
    "body",
    [
        'ex:t a hg:KumariTenure ; rdfs:label "Zprivate" .\nex:a a hg:Deity ; rdfs:label "Zdeity" .\n',
        'ex:a a hg:Deity ; rdfs:label "Zdeity" ; hg:enthronedPerson ex:p .\n',
    ],
    ids=["private class", "withheld property"],
)
def test_a_file_with_private_content_is_refused_whole(body):
    with pytest.raises(HgError) as raised:
        run(body)
    assert raised.value.code == "private_content"
    assert "Zprivate" not in str(raised.value.as_dict()) and "Zdeity" not in str(raised.value.as_dict())


def test_a_converted_file_converts_to_itself():
    graph, first = run(
        f'ex:o a {E22} ; rdfs:label "Test Bowl" ; crm:P2_has_type "bowl" ; crm:P45_consists_of "copper" ; '
        'crm:P3_has_note "A note." .\n'
        f'ex:m a {E22} ; rdfs:label "Test Ms" ; {MS} ; crm:P2_has_type <https://example.org/type/script/newar> ; '
        "crm:P14_carried_out_by ex:p .\n"
        'ex:p a crm:E21_Person ; rdfs:label "Test Scribe" .\n'
        'ex:t a hg:Temple ; rdfs:label "Test Temple" .\n'
        'ex:d a hg:ArchivalRecord ; rdfs:label "Test Deed" ; crm:P129_is_about ex:o .\n'
    )
    parts = [part for _, part in convert.split(graph, first, 2)]
    for part in [graph, *parts]:
        again, report = convert.convert(convert.load(part.serialize(format="turtle").encode(), "turtle"))
        assert set(again) == set(part)
        assert report["left_out"] == [] and report["links_left_out"] == {}


@pytest.mark.parametrize("kind", ["ex:d a hg:ArchivalRecord", f"ex:d a {E22}"])
def test_alternative_dates_give_no_normalised_date(kind):
    graph, _ = run(
        f'{kind} ; rdfs:label "Test Deed" ; crm:P4_has_time-span ex:s1, ex:s2 .\n'
        + span("s1", "1801", "1801", "1801 or")
        + span("s2", "1810", "1810", "1810")
    )
    text = graph.serialize(format="nt")
    assert "terms/created" not in text
    assert "1801 or" in text and "1810" in text


def test_two_statements_of_one_date_are_one_date():
    graph, _ = run(
        'ex:d a hg:ArchivalRecord ; rdfs:label "Test Deed" ; crm:P4_has_time-span ex:s1, ex:s2 .\n'
        + span("s1", "1801", "1801", "a")
        + span("s2", "1801", "1801", "b")
    )
    assert '"1801"' in graph.serialize(format="nt")


def inscription(number: str) -> str:
    return (
        f'ex:inscription-in09999 a {E22} ; rdfs:label "Test Stone" .\n'
        "ex:record a hg:InformationObject ; rdfs:label \"Record of the stone\" ; "
        "crm:P129_is_about ex:inscription-in09999 ; "
        f'hg:persistentIdentifier "{number}" ; hg:sourceUrl "https://siddham.network/inscription/{number.lower()}/" .\n'
    )


def test_an_inscription_is_addressed_by_its_siddham_number():
    stated = (
        f'ex:in09999 a {E22} ; rdfs:label "Test Stone" ; crm:P1_is_identified_by ex:id .\n'
        "ex:id a crm:E42_Identifier ; rdfs:label \"IN09999\" ; "
        "crm:P2_has_type <https://example.org/idtype/siddham-inscription-number> .\n"
    )
    for body in (stated, inscription("IN09999")):
        _, report = run(body)
        assert RESOURCE + "object/in09999" in {r["to"] for r in report["records"]}


def test_person_links_of_late_manuscripts_are_left_out():
    def manuscript(name: str, year: str, person: str) -> str:
        return (
            f'ex:{name} a {E22} ; rdfs:label "Test {name}" ; {MS} ; crm:P108i_was_produced_by ex:{name}-made .\n'
            f"ex:{name}-made crm:P14_carried_out_by ex:{person} ; crm:P4_has_time-span ex:{name}-span .\n"
            + span(f"{name}-span", year, year)
        )

    graph, report = run(
        manuscript("old", "1800", "early")
        + manuscript("new", "1950", "late")
        + manuscript("edge", "1945", "early")
        + 'ex:early a crm:E21_Person ; rdfs:label "Test Early" .\n'
        + 'ex:late a crm:E21_Person ; rdfs:label "Zlate Scribe" .\n'
    )
    assert report["late_person_links_left_out"] == 2
    assert report["late_people_left_out"] == 1
    text = graph.serialize(format="nt")
    assert "Zlate" not in text
    assert text.count("P14_carried_out_by") == 1


def test_the_source_a_claim_was_taken_from_is_a_source_of_the_record():
    graph, _report = run(
        'ex:g a hg:Guthi ; rdfs:label "Test Guthi" .\n'
        "ex:a1 hg:assertsAbout ex:g ; <http://www.w3.org/ns/prov#wasDerivedFrom> ex:s1 .\n"
        'ex:s1 a hg:DataSource ; rdfs:label "Test Survey 1999" ; hg:sourceCitation "Test Survey 1999" ;\n'
        ' hg:sourceUrl "https://example.org/survey" .\n'
    )
    sources = [str(o) for s, p, o in graph if str(p).endswith("terms/source")]
    assert sources == ["Test Survey 1999. https://example.org/survey"]


def test_only_a_person_the_graph_calls_the_scribe_is_linked_as_scribe():
    body = "".join(
        f'ex:m{i} a {E22} ; rdfs:label "Test Ms {i}" ; crm:P2_has_type <https://example.org/type/object/manuscript> ;\n'
        f" crm:P108i_was_produced_by ex:m{i}p .\n"
        f"ex:m{i}p a crm:E12_Production ; crm:P14_carried_out_by ex:p{i} .\n"
        f'ex:p{i} a crm:E21_Person ; rdfs:label "Test Person {i}" .\n'
        for i in (1, 2)
    )
    body += 'ex:p1 crm:P3_has_note "Scribe as named in the catalogue entry."@en .\n'
    graph, _report = run(body)
    links = sorted(str(p).rsplit("/", 1)[-1] for s, p, o in graph if "/resource/person/" in str(o))
    assert links == ["P14_carried_out_by", "scribe"]
