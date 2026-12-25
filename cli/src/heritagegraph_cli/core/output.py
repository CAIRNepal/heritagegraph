"""Results on stdout, everything else on stderr."""

from __future__ import annotations

import contextlib
import json
import shutil
import subprocess
import sys

from rich import box
from rich.console import Console
from rich.markup import escape
from rich.panel import Panel
from rich.table import Table

from .errors import HgError, usage
from .state import options

SCHEMA_VERSION = 1
# Columns worth showing first when a list of records is printed for a person.
PREFERRED = (
    "ref", "id", "entity_id", "slug", "key", "kind", "title", "name", "label",
    "status", "verdict", "category", "score", "scopes", "updated_at", "created_at",
)  # fmt: skip
MAX_COLUMNS = 6
MAX_CELL = 60


def stdout() -> Console:
    return Console(highlight=False)


def note(message: str) -> None:
    """Progress and hints: never mixed into data."""
    Console(stderr=True, highlight=False).print(escape(message))


STATUS_STYLES = {
    "green": ("accepted", "approved", "imported", "published", "merged", "ok"),
    "yellow": ("pending", "pending_review", "submitted", "draft", "changes_requested", "in_review", "open"),
    "red": ("rejected", "validation_failed", "import_failed", "failed", "refused"),
}


def busy(host: str):
    """A spinner on stderr while a request runs; nothing when piped or with --json."""
    console = Console(stderr=True)
    if options.json or not console.is_terminal:
        return contextlib.nullcontext()
    return console.status(f"[dim]{escape(host)}[/dim]", spinner="line")


def _styled(key: str, value) -> str:
    text = escape(_cell(value))
    if key in ("status", "verdict"):
        for style, words in STATUS_STYLES.items():
            if str(value).lower() in words:
                return f"[{style}]{text}[/{style}]"
    if key in ("ok",):
        return "[green]yes[/green]" if value else "[red]no[/red]"
    return text


def emit(kind: str, data, *, next_step: str = "", human=None) -> None:
    """Print one result. ``human`` overrides the default terminal rendering."""
    if options.json:
        body = {"schema": f"hg.{kind}/{SCHEMA_VERSION}", "data": data}
        if next_step:
            body["next"] = next_step
        text = json.dumps(body, ensure_ascii=False, indent=2, default=str)
        if options.jq:
            _jq(text)
        else:
            sys.stdout.write(text + "\n")
        return
    if human is not None:
        human(stdout())
    else:
        render(data)
    if next_step:
        note(f"Next: {next_step}")


def _jq(text: str) -> None:
    binary = shutil.which("jq")
    if not binary:
        raise usage("--jq needs the jq program on your PATH.", hint="Use --json and filter it yourself.")
    result = subprocess.run([binary, options.jq], input=text.encode(), check=False)
    if result.returncode:
        raise usage("jq rejected the filter.")


def _cell(value) -> str:
    if value is None:
        return ""
    if isinstance(value, (dict, list)):
        value = json.dumps(value, ensure_ascii=False, default=str)
    text = " ".join(str(value).split())
    return text if len(text) <= MAX_CELL else text[: MAX_CELL - 1] + "…"


def rows_of(data) -> list | None:
    """The list inside a paginated or plain list response, else ``None``."""
    if isinstance(data, list):
        return data
    if isinstance(data, dict) and isinstance(data.get("results"), list):
        return data["results"]
    return None


def render(data) -> None:
    console = stdout()
    rows = rows_of(data)
    if rows is not None:
        if not rows:
            note("No results.")
            return
        if not all(isinstance(r, dict) for r in rows):
            for row in rows:
                console.print(escape(_cell(row)))
            return
        keys = [k for k in PREFERRED if any(k in r for r in rows)]
        keys += [k for k in rows[0] if k not in keys]
        keys = keys[:MAX_COLUMNS]
        table = Table(box=box.SIMPLE_HEAD, pad_edge=False, header_style="bold")
        for key in keys:
            table.add_column(key.replace("_", " ").upper(), overflow="fold")
        for row in rows:
            table.add_row(*(_styled(k, row.get(k)) for k in keys))
        console.print(table)
        total = data.get("count") or data.get("total") if isinstance(data, dict) else None
        if total and total > len(rows):
            note(f"Showing {len(rows)} of {total}. Use --all or --limit for more.")
        return
    if isinstance(data, dict):
        for key, value in data.items():
            if isinstance(value, (dict, list)):
                value = json.dumps(value, ensure_ascii=False, indent=2, default=str)
            console.print(f"[bold]{escape(str(key))}[/bold]: {escape(str(value))}", soft_wrap=True)
        return
    if data not in (None, ""):
        console.print(escape(str(data)), soft_wrap=True)


def emit_error(error: HgError) -> None:
    if options.json:
        sys.stdout.write(json.dumps({"error": error.as_dict()}, ensure_ascii=False, default=str) + "\n")
        return
    lines = [f"Error: {error.message}"]
    if error.details:
        lines.append(json.dumps(error.details, ensure_ascii=False, indent=2, default=str))
    if error.hint:
        lines.append(f"Hint: {error.hint}")
    if error.command:
        lines.append(f"Try: {error.command}")
    console = Console(stderr=True, highlight=False)
    if console.is_terminal:
        console.print(Panel(escape("\n".join(lines)), border_style="red", box=box.SQUARE))
    else:
        for line in lines:
            note(line)
