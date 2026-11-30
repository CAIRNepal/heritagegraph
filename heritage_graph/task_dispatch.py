"""Safe dispatch of optional background (Celery) tasks.

Background tasks (RDF export, reconciliation, DOI minting, OCR routing) are
optional features. A request on a core flow (contribute, review, publish, read,
projects) must never fail or block because the broker or worker is absent.

``safe_delay`` is the single place that decides whether a task is queued:

* ``CELERY_TASK_ALWAYS_EAGER`` (dev/tests): run inline, as ``.delay`` does.
* ``ASYNC_TASKS_ENABLED`` false (the default unless a broker is configured):
  log and skip; no socket is opened.
* otherwise: ``.delay``; any broker/worker error is logged and swallowed.
"""

from __future__ import annotations

import logging
from typing import Any

from django.conf import settings

logger = logging.getLogger(__name__)


def async_tasks_enabled() -> bool:
    return bool(getattr(settings, "ASYNC_TASKS_ENABLED", False))


def safe_delay(task: Any, *args: Any, **kwargs: Any) -> Any:
    """Queue ``task`` without ever raising into the calling request."""
    name = getattr(task, "name", repr(task))
    eager = bool(getattr(settings, "CELERY_TASK_ALWAYS_EAGER", False))
    if not eager and not async_tasks_enabled():
        logger.info(
            "Optional task %s not queued: ASYNC_TASKS_ENABLED is off "
            "(no broker/worker configured).",
            name,
        )
        return None
    try:
        return task.delay(*args, **kwargs)
    except Exception:
        logger.warning(
            "Optional task %s could not be queued or run; continuing without it.",
            name,
            exc_info=True,
        )
        return None
