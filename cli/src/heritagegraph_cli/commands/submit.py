"""``hg submit``: a run or a Turtle file to the platform's review queue."""

from __future__ import annotations

import hashlib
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
    "cc-by-sa-igo": "https://creativecommons.org/licenses/by-sa/3.0/igo/",
    "odbl": "https://opendatacommons.org/licenses/odbl/1-0/",
    "etalab": "https://www.etalab.gouv.fr/licence-ouverte-open-licence",
}
LICENCE_NAMES = ", ".join(LICENCES)
RECEIPT = "platform_submission.json"
WAITING = {"SUBMITTED"}
RETURNED = {"VALIDATION_FAILED", "CHANGES_REQUESTED", "REJECTED"}  # can be corrected and resent
FAILED = RETURNED | {"IMPORT_FAILED"}
BASE = "data/dataset-submissions/"
DAILY_UPLOADS = 20  # the server's "dataset_upload" limit, per account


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
    """The built-in rules with the server's own over them."""
    served = _served_rules(client)
    rules = {**converter.DEFAULT_RULES, **served}
    if served:
        # A server that does not offer these does not take them.
        for name in ("place_classes", "record_kinds"):
            rules[name] = served.get(name) or {}
    return rules


def _served_rules(client: Client) -> dict:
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


def _receipt_path(source: Path) -> Path:
    return source / RECEIPT if source.is_dir() else source.with_name(source.name + ".hg-submit.json")


def _receipt(source: Path) -> dict:
    try:
        return json.loads(_receipt_path(source).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def _fingerprint(graph) -> str:
    """The same for the same statements, whatever their order or blank node names."""
    term = lambda t: "_" if type(t).__name__ == "BNode" else t.n3()  # noqa: E731
    lines = sorted(" ".join(map(term, triple)) for triple in graph)
    return hashlib.sha256("\n".join(lines).encode("utf-8")).hexdigest()


def _state(client: Client, submission_id: str) -> dict | None:
    try:
        return client.get(f"{BASE}{segment(submission_id)}/")
    except HgError as exc:
        if exc.exit_code == errors.NOT_FOUND:
            return None
        raise


def _held(client: Client, turtle: bytes) -> str | None:
    """The id of this account's submission of exactly these bytes, if there is one."""
    digest = hashlib.sha256(turtle).hexdigest()
    found = client.paginate(BASE, params={"limit": 100})
    rows = found.get("results", []) if isinstance(found, dict) else found
    return next((r["id"] for r in rows if r.get("sha256") == digest and r.get("status") not in RETURNED), None)


def _upload(client: Client, source: Path, files: list, meta: dict, attachments: list, report: dict, split: int):
    """Send every part, remembering each, and say plainly what was and was not sent."""
    previous = _receipt(source)
    done = dict(previous.get("sent") or {}) if previous.get("host") == client.host else {}
    name = source.resolve().stem.replace("_", " ")[:40]
    sent, failed, ids = [], [], []
    for number, (key, turtle) in enumerate(files, 1):
        many = len(files) > 1
        label = f" (part {number} of {len(files)})" if many else ""
        extra = {}
        if split and key in done and (state := _state(client, done[key])):
            if state.get("status") not in RETURNED:
                note(f"Part {number} of {len(files)} was already sent as {done[key]}; skipped.")
                sent.append(state)
                ids.append(done[key])
                continue
            extra = {"resubmission_of": done[key]}
        upload = [("file", (f"{name}{f'-{number:03d}' if many else ''}.ttl", turtle))]
        data = {**meta, **extra, "title": meta["title"] + label}
        try:
            answer = client.post(BASE, data=data, files=upload + attachments)
        except HgError as exc:
            if not split:
                raise
            # The server took these bytes before, but no receipt says so (the answer
            # was lost). That part is sent.
            if exc.status == 409 and exc.code == "duplicate_file":
                if found := _held(client, turtle):
                    note(f"Part {number} of {len(files)} is already on the server as {found}; counted as sent.")
                    answer = {"id": found, "status": "SUBMITTED"}
                else:
                    note(
                        f"Part {number} of {len(files)} is already on the server, "
                        "under another account; counted as sent."
                    )
                    continue
            elif exc.status == 429:
                raise HgError(
                    f"The server takes {DAILY_UPLOADS} dataset uploads a day from one account, and that is used up. "
                    f"{len(ids)} of {len(files)} part(s) are sent: {', '.join(ids) or 'none'}.",
                    code="upload_limit",
                    exit_code=errors.UNAVAILABLE,
                    hint="Run the same command again tomorrow; parts already sent are skipped.",
                    details={"sent": ids, "remaining": len(files) - number + 1},
                ) from exc
            else:
                note(f"Part {number} of {len(files)} was not sent: {exc.message}")
                failed.append({"part": number, "message": exc.message})
                continue
        sent.append(answer)
        ids.append(answer["id"])
        done[key] = answer["id"]
        _receipt_path(source).write_text(
            json.dumps(
                {"id": answer["id"], "parts": ids, "sent": done, "host": client.host, "report": report}, indent=2
            ),
            encoding="utf-8",
        )
    if failed:
        raise HgError(
            f"{len(failed)} of {len(files)} part(s) were not sent. Sent: {', '.join(ids) or 'none'}.",
            code="upload_incomplete",
            exit_code=errors.FAILURE,
            hint="Run the same command again; parts already sent are skipped.",
            details={"sent": ids, "failed": failed},
        )
    return sent


LEFT_OUT_SHOWN = 3


def _print_report(report: dict) -> None:
    updates = sum(1 for r in report["records"] if r["updates_existing"])
    note(f"{len(report['records'])} record(s) will be submitted ({updates} update existing ones).")
    by_reason: dict[str, list] = {}
    for item in report["left_out"]:
        by_reason.setdefault(item["reason"], []).append(item["label"] or item["subject"])
    for reason, names in by_reason.items():
        more = f" and {len(names) - LEFT_OUT_SHOWN} more" if len(names) > LEFT_OUT_SHOWN else ""
        note(f"  left out: {', '.join(names[:LEFT_OUT_SHOWN])}{more} ({reason})")
    if report["late_person_links_left_out"]:
        note(f"  left out: {report['late_person_links_left_out']} link(s) to people from manuscripts dated 1945 or "
             f"later, who may be living, and {report['late_people_left_out']} person(s) named only there.")  # fmt: skip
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
    licence: str = typer.Option("", "--licence", help=f"{LICENCE_NAMES} or the licence address."),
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
    split: int = typer.Option(0, "--split", min=0, help="Send parts of at most this many records, in order."),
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
    rules = _rules(client)
    graph, report = converter.convert(converter.load(data, format), rules, include_restricted=include_restricted)
    if include_restricted and not dry_run:
        prompts.require_person("Uploading restricted material, which becomes public if approved")
    _print_report(report)
    parts = converter.split(graph, report, split) if split and len(report["records"]) > split else []
    files, keys = [], []
    for number, (members, part) in enumerate(parts, 1):
        files.append((len(members), part.serialize(format="turtle").encode("utf-8")))
        keys.append(_fingerprint(part))
        if out:
            path = out.with_name(f"{out.stem}.part{number:03d}{out.suffix or '.ttl'}")
            path.write_bytes(files[-1][1])
            note(f"Wrote {path}.")
    if not parts:
        files.append((len(report["records"]), graph.serialize(format="turtle").encode("utf-8")))
        keys.append(_fingerprint(graph))
        if out:
            out.write_bytes(files[0][1])
            note(f"Wrote {out}.")
    if not report["records"]:
        raise HgError("Nothing here can be published.", code="nothing_to_submit", exit_code=errors.CHECKS_FAILED,
                      details=report["left_out"])  # fmt: skip
    checks = []
    for number, (count, turtle) in enumerate(files, 1):
        if parts:
            note(f"Part {number} of {len(files)}: {count} record(s), {len(turtle) / 1048576:.1f} MB.")
        checks.append(checker.check(turtle, rules, client.host))
        checker.enforce(checks[-1])
    if parts:
        report["parts"] = [
            {"records": count, "bytes": len(turtle), "checks": checked}
            for (count, turtle), checked in zip(files, checks, strict=True)
        ]
    else:
        report["checks"] = checks[0]
    if all(c["conforms"] for c in checks):
        note("Upload checks passed on this computer; the server checks again.")
    if dry_run:
        if server_check:
            prompts.confirm("Send this content to the server to check it?", yes=yes)
            answers = [client.post(BASE + "validate/", files=[("file", ("check.ttl", t))]) for _, t in files]
            report["server"] = answers if parts else answers[0]
        emit("submit.dry-run", report)
        return

    previous = _receipt(source)
    if not resubmission_of and previous.get("id") and not parts:
        state = client.get(f"{BASE}{segment(previous['id'])}/")
        if state.get("status") in RETURNED:
            resubmission_of = previous["id"]
            note(f"Correcting submission {previous['id']}.")
    default_title = source.resolve().stem.replace("_", " ")
    meta = {
        "title": title or prompts.ask("Title", flag="--title", default=default_title),
        "institution": institution or prompts.ask("Institution to credit", flag="--institution"),
        "licence": licence or prompts.ask(f"Licence ({LICENCE_NAMES})", flag="--licence"),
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
        if parts:
            raise errors.usage("--resubmission-of corrects one submission; send that part's file by itself.")
        meta["resubmission_of"] = resubmission_of
    if skip_checks and source.is_dir():
        prompts.require_person("Uploading without the run's checks")
    of_parts = f" in {len(files)} parts" if parts else ""
    prompts.confirm(f"Upload {len(report['records'])} record(s){of_parts} to {client.host} for review?", yes=yes)
    attachments = _attachments(source, review_summary, evidence, rights_file)
    uploads = [(key, turtle) for key, (_count, turtle) in zip(keys, files, strict=True)]
    sent = _upload(client, source, uploads, meta, attachments, report, split)
    if parts:
        note("Approve the parts in order: a link needs its other end imported first.")
    if watch:
        sent = [wait_for(client, s["id"]) for s in sent]
    emit(
        "submit",
        {"submission": sent[-1], "submissions": sent, "report": report},
        next_step=f"hg submission view {sent[0]['id']}",
    )
    if any(s.get("status") in FAILED for s in sent):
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
