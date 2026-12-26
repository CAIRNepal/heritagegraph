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

from . import brand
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
    return Console(highlight=False, theme=brand.THEME)


def stderr() -> Console:
    return Console(stderr=True, highlight=False, theme=brand.THEME)


def note(message: str) -> None:
    """Progress and hints: never mixed into data."""
    stderr().print(escape(message))


STATUS_STYLES = {
    "green": ("accepted", "approved", "imported", "published", "merged", "ok"),
    "yellow": ("pending", "pending_review", "submitted", "draft", "changes_requested", "in_review", "open"),
    "red": ("rejected", "validation_failed", "import_failed", "failed", "refused"),
}


_spinning = False


@contextlib.contextmanager
def busy(message: str):
    """A spinner on stderr while something runs; nothing when piped or with --json.

    Yields a function that changes the message. A spinner inside another one is skipped.
    """
    global _spinning
    console = stderr()
    if _spinning or options.json or not console.is_terminal:
        yield lambda text: None
        return
    _spinning = True
    try:
        with console.status(
            f"[hg.muted]{escape(message)}[/]", spinner="heritagegraph", spinner_style="hg.code"
        ) as live:
            yield lambda text: live.update(f"[hg.muted]{escape(text)}[/]")
    finally:
        _spinning = False


def _styled(key: str, value) -> str:
    if key.endswith("_at") and isinstance(value, str) and value[10:11] == "T":
        value = value[:16].replace("T", " ")
    text = escape(_cell(value))
    if key in ("ref", "command"):
        return f"[hg.command]{text}[/]"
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
        stderr().print(f"[hg.label]Next:[/] [hg.command]{escape(next_step)}[/]", soft_wrap=True)


def _jq(text: str) -> None:
    binary = shutil.which("jq")
    if not binary:
        raise usage("--jq needs the jq program on your PATH.", hint="Use --json and filter it yourself.")
    result = subprocess.run([binary, options.jq], input=text.encode(), check=False)
    if result.returncode:
        raise usage("jq rejected the filter.")


def _plain_list(value) -> bool:
    return isinstance(value, list) and all(isinstance(v, (str, int, float)) for v in value)


def _cell(value) -> str:
    if value is None:
        return ""
    if _plain_list(value):
        value = ", ".join(map(str, value))
    elif isinstance(value, (dict, list)):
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
        filled = [k for k in keys if any(r.get(k) not in (None, "", [], {}) for r in rows)]
        keys = (filled or keys)[:MAX_COLUMNS]
        table = Table(box=box.SIMPLE_HEAD, pad_edge=False, header_style="hg.label", border_style="hg.border")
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
        if console.is_terminal:
            details(console, data)
            return
        for key, value in data.items():
            if isinstance(value, (dict, list)):
                value = json.dumps(value, ensure_ascii=False, indent=2, default=str)
            console.print(f"[bold]{escape(str(key))}[/bold]: {escape(str(value))}", soft_wrap=True)
        return
    if data not in (None, ""):
        console.print(escape(str(data)), soft_wrap=True)


def details(console: Console, data: dict) -> None:
    """Fields in two aligned columns."""
    table = Table(box=None, show_header=False, pad_edge=False, padding=(0, 2, 0, 0))
    table.add_column(style="hg.label", no_wrap=True)
    table.add_column(overflow="fold")
    for key, value in data.items():
        if value in (None, "", [], {}):
            text = "[hg.muted]-[/]"
        elif _plain_list(value):
            text = escape(", ".join(map(str, value)))
        elif isinstance(value, (dict, list)):
            text = escape(json.dumps(value, ensure_ascii=False, indent=2, default=str))
        elif isinstance(value, bool):
            text = "yes" if value else "no"
        elif key in ("status", "verdict") or key.endswith("_at"):
            text = _styled(key, value)
        else:
            text = escape(str(value))
        table.add_row(escape(str(key).replace("_", " ")), text)
    console.print(table)


def emit_error(error: HgError) -> None:
    if options.json:
        sys.stdout.write(json.dumps({"error": error.as_dict()}, ensure_ascii=False, default=str) + "\n")
        return
    more = json.dumps(error.details, ensure_ascii=False, indent=2, default=str) if error.details else ""
    console = stderr()
    if console.is_terminal:
        body = [f"[bold]{escape(error.message)}[/]"]
        if more:
            body.append(escape(more))
        if error.hint:
            body.append(f"\n[hg.label]Hint[/]  {escape(error.hint)}")
        if error.command:
            body.append(f"{'' if error.hint else chr(10)}[hg.label]Try[/]   [hg.command]{escape(error.command)}[/]")
        console.print(Panel("\n".join(body), title="[hg.error]Error[/]", title_align="left",
                            border_style=brand.CRIMSON, box=box.SQUARE, padding=(0, 1)))  # fmt: skip
        return
    lines = [f"Error: {error.message}"]
    if more:
        lines.append(more)
    if error.hint:
        lines.append(f"Hint: {error.hint}")
    if error.command:
        lines.append(f"Try: {error.command}")
    for line in lines:
        note(line)
