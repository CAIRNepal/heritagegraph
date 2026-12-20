"""The only place a story's ``status`` changes (spec 010 D9)."""

from __future__ import annotations

from apps.stories.models import Story

S = Story.Status

ALLOWED: dict[str, set[str]] = {
    S.DRAFT: {S.PUBLISHED, S.WITHDRAWN},
    S.PUBLISHED: {S.STALE, S.WITHDRAWN},
    S.STALE: {S.PUBLISHED, S.WITHDRAWN},
    S.WITHDRAWN: set(),
}


class InvalidTransition(Exception):
    pass


def transition(story: Story, to: str) -> Story:
    if to not in ALLOWED.get(story.status, set()):
        msg = f"A {story.status} story cannot become {to}."
        raise InvalidTransition(msg)
    story.status = to
    story.save(update_fields=["status", "updated_at"])
    return story


def publish(story: Story) -> Story:
    return transition(story, S.PUBLISHED)


def mark_stale(story: Story) -> Story:
    return transition(story, S.STALE)


def withdraw(story: Story) -> Story:
    return transition(story, S.WITHDRAWN)
