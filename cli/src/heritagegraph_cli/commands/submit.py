"""``hg submit``: a run or a Turtle file to the platform's review queue."""

from __future__ import annotations

import json
import time
from pathlib import Path

import typer

from ..client.http import Client, segment
from ..core import errors, prompts
from ..core.errors import HgError
from ..core.output import emit, note
from ..runs import check as checker
from ..runs import convert as converter
from . import runs

LICENCES = {
    "cc0": "https://creativecommons.org/publicdomain/zero/1.0/",
    "cc-by": "https://creativecommons.org/licenses/by/4.0/",
    "cc-by-sa": "https://creativecommons.org/licenses/by-sa/4.0/",
}
RECEIPT = "platform_submission.json"
WAITING = {"SUBMITTED"}
RETURNED = {"VALIDATION_FAILED", "CHANGES_REQUESTED", "REJECTED"}  # can be corrected and resent
FAILED = RETURNED | {"IMPORT_FAILED"}
BASE = "data/dataset-submissions/"


def _source(path: Path) -> tuple[bytes, str]:
    if path.is_dir():
        for name, format in (("06_contribution_bundle/contribution-graph.nq", "nquads"), ("03_graph.ttl", "turtle")):
            if (path / name).is_file():
                return (path / name).read_bytes(), format
        raise HgError(f"{path} has no graph yet.", code="no_graph", exit_code=errors.CONFLICT, command=f"hg run {path}")
    if not path.is_file():
        raise errors.usage(f"No such file or run: {path}")
    format = {".nq": "nquads", ".nt": "nt"}.get(path.suffix.lower(), "turtle")
    return path.read_bytes(), format


def _rules(client: Client) -> dict:
    try:
        return client.get(BASE + "rules/")
    except HgError as exc:
        if exc.exit_code not in (errors.NOT_FOUND, errors.UNAVAILABLE, errors.NOT_SIGNED_IN):
            raise
        note("Using built-in upload rules; the server did not provide its own.")
        return {}


def _attachments(source: Path, review_summary, evidence, rights) -> list:
    """Files the moderator reads beside the graph; only the uploader and moderators see them."""
    found = []
    for name, path in (("review_summary", review_summary), ("evidence", evidence), ("rights", rights)):
        bundled = source / "06_contribution_bundle" / f"{name}.json"
        if path is None and name != "review_summary" and bundled.is_file():
            path = bundled
        if path is None:
            continue
        if not path.is_file():
            raise errors.usage(f"No such file: {path}")
        found.append((name, (path.name, path.read_bytes())))
        note(f"Attaching {name.replace('_', ' ')}: {path}")
    return found


def _receipt(path: Path) -> dict:
    try:
        return json.loads((path / RECEIPT).read_text(encoding="utf-8")) if path.is_dir() else {}
    except (OSError, ValueError):
        return {}


def _print_report(report: dict) -> None:
    updates = sum(1 for r in report["records"] if r["updates_existing"])
    note(f"{len(report['records'])} record(s) will be submitted ({updates} update existing ones).")
    for item in report["left_out"]:
        note(f"  left out: {item['label'] or item['subject']} ({item['reason']})")
    for name, count in report["published_as_parent_class"].items():
        note(f"  {count} {name} record(s) are listed as their parent class, architectural structure")
    for name, count in report["links_left_out"].items():
        note(f"  left out: {count} '{name}' link(s) to things the catalog cannot show")
    if report["restricted_left_out"]:
        note(f"  {report['restricted_left_out']} restricted subject(s) stay on this computer.")


def submit(
    source: Path = typer.Argument(..., help="A run directory, or a .ttl file."),
    title: str = typer.Option("", "--title", help="Name of the dataset (asked if missing)."),
    institution: str = typer.Option("", "--institution", help="Who to credit (asked if missing)."),
    licence: str = typer.Option("", "--licence", help="cc0, cc-by, cc-by-sa or the licence address."),
    description: str = typer.Option("", "--description", help="What the dataset holds."),
    rights: str = typer.Option("", "--rights-statement", help="Who holds rights, and any limits."),
    country: str = typer.Option("", "--country", help="Two-letter country code of the records (NP, TR)."),
    sensitive: bool = typer.Option(False, "--contains-sensitive", help="Flagged sets cannot be approved yet."),
    resubmission_of: str = typer.Option("", "--resubmission-of", help="Id of the submission this corrects."),
    include_restricted: bool = typer.Option(
        False, "--include-restricted", help="Upload restricted material (asks you)."
    ),
    review_summary: Path = typer.Option(None, "--review-summary", help="What you checked, for the moderator."),
    evidence: Path = typer.Option(None, "--evidence", help="Taken from a run's bundle by default."),
    rights_file: Path = typer.Option(None, "--rights-file", help="Taken from a run's bundle by default."),
    skip_checks: bool = typer.Option(False, "--skip-checks", help="Upload despite open questions (asks you)."),
    server_check: bool = typer.Option(False, "--server-check", help="With --dry-run: validate on the server."),
    out: Path = typer.Option(None, "--out", help="Also write the converted Turtle here."),
    dry_run: bool = typer.Option(False, "--dry-run", help="Convert and report; upload nothing."),
    yes: bool = typer.Option(False, "--yes", "-y"),
    watch: bool = typer.Option(False, "--watch"),
):
    """Check, convert and upload a dataset for review."""
    client = Client()
    data, format = _source(source)
    if source.is_dir() and not skip_checks:
        try:
            code, output = runs.passthrough(["check", str(source)], capture=True)
        except HgError as exc:
            if exc.code != "runs_extra_missing":
                raise
            note("Pipeline checks not installed; only the upload rules are checked.")
        else:
            if code:
                raise HgError("The run has open problems.", code="checks_failed", exit_code=errors.CHECKS_FAILED,
                              command=f"hg next {source}", details=(output or "").strip()[:2000] or None)  # fmt: skip
    rules = {**converter.DEFAULT_RULES, **_rules(client)}
    graph, report = converter.convert(converter.load(data, format), rules, include_restricted=include_restricted)
    if include_restricted and not dry_run:
        prompts.require_person("Uploading restricted material, which becomes public if approved")
    turtle = graph.serialize(format="turtle").encode("utf-8")
    if out:
        out.write_bytes(turtle)
        note(f"Wrote {out}.")
    _print_report(report)
    if not report["records"]:
        raise HgError("Nothing here can be published.", code="nothing_to_submit", exit_code=errors.CHECKS_FAILED,
                      details=report["left_out"])  # fmt: skip
    report["checks"] = checker.check(turtle, rules, client.host)
    checker.enforce(report["checks"])
    if report["checks"]["conforms"]:
        note("Upload checks passed on this computer; the server checks again.")
    if dry_run:
        if server_check:
            prompts.confirm("Send this content to the server to check it?", yes=yes)
            report["server"] = client.post(BASE + "validate/", files=[("file", ("check.ttl", turtle))])
        emit("submit.dry-run", report)
        return

    previous = _receipt(source)
    if not resubmission_of and previous.get("id"):
        state = client.get(f"{BASE}{segment(previous['id'])}/")
        if state.get("status") in RETURNED:
            resubmission_of = previous["id"]
            note(f"Correcting submission {previous['id']}.")
    default_title = source.resolve().stem.replace("_", " ")
    meta = {
        "title": title or prompts.ask("Title", flag="--title", default=default_title),
        "institution": institution or prompts.ask("Institution to credit", flag="--institution"),
        "licence": licence or prompts.ask("Licence (cc0, cc-by, cc-by-sa)", flag="--licence"),
        "description": description,
        "rights_statement": rights,
        "contains_sensitive": "true" if sensitive else "false",
    }
    meta["licence"] = LICENCES.get(meta["licence"].lower(), meta["licence"])
    if country:
        meta["country"] = country.strip().upper()
    else:
        note("No --country given: these records will not be listed under any country.")
    if resubmission_of:
        meta["resubmission_of"] = resubmission_of
    if skip_checks and source.is_dir():
        prompts.require_person("Uploading without the run's checks")
    prompts.confirm(f"Upload {len(report['records'])} record(s) to {client.host} for review?", yes=yes)
    files = [("file", (f"{default_title[:40]}.ttl", turtle))]
    files += _attachments(source, review_summary, evidence, rights_file)
    created = client.post(BASE, data=meta, files=files)
    if source.is_dir():
        (source / RECEIPT).write_text(
            json.dumps({"id": created["id"], "host": client.host, "report": report}, indent=2), encoding="utf-8"
        )
    if watch:
        created = wait_for(client, created["id"])
    emit("submit", {"submission": created, "report": report}, next_step=f"hg submission view {created['id']}")
    if created.get("status") in FAILED:
        raise typer.Exit(errors.CHECKS_FAILED)


def wait_for(client: Client, submission_id: str, *, until: set[str] | None = None, timeout: int = 900) -> dict:
    deadline, delay = time.monotonic() + timeout, 2
    while True:
        data = client.get(f"{BASE}{segment(submission_id)}/")
        done = data["status"] in until if until else data["status"] not in WAITING
        if done or data["status"] in FAILED:
            return data
        if time.monotonic() > deadline:
            raise HgError(f"Still {data['status']}.", code="pending", exit_code=errors.PENDING,
                          command=f"hg submission watch {submission_id}")  # fmt: skip
        note(f"{data['status']}…")
        time.sleep(delay)
        delay = min(delay * 2, 30)


def watch(
    submission_id: str,
    until_decided: bool = typer.Option(False, "--until-decided", help="Wait for the moderator too."),
    timeout: int = typer.Option(900, "--timeout"),
):
    """Wait for checks (or the decision) on a dataset."""
    client = Client()
    until = {"IMPORTED"} | FAILED if until_decided else None
    data = wait_for(client, submission_id, until=until, timeout=timeout)
    emit("submission.watch", data)
    if data["status"] in FAILED:
        raise typer.Exit(errors.CHECKS_FAILED)


COMMANDS = {"submit": submit, "submission watch": watch}
COVERS = [
    "POST data/dataset-submissions/", "GET data/dataset-submissions/rules/",
    "POST data/dataset-submissions/validate/",
]  # fmt: skip
