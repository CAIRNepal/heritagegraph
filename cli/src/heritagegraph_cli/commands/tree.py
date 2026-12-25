"""Builds ``hg <group> <group> <command>`` from space-separated names."""

from __future__ import annotations

import typer

from ..core import ui

CONTEXT = {"help_option_names": ["-h", "--help"]}

GROUP_HELP = {
    "record": "Records of every type.",
    "review": "The review queue and decisions.",
    "submission": "Uploaded datasets.",
    "submit": "Upload a dataset.",
    "project": "Projects.",
    "identity": "Duplicate records and identity clusters.",
    "admin": "Roles, users and partners.",
    "auth": "Sign in and tokens.",
    "media": "Files and photos.",
    "photo": "Add photos.",
    "config": "Settings on this computer.",
    "alias": "Command shortcuts.",
    "work": "Your contributions and drafts.",
    "profile": "Your profile.",
    "terms": "Contributor terms.",
    "people": "Contributors.",
    "activity": "Activity feed.",
    "notification": "Notifications.",
    "public": "Public pages and figures.",
    "graph": "The knowledge graph.",
    "predicate": "Relationship types.",
    "locale": "Interface languages.",
    "assertion": "Sourced statements.",
    "source": "Sources cited by statements.",
    "revision": "Versions of an entry.",
    "entity": "Contributed entries.",
    "fork": "Personal drafts of a record.",
    "comment": "Comments.",
    "thread": "Discussion threads.",
    "reaction": "Reactions.",
    "share": "Sharing.",
    "note": "Private notes.",
    "proposal": "Proposed changes.",
    "mr": "Merge requests.",
    "org": "Organisations.",
    "suggestion": "Suggested edits.",
    "alert": "Alerts.",
    "link": "External links.",
    "story": "Stories.",
    "assistant": "The assistant and its sessions.",
    "person-revision": "Versions of person entries.",
    "import": "Imports.",
    "mcp": "Use hg as tools in an AI client.",
}


class Tree:
    def __init__(self, root: typer.Typer):
        self.root = root
        self.groups: dict[tuple[str, ...], typer.Typer] = {(): root}

    def group(self, parts: tuple[str, ...]) -> typer.Typer:
        if parts not in self.groups:
            parent = self.group(parts[:-1])
            app = typer.Typer(no_args_is_help=True, help=GROUP_HELP.get(parts[-1], ""),
                              rich_markup_mode="rich", context_settings=CONTEXT)  # fmt: skip
            panel = ui.panel_of(parts[0]) if len(parts) == 1 else None
            parent.add_typer(app, name=parts[-1], rich_help_panel=panel)
            self.groups[parts] = app
        return self.groups[parts]

    def add(self, name: str, function, **kwargs) -> None:
        *parents, leaf = name.split()
        if not parents:
            kwargs.setdefault("rich_help_panel", ui.panel_of(leaf))
        kwargs.setdefault("epilog", ui.epilog_for(name))
        self.group(tuple(parents)).command(leaf, **kwargs)(function)
