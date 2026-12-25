"""Options that apply to every command, taken from anywhere on the command line."""

from __future__ import annotations

import os
from dataclasses import dataclass


@dataclass
class Options:
    json: bool = False
    jq: str = ""
    host: str = ""
    no_input: bool = False


options = Options()


def take_global_options(argv: list[str]) -> list[str]:
    """Remove ``--json``, ``--jq``, ``--host`` and ``--no-input`` from ``argv``.

    Stops at ``--`` so a value that looks like a flag can still be passed.
    """
    options.__init__()
    options.json = os.environ.get("HG_OUTPUT", "").lower() == "json"
    rest: list[str] = []
    args = iter(argv)
    for arg in args:
        if arg == "--":
            rest.extend([arg, *args])
            break
        name, sep, value = arg.partition("=")
        if arg == "--json":
            options.json = True
        elif arg == "--no-input":
            options.no_input = True
        elif name in ("--jq", "--host"):
            value = value if sep else next(args, "")
            setattr(options, name[2:], value)
            if name == "--jq":
                options.json = True
        else:
            rest.append(arg)
    return rest
