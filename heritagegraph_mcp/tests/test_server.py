"""Exercise the MCP tools through a real in-memory client session."""
import asyncio
import json

from mcp.shared.memory import create_connected_server_and_client_session

from heritagegraph_mcp.server import mcp


def call(name, args):
    async def go():
        async with create_connected_server_and_client_session(mcp._mcp_server) as c:
            tools = {t.name for t in (await c.list_tools()).tools}
            r = await c.call_tool(name, args)
            return tools, json.loads(r.content[0].text)
    return asyncio.run(go())


def test_tools_listed_and_status():
    tools, st = call("hg_status", {})
    assert {"hg_ask", "hg_generate_sparql", "hg_qa_run", "hg_sparql", "hg_save_query"} <= tools
    assert st["ontology"]["version"] == "1.1.0" and st["kg"]["triples"] > 1000


def test_status_says_whether_a_service_key_is_set_but_never_shows_it(monkeypatch):
    from heritagegraph_mcp import server

    monkeypatch.setattr(server.S, "platform_service_key", "sekrit-123")
    _, st = call("hg_status", {})
    assert st["platform"]["service_key"] is True
    assert "sekrit-123" not in json.dumps(st)


def test_qa_run_and_search():
    _, r = call("hg_qa_run", {"query_id": "cq7"})
    assert r["row_count"] > 0 and r["rows"][0]
    _, s = call("hg_search", {"text": "Taleju"})
    assert s["row_count"] > 0


def test_sparql_guarded():
    _, r = call("hg_sparql", {"query": "DELETE WHERE { ?s ?p ?o }"})
    assert r["error"] and r["status_code"] == 400


def test_ask_without_llm_routes_lexically():
    _, r = call("hg_ask", {"question": "What materials and techniques are used in key ritual events?"})
    assert r["ok"] and r["source"].startswith("canned:")


def test_ontology_term():
    _, r = call("hg_ontology", {"term": "Guthi"})
    assert r["curie"] == "hg:Guthi"


def test_a_misconfigured_llm_does_not_stop_the_server(monkeypatch):
    from heritagegraph_mcp import server

    monkeypatch.setattr(server.S, "llm_provider", "openrouter")
    monkeypatch.setattr(server.S, "llm_api_key", "")
    st = server.State()
    assert st.llm is None and "HG_LLM_API_KEY" in st.llm_error


def test_status_names_the_platform_vocabulary_version():
    import re
    from pathlib import Path

    _, st = call("hg_status", {})
    schema = Path(__file__).resolve().parents[2] / "ontology" / "HeritageGraph.yaml"
    want = re.search(r"^version:\s*['\"]?([\d.]+)", schema.read_text(), re.M).group(1)
    assert st["ontology"]["platform_vocabulary"] == want
