"""Changes since a date, missing facts and the public snapshot."""

from __future__ import annotations

import hashlib
from pathlib import Path

import typer

from ..client.http import Client
from ..core import errors
from ..core.errors import HgError
from ..core.output import emit, note
from . import refs


def changes(
    since: str = typer.Option(..., "--since", help="A date (2026-12-01) or a timestamp."),
    kind: str = typer.Option("", "--kind"),
    limit: int = typer.Option(100, "--limit", "-L"),
):
    """Published records created or updated since a date."""
    params = {"since": since, "limit": limit, **({"kind": refs.kind_of(kind)} if kind else {})}
    emit("changes", Client().get("graph/changes/", params=params))


def gaps(
    kind: str = typer.Option("monument", "--kind"),
    missing: str = typer.Option("", "--missing", help="A field; leave out to count every one."),
    limit: int = typer.Option(50, "--limit", "-L"),
):
    """Published records that lack a fact. A gap is an invitation, not an error."""
    params = {"kind": refs.kind_of(kind), "limit": limit, **({"field": missing} if missing else {})}
    emit("gaps", Client().get("graph/gaps/", params=params))


def snapshot(
    output: Path = typer.Option(None, "--output", "-o", help="Download the public graph (N-Triples) here."),
):
    """The public graph as one file: date and checksum, or download it with -o."""
    client = Client()
    info = client.get("graph/snapshot/")
    if output is None:
        emit("snapshot", info, next_step="hg snapshot -o heritagegraph.nt")
        return
    body = client.get("graph/snapshot/download/", raw=True).content
    if hashlib.sha256(body).hexdigest() != info.get("sha256"):
        raise HgError("The download does not match its checksum.", code="checksum", exit_code=errors.UNAVAILABLE,
                      hint="The snapshot may have been rebuilt meanwhile. Run it again.")  # fmt: skip
    output.write_bytes(body)
    note(f"Wrote {output} ({len(body)} bytes).")
    emit("snapshot", {**info, "file": str(output)})


COMMANDS = {"changes": changes, "gaps": gaps, "snapshot": snapshot}
COVERS = ["GET graph/changes/", "GET graph/gaps/", "GET graph/snapshot/", "GET graph/snapshot/download/"]
