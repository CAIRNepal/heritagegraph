"""``hg mcp``: the signed-in CLI as a local MCP server over stdio.

Each tool is one ``hg`` command run with ``--json --no-input``, so an agent gets
the same checks, errors and limits as a script: decisions reserved for a person
stay refused. Nothing but protocol messages is written to stdout.
"""

from __future__ import annotations

import contextlib
import io
import json
import shutil
import sys

from .. import __version__
from ..core.errors import HgError
from ..core.output import emit
from . import runs

PROTOCOL = "2025-06-18"


def _tool(name, help, argv, *, positional=(), flags=(), switches=(), pipeline=False):
    return {"name": name, "help": help, "argv": argv.split(), "positional": positional, "flags": flags,
            "switches": switches, "pipeline": pipeline}  # fmt: skip


TOOLS = {
    t["name"]: t
    for t in (
        _tool("hg_status", "The signed-in user's work at a glance.", "status"),
        _tool("hg_search", "Search published records.", "search", positional=("query",)),
        _tool("hg_find", "Is a name already in the graph? A match is a suggestion, not proof.", "find",
              positional=("name",), flags=("kind", "near")),
        _tool("hg_record", "One record, by id such as hg-monument-12.", "record view", positional=("ref",)),
        _tool("hg_connections", "What is one or two steps from a record.", "connections", positional=("ref",)),
        _tool("hg_gaps", "Published records that lack a fact.", "gaps", flags=("kind", "missing", "limit")),
        _tool("hg_changes", "Records created or updated since a date.", "changes", flags=("since", "kind")),
        _tool("hg_snapshot", "Date and checksum of the public graph dump.", "snapshot"),
        _tool("hg_submit", "Upload a run directory or Turtle file for moderator review. Use dry_run first.",
              "submit", positional=("source",), flags=("title", "institution", "licence", "description",
              "review-summary", "resubmission-of"), switches=("dry-run",)),
        _tool("hg_submission_status", "Status, check report and history of one submission.",
              "submission view", positional=("id",)),
        _tool("hg_review_comments", "A moderator's requested changes are in this submission's "
              "review_comments and history.", "submission view", positional=("id",)),
        _tool("hg_next", "The next open question in a local run.", "next", positional=("run",), pipeline=True),
        _tool("hg_decide", "Record the user's answer to a run's question. Ask the user; never guess.",
              "decide", positional=("run", "question", "answer"), pipeline=True),
        _tool("hg_undo", "Undo the last decision in a run.", "undo", positional=("run",), pipeline=True),
        _tool("hg_check", "Run a local run's checks.", "check", positional=("run",), pipeline=True),
    )
}  # fmt: skip


def _key(name: str) -> str:
    return name.replace("-", "_")


def schema(tool: dict) -> dict:
    properties = {_key(n): {"type": "string"} for n in (*tool["positional"], *tool["flags"])}
    properties.update({_key(n): {"type": "boolean"} for n in tool["switches"]})
    return {"type": "object", "properties": properties, "required": [_key(n) for n in tool["positional"]],
            "additionalProperties": False}  # fmt: skip


def command_line(tool: dict, arguments: dict) -> list[str]:
    """The ``hg`` words for one call. A value can never be read as a flag."""
    unknown = set(arguments) - set(schema(tool)["properties"])
    missing = [n for n in schema(tool)["required"] if not str(arguments.get(n, "")).strip()]
    if unknown or missing:
        raise ValueError(f"Unknown arguments: {sorted(unknown)}; missing: {missing}.")
    argv = list(tool["argv"])
    for name in tool["positional"]:
        value = str(arguments[_key(name)])
        if value.startswith("-"):
            raise ValueError(f"{name} cannot start with '-'.")
        argv.append(value)
    argv += [f"--{n}={arguments[_key(n)]}" for n in tool["flags"] if arguments.get(_key(n)) not in (None, "")]
    argv += [f"--{n}" for n in tool["switches"] if arguments.get(_key(n)) is True]
    return argv


def call(name: str, arguments: dict) -> tuple[str, bool]:
    """Run one tool. Returns its JSON output and whether it failed."""
    from ..main import run

    tool = TOOLS.get(name)
    if tool is None:
        return f"No tool {name}.", True
    try:
        argv = command_line(tool, arguments)
        if tool["pipeline"]:
            code, output = runs.passthrough([*argv, "--json"], capture=True)
            return output or "", code != 0
        out, err = io.StringIO(), io.StringIO()
        extra = ["--yes"] if name == "hg_submit" else []  # the MCP client asks before the call
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = run([*argv, *extra, "--json", "--no-input"])
        return out.getvalue() or err.getvalue(), code != 0
    except ValueError as exc:
        return str(exc), True
    except HgError as exc:
        return json.dumps({"error": exc.as_dict()}), True


def handle(message: dict) -> dict | None:
    """The reply to one JSON-RPC message, or ``None`` for a notification."""
    method, ident = message.get("method"), message.get("id")
    if ident is None:
        return None
    params = message.get("params") or {}
    if method == "initialize":
        result = {"protocolVersion": params.get("protocolVersion") or PROTOCOL, "capabilities": {"tools": {}},
                  "serverInfo": {"name": "heritagegraph-cli", "version": __version__}}  # fmt: skip
    elif method == "ping":
        result = {}
    elif method == "tools/list":
        result = {"tools": [{"name": t["name"], "description": t["help"], "inputSchema": schema(t)}
                            for t in TOOLS.values()]}  # fmt: skip
    elif method == "tools/call":
        text, failed = call(params.get("name", ""), params.get("arguments") or {})
        result = {"content": [{"type": "text", "text": text}], "isError": failed}
    else:
        return {"jsonrpc": "2.0", "id": ident, "error": {"code": -32601, "message": f"Unknown method {method}."}}
    return {"jsonrpc": "2.0", "id": ident, "result": result}


def serve():
    """Serve the hg tools to an MCP client over stdin and stdout."""
    source, sink = sys.stdin, sys.stdout
    for line in source:
        try:
            message = json.loads(line)
        except ValueError:
            continue
        if not isinstance(message, dict):
            continue
        reply = handle(message)
        if reply is not None:
            sink.write(json.dumps(reply, ensure_ascii=False) + "\n")
            sink.flush()


def install():
    """Show how to add this server to an MCP client. Changes no files."""
    program = shutil.which("heritagegraph") or "heritagegraph"
    data = {"claude_code": f'claude mcp add heritagegraph -- "{program}" mcp serve',
            "config": {"mcpServers": {"heritagegraph": {"command": program, "args": ["mcp", "serve"]}}}}  # fmt: skip
    emit("mcp.install", data, human=lambda c: c.print(
        f"Claude Code:\n  {data['claude_code']}\n\nOther clients:\n{json.dumps(data['config'], indent=2)}",
        markup=False, soft_wrap=True,
    ))  # fmt: skip


COMMANDS = {"mcp serve": serve, "mcp install": install}
COVERS: list[str] = []
