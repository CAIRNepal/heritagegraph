"""Confirmations. Some actions need a person, which ``--yes`` does not replace."""

from __future__ import annotations

import sys

from . import errors
from .errors import HgError
from .state import options


def interactive() -> bool:
    return not options.no_input and sys.stdin.isatty() and sys.stderr.isatty()


def _ask(prompt: str) -> str:
    sys.stderr.write(prompt)
    sys.stderr.flush()
    return sys.stdin.readline().strip()


def confirm(question: str, *, yes: bool = False) -> None:
    if yes:
        return
    if not interactive():
        raise errors.usage(f"{question} Add --yes to confirm.", code="confirmation_required")
    if _ask(f"{question} [y/N] ").lower() not in ("y", "yes"):
        raise HgError("Cancelled.", code="cancelled")


def require_person(action: str) -> None:
    """For decisions the project reserves for people (publishing, merging, roles, terms)."""
    if not interactive():
        raise HgError(
            f"{action} needs a person at a terminal.",
            code="human_required",
            exit_code=errors.NOT_ALLOWED,
            hint="Run the command yourself; --yes does not skip this.",
        )
    if _ask(f"{action}. Type 'yes' to continue: ") != "yes":
        raise HgError("Cancelled.", code="cancelled")


def ask(prompt: str, *, flag: str, default: str = "") -> str:
    if not interactive():
        if default:
            return default
        raise errors.usage(f"Missing {flag}.", code="missing_value")
    answer = _ask(f"{prompt}{f' [{default}]' if default else ''}: ")
    return answer or default
