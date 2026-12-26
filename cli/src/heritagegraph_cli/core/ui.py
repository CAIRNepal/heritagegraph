"""How ``hg`` looks to a person: help panels, examples and the home screen."""

from __future__ import annotations

from rich.console import Console
from rich.markup import escape
from rich.table import Table
from typer.core import TyperGroup

from .. import __version__
from . import brand, config

PANELS = {
    "Start here": ("auth", "status", "doctor", "help"),
    "Find and read": ("search", "find", "record", "schema", "connections", "gaps", "changes", "snapshot",
                      "ask", "sparql", "graph", "date", "vocabulary", "public"),
    "Contribute": ("submit", "submission", "photo", "media", "project", "work", "entity", "fork", "story",
                   "source", "assertion", "proposal", "mr", "suggestion", "import", "revision",
                   "person-revision", "terms"),
    "Review and moderate": ("review", "identity", "link", "alert", "admin"),
    "Community": ("comment", "thread", "reaction", "share", "note", "org", "people", "activity",
                  "notification", "profile"),
    "Setup and scripting": ("mcp", "config", "alias", "api", "open", "version", "locale", "predicate", "assistant"),
}  # fmt: skip

EXAMPLES = {
    "search": ('hg search "Nyatapola temple"', "hg search stupa --json"),
    "find": ('hg find "Nyatapola" --kind monument', "hg find --file names.csv --json"),
    "submit": ("hg submit my_run --dry-run", "hg submit data.ttl --title Temples --licence cc-by"),
    "gaps": ("hg gaps --kind monument --missing point",),
    "changes": ("hg changes --since 2026-12-01",),
    "snapshot": ("hg snapshot", "hg snapshot -o heritagegraph.nt"),
    "auth login": ("hg auth login", "hg auth login --with-token < token.txt"),
    "api": ("hg api data/my-work/", "hg api search/ -p q=stupa"),
}

GLOBAL_OPTIONS = {
    "--json": "Machine-readable output (or set HG_OUTPUT=json)",
    "--jq FILTER": "Filter the JSON with jq",
    "--host URL": "Use another server (or set HG_HOST)",
    "--no-input": "Never prompt",
}

EPILOG = (
    "Global options go anywhere on the line, for example [bold]hg search stupa --json[/bold].\n\n"
    "For agents and scripts: [bold]hg help --json[/bold] lists every command, argument and exit code."
)

HOME_COMMANDS = (
    ("hg auth login", "Sign in with your browser"),
    ("hg status", "Your work at a glance"),
    ('hg search "..."', "Search published records"),
    ('hg find "..."', "Is it already in the graph?"),
    ("hg submit <run or .ttl>", "Send a dataset for review"),
    ("hg help", "Every command"),
)


class OrderedGroup(TyperGroup):
    """Lists commands in the order of :data:`PANELS`, so "Start here" comes first."""

    def list_commands(self, ctx):
        order = [name for names in PANELS.values() for name in names]
        return sorted(super().list_commands(ctx), key=lambda n: order.index(n) if n in order else len(order))


def panel_of(name: str) -> str:
    return next((panel for panel, names in PANELS.items() if name in names), "Setup and scripting")


def epilog_for(command: str) -> str | None:
    found = EXAMPLES.get(command)
    if not found:
        return None
    lines = "\n\n".join(f"  $ {line}".replace("[", "\\[") for line in found)
    return f"[bold]Examples[/bold]\n\n{lines}"


def home_data() -> dict:
    host = config.current_host()
    signed_in = bool(config.get_token(host))
    commands = [row for row in HOME_COMMANDS if not (signed_in and row[0] == "hg auth login")]
    return {
        "version": __version__,
        "host": host,
        "signed_in": signed_in,
        "start": [{"command": c, "help": h} for c, h in commands],
    }


def home(console: Console, data: dict) -> None:
    brand.show_banner(console)
    state = "[green]signed in[/green]" if data["signed_in"] else "[yellow]not signed in[/yellow]"
    console.print(f"\n  [hg.muted]hg {data['version']}[/]  {data['host']}  {state}\n", soft_wrap=True)
    table = Table(box=None, show_header=False, padding=(0, 2))
    table.add_column(style="hg.command", no_wrap=True)
    table.add_column()
    for row in data["start"]:
        table.add_row(escape(row["command"]), row["help"])
    console.print(table)
