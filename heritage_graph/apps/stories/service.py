"""Telling a story: library first, then build, then save (spec 010 D8, D9).

Order for a request:
1. A saved telling for the same cache key is returned as it is (a model one
   first, then a template one).
2. Otherwise, if a narrator is available (the visitor's own key, else the house
   narrator under its budget), a story is created and chapter 1 is worded.
   Later chapters are worded on demand (``ensure_chapter``).
3. Otherwise the template telling is saved and returned: it never fails.
"""

from __future__ import annotations

import logging
import time
from collections.abc import Callable

from apps.cidoc_data import public_catalog as pc
from apps.stories import grammar, narrate, providers, template, transitions
from apps.stories import plan as planner
from apps.stories.models import Story, StoryChapter
from apps.stories.packet import build_packet, facts_hash
from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.utils import timezone
from django.utils.text import slugify

logger = logging.getLogger(__name__)

LIVE = (Story.Status.DRAFT, Story.Status.PUBLISHED)
LOCK_SECONDS = 60
WAIT_SECONDS = 20
POLL_SECONDS = 0.4


class UnknownSubject(Exception):
    pass


class ChapterBusy(Exception):
    pass


class NoSuchChapter(Exception):
    pass


def prepare(subject_ref: str, lens: str, length: str):
    """``(kind, packet, plan, hash)`` for a published record, without saving."""
    found = pc.resolve(subject_ref)
    if found is None:
        raise UnknownSubject(subject_ref)
    kind, obj = found
    if getattr(obj, "care_labels", None):
        # A record under a TK/CARE label is not narrated; same answer as unknown.
        raise UnknownSubject(subject_ref)
    packet = build_packet(kind, obj, subject_ref)
    the_plan = planner.build_plan(packet, lens, length)
    return kind, packet, the_plan, facts_hash(packet)


def _slug(label: str, lens: str, length: str, digest: str, version: str) -> str:
    base = slugify(label)[:80] or "story"
    tag = "t" if version == template.PROMPT_VERSION else "m"
    return f"{base}-{lens}-{length}-{tag}{digest[:6]}"


def find_live(subject_ref, lens, length, digest, version):
    return Story.objects.filter(
        subject_ref=subject_ref,
        lens=lens,
        length=length,
        facts_hash=digest,
        prompt_version=version,
        status__in=LIVE,
    ).first()


def _store_chapter(
    story: Story, c: dict, narrator: str, model: str = ""
) -> StoryChapter:
    obj, _ = StoryChapter.objects.get_or_create(
        story=story,
        order=c["order"],
        defaults={
            "title": c["title"],
            "beat": c["beat"],
            "question": c["question"],
            "segments": c["segments"],
            "spoken_text": c["spoken_text"],
            "narrator": narrator,
            "model": model,
        },
    )
    return obj


def _create(subject_ref, packet, the_plan, digest, version, narrator, **extra) -> Story:
    subject = packet["subject"]
    lens, length = the_plan["lens"], the_plan["length"]
    return Story.objects.create(
        slug=_slug(subject["label"], lens, length, digest, version),
        subject_ref=subject_ref,
        subject_label=subject["label"],
        subject_class=subject["class"],
        subject_category=subject["category"],
        cover=subject["image"],
        lens=lens,
        length=length,
        plan=the_plan,
        packet=packet,
        facts_hash=digest,
        fact_ids=[f["id"] for f in packet["facts"]],
        prompt_version=version,
        narrator=narrator,
        status=Story.Status.PUBLISHED,
        **extra,
    )


def _stale_older(story: Story) -> None:
    """A telling of changed facts supersedes the older live ones."""
    for old in Story.objects.filter(
        subject_ref=story.subject_ref,
        lens=story.lens,
        length=story.length,
        prompt_version=story.prompt_version,
        status=Story.Status.PUBLISHED,
    ).exclude(pk=story.pk):
        transitions.mark_stale(old)


def tell(
    subject_ref: str,
    lens: str = "default",
    length: str = grammar.DEFAULT_LENGTH,
    *,
    parent: Story | None = None,
    via_predicate: str = "",
    user=None,
    byok: narrate.Narrator | None = None,
    before_call: Callable[[], None] | None = None,
    narrator: narrate.Narrator | None = None,
    template_only: bool = False,
) -> tuple[Story, bool]:
    """``(story, created)``. A saved telling is returned as it is.

    Raises ``providers.NarratorError`` when the visitor's own key fails, so
    they hear about it instead of getting a quiet template telling.
    """
    _kind, packet, the_plan, digest = prepare(subject_ref, lens, length)
    lens, length = the_plan["lens"], the_plan["length"]
    owner = user if user and user.is_authenticated else None

    versions = (
        (template.PROMPT_VERSION,)
        if template_only
        else (narrate.PROMPT_VERSION, template.PROMPT_VERSION)
    )
    for version in versions:
        hit = find_live(subject_ref, lens, length, digest, version)
        if hit is not None:
            return hit, False
        if version == narrate.PROMPT_VERSION:
            narrator = narrator or byok or narrate.house_narrator()
            if narrator is not None and the_plan["beats"]:
                made = _tell_once(
                    subject_ref,
                    packet,
                    the_plan,
                    digest,
                    narrator,
                    parent,
                    via_predicate,
                    owner,
                    before_call,
                )
                if made is not None:
                    return made
    return _tell_template(
        subject_ref, packet, the_plan, digest, parent, via_predicate, owner
    )


def _tell_lock_key(subject_ref, the_plan, digest) -> str:
    return (
        f"story:lock:tell:{subject_ref}:{the_plan['lens']}:{the_plan['length']}"
        f":{digest[:16]}:{narrate.PROMPT_VERSION}"
    )


def _told_meanwhile(subject_ref, the_plan, digest, since) -> Story | None:
    """A telling a concurrent request saved since ``since``: model or template."""
    for version in (narrate.PROMPT_VERSION, template.PROMPT_VERSION):
        hit = find_live(
            subject_ref, the_plan["lens"], the_plan["length"], digest, version
        )
        if hit is not None and (
            version == narrate.PROMPT_VERSION or hit.created_at >= since
        ):
            return hit
    return None


def _tell_once(subject_ref, packet, the_plan, digest, narrator, *rest):
    """One model generation per cache key at a time (spec 010 D8 point 8).

    A Redis lock on the key makes concurrent first requests wait for the one that
    holds it, then read its telling from the library. If the shared cache cannot
    be reached the house narrator does not call a model (the telling falls to the
    template, as the assistant does); a visitor's own key goes ahead unlocked,
    since the cost is theirs.
    """
    lock = _tell_lock_key(subject_ref, the_plan, digest)
    deadline = time.monotonic() + WAIT_SECONDS
    since = timezone.now()
    held = False
    while True:
        try:
            held = bool(cache.add(lock, 1, LOCK_SECONDS))
        except Exception:  # noqa: BLE001 - Redis unreachable
            logger.warning("story lock unavailable: shared cache not reachable")
            if narrator.kind == "house":
                return None
            break
        if held:
            break
        time.sleep(POLL_SECONDS)
        hit = _told_meanwhile(subject_ref, the_plan, digest, since)
        if hit is not None:
            return hit, False
        if time.monotonic() >= deadline:
            raise ChapterBusy(subject_ref)
    try:
        hit = find_live(
            subject_ref,
            the_plan["lens"],
            the_plan["length"],
            digest,
            narrate.PROMPT_VERSION,
        )
        if hit is not None:
            return hit, False
        return _tell_with_model(subject_ref, packet, the_plan, digest, narrator, *rest)
    finally:
        if held:
            try:
                cache.delete(lock)
            except Exception:  # noqa: BLE001
                logger.warning("story lock not released; it will expire")


def _tell_with_model(
    subject_ref,
    packet,
    the_plan,
    digest,
    narrator,
    parent,
    via_predicate,
    owner,
    before_call,
):
    try:
        with transaction.atomic():
            story = _create(
                subject_ref,
                packet,
                the_plan,
                digest,
                narrate.PROMPT_VERSION,
                narrator.kind,
                provider=narrator.provider,
                model=narrator.model,
                parent=parent,
                via_predicate=via_predicate,
                created_by=owner,
            )
            _write_chapter(story, 1, narrator, before_call)
            _stale_older(story)
    except IntegrityError:
        winner = find_live(
            subject_ref,
            the_plan["lens"],
            the_plan["length"],
            digest,
            narrate.PROMPT_VERSION,
        )
        return (winner, False) if winner else None
    except providers.NarratorError as exc:
        if narrator.kind == "byok":
            raise
        logger.info("house narrator failed code=%s; telling by template", exc.code)
        return None
    return story, True


def _tell_template(subject_ref, packet, the_plan, digest, parent, via_predicate, owner):
    version = template.PROMPT_VERSION
    chapters = template.tell(packet, the_plan)
    try:
        with transaction.atomic():
            story = _create(
                subject_ref,
                packet,
                the_plan,
                digest,
                version,
                template.NARRATOR,
                parent=parent,
                via_predicate=via_predicate,
                created_by=owner,
            )
            for c in chapters:
                _store_chapter(story, c, template.NARRATOR)
            _stale_older(story)
    except IntegrityError:
        winner = find_live(
            subject_ref, the_plan["lens"], the_plan["length"], digest, version
        )
        if winner is None:
            raise
        return winner, False
    return story, True


def _write_chapter(story: Story, n: int, narrator, before_call) -> StoryChapter:
    result = narrate.generate_chapter(
        story.packet, story.plan, n - 1, narrator, before_call
    )
    story.tokens_in += result.tokens_in
    story.tokens_out += result.tokens_out
    story.cost_usd = float(story.cost_usd) + result.cost
    story.save(update_fields=["tokens_in", "tokens_out", "cost_usd", "updated_at"])
    return _store_chapter(story, result.chapter, result.narrator, result.model)


def ensure_chapter(
    story: Story,
    n: int,
    *,
    byok: narrate.Narrator | None = None,
    before_call: Callable[[], None] | None = None,
) -> tuple[dict, bool]:
    """``(chapter, saved)``. Idempotent; one generation per chapter at a time."""
    total = len(story.plan.get("beats", []))
    if not 1 <= n <= total:
        raise NoSuchChapter(n)
    existing = story.chapters.filter(order=n).first()
    if existing:
        return _chapter_dict(existing), True

    narrator = None
    if story.narrator != Story.Narrator.TEMPLATE:
        within_cap = n <= narrate.HOUSE_CHAPTER_CAP or byok is not None
        narrator = byok or (narrate.house_narrator() if within_cap else None)
    if narrator is None:
        # Budget spent or no key: the template chapter, shown but not saved,
        # so the library is not stuck with it once the budget returns.
        chapter = narrate.template_chapter(story.packet, story.plan, n - 1)
        return {**chapter, "narrator": template.NARRATOR, "model": ""}, False

    lock = f"story:lock:{story.pk}:{n}"
    if not cache.add(lock, 1, LOCK_SECONDS):
        deadline = time.monotonic() + WAIT_SECONDS
        while time.monotonic() < deadline:
            time.sleep(0.4)
            done = story.chapters.filter(order=n).first()
            if done:
                return _chapter_dict(done), True
        raise ChapterBusy(n)
    try:
        existing = story.chapters.filter(order=n).first()
        if existing:
            return _chapter_dict(existing), True
        before = float(story.cost_usd)
        saved = _chapter_dict(_write_chapter(story, n, narrator, before_call))
        # What this request cost, for a visitor's own spending ceiling.
        saved["cost_usd"] = round(float(story.cost_usd) - before, 6)
        return saved, True
    finally:
        cache.delete(lock)


def _chapter_dict(ch: StoryChapter) -> dict:
    return {
        "order": ch.order,
        "title": ch.title,
        "beat": ch.beat,
        "question": ch.question,
        "segments": ch.segments,
        "spoken_text": ch.spoken_text,
        "narrator": ch.narrator,
        "model": ch.model,
    }


def opening_line(parent: Story | None, child: Story, via_predicate: str) -> str:
    """ "You heard that X commissioned Y. This is the story of Y." Not saved."""
    if parent is None or not via_predicate:
        return ""
    rel = grammar.relation(via_predicate)
    if rel is None:
        return ""
    for f in parent.packet.get("facts", []):
        if (
            grammar.canonical(f["p"]) == grammar.canonical(via_predicate)
            and f.get("o") == child.subject_ref
        ):
            if f["dir"] == "out":
                head = f"{parent.subject_label} {rel['phrase']} {child.subject_label}"
            else:
                head = f"{child.subject_label} {rel['phrase']} {parent.subject_label}"
            return f"You heard that {head}. This is the story of {child.subject_label}."
    return ""
