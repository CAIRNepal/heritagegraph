"""Uploading in parts: what was sent is remembered, and a stop is explained."""

import hashlib
import json

import httpx
import pytest

from heritagegraph_cli.client import http
from heritagegraph_cli.commands import submit

BASE = "/api/v1/data/dataset-submissions/"
E22 = "crm:E22_Human-Made_Object"
ARGS = ("--split", "1", "--title", "Test", "--institution", "Test Museum", "--licence", "cc0", "--yes", "--json")


class Uploads:
    """Accepts uploads, except those whose number is in ``refuse``."""

    def __init__(self):
        self.refuse: dict[int, int] = {}
        self.posts = 0
        self.ids: list[str] = []

    def __call__(self, request):
        path = request.url.path
        if request.method == "POST" and path == BASE:
            self.posts += 1
            if self.posts in self.refuse:
                status = self.refuse[self.posts]
                return httpx.Response(status, json={"detail": "Request was throttled." if status == 429 else "Broke."})
            self.ids.append(f"sub-{self.posts}")
            return httpx.Response(201, json={"id": self.ids[-1], "status": "SUBMITTED"})
        if request.method == "GET" and path.startswith(BASE + "sub-"):
            return httpx.Response(200, json={"id": path.rstrip("/").rsplit("/", 1)[-1], "status": "SUBMITTED"})
        return httpx.Response(404, json={"detail": "Not found."})


@pytest.fixture
def uploads(monkeypatch):
    fake = Uploads()
    monkeypatch.setattr(http, "transport", httpx.MockTransport(fake))
    monkeypatch.setattr(submit.checker, "check", lambda *a, **k: {"conforms": True})
    monkeypatch.setattr(submit.checker, "enforce", lambda checks: None)
    return fake


@pytest.fixture
def source(tmp_path):
    body = "".join(
        f'ex:m{i} a {E22} ; rdfs:label "Test Ms {i}" ; crm:P2_has_type <https://example.org/type/object/manuscript> .\n'
        for i in range(3)
    )
    path = tmp_path / "made-up.ttl"
    path.write_text(
        "@prefix crm: <http://www.cidoc-crm.org/cidoc-crm/> .\n@prefix ex: <https://example.org/x/> .\n"
        "@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .\n" + body,
        encoding="utf-8",
    )
    return path


def receipt(source):
    return json.loads(source.with_name("made-up.ttl.hg-submit.json").read_text(encoding="utf-8"))


def test_a_file_gets_a_receipt_and_sent_parts_are_skipped(hg, uploads, source):
    assert hg("submit", str(source), *ARGS)[0] == 0
    assert receipt(source)["parts"] == ["sub-1", "sub-2", "sub-3"]
    assert hg("submit", str(source), *ARGS)[0] == 0
    assert uploads.posts == 3


def test_a_failed_part_does_not_stop_the_rest(hg, uploads, source):
    uploads.refuse = {2: 500}
    code, out, err = hg("submit", str(source), *ARGS)
    err += json.dumps(out)
    assert code != 0 and uploads.posts == 3
    assert "sub-1" in err and "sub-3" in err
    uploads.refuse = {}
    assert hg("submit", str(source), *ARGS)[0] == 0
    assert uploads.posts == 4  # only the part that failed


def test_the_daily_limit_is_explained(hg, uploads, source):
    uploads.refuse = {2: 429}
    code, out, err = hg("submit", str(source), *ARGS)
    err += json.dumps(out)
    assert code == 9 and uploads.posts == 2
    assert "20" in err and "a day" in err and "sub-1" in err
    assert receipt(source)["parts"] == ["sub-1"]


def test_a_part_the_server_already_has_counts_as_sent(hg, source, monkeypatch, uploads):
    """The upload arrived but the answer was lost, so no receipt names it."""
    held = {}

    def server(request):
        path = request.url.path
        if request.method == "POST" and path == BASE:
            body = request.read()
            start = body.index(b"@prefix")
            turtle = body[start : body.index(b"\r\n--", start)]
            digest = hashlib.sha256(turtle).hexdigest()
            if not held:
                held[digest] = "sub-lost"
                return httpx.Response(409, json={"error": "duplicate_file", "details": "Already submitted."})
        if request.method == "GET" and path == BASE:
            found = [{"id": i, "sha256": d, "status": "PENDING_REVIEW"} for d, i in held.items()]
            return httpx.Response(200, json={"count": len(found), "next": None, "results": found})
        return uploads(request)

    monkeypatch.setattr(http, "transport", httpx.MockTransport(server))
    code, out, err = hg("submit", str(source), *ARGS)
    assert code == 0, (out, err)
    assert receipt(source)["parts"] == ["sub-lost", "sub-1", "sub-2"]
