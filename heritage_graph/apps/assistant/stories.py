"""Curated guided stories for the assistant (spec 008, phase 2).

A story is a short, ordered list of steps kept in ``stories/*.yaml`` and
reviewed like any other content. The model never invents the path: each step
names a registered ``route_id`` and a search ``query``. At run time the server
retrieves the published records for that query, and the model only words the
narration from those excerpts. A step therefore holds no facts of its own, so a
story cannot go stale or contradict the graph; if a record is not published,
the step says so instead of guessing.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import yaml
from apps.assistant.anchors import resolve_anchor
from apps.assistant.routes import Route, resolve_route
from django.core.exceptions import ImproperlyConfigured

STORIES_DIR = Path(__file__).resolve().parent / "stories"

_ID_RE = re.compile(r"^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$")
MAX_STEPS = 12
MAX_ANGLES = 4


@dataclass(frozen=True, slots=True)
class StoryStep:
    title: str
    route: Route
    query: str
    angles: tuple[str, ...]
    # Page elements to point at on the record page; registry ids, checked at load.
    anchors: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class Story:
    story_id: str
    title: str
    summary: str
    steps: tuple[StoryStep, ...]

    def step(self, number: int) -> StoryStep | None:
        """Step *number*, counting from 1, or None when out of range."""
        if 1 <= number <= len(self.steps):
            return self.steps[number - 1]
        return None


def _text(value: object, where: str, *, limit: int) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ImproperlyConfigured(f"{where} must be a non-empty string")
    text = " ".join(value.split())
    if len(text) > limit:
        raise ImproperlyConfigured(f"{where} is longer than {limit} characters")
    return text


def _parse_step(raw: object, where: str) -> StoryStep:
    if not isinstance(raw, dict):
        raise ImproperlyConfigured(f"{where} must be a mapping")
    unknown = set(raw) - {"title", "route_id", "query", "angles", "anchors"}
    if unknown:
        raise ImproperlyConfigured(f"{where} has unknown keys: {sorted(unknown)}")
    route = resolve_route(raw.get("route_id"))
    if route is None:
        raise ImproperlyConfigured(f"{where} names an unregistered route_id")
    angles = raw.get("angles") or []
    if not isinstance(angles, list) or len(angles) > MAX_ANGLES:
        raise ImproperlyConfigured(
            f"{where} angles must be a list of at most {MAX_ANGLES}"
        )
    anchors = raw.get("anchors") or []
    if not isinstance(anchors, list) or len(anchors) > MAX_ANGLES:
        raise ImproperlyConfigured(
            f"{where} anchors must be a list of at most {MAX_ANGLES}"
        )
    for a in anchors:
        if resolve_anchor(a) is None:
            raise ImproperlyConfigured(f"{where} names an unregistered anchor")
    return StoryStep(
        title=_text(raw.get("title"), f"{where} title", limit=80),
        route=route,
        query=_text(raw.get("query"), f"{where} query", limit=80),
        angles=tuple(_text(a, f"{where} angle", limit=80) for a in angles),
        anchors=tuple(a.strip().lower() for a in anchors),
    )


def parse_story(raw: object, source: str) -> Story:
    """Validate one story document; raise ImproperlyConfigured on any problem."""
    if not isinstance(raw, dict):
        raise ImproperlyConfigured(f"{source}: a story must be a mapping")
    unknown = set(raw) - {"id", "title", "summary", "steps"}
    if unknown:
        raise ImproperlyConfigured(f"{source}: unknown keys {sorted(unknown)}")
    story_id = raw.get("id")
    if (
        not isinstance(story_id, str)
        or not _ID_RE.match(story_id)
        or len(story_id) > 60
    ):
        raise ImproperlyConfigured(
            f"{source}: id must be lowercase words joined by hyphens"
        )
    steps = raw.get("steps")
    if not isinstance(steps, list) or not 1 <= len(steps) <= MAX_STEPS:
        raise ImproperlyConfigured(
            f"{source}: steps must be a list of 1 to {MAX_STEPS}"
        )
    return Story(
        story_id=story_id,
        title=_text(raw.get("title"), f"{source} title", limit=80),
        summary=_text(raw.get("summary"), f"{source} summary", limit=240),
        steps=tuple(
            _parse_step(s, f"{source} step {i}") for i, s in enumerate(steps, 1)
        ),
    )


def load_stories(directory: Path = STORIES_DIR) -> dict[str, Story]:
    """Read and validate every ``*.yaml`` story under *directory*."""
    out: dict[str, Story] = {}
    for path in sorted(directory.glob("*.yaml")):
        story = parse_story(yaml.safe_load(path.read_text(encoding="utf-8")), path.name)
        if story.story_id in out:
            raise ImproperlyConfigured(
                f"{path.name}: duplicate story id {story.story_id!r}"
            )
        out[story.story_id] = story
    return out


@lru_cache(maxsize=1)
def _registry() -> dict[str, Story]:
    return load_stories()


def get_story(story_id: str | None) -> Story | None:
    """The registered story for *story_id*, or None for anything else."""
    if not story_id or not isinstance(story_id, str):
        return None
    return _registry().get(story_id.strip().lower())


def all_stories() -> list[Story]:
    return list(_registry().values())


def story_menu() -> str:
    """The story list shown to the model, one line per story."""
    return "\n".join(f"- {s.story_id}: {s.title}. {s.summary}" for s in all_stories())


def story_summary(story: Story) -> dict:
    """The public description of a story: nothing but what is in the registry."""
    return {
        "id": story.story_id,
        "title": story.title,
        "summary": story.summary,
        "steps": [{"title": s.title, "label": s.route.label} for s in story.steps],
    }
