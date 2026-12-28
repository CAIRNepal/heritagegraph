"""Nightly upkeep (spec 010 D8 points 2 and 10).

``refresh_stories`` keeps the library honest: a story whose facts changed is
marked stale (it keeps playing, labelled, until someone asks again), and a story
whose record is no longer published or is now under a care label is withdrawn,
because the saved packet still holds that record's facts.

``pretell`` words the most played and the newest published records with the house
narrator under its own monthly cap, so most visitors never trigger a call.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass

from apps.cidoc_data import public_catalog as pc
from apps.stories import narrate, service, transitions
from apps.stories.models import Story
from django.db.models import Sum

logger = logging.getLogger(__name__)


@dataclass
class RefreshReport:
    checked: int = 0
    stale: int = 0
    withdrawn: int = 0


def refresh_stories() -> RefreshReport:
    report = RefreshReport()
    live = Story.objects.filter(status=Story.Status.PUBLISHED)
    for story in live.iterator():
        report.checked += 1
        try:
            _k, _p, _plan, digest = service.prepare(
                story.subject_ref, story.lens, story.length
            )
        except service.UnknownSubject:
            transitions.withdraw(story)
            report.withdrawn += 1
            continue
        if digest != story.facts_hash:
            transitions.mark_stale(story)
            report.stale += 1
    return report


def _popular_refs(limit: int) -> list[str]:
    """Subjects people already play, most played first.

    The catalog holds no featured flag or view count, so the signal is the
    library's own play counts.
    """
    rows = (
        Story.objects.filter(status__in=(Story.Status.PUBLISHED, Story.Status.STALE))
        .filter(play_count__gt=0)
        .values("subject_ref")
        .annotate(plays=Sum("play_count"))
        .order_by("-plays", "subject_ref")[:limit]
    )
    return [r["subject_ref"] for r in rows]


def _newest_refs(limit: int) -> list[str]:
    """The newest published records, taking turns across catalog kinds."""
    per_kind = []
    for kind in (k for k in pc.KINDS if k.category in pc.STORY_CATEGORIES):
        rows = list(pc.published(kind).order_by("-created_at")[:limit])
        qids = pc.qids_for(kind.model, [o.pk for o in rows])
        per_kind.append([pc.public_id(kind, o.pk, qids.get(str(o.pk))) for o in rows])
    refs: list[str] = []
    for i in range(limit):
        for column in per_kind:
            if i < len(column):
                refs.append(column[i])
    return refs


def pretell_candidates(limit: int) -> list[str]:
    """Most-played subjects first, then the newest, without repeats."""
    seen: dict[str, None] = {}
    for ref in _popular_refs(limit * 2) + _newest_refs(limit * 2):
        seen.setdefault(ref, None)
    return list(seen)


def pretell(limit: int = 20) -> int:
    """Tell up to ``limit`` untold records; returns how many were told."""
    told = 0
    for ref in pretell_candidates(limit):
        if told >= limit:
            break
        narrator = narrate.house_narrator(pretelling=True)
        if narrator is None:
            logger.info("pre-telling stopped: the house budget is spent or off")
            return told
        try:
            story, created = service.tell(ref, narrator=narrator)
        except (service.UnknownSubject, service.ChapterBusy):
            continue
        if created:
            _finish(story, narrator)
            told += 1
    return told


def _finish(story: Story, narrator: narrate.Narrator) -> None:
    """Word the chapters after the first, up to the house cap."""
    total = min(len(story.plan.get("beats", [])), narrate.HOUSE_CHAPTER_CAP)
    for n in range(2, total + 1):
        if narrate.house_narrator(pretelling=True) is None:
            return
        service.ensure_chapter(story, n, byok=narrator)
