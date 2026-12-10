"""Scoring rules of the platform evaluation."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from eval_platform import answer_iris, numbers, score, summarise  # noqa: E402

R = "https://cair-nepal.org/heritagegraph/resource/"


def row(*iris, **extra):
    return {**{f"c{i}": {"iri": R + x, "label": x} for i, x in enumerate(iris)}, **extra}


def test_answer_iris_are_records_minus_the_named_entities():
    rows = [row("s/1", "d/1"), row("s/2"), {"type": {"iri": "https://cair-nepal.org/heritagegraph/Deity"}}]
    assert answer_iris(rows, [R + "d/1"]) == {R + "s/1", R + "s/2"}


def test_a_list_answer_gets_precision_and_recall():
    gold = {R + "s/1", R + "s/2"}
    s = score("dedication", gold, {"ok": True, "rows": [row("s/1"), row("s/3")]})
    assert (s["precision"], s["recall"], s["correct"]) == (0.5, 0.5, False)
    assert s["missing"] == [R + "s/2"] and s["extra"] == [R + "s/3"]
    assert score("dedication", gold, {"ok": True, "rows": [row("s/2"), row("s/1")]})["correct"]


def test_a_declined_list_question_scores_zero():
    s = score("dedication", {R + "s/1"}, {"ok": False, "detail": "no"})
    assert s["recall"] == 0 and not s["correct"]


def test_counts_look_for_the_number_in_the_rows():
    assert numbers([{"n": "18"}, {"x": {"iri": R + "s/1", "label": "Temple"}}]) == [18.0]
    assert score("count", 18, {"ok": True, "rows": [{"n": "18"}]})["correct"]
    assert not score("count", 18, {"ok": True, "rows": [{"n": "17"}]})["correct"]


def test_a_decline_question_wants_no_rows():
    assert score("decline", set(), {"ok": False})["correct"]
    assert score("decline", set(), {"ok": True, "rows": []})["correct"]
    s = score("decline", set(), {"ok": True, "rows": [row("s/1")]})
    assert not s["correct"] and s["invented_rows"] == 1


def test_summary_counts_by_category_and_source():
    rs = [{"category": "a", "ok": True, "row_count": 2, "source": "canned:q1",
           "score": {"correct": True, "precision": 1.0, "recall": 1.0}},
          {"category": "a", "ok": False, "row_count": 0, "source": None,
           "score": {"correct": False, "precision": 0.0, "recall": 0.0}},
          {"category": "decline", "ok": False, "row_count": 0, "source": None, "score": {"correct": True}}]
    s = summarise(rs)
    assert s["overall"]["correct"] == 2 and s["overall"]["answered"] == 1
    assert s["by_category"]["a"]["mean_recall"] == 0.5
    assert s["by_category"]["a"]["sources"] == {"canned": 1, "none": 1}


def test_llm_failures_are_flagged_and_counted():
    from eval_platform import llm_failed

    assert llm_failed({"notes": ["LLM routing unavailable (LLM error HTTP 429: ...); trying lexical match"]})
    assert llm_failed({"ok": False, "detail": "LLM timed out"})
    assert not llm_failed({"ok": True, "notes": ["query generated from the ontology in 1 attempt(s)"]})
    rs = [{"category": "a", "ok": True, "row_count": 1, "source": "generated", "llm_failed": True,
           "score": {"correct": True, "precision": 1.0, "recall": 1.0}}]
    assert summarise(rs)["overall"]["llm_failures"] == 1
