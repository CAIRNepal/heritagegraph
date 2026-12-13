"""Counters for Prometheus, in its text format, with no extra dependency.

Only what operating the server needs: calls per tool and outcome, time spent
per tool, and LLM use against the daily budget. No query text, question or
caller identity is recorded.
"""

from __future__ import annotations

import threading
from collections import defaultdict
from typing import Dict, Iterable, Tuple

OUTCOMES = ("ok", "error", "rate_limited", "unauthorized")


def outcome_of(result) -> str:
    """Classify a tool result by the error envelope ``_err`` produces."""
    if not (isinstance(result, dict) and result.get("error") is True):
        return "ok"
    code = result.get("status_code")
    if code == 429:
        return "rate_limited"
    if code in (401, 403):
        return "unauthorized"
    return "error"


def _labels(pairs: Iterable[Tuple[str, str]]) -> str:
    def esc(v: str) -> str:
        return v.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")
    return "{" + ",".join(f'{k}="{esc(v)}"' for k, v in pairs) + "}"


class Metrics:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.calls: Dict[Tuple[str, str], int] = defaultdict(int)
        self.seconds: Dict[str, float] = defaultdict(float)

    def record(self, tool: str, outcome: str, seconds: float) -> None:
        with self._lock:
            self.calls[(tool, outcome)] += 1
            self.seconds[tool] += max(seconds, 0.0)

    def render(self, gauges: Dict[str, Tuple[str, float]] = None) -> str:
        """The Prometheus exposition text. ``gauges``: name -> (help, value)."""
        with self._lock:
            calls = sorted(self.calls.items())
            seconds = sorted(self.seconds.items())
        out = ["# HELP hg_mcp_tool_calls_total Tool calls by tool and outcome.",
               "# TYPE hg_mcp_tool_calls_total counter"]
        out += [f"hg_mcp_tool_calls_total{_labels([('tool', t), ('outcome', o)])} {n}" for (t, o), n in calls]
        out += ["# HELP hg_mcp_tool_seconds_total Time spent in each tool.",
                "# TYPE hg_mcp_tool_seconds_total counter"]
        out += [f"hg_mcp_tool_seconds_total{_labels([('tool', t)])} {s:.6f}" for t, s in seconds]
        for name, (help_, value) in sorted((gauges or {}).items()):
            out += [f"# HELP {name} {help_}", f"# TYPE {name} gauge", f"{name} {value:g}"]
        return "\n".join(out) + "\n"


METRICS = Metrics()
