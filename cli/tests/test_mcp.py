import json

from heritagegraph_cli.commands import mcp


def rpc(method, **params):
    return mcp.handle({"jsonrpc": "2.0", "id": 1, "method": method, "params": params})["result"]


def test_lists_tools_with_schemas():
    assert rpc("initialize")["capabilities"] == {"tools": {}}
    names = {t["name"] for t in rpc("tools/list")["tools"]}
    assert {"hg_submit", "hg_status", "hg_next", "hg_decide"} <= names
    assert mcp.handle({"jsonrpc": "2.0", "method": "notifications/initialized"}) is None


def test_a_call_runs_the_command_and_returns_json(server):
    server.add("POST", "/api/v1/search/match/", {"results": [{"candidates": [{"ref": "hg-monument-1"}]}]})
    result = rpc("tools/call", name="hg_find", arguments={"name": "Nyatapola"})
    assert not result["isError"]
    assert json.loads(result["content"][0]["text"])["data"]["results"][0]["ref"] == "hg-monument-1"


def test_a_value_cannot_become_a_flag():
    result = rpc("tools/call", name="hg_record", arguments={"ref": "--host=evil.test"})
    assert result["isError"]
    assert rpc("tools/call", name="hg_record", arguments={"ref": "x", "extra": "1"})["isError"]
