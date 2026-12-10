"""End to end against a running platform. Skipped unless HG_E2E_ENDPOINT is set.

    HG_E2E_ENDPOINT=http://127.0.0.1:8000/api/v1/sparql/ pytest tests/test_live_platform.py

Starts the server over stdio, as an MCP client would, and checks the answers
against the platform's public graph: scoped to graph/public, records linked
with their provenance, withheld tiers reported, and hg_ask answering without
an LLM. The record IRIs are Wikidata imports present in the public graph.
"""

import asyncio
import json
import os
import sys

import pytest

ENDPOINT = os.environ.get("HG_E2E_ENDPOINT", "")
pytestmark = pytest.mark.skipif(not ENDPOINT, reason="set HG_E2E_ENDPOINT to run against a platform")

RES = "https://cair-nepal.org/heritagegraph/resource/"
GRAPH = "https://cair-nepal.org/heritagegraph/graph/public"


def _calls(calls):
    from mcp import ClientSession, StdioServerParameters
    from mcp.client.stdio import stdio_client

    env = dict(os.environ, HG_KG_BACKEND="sparql", HG_SPARQL_ENDPOINT=ENDPOINT, HG_LLM_PROVIDER="none",
               MCP_TRANSPORT="stdio")
    env.pop("HG_DEFAULT_GRAPH", None)

    async def go():
        params = StdioServerParameters(command=sys.executable, args=["-m", "heritagegraph_mcp"], env=env)
        out = []
        async with stdio_client(params) as (r, w):
            async with ClientSession(r, w) as s:
                await s.initialize()
                for name, args in calls:
                    res = await s.call_tool(name, args)
                    out.append(json.loads(res.content[0].text))
        return out

    return asyncio.run(go())


@pytest.fixture(scope="module")
def answers():
    return dict(zip(
        ["status", "count", "other_graphs", "from", "describe", "ask_place", "ask_deity",
         "ask_count", "ask_nepali", "ask_unanswerable"],
        _calls([
            ("hg_status", {}),
            ("hg_sparql", {"query": "SELECT (COUNT(*) AS ?n) WHERE { ?s ?p ?o }"}),
            ("hg_sparql", {"query": "SELECT ?g WHERE { GRAPH ?g { ?s ?p ?o } } LIMIT 1"}),
            ("hg_sparql", {"query": "SELECT ?s FROM <urn:x:other> WHERE { ?s ?p ?o } LIMIT 1"}),
            ("hg_describe", {"iri": RES + "structure/203"}),
            ("hg_ask", {"question": "Which places are inside Kathmandu District?"}),
            ("hg_ask", {"question": "Which temples are dedicated to Akash Bhairav?"}),
            ("hg_ask", {"question": "How many places are inside Kathmandu District?"}),
            ("hg_ask", {"question": "Which temples are dedicated to शिव?"}),
            ("hg_ask", {"question": "Which Guthi organises Ghode Jatra?"}),
        ])))


def test_status_names_the_platform(answers):
    p = answers["status"]["platform"]
    assert p["graph"] == GRAPH and p["error"] is None
    assert p["record_sources"] > 0
    assert answers["status"]["kg"]["triples"] > 0


def test_queries_read_the_public_graph_only(answers):
    assert int(answers["count"]["rows"][0]["n"]) == answers["status"]["kg"]["triples"]
    assert answers["other_graphs"]["rows"] == []
    assert answers["from"]["error"] and "FROM" in answers["from"]["detail"]


def test_withheld_tiers_are_reported(answers):
    w = answers["count"]["withheld"]
    assert "community_only" in w["tiers_hidden"] and w["note"]


def test_describe_carries_the_record_and_its_source(answers):
    rec = answers["describe"]["record"]
    assert rec["page"].endswith("/records/structure/203")
    assert rec["tier"] in {"imported", "reviewed", "curated", "inReview"} and rec["tier_label"]


def test_ask_answers_without_an_llm(answers):
    place, deity = answers["ask_place"], answers["ask_deity"]
    assert place["ok"] and place["source"] == "canned:places_within" and place["rows"]
    assert place["params"]["place"].startswith(RES + "location/")
    assert deity["ok"] and deity["params"] == {"deity": RES + "deity/54"}
    assert any(r["structure"]["iri"] == RES + "structure/203" for r in deity["rows"])
    assert deity["records"][RES + "structure/203"]["page"].endswith("/records/structure/203")


def test_ask_counts_answers_nepali_names_and_declines(answers):
    count = answers["ask_count"]
    assert count["ok"] and count["source"] == "canned:count_places_within"
    assert int(count["rows"][0]["places"]) > 0
    nepali = answers["ask_nepali"]
    assert nepali["ok"] and nepali["source"] == "canned:structures_dedicated_to" and nepali["rows"]
    assert not answers["ask_unanswerable"]["ok"]
