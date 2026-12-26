"""What a person sees: missing features explained, web addresses, and the branded screens."""

import io
import re

import httpx
import pytest
from rich.console import Console

from heritagegraph_cli.client import http
from heritagegraph_cli.commands import auth
from heritagegraph_cli.core import brand, config, output
from heritagegraph_cli.core.state import options


@pytest.fixture
def old_server(monkeypatch):
    """A server without the route: Django's HTML page, not the API's JSON."""
    page = httpx.MockTransport(lambda request: httpx.Response(404, html="<h1>Not Found</h1>"))
    monkeypatch.setattr(http, "transport", page)


@pytest.fixture
def terminal(monkeypatch):
    for name in ("CI", "NO_COLOR", "HG_NO_ANIMATION"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("TERM", "xterm-256color")
    monkeypatch.setattr(brand, "FRAME", 0)
    options.__init__()
    return Console(file=io.StringIO(), force_terminal=True, width=100, theme=brand.THEME, legacy_windows=False)


def test_login_on_a_server_without_it_says_so(hg, old_server):
    code, out, _ = hg("auth", "login", "--json")
    assert code == 9
    assert out["error"]["code"] == "sign_in_unavailable"
    assert "https://api.test" in out["error"]["message"] and out["error"]["hint"]


def test_a_missing_route_is_not_a_bare_404(hg, old_server):
    code, out, _ = hg("gaps", "--json")
    assert code == 3
    assert out["error"]["code"] == "endpoint_missing"
    assert "/api/v1/graph/gaps/" in out["error"]["message"]


def test_a_missing_record_is_still_just_not_found(hg, server):
    code, out, _ = hg("record", "view", "hg-monument-9", "--json")
    assert code == 3 and out["error"]["message"] == "Not found."


def test_the_whole_device_flow(hg, server, monkeypatch):
    monkeypatch.setattr(auth.time, "sleep", lambda seconds: None)
    server.add("POST", "/api/v1/auth/device/code/", {
        "device_code": "d", "user_code": "BCDF-GHJK", "verification_uri": "https://app.test/device",
        "verification_uri_complete": "https://app.test/device?code=BCDF-GHJK", "expires_in": 600, "interval": 5,
    })  # fmt: skip
    server.add(
        "POST", "/api/v1/auth/device/token/", {"access_token": "hgu_new", "username": "sita", "scopes": ["read"]}
    )
    code, out, err = hg("auth", "login", "--no-browser")
    assert code == 0 and "sita" in out
    assert "BCDF-GHJK" in err and "https://app.test/device" in err
    assert config.get_token("https://api.test") == "hgu_new"


@pytest.mark.parametrize(
    ("what", "url"),
    [
        ("queue", "https://app.test/curation/review"),
        ("tokens", "https://app.test/account"),
        ("hg-monument-12", "https://app.test/records/monument/12"),
        ("Q42", "https://test/heritage/Q42"),
    ],
)
def test_open_goes_to_the_right_site(hg, what, url):
    assert hg("open", what, "--no-browser", "--json")[1]["data"]["url"] == url


def test_version_flag(hg):
    assert hg("--version")[1].startswith("hg ")
    assert hg("--version", "--json")[1]["schema"] == "hg.version/1"


def test_doctor_shows_the_fix(hg, old_server):
    _, out, _ = hg("doctor")
    assert "browser sign-in" in out and "Fix:" in out


def test_help_lists_the_global_options(hg):
    out = re.sub(r"\x1b\[[0-9;]*m", "", hg("--help")[1])  # CI forces colour
    assert "Global options" in out and "--no-input" in out


def test_the_banner_moves_only_for_a_person(terminal, monkeypatch):
    assert brand.animated(terminal)
    brand.show_banner(terminal)
    assert brand.TAGLINE in terminal.file.getvalue()
    monkeypatch.setenv("HG_NO_ANIMATION", "1")
    assert not brand.animated(terminal)
    monkeypatch.delenv("HG_NO_ANIMATION")
    options.json = True
    assert not brand.animated(terminal)


def test_a_narrow_terminal_gets_the_plain_name():
    console = Console(file=io.StringIO(), width=40, theme=brand.THEME)
    brand.show_banner(console)
    assert console.file.getvalue().strip() == "HeritageGraph"


def test_markup_in_server_text_is_printed_literally(terminal, monkeypatch):
    monkeypatch.setattr(output, "stderr", lambda: terminal)
    output.emit_error(output.HgError("No [red]such[/red] thing [/]", hint="[bold]"))
    assert "[red]such[/red]" in terminal.file.getvalue()
