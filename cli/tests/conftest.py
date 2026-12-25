import json

import httpx
import pytest

from heritagegraph_cli import main
from heritagegraph_cli.client import http


@pytest.fixture(autouse=True)
def home(tmp_path, monkeypatch):
    """No test touches the real settings, keyring or network."""
    monkeypatch.setenv("HG_CONFIG_DIR", str(tmp_path / "config"))
    monkeypatch.setenv("HG_NO_KEYRING", "1")
    monkeypatch.setenv("HG_HOST", "https://api.test")
    monkeypatch.delenv("HG_TOKEN", raising=False)

    def offline(request):
        raise AssertionError(f"unexpected request {request.method} {request.url}")

    monkeypatch.setattr(http, "transport", httpx.MockTransport(offline))
    return tmp_path


class Server:
    def __init__(self):
        self.requests: list[httpx.Request] = []
        self.routes: dict = {}

    def add(self, method, path, body=None, status=200):
        self.routes[(method, path)] = (status, body)

    def __call__(self, request):
        self.requests.append(request)
        status, body = self.routes.get((request.method, request.url.path), (404, {"detail": "Not found."}))
        return httpx.Response(status, json=body if body is not None else {})


@pytest.fixture
def server(monkeypatch):
    fake = Server()
    monkeypatch.setattr(http, "transport", httpx.MockTransport(fake))
    return fake


@pytest.fixture
def hg(capsys):
    """Run a command line; returns (exit code, parsed --json output or text, stderr)."""

    def call(*argv):
        code = main.run(list(argv))
        out, err = capsys.readouterr()
        try:
            out = json.loads(out)
        except ValueError:
            pass
        return code, out, err

    return call
