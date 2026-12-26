"""The overview, settings, aliases, diagnostics and the command catalogue."""

from __future__ import annotations

import os
import shutil
import sys
import webbrowser

import typer
from rich.markup import escape
from rich.table import Table

from .. import __version__
from ..client.http import Client
from ..core import config, errors, prompts, ui
from ..core.errors import HgError
from ..core.output import details, emit, note, render, rows_of
from ..core.state import options
from . import refs, runs
from .records import record_url

SETTINGS = {"host": "current_host"}
CURATOR_PAGES = {"queue": "/curation/review", "tokens": "/account", "notifications": "/dashboard", "home": "/"}


def status():
    """Your work at a glance. With a run directory, the run's status instead."""
    client = Client()
    if not client.token:
        raise HgError(f"Not signed in to {client.host}.", code="not_signed_in", exit_code=errors.NOT_SIGNED_IN,
                      command="hg auth login")  # fmt: skip
    me = client.get("data/user/me/")
    overview: dict = {"host": client.host, "username": me.get("username")}
    sources = (
        ("unread_notifications", "data/notifications/unread_count/"),
        ("datasets", "data/dataset-submissions/"),
        ("my_work", "data/my-work/"),
    )
    for name, path in sources:
        try:
            found = client.get(path, params={"limit": 5})
        except HgError as exc:
            overview[name] = {"error": exc.message}
            continue
        rows = rows_of(found)
        if rows is None:
            overview[name] = found
        else:
            total = found.get("count", len(rows)) if isinstance(found, dict) else len(rows)
            overview[name] = {"count": total, "latest": rows[:5]}
    emit("status", overview, human=lambda console: _show_status(console, overview))


def _show_status(console, overview: dict) -> None:
    summary, lists = {}, {}
    for name, value in overview.items():
        if isinstance(value, dict) and "error" in value:
            summary[name] = f"unavailable: {value['error']}"
        elif isinstance(value, dict) and "latest" in value:
            summary[name] = value["count"]
            if value["latest"]:
                lists[name] = value["latest"]
        elif isinstance(value, dict) and len(value) == 1:  # {"unread_count": 3}
            summary[name] = next(iter(value.values()))
        else:
            summary[name] = value
    details(console, summary)
    for name, rows in lists.items():
        console.print(f"\n[hg.title]{escape(name.replace('_', ' ').capitalize())}[/]")
        render(rows)


def open_page(
    what: str = typer.Argument("home", help="A record id (hg-monument-12), a page or a path."),
    no_browser: bool = typer.Option(False, "--no-browser", help="Only print the address."),
):
    """Open the web page for something."""
    host = config.current_host()
    if what in CURATOR_PAGES:
        url = config.app_url(host, CURATOR_PAGES[what])
    elif what.startswith("/") and not what.startswith("//"):
        url = config.app_url(host, what)
    else:
        url = record_url(host, refs.parse(what))
    if not no_browser and prompts.interactive():
        webbrowser.open(url)
    emit("open", {"url": url}, human=lambda c: c.print(url, soft_wrap=True))


def config_list():
    """Saved settings."""
    data = config.load()
    emit("config.list", {"host": config.current_host(), "web_url": data.get("web_url", ""),
                         "aliases": data.get("aliases", {}), "config_dir": str(config.config_dir())})  # fmt: skip


def config_set(key: str = typer.Argument(..., help="host or web_url"), value: str = typer.Argument(...)):
    """Change a setting."""
    if key not in ("host", "web_url"):
        raise errors.usage("Settings are: host, web_url.")
    data = config.load()
    data[SETTINGS.get(key, key)] = config.normalise_host(value)
    config.save(data)
    emit("config.set", {key: data[SETTINGS.get(key, key)]})


def config_get(key: str = typer.Argument(..., help="host or web_url")):
    """Print one setting."""
    if key not in ("host", "web_url"):
        raise errors.usage("Settings are: host, web_url.")
    value = config.current_host() if key == "host" else config.load().get(key, "")
    emit("config.get", {key: value}, human=lambda c: c.print(value, soft_wrap=True))


def alias_set(name: str, expansion: str = typer.Argument(..., help="Quoted, without the leading hg.")):
    """Shorten a command. Aliases cannot replace built-in commands."""
    from ..main import command_names

    if name in command_names() or name.startswith("-"):
        raise errors.usage(f"'{name}' is already a command.")
    data = config.load()
    data.setdefault("aliases", {})[name] = expansion
    config.save(data)
    emit("alias.set", {name: expansion})


def alias_delete(name: str):
    """Remove an alias."""
    data = config.load()
    if data.get("aliases", {}).pop(name, None) is None:
        raise HgError(f"No alias '{name}'.", code="not_found", exit_code=errors.NOT_FOUND)
    config.save(data)
    emit("alias.delete", {"deleted": name})


def alias_list():
    """All aliases."""
    emit("alias.list", config.load().get("aliases", {}))


def version():
    """The installed version."""
    emit("version", {"version": __version__}, human=lambda c: c.print(f"hg {__version__}"))


def doctor():
    """Check the installation, server and sign-in."""
    checks: list[dict] = []

    def check(name: str, ok: bool, detail: str, fix: str = "") -> None:
        checks.append({"check": name, "ok": ok, "detail": detail, **({"fix": fix} if fix and not ok else {})})

    check("python", sys.version_info >= (3, 11), sys.version.split()[0], "Install Python 3.11 or newer.")
    found = shutil.which("hg")
    ours = not found or os.path.dirname(os.path.abspath(found)) == os.path.dirname(os.path.abspath(sys.argv[0]))
    check("hg on PATH", bool(found) and ours, found or "not found",
          "Another program named hg (often Mercurial) comes first; use 'heritagegraph'.")  # fmt: skip
    host = config.current_host()
    token = config.get_token(host)
    try:
        Client(host, anonymous=True).get("cidoc/public/records/", params={"limit": 1})
        check("server", True, host)
    except HgError as exc:
        check("server", False, f"{host}: {exc.message}", "hg config set host <address>")
    try:
        Client(host, anonymous=True).get("auth/tokens/")
        can_sign_in = True
    except HgError as exc:  # asking for a sign-in is the healthy answer
        can_sign_in = exc.exit_code == errors.NOT_SIGNED_IN
    check("browser sign-in", can_sign_in, "supported" if can_sign_in else "not offered by this server",
          "The server needs an update; reading works without an account.")  # fmt: skip
    if token:
        try:
            me = Client(host).get("data/user/me/")
            check("sign-in", True, me.get("username", ""))
        except HgError as exc:
            check("sign-in", False, exc.message, "hg auth login")
    else:
        check("sign-in", False, "not signed in", "hg auth login" if can_sign_in else "")
    check("token storage", config._keyring() is not None, "system keyring" if config._keyring() else "file",
          "No keyring here; the token is kept in a file only you can read.")  # fmt: skip
    try:
        runs._interpreter()
        check("run commands", True, "available")
    except HgError as exc:
        check("run commands", False, "heritagegraph-skills not installed", exc.command)
    emit("doctor", checks, human=lambda console: _show_checks(console, checks))
    if not all(c["ok"] for c in checks if c["check"] in ("python", "server")):
        raise typer.Exit(errors.FAILURE)


def _show_checks(console, checks: list[dict]) -> None:
    table = Table(box=None, show_header=False, pad_edge=False, padding=(0, 2, 0, 0))
    table.add_column(no_wrap=True)
    table.add_column(style="bold", no_wrap=True)
    table.add_column(overflow="fold")
    for row in checks:
        table.add_row("[green]ok[/]" if row["ok"] else "[hg.error]no[/]", row["check"], escape(row["detail"]))
        if row.get("fix"):
            table.add_row("", "", f"[hg.label]Fix:[/] {escape(row['fix'])}")
    console.print(table)


def _show_commands(console, rows: list[dict]) -> None:
    """Every command, under the same headings as ``hg --help``."""
    width = max(len(r["command"]) for r in rows)
    for panel in ui.PANELS:
        found = [r for r in rows if ui.panel_of(r["command"].split()[0]) == panel]
        if found:
            console.print(f"\n[hg.title]{panel}[/]")
        for row in found:
            name = escape(f"{row['command']:<{width}}")
            console.print(f"  [hg.command]{name}[/]  {escape(row['help'])}", soft_wrap=True)


def help_catalogue(topic: list[str] = typer.Argument(None, help="Command to describe.")):
    """Every command with its arguments. With --json, for agents and scripts."""
    from ..main import catalogue

    rows = catalogue()
    prefix = " ".join(topic or [])
    if prefix:
        rows = [r for r in rows if r["command"] == prefix or r["command"].startswith(prefix + " ")]
        if not rows:
            raise HgError(f"No command '{prefix}'.", code="not_found", exit_code=errors.NOT_FOUND)
    if not options.json:
        rows = [{"command": r["command"], "help": r["help"]} for r in rows]
        emit("help", rows, human=lambda console: _show_commands(console, rows))
        note("Pipeline commands (hg next, hg decide, ...) need the run package; see hg doctor.")
        return
    emit("help", {"commands": rows, "exit_codes": errors.EXIT_CODES,
                  "global_options": ui.GLOBAL_OPTIONS, "pipeline_commands": list(runs.RUN_COMMANDS)})  # fmt: skip


COMMANDS = {
    "status": status,
    "open": open_page,
    "config list": config_list,
    "config get": config_get,
    "config set": config_set,
    "alias set": alias_set,
    "alias delete": alias_delete,
    "alias list": alias_list,
    "version": version,
    "doctor": doctor,
    "help": help_catalogue,
}
COVERS = ["GET data/user/me/", "GET data/notifications/unread_count/", "GET data/my-work/",
          "GET data/dataset-submissions/", "GET cidoc/public/records/"]  # fmt: skip
