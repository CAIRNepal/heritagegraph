"""Logging set-up and the one line logged per tool call.

A call line has the tool, its outcome, how long it took and a short hash of
the caller (enough to spot one caller hammering the server, not enough to
identify them). Questions, queries, keys and results are never logged.
"""

from __future__ import annotations

import hashlib
import json
import logging
from typing import Any, Dict

CALLS = logging.getLogger("heritagegraph_mcp.calls")

# Attributes every LogRecord has; anything else was passed with extra=.
_STANDARD = set(vars(logging.LogRecord("", 0, "", 0, "", None, None))) | {"message", "asctime"}


def caller_hash(who: str) -> str:
    return hashlib.sha256(who.encode()).hexdigest()[:12]


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        out: Dict[str, Any] = {"time": self.formatTime(record, "%Y-%m-%dT%H:%M:%S"),
                               "level": record.levelname, "logger": record.name,
                               "message": record.getMessage()}
        out.update({k: v for k, v in vars(record).items() if k not in _STANDARD})
        if record.exc_info:
            out["exc"] = self.formatException(record.exc_info)
        return json.dumps(out, default=str)


def setup(level: str = "INFO", json_format: bool = False) -> None:
    handler = logging.StreamHandler()
    if json_format:
        handler.setFormatter(JsonFormatter())
    else:
        handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s %(message)s"))
    root = logging.getLogger()
    root.handlers[:] = [handler]
    root.setLevel(level.upper())
    # httpx logs every request URL at INFO; the platform calls are not news.
    logging.getLogger("httpx").setLevel(logging.WARNING)


def log_call(tool: str, outcome: str, seconds: float, who: str) -> None:
    CALLS.info("%s %s %.0fms", tool, outcome, seconds * 1000,
               extra={"tool": tool, "outcome": outcome, "ms": round(seconds * 1000),
                      "caller": caller_hash(who)})
