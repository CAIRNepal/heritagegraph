"""The HeritageGraph look in a terminal: colours, the symbol, the wordmark and short effects.

Colours are tokens from DESIGN.md, limited to those that stay readable on both
dark and light backgrounds. Effects only run for a person at a terminal, last
under a second and never write to stdout when it is piped.
"""

from __future__ import annotations

import os
import random
import time

import typer.rich_utils as typer_style
from rich.console import Console, Group
from rich.live import Live
from rich.spinner import SPINNERS
from rich.text import Text
from rich.theme import Theme

from .state import options

CRIMSON = "#c4463b"  # crimson-on-dark
GOLD = "#c79a3b"  # temple-gold: the symbol and highlights, not running text
OCHRE = "#9a7424"  # chart-ochre: gold that can be read on a light background
TEAL = "#4f7f86"  # chart-sea

THEME = Theme(
    {
        "hg.title": f"bold {CRIMSON}",
        "hg.command": f"bold {TEAL}",
        "hg.label": OCHRE,
        "hg.border": TEAL,
        "hg.code": f"bold {GOLD}",
        "hg.error": f"bold {CRIMSON}",
        "hg.muted": "dim",
    }
)

TAGLINE = "Cultural heritage as linked open data"
FRAME = 0.035
WIDE = 54  # columns the full banner needs

# The symbol: six nodes around a star. (row, column), clockwise from top left.
NODES = ((0, 2), (0, 6), (1, 8), (2, 6), (2, 2), (1, 0))
NODE_COLOURS = (CRIMSON, GOLD, GOLD, GOLD, CRIMSON, CRIMSON)
STAR = (1, 4)

LETTERS = {
    "H": ("╦ ╦", "╠═╣", "╩ ╩"),
    "E": ("╔═╗", "║╣ ", "╚═╝"),
    "R": ("╦═╗", "╠╦╝", "╩╚═"),
    "I": ("╦", "║", "╩"),
    "T": ("╔╦╗", " ║ ", " ╩ "),
    "A": ("╔═╗", "╠═╣", "╩ ╩"),
    "G": ("╔═╗", "║ ╦", "╚═╝"),
    "P": ("╔═╗", "╠═╝", "╩  "),
}

# One node of the ring lights up at a time.
SPINNERS["heritagegraph"] = {
    "interval": 120,
    "frames": ["".join("●" if i == lit else "·" for i in range(6)) for lit in range(6)],
}


def style_help() -> None:
    """Give Typer's help pages the same colours."""
    typer_style.STYLE_OPTION = f"bold {TEAL}"
    typer_style.STYLE_SWITCH = f"bold {TEAL}"
    typer_style.STYLE_NEGATIVE_OPTION = f"bold {CRIMSON}"
    typer_style.STYLE_NEGATIVE_SWITCH = f"bold {CRIMSON}"
    typer_style.STYLE_TYPES = OCHRE
    typer_style.STYLE_USAGE = OCHRE
    typer_style.STYLE_COMMANDS_TABLE_FIRST_COLUMN = f"bold {TEAL}"
    typer_style.STYLE_OPTIONS_PANEL_BORDER = TEAL
    typer_style.STYLE_COMMANDS_PANEL_BORDER = TEAL
    typer_style.STYLE_REQUIRED_SHORT = CRIMSON
    typer_style.STYLE_REQUIRED_LONG = CRIMSON


def animated(console: Console) -> bool:
    """Whether a moving effect is welcome here."""
    quiet = any(os.environ.get(name) for name in ("HG_NO_ANIMATION", "NO_COLOR", "CI"))
    return console.is_terminal and not (console.is_dumb_terminal or options.json or options.no_input or quiet)


def _wordmark(row: int) -> list[tuple[str, str]]:
    """One row of the wordmark as (character, colour)."""
    cells = []
    for word, colour in (("HERITAGE", CRIMSON), ("GRAPH", TEAL)):
        for letter in word:
            cells += [(char, colour) for char in LETTERS[letter][row]]
    return cells


def banner(lit: int = 7, shown: int | None = None) -> Text:
    """The symbol and wordmark, with ``lit`` nodes and ``shown`` columns revealed."""
    text = Text(no_wrap=True)
    for row in range(3):
        symbol = {column: (index, NODE_COLOURS[index]) for index, (r, column) in enumerate(NODES) if r == row}
        if row == STAR[0]:
            symbol[STAR[1]] = (6, GOLD)
        text.append("  ")
        for column in range(9):
            if column not in symbol:
                text.append(" ")
                continue
            index, colour = symbol[column]
            glyph = "✦" if index == 6 else "●"
            text.append(glyph if index < lit else "·", style=colour if index < lit else "dim")
        text.append("   ")
        for column, (char, colour) in enumerate(_wordmark(row)):
            if shown is None or column < shown - 3:
                text.append(char, style=f"bold {colour}")
            elif column < shown:
                text.append(char, style=f"bold {GOLD}")  # the leading edge of the reveal
            else:
                text.append(" ")
        if row < 2:
            text.append("\n")
    return text


def show_banner(console: Console) -> None:
    """The ring lights up node by node, then the wordmark is drawn from left to right."""
    if console.width < WIDE:
        console.print("[hg.title]Heritage[/][hg.command]Graph[/]")
        return
    if animated(console):
        columns = len(_wordmark(0))
        with Live(banner(0, 0), console=console, auto_refresh=False) as live:
            frames = [(lit, 0) for lit in range(1, 8)] + [(7, shown) for shown in range(3, columns + 4, 3)]
            for lit, shown in frames:
                time.sleep(FRAME)
                live.update(banner(lit, shown), refresh=True)
            live.update(banner(), refresh=True)
    else:
        console.print(banner())
    console.print(f"  [hg.muted]{TAGLINE}[/]")


def reveal_code(console: Console, code: str, build) -> None:
    """Print ``build(code)``; at a terminal the characters settle one after another."""
    if not animated(console):
        console.print(build(code))
        return
    alphabet = "BCDFGHJKLMNPQRSTVWXZ"
    with Live(console=console, auto_refresh=False) as live:
        for settled in range(len(code) + 1):
            for _ in range(2 if settled < len(code) else 1):
                rest = "".join(c if c == "-" else random.choice(alphabet) for c in code[settled:])
                live.update(Group(build(code[:settled] + rest)), refresh=True)
                time.sleep(FRAME)
