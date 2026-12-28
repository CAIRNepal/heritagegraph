"""Machine translation, used only to draft a suggestion for a reviewer.

The result is never published directly. It goes through the same review as a
human suggestion (``transitions.accept``).

Configure with ``MACHINE_TRANSLATION_MODEL`` (an OpenRouter model id) and the
``OPENROUTER_API_KEY`` the assistant already uses. With no model set, machine
translation is unavailable and the endpoint answers 503.
"""

from __future__ import annotations

import logging

import languages
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured

logger = logging.getLogger(__name__)

MAX_SOURCE_CHARS = 4000


class MachineTranslationUnavailable(Exception):
    """No engine is configured, or the engine failed."""


def engine_name() -> str:
    return (getattr(settings, "MACHINE_TRANSLATION_MODEL", "") or "").strip()


def is_configured() -> bool:
    return bool(engine_name())


def _system_prompt(source: str, target: str) -> str:
    src = languages.get(source)
    dst = languages.get(target)
    return (
        "You translate short texts from a cultural heritage knowledge graph "
        f"from {src.name if src else source} to {dst.name if dst else target}. "
        "Keep proper names of places, deities, people and monuments as they are "
        "written in the source unless the target language has a well-established "
        "form. Do not add, explain or omit anything. Reply with the translation "
        "only, with no quotation marks or commentary."
    )


def translate(text: str, source: str, target: str) -> tuple[str, str]:
    """``(translation, engine)`` or raise ``MachineTranslationUnavailable``."""
    model = engine_name()
    if not model:
        raise MachineTranslationUnavailable("Machine translation is not configured.")
    text = text.strip()
    if not text or len(text) > MAX_SOURCE_CHARS:
        raise ValueError(f"Text must be 1 to {MAX_SOURCE_CHARS} characters.")

    from apps.assistant.services.openrouter import openrouter_chat_completion

    try:
        out, _usage = openrouter_chat_completion(
            model=model,
            system=_system_prompt(source, target),
            user_assistant_messages=[{"role": "user", "content": text}],
            max_tokens=min(2000, 2 * len(text) + 200),
            temperature=0.1,
        )
    except ImproperlyConfigured as exc:
        raise MachineTranslationUnavailable(str(exc)) from exc
    except Exception as exc:  # network, quota, empty answer
        logger.warning("Machine translation failed: %s", type(exc).__name__)
        raise MachineTranslationUnavailable("The translation service did not answer.") from exc
    return out.strip(), model
