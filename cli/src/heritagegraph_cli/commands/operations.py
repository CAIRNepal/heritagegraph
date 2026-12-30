"""One row per platform operation, and the single runner behind all of them.

A row becomes ``hg <name> <path ids...>``. Every row also takes ``--field``,
``--param``, ``--input`` and ``--dry-run``, so a new server field needs no CLI
release. Coverage of the API is checked against these rows.
"""

from __future__ import annotations

import inspect
import json
import re
import sys
from dataclasses import dataclass, field
from pathlib import Path

import typer

from ..client.http import Client, segment
from ..core import errors, prompts
from ..core.output import emit, note

PLACEHOLDER = re.compile(r"{(\w+)}")


@dataclass(frozen=True)
class Op:
    name: str
    method: str
    path: str
    help: str
    body: dict = field(default_factory=dict)  # fields fixed by the command
    options: tuple[str, ...] = ()  # body fields (query fields for GET) with their own flag
    required: tuple[str, ...] = ()
    person: str = ""  # reserved for a person at a terminal
    confirm: str = ""  # asks, unless --yes


def _get(name, path, help, *options):
    return Op(name, "GET", path, help, options=options)


def _post(name, path, help, **kwargs):
    return Op(name, "POST", path, help, **kwargs)


def _delete(name, path, help):
    return Op(name, "DELETE", path, help, confirm="Delete this?")


def _crud(name: str, base: str, noun: str, *, edit: str = "PATCH", delete: bool = True, create: bool = True):
    rows = [
        _get(f"{name} list", f"{base}/", f"List {noun}s.", "search", "ordering"),
        _get(f"{name} view", f"{base}/{{id}}/", f"Show one {noun}."),
    ]
    if create:
        rows.append(_post(f"{name} create", f"{base}/", f"Create a {noun} (-f key=value)."))
    if edit:
        rows.append(Op(f"{name} edit", edit, f"{base}/{{id}}/", f"Change a {noun}."))
    if delete:
        rows.append(_delete(f"{name} delete", f"{base}/{{id}}/", f"Delete a {noun}."))
    return rows


def _proposals(kind: str, base: str) -> list[Op]:
    n = f"proposal {kind}"
    rows = _crud(n, base, f"{kind} proposal", delete=False)
    rows += [
        _post(f"{n} submit", f"{base}/{{id}}/submit/", "Send for decision."),
        _post(f"{n} withdraw", f"{base}/{{id}}/withdraw/", "Withdraw it.", confirm="Withdraw this proposal?"),
        _post(f"{n} approve", f"{base}/{{id}}/approve/", "Approve (moderators).", person="Approving a proposal"),
        _post(f"{n} reject", f"{base}/{{id}}/reject/", "Reject (moderators).", options=("reason",),
              confirm="Reject this proposal?"),
        _get(f"{n} audit", f"{base}/{{id}}/audit/", "Show its history."),
    ]  # fmt: skip
    if kind == "schema":
        rows.append(_post(f"{n} publish", f"{base}/{{id}}/publish/", "Publish into the registry.",
                          person="Publishing a schema change"))  # fmt: skip
    return rows


DECIDE = "data/api/review-workspace/{entity}/decide/"
DATASETS = "data/dataset-submissions"
PROJECT = "data/projects/{project}"


def _operations() -> list[Op]:
    ops: list[Op] = [
        # Overview and account
        _get("work list", "data/my-work/", "All your contributions and their stage.", "cursor"),
        _get("work view", "data/my-work/{kind}/{id}/", "One contribution with its timeline."),
        _get("profile me", "data/user/me/", "Your profile."),
        _get("profile view", "data/user/by-username/{username}/", "Someone's public profile."),
        _get("profile show-id", "data/user/{id}/", "A public profile by id."),
        _post("profile edit", "data/user/{id}/", "Change your profile (-f key=value)."),
        Op("profile photo-remove", "DELETE", "data/user/profile-image/", "Remove your picture.",
           confirm="Remove your profile picture?"),
        _get("profile stats", "data/personal-stats/", "Your contribution numbers."),
        _get("profile user-stats", "data/user-stats/", "Your account counts."),
        _get("profile progression", "data/progression/", "Levels and badges."),
        _get("profile reviews", "data/review-decisions-profile/", "Public review decisions.", "username"),
        _get("terms view", "data/api/contributor-consent/", "The contributor terms and your status."),
        _post("terms accept", "data/api/contributor-consent/", "Accept the terms.", body={"accept": True},
              person="Accepting the contributor terms"),
        _post("terms leaderboard", "data/api/contributor-consent/", "Show or hide yourself (-f show_on_leaderboard=)."),
        _get("people list", "data/contributors/", "Contributors."),
        _get("people leaderboard", "data/leaderboard/", "Leaderboard."),
        _get("activity list", "data/activities/", "Activity feed.", "username", "type"),
        _get("activity view", "data/activities/{id}/", "One activity."),
        _get("activity logs", "data/activity-logs/", "Your activity log."),
        _get("activity log", "data/activity-logs/{id}/", "One log entry."),
        _get("notification list", "data/notifications/", "Your notifications."),
        _get("notification view", "data/notifications/{id}/", "One notification."),
        _get("notification count", "data/notifications/unread_count/", "Unread count."),
        _post("notification read", "data/notifications/mark_read/", "Mark some read (-f ids=[1,2])."),
        _post("notification read-all", "data/notifications/mark_all_read/", "Mark all read."),
        # Reading
        _get("public discovery", "cidoc/discovery/", "Recently published records.", "category", "q"),
        _get("public featured", "cidoc/featured/", "Featured records."),
        _get("public related", "cidoc/related/", "Records related to one (-p)."),
        _get("public suggest", "cidoc/public/suggest/", "Autocomplete.", "q"),
        _get("public search", "cidoc/search/", "Search every type.", "q"),
        _get("vocabulary", "search/vocabulary/", "Values a search filter accepts.", "facet", "prefix"),
        _get("graph stats", "cidoc/kg/stats/", "Size of the graph."),
        _get("graph neighbors", "cidoc/kg/neighborhood/", "Neighbours of a record (-p).", "depth"),
        _get("graph dump", "cidoc/kg/graph/", "The graph as the museum reads it."),
        _post("graph query", "cidoc/kg/query/", "A named graph query (-f)."),
        _get("predicate list", "cidoc/relationship-predicates/", "Relationship types."),
        _get("predicate view", "cidoc/relationship-predicates/{id}/", "One relationship type."),
        _get("locale info", "data/api/i18n/locale-info/", "Server locales and today's BS date."),
        # Records beyond the typed commands
        *_crud("assertion", "cidoc/assertions", "sourced fact"),
        *_crud("source", "cidoc/data_sources", "data source"),
        _get("source manifest", "cidoc/data_sources/{id}/manifest/", "Files and licence of a source."),
        *_crud("person-revision", "cidoc/person_revisions", "person revision"),
        _get("revision list", "data/revisions/", "Revisions.", "entity"),
        _get("revision view", "data/revisions/{id}/", "One revision."),
        _get("revision history", "data/revisions/{id}/entity_history/", "Every revision of its record."),
        *_crud("entity", "data/cultural-entities", "contribution"),
        _get("entity mine", "data/cultural-entities/my_contributions/", "Your contributions."),
        _post("entity submit", "data/cultural-entities/{id}/submit_for_review/", "Send for review."),
        _post("entity revise", "data/cultural-entities/{id}/create_revision/", "Stage a new revision."),
        _get("entity diff", "data/api/entities/{id}/diff/", "Compare revisions.", "from", "to"),
        _get("fork list", "data/forks/", "Forks."),
        _post("fork create", "data/forks/", "Fork a record (-f entity_id=)."),
        _get("fork children", "data/cultural-entities/{id}/child-forks/", "Forks of a record."),
        _get("fork diff", "data/cultural-entities/{id}/fork-diff/{fork}/", "Compare a fork."),
        _get("fork lineage", "data/cultural-entities/{id}/lineage/", "Where a record came from."),
        _post("fork merge", "data/forks/{id}/merge/", "Merge a fork.", person="Merging a fork"),
        _post("fork promote", "data/forks/{id}/promote/", "Promote a fork.", person="Promoting a fork"),
        _post("fork reject", "data/forks/{id}/reject/", "Reject a fork.", confirm="Reject this fork?"),
        # Comments, reactions, visitor notes
        _get("comment list", "data/api/entities/{entity}/comments/", "Comments on a record."),
        _post("comment add", "data/api/entities/{entity}/comments/", "Comment on a record.",
              options=("comment", "parent"), required=("comment",)),
        _get("comment view", "data/api/entities/{entity}/comments/{id}/", "One comment."),
        Op("comment edit", "PUT", "data/api/entities/{entity}/comments/{id}/", "Change a comment.",
           options=("comment",)),
        _delete("comment delete", "data/api/entities/{entity}/comments/{id}/", "Delete a comment."),
        *_crud("thread", "data/comments", "submission comment"),
        _post("thread reply", "data/comments/{id}/", "Reply under a comment."),
        _post("reaction toggle", "data/reactions/toggle/", "Add or remove a reaction (-f)."),
        _get("reaction summary", "data/reactions/summary/", "Reactions on an object (-p)."),
        _post("share record", "data/shares/", "Record a share (-f)."),
        _get("share count", "data/shares/count/", "Share count (-p)."),
        *_crud("note", "data/public-contributions", "visitor note"),
        _get("note stats", "data/public-contributions/stats/", "Visitor note numbers."),
        _post("note review", "data/public-contributions/{id}/review/", "Decide on a visitor note (-f)."),
        _post("photo withdraw", "data/gallery-media/{id}/withdraw/", "Withdraw a published photo.",
              options=("reason",), confirm="Withdraw this photograph from public view?"),
        # Proposals
        *_proposals("entity", "data/entity-proposals"),
        *_proposals("relationship", "data/relationship-proposals"),
        *_proposals("schema", "data/schema-extension-proposals"),
        # Projects
        *_crud("project", "data/projects", "project"),
        _get("project activity", "data/projects/{id}/activity/", "What happened in it."),
        _get("project graph", "data/projects/{id}/graph/", "Its graph."),
        _get("project bundle", "data/projects/{id}/bundle/", "Download its bundle (-o)."),
        _post("project transition", "data/projects/{id}/transition/", "Change its state (-f).",
              confirm="Change the project state?"),
        _post("project rollback", "data/projects/{id}/rollback-merge/", "Undo a merge.",
              person="Rolling back a merge"),
        _get("project history", "data/project-assertion-history/", "Assertion history (-p project=).", "project"),
    ]  # fmt: skip
    for part, plural, ident in (
        ("member", "memberships", "id"),
        ("asset", "assets", "id"),
        ("item", "entities", "id"),
        ("comment", "comments", "id"),
    ):
        base = f"{PROJECT}/{plural}"
        ops += [
            _get(f"project {part} list", f"{base}/", f"List project {plural}."),
            _post(f"project {part} add", f"{base}/", f"Add to project {plural} (-f)."),
            _get(f"project {part} view", f"{base}/{{{ident}}}/", "Show one."),
            Op(f"project {part} edit", "PATCH", f"{base}/{{{ident}}}/", "Change one."),
            _delete(f"project {part} remove", f"{base}/{{{ident}}}/", "Remove one."),
        ]
    ops += [
        _post("project asset ocr", f"{PROJECT}/assets/{{id}}/start-ocr/", "Run OCR (suspended)."),
        # Merge requests and organisations
        *_crud("mr", "data/merge-requests", "merge request"),
        _get("mr diff", "data/merge-requests/{id}/rdf-diff/", "What it changes."),
        _post("mr approve", "data/merge-requests/{id}/approve/", "Approve.", person="Approving a merge request"),
        _post("mr reject", "data/merge-requests/{id}/reject/", "Reject.", options=("reason",),
              confirm="Reject this merge request?"),
        _post("mr request-changes", "data/merge-requests/{id}/request-changes/", "Ask for changes.",
              options=("feedback",)),
        *_crud("org", "data/organizations", "organisation"),
        _get("org mine", "data/organizations/my_organizations/", "Yours."),
        _get("org members", "data/organizations/{id}/members/", "Members."),
        _post("org join", "data/organizations/{id}/join/", "Join."),
        _post("org leave", "data/organizations/{id}/leave/", "Leave.", confirm="Leave this organisation?"),
        # Datasets (upload and watching are written out in submit.py)
        _get("submission list", f"{DATASETS}/", "Your datasets."),
        _get("submission view", f"{DATASETS}/{{id}}/", "Status, report and history."),
        _get("submission download", f"{DATASETS}/{{id}}/download/", "The uploaded file (-o)."),
        _get("submission attachment", f"{DATASETS}/{{id}}/attachments/{{name}}/",
             "review_summary, evidence or rights (-o)."),
        _get("submission shapes", f"{DATASETS}/shapes/", "The SHACL shapes uploads are checked against (-o)."),
        _get("submission activity", f"{DATASETS}/activity/", "Status changes.", "type", "username"),
        _get("submission queue", f"{DATASETS}/queue/", "Waiting for a moderator."),
        _post("submission approve", f"{DATASETS}/{{id}}/approve/", "Publish a dataset.",
              options=("acknowledged_existing",), person="Publishing a dataset"),
        _post("submission reject", f"{DATASETS}/{{id}}/reject/", "Reject with a reason.", options=("reason",),
              required=("reason",), confirm="Reject this dataset?"),
        _post("submission request-changes", f"{DATASETS}/{{id}}/request-changes/",
              "Send back with a note (--note, -f comments:=[...]).", options=("note",), required=("note",),
              confirm="Send this dataset back to the contributor?"),
        _post("submission withdraw", f"{DATASETS}/{{id}}/withdrawal/",
              "Ask for a published dataset to be taken down.", options=("reason",), required=("reason",),
              confirm="Ask moderators to unpublish this dataset?"),
        _get("submission withdrawals", f"{DATASETS}/withdrawals/", "Withdrawal requests."),
        _post("submission withdrawal-decide", f"{DATASETS}/withdrawals/{{id}}/decide/",
              "Approve (unpublishes) or refuse (--decision approve|refuse).", options=("decision", "note"),
              required=("decision",), person="Deciding a withdrawal"),
        _post("submission retry", f"{DATASETS}/{{id}}/retry-import/", "Retry a failed import.",
              confirm="Retry the import?"),
        # Review
        _get("review list", "data/review-queue/", "Review queue, conflicts first."),
        _get("review queued", "data/review-queue/{id}/", "One queue entry."),
        _get("review stats", "data/review-queue/queue_counts/", "Queue counts."),
        _get("review policy", "data/review-queue/triage-policy/", "How the queue is ordered."),
        _get("review view", "data/api/review-workspace/{entity}/", "Everything needed to decide."),
        _post("review approve", DECIDE, "Accept and publish.", body={"verdict": "accept"}, options=("feedback",),
              person="Publishing a record"),
        _post("review accept-with-edits", DECIDE, "Accept with edits.", body={"verdict": "accept_with_edits"},
              options=("feedback",), person="Publishing a record"),
        _post("review request-changes", DECIDE, "Send back to the contributor.",
              body={"verdict": "request_changes"}, options=("feedback",), required=("feedback",)),
        _post("review reject", DECIDE, "Reject.", body={"verdict": "reject"}, options=("feedback",),
              required=("feedback",), person="Rejecting a contribution"),
        _post("review escalate", DECIDE, "Pass to an expert.", body={"verdict": "escalate"}, options=("feedback",)),
        _get("review dashboard", "data/api/reviewer-dashboard/", "Your review numbers."),
        *_crud("review flag", "data/review-flags", "review flag"),
        _post("review unflag", "data/review-flags/{id}/resolve/", "Resolve a flag."),
        _post("review apply", "data/reviewer-applications/", "Apply for a reviewer role (-f)."),
        _get("review application", "data/reviewer-applications/mine/", "Your application."),
        _post("review withdraw-application", "data/reviewer-applications/mine/withdraw/", "Withdraw it.",
              confirm="Withdraw your application?"),
        _get("review contributions", "data/contribution-queue/", "Contribution queue."),
        _get("review contribution", "data/contribution-queue/{id}/", "One contribution."),
        _get("review contribution-counts", "data/contribution-queue/queue-counts/", "Counts."),
        _post("review moderate", "data/contribution-queue/{id}/moderate/", "Moderate a contribution (-f).",
              person="Moderating a contribution"),
        _post("suggestion create", "data/submission-suggestions/", "Suggest an edit (-f)."),
        _post("suggestion approve", "data/submission-suggestions/{id}/approve/", "Accept it.",
              person="Accepting an edit"),
        _post("suggestion reject", "data/submission-suggestions/{id}/reject/", "Refuse it.",
              confirm="Reject this suggestion?"),
        _get("alert list", "data/curator-alerts/", "Curator alerts."),
        _get("alert view", "data/curator-alerts/{id}/", "One alert."),
        _post("alert resolve", "data/curator-alerts/{id}/resolve/", "Resolve."),
        _post("alert ignore", "data/curator-alerts/{id}/ignore/", "Ignore.", confirm="Ignore this alert?"),
        # Identity
        _get("identity list", "cidoc/identity-candidates/", "Possible duplicates."),
        _get("identity view", "cidoc/identity-candidates/{id}/", "One candidate."),
        _post("identity resolve", "cidoc/identity-candidates/{id}/resolve/", "Decide on a candidate (-f).",
              person="Resolving an identity"),
        _get("identity summary", "cidoc/identity-summary/", "Identity of one record (-p)."),
        *_crud("identity cluster", "cidoc/entity-clusters", "identity cluster"),
        _get("identity members", "cidoc/entity-clusters/{id}/members/", "Members."),
        _get("identity audit", "cidoc/entity-clusters/{id}/audit/", "History."),
        _get("identity conflicts", "cidoc/entity-clusters/{id}/conflict-check/", "Conflicting claims."),
        _get("identity suggest", "cidoc/entity-clusters/suggest-duplicates/", "Suggested duplicates."),
        _get("identity external", "cidoc/entity-clusters/{id}/suggest-external/", "External matches."),
        _post("identity merge", "cidoc/entity-clusters/{id}/merge/", "Merge clusters (-f).",
              person="Merging identities"),
        _post("identity split", "cidoc/entity-clusters/{id}/split/", "Split a cluster (-f).",
              person="Splitting an identity"),
        _post("identity lock", "cidoc/entity-clusters/{id}/lock/", "Lock.", confirm="Lock this cluster?"),
        _post("identity unlock", "cidoc/entity-clusters/{id}/unlock/", "Unlock.", confirm="Unlock this cluster?"),
        # External links
        _get("link candidates", "cidoc/dbpedia/candidates/", "DBpedia matches.", "ref"),
        _post("link add", "cidoc/dbpedia/link/", "Link a record to DBpedia.", options=("ref", "resource"),
              required=("ref", "resource"), person="Linking a record"),
        *_crud("link record", "data/reconciled-links", "external link"),
        _post("link stale", "data/reconciled-links/{id}/mark-stale/", "Mark stale."),
        _post("link update", "data/reconciled-links/{id}/update-target/", "Point it elsewhere (-f)."),
        # Administration
        _get("admin user list", "data/platform-admin/users/", "Users.", "search"),
        _get("admin user view", "data/platform-admin/users/{id}/", "One user."),
        _get("admin role list", "data/reviewer-roles/", "Reviewer roles."),
        _get("admin role mine", "data/reviewer-roles/my_role/", "Your role."),
        _get("admin role view", "data/reviewer-roles/{id}/", "One role."),
        _post("admin role create", "data/reviewer-roles/", "Create a role (-f).", person="Changing roles"),
        _post("admin role assign", "data/reviewer-roles/assign/", "Give someone a role (-f).",
              person="Changing roles"),
        Op("admin role edit", "PATCH", "data/reviewer-roles/{id}/", "Change a role.", person="Changing roles"),
        Op("admin role remove", "DELETE", "data/reviewer-roles/{id}/", "Remove a role.", person="Removing a role"),
        *_crud("admin partner", "graph/partner-institutions", "partner institution"),
        # Story mode and assistant
        _get("story list", "stories/", "Stories.", "category", "length", "lens", "q"),
        _get("story view", "stories/{slug}/", "One story."),
        _get("story plan", "stories/plan/", "Plan a telling (-p).", "subject_ref", "lens", "length"),
        _get("story providers", "stories/providers/", "Narrators and prices."),
        _post("story tell", "stories/tell/", "Tell a story.", options=("subject_ref", "lens", "length")),
        _post("story chapter", "stories/{slug}/chapters/{n}/", "Word one chapter."),
        _post("story withdraw", "stories/{slug}/withdraw/", "Withdraw a story.", confirm="Withdraw this story?"),
        _get("assistant status", "assistant/status/", "Is the assistant on."),
        _get("assistant stories", "assistant/stories/", "Guided stories."),
        # Imports
        _get("import list", "data/tabular-import-jobs/", "Table import jobs."),
        _get("import view", "data/tabular-import-jobs/{id}/", "One job."),
        _post("import create", "data/tabular-import-jobs/", "Create a job (-f or --input)."),
        Op("import edit", "PATCH", "data/tabular-import-jobs/{id}/", "Change a job."),
        _get("import preview", "data/tabular-import-jobs/{id}/compile-preview/", "What it would create."),
    ]  # fmt: skip
    return ops


OPERATIONS = _operations()


def parse_pairs(pairs: list[str], *, label: str) -> dict:
    """``key=value`` pairs. ``key:=json`` keeps numbers, booleans and lists; ``key=@file`` reads text."""
    result: dict = {}
    for pair in pairs or []:
        key, sep, value = pair.partition("=")
        if not sep or not key.rstrip(":"):
            raise errors.usage(f"{label} expects key=value, got {pair!r}.")
        if key.endswith(":"):
            try:
                value = json.loads(value)
            except ValueError as exc:
                raise errors.usage(f"{pair!r} is not valid JSON after ':='.") from exc
            key = key[:-1]
        elif value.startswith("@"):
            value = read_text(value[1:])
        if key in result:
            existing = result[key]
            value = [*existing, value] if isinstance(existing, list) else [existing, value]
        result[key] = value
    return result


def read_text(path: str) -> str:
    if path == "-":
        return sys.stdin.read()
    try:
        return Path(path).read_text(encoding="utf-8")
    except OSError as exc:
        raise errors.usage(f"Cannot read {path}: {exc}") from exc


def read_body(path: str) -> dict:
    if not path:
        return {}
    try:
        body = json.loads(read_text(path))
    except ValueError as exc:
        raise errors.usage(f"{path} is not JSON: {exc}") from exc
    if not isinstance(body, dict):
        raise errors.usage("--input must hold a JSON object.")
    return body


def perform(
    client: Client,
    method: str,
    path: str,
    *,
    body: dict | None = None,
    params: dict | None = None,
    dry_run: bool = False,
    everything: bool = False,
    limit: int = 0,
    output: str = "",
    kind: str = "result",
    next_step: str = "",
):
    """Send one request and print the answer; the last step of most commands."""
    if dry_run:
        emit("dry-run", {"method": method, "url": client.url(path), "params": params or {}, "body": body or {}})
        return None
    if output:
        response = client.request(method, path, params=params, raw=True)
        if output == "-":
            sys.stdout.buffer.write(response.content)
        else:
            Path(output).write_bytes(response.content)
            note(f"Wrote {len(response.content)} bytes to {output}.")
        return response
    if method == "GET":
        query = dict(params or {})
        if limit:
            query.setdefault("limit", limit)
            query.setdefault("page_size", limit)
        data = client.paginate(path, params=query, limit=limit) if everything else client.get(path, params=query)
    else:
        data = client.request(method, path, json=body or {})
    if data is None:
        data = {"ok": True}
    emit(kind, data, next_step=next_step)
    return data


def _run(op: Op, ids: dict, values: dict) -> None:
    client = Client()
    path = PLACEHOLDER.sub(lambda m: segment(ids[m.group(1)]), op.path)
    params = parse_pairs(values["param"], label="--param")
    body = {**read_body(values["input"]), **parse_pairs(values["field"], label="--field")}
    given = {name: values[_dest(name)] for name in op.options if values[_dest(name)] is not None}
    if op.method == "GET":
        params.update(given)
    else:
        body.update(given)
        body.update(op.body)
        missing = [n for n in op.required if not body.get(n)]
        if missing:
            body[missing[0]] = prompts.ask(
                missing[0].replace("_", " ").capitalize(), flag=f"--{missing[0].replace('_', '-')}"
            )
            if not body[missing[0]] or len(missing) > 1:
                raise errors.usage(f"Missing --{missing[-1].replace('_', '-')}.")
    if not values["dry_run"]:
        if op.person:
            prompts.require_person(op.person)
        elif op.confirm:
            prompts.confirm(op.confirm, yes=values["yes"])
    data = perform(
        client, op.method, path, body=body, params=params, dry_run=values["dry_run"],
        everything=values["all"], limit=values["limit"], output=values["output"],
        kind=op.name.replace(" ", "."),
    )  # fmt: skip
    if op.name in ("submission approve", "submission retry") and data and data.get("status") == "APPROVED":
        note(
            "Approved. The import is running in the background; "
            f"check it with: hg submission view {ids['id']}"
        )


def _dest(option: str) -> str:
    return f"opt_{option}"


def _parameter(name: str, annotation, default) -> inspect.Parameter:
    return inspect.Parameter(name, inspect.Parameter.KEYWORD_ONLY, annotation=annotation, default=default)


def command_for(op: Op):
    ids = PLACEHOLDER.findall(op.path)
    reading = op.method == "GET"
    parameters = [_parameter(i, str, typer.Argument(..., metavar=i.upper())) for i in ids]
    parameters += [_parameter(_dest(o), str | None, typer.Option(None, f"--{o.replace('_', '-')}")) for o in op.options]
    parameters += [
        _parameter("field", list[str], typer.Option([], "--field", "-f", help="Body field: key=value, key:=json.")),
        _parameter("param", list[str], typer.Option([], "--param", "-p", help="Query parameter: key=value.")),
        _parameter("input", str, typer.Option("", "--input", help="JSON body from a file, or - for stdin.")),
        _parameter("dry_run", bool, typer.Option(False, "--dry-run", help="Show the request, send nothing.")),
        _parameter("yes", bool, typer.Option(False, "--yes", "-y", hidden=not op.confirm)),
        _parameter("all", bool, typer.Option(False, "--all", help="Every page.", hidden=not reading)),
        _parameter("limit", int, typer.Option(0, "--limit", "-L", hidden=not reading)),
        _parameter(
            "output", str, typer.Option("", "--output", "-o", help="Save the raw response.", hidden=not reading)
        ),
    ]

    def command(**values):
        _run(op, {i: values[i] for i in ids}, values)

    command.__signature__ = inspect.Signature(parameters)
    command.__annotations__ = {p.name: p.annotation for p in parameters}
    command.__name__ = op.name.replace(" ", "_").replace("-", "_")
    suffix = " Needs a person at a terminal." if op.person else ""
    command.__doc__ = op.help + suffix
    return command
