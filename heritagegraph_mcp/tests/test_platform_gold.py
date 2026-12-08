"""Gold answers from a hand-made graph, where every answer is known."""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from platform_gold import (  # noqa: E402
    CURRENT_LOCATION,
    DEDICATED_TO,
    FORMS_PART_OF,
    HAS_TRADITION,
    LOCATED_IN,
    TYPES,
    Graph,
    entities,
    resolve,
)

R = "https://cair-nepal.org/heritagegraph/resource/"


def node(i, kind, **labels):
    return {"id": R + i, "types": [TYPES[kind]], "labels": labels}


def edge(s, p, t):
    return {"source": R + s, "predicate": p, "target": R + t}


G = Graph({
    "nodes": [
        node("p/1", "place", en="Nepal"), node("p/2", "place", en="Kathmandu District"),
        node("p/3", "place", en="Kathmandu"), node("p/4", "place", en="Pokhara"),
        node("s/1", "structure", en="Temple A"), node("s/2", "structure", en="Temple B"),
        node("s/3", "structure", en="Temple C"), node("d/1", "deity", ne="शिव"),
        node("d/2", "deity", en="Avalokiteśvara"), node("t/1", "tradition", en="Hinduism"),
        node("f/1", "festival", en="Tihar"), node("f/2", "festival", en="Kukur Tihar"),
    ],
    "edges": [
        edge("p/2", LOCATED_IN, "p/1"), edge("p/3", LOCATED_IN, "p/2"), edge("p/4", LOCATED_IN, "p/1"),
        edge("s/1", CURRENT_LOCATION, "p/3"), edge("s/2", CURRENT_LOCATION, "p/2"),
        edge("s/3", CURRENT_LOCATION, "p/4"), edge("s/1", DEDICATED_TO, "d/1"),
        edge("s/1", HAS_TRADITION, "t/1"), edge("d/1", HAS_TRADITION, "t/1"),
        edge("f/2", FORMS_PART_OF, "f/1"),
    ],
})


def ids(*xs):
    return {R + x for x in xs}


def test_places_within_follow_located_in_all_the_way_down():
    assert resolve(G, {"fn": "places_within", "place": "Nepal"}) == ids("p/2", "p/3", "p/4")
    assert resolve(G, {"fn": "places_within", "place": "Kathmandu"}) == set()


def test_records_in_a_place_include_places_inside_it():
    assert resolve(G, {"fn": "records_in", "place": "Kathmandu District"}) == ids("s/1", "s/2")
    assert resolve(G, {"fn": "records_in", "place": "Kathmandu"}) == ids("s/1")


def test_labels_match_in_any_language_without_case_or_accents():
    assert resolve(G, {"fn": "dedicated_to", "deity": "शिव"}) == ids("s/1")
    assert G.find("avalokitesvara", "deity") == R + "d/2"


def test_tradition_parts_types_and_counts():
    assert resolve(G, {"fn": "of_tradition", "tradition": "Hinduism"}) == ids("s/1", "d/1")
    assert resolve(G, {"fn": "of_tradition", "tradition": "Hinduism", "kinds": ["deity"]}) == ids("d/1")
    assert resolve(G, {"fn": "parts_of", "whole": "Tihar"}) == ids("f/2")
    assert resolve(G, {"fn": "count", "of": {"fn": "all_of", "kind": "festival"}}) == 2
    assert resolve(G, {"fn": "none"}) == set()


def test_an_unknown_or_ambiguous_subject_is_an_error():
    with pytest.raises(LookupError):
        G.find("Vishnu", "deity")
    with pytest.raises(LookupError):
        G.find("Kathmandu", "structure")


def test_named_entities_are_listed_so_they_can_be_left_out_of_answers():
    assert entities(G, {"fn": "count", "of": {"fn": "dedicated_to", "deity": "शिव"}}) == [R + "d/1"]


@pytest.mark.parametrize("name", ["questions.json", "questions-heldout.json"])
def test_every_platform_question_has_a_gold_answer(name):
    import json

    root = Path(__file__).resolve().parents[1] / "eval" / "platform"
    g = Graph.load(root / "kg-graph.json")
    qs = json.loads((root / name).read_text(encoding="utf-8"))["questions"]
    assert len({q["id"] for q in qs}) == len(qs)
    for q in qs:
        gold = resolve(g, q["gold"])   # raises on an unknown or ambiguous subject
        if q["category"] == "decline":
            assert gold == set(), q["id"]
        elif q["category"] == "count":
            assert isinstance(gold, int) and gold > 0, q["id"]
        else:
            assert gold, f"{q['id']}: empty gold answer"
