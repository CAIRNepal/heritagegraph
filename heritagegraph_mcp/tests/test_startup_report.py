"""The start-up log says what the server will do and warns about a risky hosted set-up."""

from heritagegraph_mcp.config import Settings
from heritagegraph_mcp.server import startup_report


def _settings(**kw):
    s = Settings()
    for k, v in kw.items():
        setattr(s, k, v)
    return s


def test_stdio_has_no_warnings():
    lines = startup_report(_settings(transport="stdio", kg_backend="local", platform_api_url=""))
    assert not [ln for ln in lines if ln.startswith("warning:")]


def test_an_open_hosted_server_is_warned_about():
    s = _settings(transport="streamable-http", host="0.0.0.0", api_keys=[], allowed_hosts=[],
                  trusted_proxies=[], kg_backend="sparql", platform_api_url="http://backend:8000",
                  platform_service_key="")
    warnings = [ln for ln in startup_report(s) if ln.startswith("warning:")]
    assert len(warnings) == 4
    assert any("MCP_API_KEYS" in w for w in warnings) and any("HG_PLATFORM_SERVICE_KEY" in w for w in warnings)


def test_a_configured_hosted_server_is_quiet_and_shows_no_secrets():
    s = _settings(transport="streamable-http", host="0.0.0.0", api_keys=["k-secret-1"],
                  admin_keys=["a-secret"], allowed_hosts=["heritagegraph.cair-nepal.org"],
                  trusted_proxies=["10.0.0.0/8"], kg_backend="sparql",
                  platform_api_url="http://backend:8000", platform_service_key="svc-secret")
    lines = startup_report(s)
    text = "\n".join(lines)
    assert not [ln for ln in lines if ln.startswith("warning:")]
    assert "api_keys=1 admin_keys=1" in text and "platform_service_key=True" in text
    assert "secret" not in text.replace("platform_service_key", "")
