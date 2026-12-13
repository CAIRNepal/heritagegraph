"""Metrics: counted by tool and outcome, rendered in the Prometheus text format."""

from heritagegraph_mcp.metrics import Metrics, outcome_of


def test_outcomes_follow_the_error_envelope():
    assert outcome_of({"rows": []}) == "ok"
    assert outcome_of("text") == "ok"
    assert outcome_of({"error": True, "status_code": 429}) == "rate_limited"
    assert outcome_of({"error": True, "status_code": 401}) == "unauthorized"
    assert outcome_of({"error": True, "status_code": 403}) == "unauthorized"
    assert outcome_of({"error": True, "status_code": 502}) == "error"
    assert outcome_of({"error": "a field, not the envelope"}) == "ok"


def test_render_counts_calls_and_time():
    m = Metrics()
    m.record("hg_ask", "ok", 0.5)
    m.record("hg_ask", "ok", 0.25)
    m.record("hg_ask", "rate_limited", 0.0)
    text = m.render({"hg_mcp_llm_calls_today": ("LLM calls today.", 3)})
    assert 'hg_mcp_tool_calls_total{tool="hg_ask",outcome="ok"} 2' in text
    assert 'hg_mcp_tool_calls_total{tool="hg_ask",outcome="rate_limited"} 1' in text
    assert 'hg_mcp_tool_seconds_total{tool="hg_ask"} 0.750000' in text
    assert "# TYPE hg_mcp_llm_calls_today gauge\nhg_mcp_llm_calls_today 3" in text
    assert text.endswith("\n")


def test_empty_metrics_still_render_the_headers():
    text = Metrics().render()
    assert "# TYPE hg_mcp_tool_calls_total counter" in text


def test_tool_calls_are_counted():
    from test_server import call

    from heritagegraph_mcp.metrics import METRICS

    before = METRICS.calls.get(("hg_status", "ok"), 0)
    call("hg_status", {})
    assert METRICS.calls[("hg_status", "ok")] == before + 1
    assert METRICS.seconds["hg_status"] > 0
