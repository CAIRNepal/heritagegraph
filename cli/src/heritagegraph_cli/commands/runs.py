"""Run commands come from the ``heritagegraph-skills`` package and pass straight through."""

from __future__ import annotations

import importlib.util
import os
import subprocess
import sys
from pathlib import Path

from ..core import errors
from ..core.errors import HgError
from ..core.state import options

# Names only the pipeline has.
RUN_COMMANDS = (
    "run", "diff", "bundle", "sync", "eval", "ingest", "next", "decide", "undo", "edit", "check",
    "conflicts", "explain", "links", "runs", "merge", "recheck", "complete", "impact", "ui", "mcp",
)  # fmt: skip
INSTALL = 'uv tool install "heritagegraph-cli[runs]"'


def _interpreter() -> list[str]:
    """How to start the pipeline: this Python if it has it, else the skill's own environment."""
    if importlib.util.find_spec("hg") is not None:
        return [sys.executable, "-m", "hg.cli"]
    home = Path(os.environ.get("HG_SKILL_VENV") or Path.home() / ".heritagegraph" / "hg-skill-venv")
    for python in (home / "Scripts" / "python.exe", home / "bin" / "python"):
        if python.is_file():
            return [str(python), "-m", "hg.cli"]
    raise HgError(
        "Run commands need the heritagegraph-skills package.",
        code="runs_extra_missing",
        exit_code=errors.USAGE,
        hint="Or point HG_SKILL_VENV at the environment that has it.",
        command=INSTALL,
    )


def passthrough(argv: list[str], *, capture: bool = False):
    """Run ``hg <argv>`` in the pipeline. Its exit 1 means "needs action" (7 here)."""
    command = _interpreter() + argv
    if options.json and "--json" not in command and "--help" not in argv:
        command.append("--json")
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    done = subprocess.run(
        command, capture_output=capture, env=env, check=False, encoding="utf-8" if capture else None,
        stdin=subprocess.DEVNULL if capture else None,  # never the MCP client's messages
    )  # fmt: skip
    code = {0: 0, 1: errors.CHECKS_FAILED, 2: errors.USAGE}.get(done.returncode, errors.FAILURE)
    return (code, done.stdout) if capture else code


def wants_passthrough(argv: list[str]) -> list[str] | None:
    """The pipeline arguments for ``argv``, or ``None`` when the platform owns it."""
    if not argv:
        return None
    head, rest = argv[0], argv[1:]
    if head == "local":  # any pipeline command, including ones newer than this release
        return rest
    if head == "mcp" and rest[:1] in (["serve"], ["install"], ["--help"], ["-h"], []):
        return None  # the platform tools; other "mcp" words are the pipeline's
    if head in RUN_COMMANDS:
        return argv
    # Shared names: a run directory or --for means the pipeline.
    if head == "status" and rest and not rest[0].startswith("-"):
        return argv
    if head == "gaps" and "--for" in rest:
        return argv
    return None
