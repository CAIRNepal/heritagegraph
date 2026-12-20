"""Call logs: tool, outcome and timing, a hashed caller, never the question."""

import json
import logging

from heritagegraph_mcp.logs import JsonFormatter, caller_hash, log_call


def test_caller_hash_is_short_and_stable():
    assert caller_hash("ip:203.0.113.9") == caller_hash("ip:203.0.113.9")
    assert len(caller_hash("x")) == 12 and caller_hash("a") != caller_hash("b")


def test_a_call_line_has_no_caller_in_the_clear(caplog):
    with caplog.at_level(logging.INFO, logger="heritagegraph_mcp.calls"):
        log_call("hg_ask", "ok", 0.1234, "ip:203.0.113.9")
    rec = caplog.records[-1]
    assert rec.tool == "hg_ask" and rec.outcome == "ok" and rec.ms == 123
    assert "203.0.113.9" not in rec.getMessage() and "203.0.113.9" not in rec.caller


def test_json_lines_carry_the_extra_fields():
    rec = logging.LogRecord("heritagegraph_mcp.calls", logging.INFO, "", 0, "hg_ask ok 5ms", None, None)
    rec.tool, rec.outcome, rec.ms, rec.caller = "hg_ask", "ok", 5, "abc"
    out = json.loads(JsonFormatter().format(rec))
    assert out["message"] == "hg_ask ok 5ms" and out["tool"] == "hg_ask" and out["caller"] == "abc"
    assert out["level"] == "INFO" and "args" not in out


def test_tool_calls_are_logged(caplog):
    from test_server import call

    with caplog.at_level(logging.INFO, logger="heritagegraph_mcp.calls"):
        call("hg_search", {"text": "Taleju"})
    lines = [r for r in caplog.records if r.name == "heritagegraph_mcp.calls"]
    assert lines and lines[-1].tool == "hg_search"
    assert all("Taleju" not in r.getMessage() for r in lines)
