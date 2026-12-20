"""Answers link records to their page and carry their review tier."""

import asyncio
import json

import httpx
from mcp.shared.memory import create_connected_server_and_client_session

from heritagegraph_mcp.config import settings
from heritagegraph_mcp.platform import RecordSources
from heritagegraph_mcp.server import mcp, state

TEMPLE = "https://cair-nepal.org/heritagegraph/resource/structure/203"
DEITY = "https://cair-nepal.org/heritagegraph/resource/deity/54"
SOURCES = {
    TEMPLE: {"name": "Wikidata", "contributor": "wikidata_import", "status": "accepted"},
    DEITY: {"name": "Field notes", "contributor": "maya", "status": "accepted"},
}


class _FakeKG:
    name = "fake"

    def query(self, sparql):
        if "label" in sparql:
            return {"form": "SELECT", "vars": [], "rows": []}
        return {"form": "SELECT", "vars": ["temple", "deity"],
                "rows": [{"temple": {"type": "uri", "value": TEMPLE}, "deity": {"type": "uri", "value": DEITY}}]}

    def triple_count(self):
        return 1


def _platform():
    nodes = [{"id": i, "recordSource": s} for i, s in SOURCES.items()]
    return httpx.MockTransport(lambda r: httpx.Response(200, json={"nodes": nodes}))


def _call(name, args):
    st = state()
    saved = (st.kg, st.engine.kg, st.records)
    st.kg = st.engine.kg = _FakeKG()
    st.records = RecordSources("https://api.example.org", transport=_platform())

    async def go():
        async with create_connected_server_and_client_session(mcp._mcp_server) as c:
            r = await c.call_tool(name, args)
            return json.loads(r.content[0].text)
    try:
        return asyncio.run(go())
    finally:
        st.kg, st.engine.kg, st.records = saved


def test_query_results_link_records_and_carry_their_tier():
    r = _call("hg_sparql", {"query": "SELECT ?temple ?deity WHERE { ?temple ?p ?deity } LIMIT 5"})
    site = settings().site_url.rstrip("/")
    assert r["records"][TEMPLE]["page"] == f"{site}/records/structure/203"
    assert r["records"][TEMPLE]["tier"] == "imported"
    assert r["records"][DEITY]["tier"] == "reviewed"
    assert r["provenance_note"].startswith("1 of 2 records")


def test_describe_gives_the_record_block():
    r = _call("hg_describe", {"iri": TEMPLE, "include_incoming": False})
    assert r["record"]["tier_label"] == "Imported from Wikidata, not yet reviewed"
    assert r["record"]["source"]["name"] == "Wikidata"
    assert r["record"]["page"].endswith("/records/structure/203")
