"""Withheld records reach the caller through the MCP tools."""

import asyncio
import json

from mcp.shared.memory import create_connected_server_and_client_session

from heritagegraph_mcp.kg import withheld_note
from heritagegraph_mcp.server import mcp, state

WITHHELD = {"tiers_hidden": ["sensitive_indigenous", "community_only"], "count": 2}


class _FakeKG:
    """Answers every query with one row and reports two withheld tiers."""

    name = "fake"

    def query(self, sparql):
        if "label" in sparql:  # the tools' label lookup: no labels
            return {"form": "SELECT", "vars": [], "rows": []}
        row = {"s": {"type": "uri", "value": "https://cair-nepal.org/heritagegraph/resource/structure/1"}}
        return {"form": "SELECT", "vars": ["s"], "rows": [row], "withheld": dict(WITHHELD)}

    def triple_count(self):
        return 1


def _call(name, args):
    async def go():
        async with create_connected_server_and_client_session(mcp._mcp_server) as c:
            r = await c.call_tool(name, args)
            return json.loads(r.content[0].text)
    return asyncio.run(go())


def _with_fake_kg(fn):
    st = state()
    old = (st.kg, st.engine.kg)
    st.kg = st.engine.kg = _FakeKG()
    try:
        return fn()
    finally:
        st.kg, st.engine.kg = old


def test_note_names_the_tiers():
    note = withheld_note(WITHHELD)
    assert "sensitive indigenous" in note and "community only" in note


def test_hg_sparql_reports_withheld_records():
    r = _with_fake_kg(lambda: _call("hg_sparql", {"query": "SELECT ?s WHERE { ?s ?p ?o } LIMIT 1"}))
    assert r["withheld"]["tiers_hidden"] == WITHHELD["tiers_hidden"]
    assert "hidden from public queries" in r["withheld"]["note"]
