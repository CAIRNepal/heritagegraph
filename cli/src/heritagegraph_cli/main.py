"""``hg``: the HeritageGraph platform from the command line."""

from __future__ import annotations

import os
import shlex
import sys

import typer
from typer.main import get_command

from .commands import api, auth, dates, mcp, misc, operations, records, refs, remote, runs, submit  # noqa: F401
from .commands.tree import CONTEXT, Tree
from .core import brand, config, errors, ui
from .core.errors import HgError
from .core.output import emit, emit_error
from .core.state import options, take_global_options

HELP = """HeritageGraph from the command line.

Sign in with 'hg auth login'. Run 'hg doctor' if something does not work.
"""
GLOBAL = "Global options"
MODULES = (auth, records, dates, submit, remote, misc, api, mcp)


def _print_version(wanted: bool) -> None:
    if wanted:
        misc.version()
        raise typer.Exit()


def root(
    version: bool = typer.Option(
        False, "--version", "-V", callback=_print_version, is_eager=True, help="The installed version."
    ),
    json: bool = typer.Option(False, "--json", help=ui.GLOBAL_OPTIONS["--json"], rich_help_panel=GLOBAL),
    jq: str = typer.Option("", "--jq", metavar="FILTER", help=ui.GLOBAL_OPTIONS["--jq FILTER"], rich_help_panel=GLOBAL),
    host: str = typer.Option("", "--host", metavar="URL", help=ui.GLOBAL_OPTIONS["--host URL"], rich_help_panel=GLOBAL),
    no_input: bool = typer.Option(False, "--no-input", help=ui.GLOBAL_OPTIONS["--no-input"], rich_help_panel=GLOBAL),
) -> None:
    # Declared so help and completion list them; take_global_options has already read them.
    pass


def build() -> typer.Typer:
    brand.style_help()
    app = typer.Typer(
        help=HELP, epilog=ui.EPILOG, rich_markup_mode="rich", context_settings=CONTEXT,
        no_args_is_help=True, pretty_exceptions_enable=False, cls=ui.OrderedGroup,
    )  # fmt: skip
    app.callback(help=HELP, epilog=ui.EPILOG)(root)
    tree = Tree(app)
    for module in MODULES:
        for name, function in module.COMMANDS.items():
            tree.add(name, function)
    for op in operations.OPERATIONS:
        tree.add(op.name, operations.command_for(op))
    return app


app = build()


def _walk(command, path: tuple[str, ...] = ()):
    children = getattr(command, "commands", None)
    if children:
        for name in sorted(children):
            yield from _walk(children[name], (*path, name))
    else:
        yield " ".join(path), command


def catalogue() -> list[dict]:
    rows = []
    for name, command in _walk(get_command(app)):
        arguments, flags = [], []
        for param in command.params:
            if param.param_type_name == "argument":
                arguments.append({"name": param.name, "required": param.required})
            else:
                flags.append({"flags": list(param.opts), "help": getattr(param, "help", "") or ""})
        doc = (command.help or "").strip().split("\n")[0]
        rows.append({"command": name, "help": doc, "arguments": arguments, "options": flags})
    return rows


def command_names() -> set[str]:
    return set(get_command(app).commands) | set(runs.RUN_COMMANDS) | {"local"}


def expand_alias(argv: list[str]) -> list[str]:
    if not argv or argv[0] in command_names():
        return argv
    expansion = config.load().get("aliases", {}).get(argv[0])
    return [*shlex.split(expansion), *argv[1:]] if expansion else argv


def run(argv: list[str]) -> int:
    """Run one command line and return its exit code."""
    argv = take_global_options(argv)
    try:
        argv = expand_alias(argv)
        forwarded = runs.wants_passthrough(argv)
        if forwarded is not None:
            return runs.passthrough(forwarded)
        if not argv:
            data = ui.home_data()
            emit("home", data, human=lambda console: ui.home(console, data))
            return 0
        # Not standalone, so that a wrong command line reports like every other error.
        code = app(args=argv, prog_name="hg", standalone_mode=False)
        return code if isinstance(code, int) else 0
    except HgError as exc:
        emit_error(exc)
        return exc.exit_code
    except KeyboardInterrupt:
        return 130
    except SystemExit as exc:
        return exc.code if isinstance(exc.code, int) else errors.FAILURE
    except BrokenPipeError:
        return 0
    except OSError as exc:
        emit_error(HgError(str(exc), code="os_error"))
        return errors.FAILURE
    except Exception as exc:  # noqa: BLE001 - agents must get the same error shape
        if hasattr(exc, "format_message"):  # Typer's own usage errors
            message = exc.format_message()
            if message:  # empty when the help was already printed
                context = getattr(exc, "ctx", None)
                where = context.command_path if context else "hg"
                emit_error(errors.usage(message, command=f"{where} --help"))
            return errors.USAGE
        if type(exc).__name__ == "Abort":
            return 130
        if os.environ.get("HG_DEBUG"):
            raise
        emit_error(HgError(f"Unexpected {type(exc).__name__}: {exc}", code="internal", hint="Set HG_DEBUG=1."))
        return errors.FAILURE
    return 0


def main() -> None:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    sys.exit(run(sys.argv[1:]))


__all__ = ["app", "main", "run", "options"]
