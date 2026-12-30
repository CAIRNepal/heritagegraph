"""Collection kinds, narrower classes, private records and parts. All data is made up."""

from heritagegraph_cli.commands import submit
from heritagegraph_cli.runs import convert

RESOURCE = convert.DEFAULT_RULES["resource_ns"]
HEAD = """@prefix hg: <https://cair-nepal.org/heritagegraph/> .
@prefix crm: <http://www.cidoc-crm.org/cidoc-crm/> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix ex: <https://example.org/> .
"""
E22 = "crm:E22_Human-Made_Object"


def run(body: str, rules: dict | None = None):
    return convert.convert(convert.load((HEAD + body).encode(), "turtle"), rules)


def kinds(report) -> dict[str, str]:
    return {r["label"]: r["kind"] for r in report["records"]}


def test_an_e22_is_an_object_a_manuscript_or_a_structure_by_what_it_says():
    _, report = run(
        f'ex:a a {E22} ; rdfs:label "Test Bowl" .\n'
        f'ex:b a {E22} ; rdfs:label "Test Text" ; crm:P2_has_type <https://example.org/type/object/manuscript> .\n'
        f'ex:c a {E22} ; rdfs:label "Test Tap" ; crm:P55_has_current_location ex:place .\n'
        'ex:place a crm:E53_Place ; rdfs:label "Test Square" .\n'
    )
    assert kinds(report)["Test Bowl"] == "object"
    assert kinds(report)["Test Text"] == "manuscript"
    assert kinds(report)["Test Tap"] == "structure"


def test_a_narrower_class_is_published_as_its_parent_with_its_type():
    graph, report = run('ex:t a hg:Temple ; rdfs:label "Test Temple" .\n')
    assert kinds(report) == {"Test Temple": "structure"}
    assert report["published_as_parent_class"] == {"Temple": 1}
    assert "StructureType#Temple" in graph.serialize(format="nt")


def test_adding_new_kinds_does_not_change_the_address_of_an_old_one():
    old = 'ex:z a hg:Deity ; rdfs:label "Test Name" .\n'
    before = run(old)[1]["records"][0]["to"]
    # Sorts first and has the same token.
    _, report = run(old + f'<https://a.example/z> a {E22} ; rdfs:label "Test Thing" .\n')
    by_kind = {r["kind"]: r["to"] for r in report["records"]}
    assert by_kind["deity"] == before


def test_a_server_that_takes_no_new_kinds_gets_none():
    _, report = run(f'ex:a a {E22} ; rdfs:label "Test Bowl" .\n', {"record_kinds": {}})
    assert report["records"] == []


def test_kumari_subjects_and_the_people_they_name_never_leave_the_computer():
    graph, report = run(
        'ex:t1 a hg:KumariTenure ; rdfs:label "Zprivate tenure" ; crm:P14_carried_out_by ex:p .\n'
        'ex:p a crm:E21_Person ; rdfs:label "Zprivate Person" .\n'
        'ex:q a crm:E21_Person ; rdfs:label "Test Other" .\n'
    )
    assert report["private_left_out"]["subjects"] == 2
    assert "Zprivate" not in graph.serialize(format="nt") + str(report)
    assert kinds(report) == {"Test Other": "person"}


def test_split_keeps_links_pointing_backwards():
    body = "".join(f'ex:p{i} a crm:E21_Person ; rdfs:label "Test Person {i}" .\n' for i in range(5))
    body += "".join(
        f'ex:m{i} a {E22} ; rdfs:label "Test Ms {i}" ; '
        f"crm:P2_has_type <https://example.org/type/object/manuscript> ; crm:P14_carried_out_by ex:p{i} .\n"
        for i in range(5)
    )
    graph, report = run(body)
    parts = convert.split(graph, report, 3)
    assert all(len(members) <= 3 for members, _ in parts)
    seen: set = set()
    records = {r["to"] for r in report["records"]}
    for members, part in parts:
        seen |= {str(m) for m in members}
        for _s, _p, o in part:
            assert str(o) not in records or str(o) in seen
    assert seen == records


def test_the_added_licences_have_short_names():
    for name in ("cc-by-sa-igo", "odbl", "etalab"):
        assert submit.LICENCES[name].startswith("https://")
