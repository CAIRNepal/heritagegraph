"""``hg api``: any endpoint, already signed in."""

from __future__ import annotations

import typer

from ..client.http import Client
from ..core import prompts
from ..core.output import emit
from .operations import parse_pairs, perform, read_body


def api(
    path: str = typer.Argument(..., help="For example data/my-work/ (relative to /api/v1/)."),
    method: str = typer.Option("", "--method", "-X"),
    field: list[str] = typer.Option([], "--field", "-f", help="key=value, key:=json, key=@file."),
    param: list[str] = typer.Option([], "--param", "-p", help="Query parameter."),
    header: list[str] = typer.Option([], "--header", "-H", help="name=value."),
    input: str = typer.Option("", "--input"),
    paginate: bool = typer.Option(False, "--paginate"),
    output: str = typer.Option("", "--output", "-o"),
    dry_run: bool = typer.Option(False, "--dry-run"),
    yes: bool = typer.Option(False, "--yes", "-y"),
):
    """Call the API directly."""
    body = {**read_body(input), **parse_pairs(field, label="--field")}
    method = (method or ("POST" if body else "GET")).upper()
    client = Client()
    params = parse_pairs(param, label="--param")
    # The raw door must not skip what named commands reserve for people.
    if not dry_run and method != "GET":
        if _reserved(client.url(path), body):
            prompts.require_person("This request publishes, merges, or changes roles")
        elif method == "DELETE":
            prompts.confirm("Delete this?", yes=yes)
    if header and not dry_run:
        sent = client.request(method, path, params=params, json=body or None,
                              headers=parse_pairs(header, label="--header"))  # fmt: skip
        emit("api", sent)
        return
    perform(client, method, path, body=body, params=params, dry_run=dry_run,
            everything=paginate, output=output, kind="api")  # fmt: skip


def _reserved(url: str, body: dict) -> bool:
    import re
    from urllib.parse import urlsplit

    path = urlsplit(url).path
    if "/review-workspace/" in path and path.endswith("/decide/"):
        return body.get("verdict") in ("accept", "accept_with_edits", "reject")
    if "/contributor-consent/" in path:
        return "accept" in body
    return bool(re.search(
        r"/(approve|publish|merge|split|promote|rollback-merge|moderate)/$|/reviewer-roles/"
        r"|/identity-candidates/[^/]+/resolve/$|/dbpedia/link/$|/withdrawals/[^/]+/decide/$",
        path,
    ))  # fmt: skip


COMMANDS = {"api": api}
COVERS: list[str] = []
