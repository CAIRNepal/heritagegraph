"""Story endpoints (spec 010 API). Reads are public and published-only.

Anything that can call a model (``tell``, ``chapters``, ``narrator/check``) runs
the assistant's per-caller, subnet and global throttles first, and the house
narrator also answers to the assistant kill switch and its own daily budget
(``budget.py``). A visitor's key arrives in ``X-HG-Narrator-Key``, is used for
one call and is never stored, logged or returned.
"""

from __future__ import annotations

import logging

from apps.assistant import throttles as at
from apps.stories import budget, narrate, providers, service, template, transitions
from apps.stories.models import Story
from apps.stories.permissions import CanWithdrawStory
from apps.stories.serializers import (
    ChapterRequestSerializer,
    NarratorChoiceSerializer,
    StoryDetailSerializer,
    StoryQuerySerializer,
    StorySummarySerializer,
    TellSerializer,
)
from django.core.cache import cache
from django.db.models import F, Q
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.exceptions import Throttled
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle

logger = logging.getLogger(__name__)

VISIBLE = (Story.Status.PUBLISHED, Story.Status.STALE)
CATEGORIES = {"monuments", "festivals", "deities", "persons", "guthis", "rituals"}
KEY_HEADER = "HTTP_X_HG_NARRATOR_KEY"
NOT_FOUND = {"detail": "No published record has that reference."}
MODEL_THROTTLES = (
    at.AssistantBurstThrottle,
    at.AssistantDailyThrottle,
    at.AssistantSubnetThrottle,
    at.AssistantGlobalDailyThrottle,
)


class TellThrottle(ScopedRateThrottle):
    scope_name = "story_tell"

    def __init__(self):
        super().__init__()

    def allow_request(self, request, view):
        view.throttle_scope = self.scope_name
        return super().allow_request(request, view)


class PlayedThrottle(TellThrottle):
    scope_name = "story_played"


def _before_model_call(request, view):
    """A callable that applies the model-call throttles before a model call."""

    def run() -> None:
        for cls in MODEL_THROTTLES:
            t = cls()
            if not t.allow_request(request, view):
                raise Throttled(wait=t.wait())

    return run


def _byok(
    request, choice: dict | None, spend: dict | None = None
) -> narrate.Narrator | None:
    key = (request.META.get(KEY_HEADER) or "").strip()
    if not key:
        return None
    if len(key) > 400 or not key.isprintable():
        raise providers.NarratorError("bad_key")
    choice = choice or {}
    provider, model = providers.validate_choice(
        choice.get("provider", ""), choice.get("model", "")
    )
    spend = spend or {}
    return narrate.Narrator(
        "byok",
        provider,
        model,
        key,
        ceiling_usd=spend.get("ceiling_usd"),
        spent_usd=spend.get("spent_usd", 0.0),
    )


def _narrator_error(exc: providers.NarratorError) -> Response:
    code = {
        "busy": 429,
        "bad_key": 401,
        "no_credit": 402,
        "ceiling": 402,
        "bad_model": 400,
    }.get(exc.code, 502)
    return Response({"code": exc.code, "detail": exc.message, **exc.extra}, status=code)


def _visible():
    return Story.objects.filter(status__in=VISIBLE).prefetch_related("chapters")


@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def story_list(request):
    qs = _visible()
    category = request.query_params.get("category", "")
    if category in CATEGORIES:
        qs = qs.filter(subject_category=category)
    length = request.query_params.get("length", "")
    if length:
        qs = qs.filter(length=length)
    lens = request.query_params.get("lens", "")
    if lens:
        qs = qs.filter(lens=lens)
    q = request.query_params.get("q", "").strip()[:80]
    if q:
        qs = qs.filter(Q(subject_label__icontains=q))
    qs = qs.order_by("-play_count", "-created_at")[:60]
    response = Response({"results": StorySummarySerializer(qs, many=True).data})
    response["Cache-Control"] = "public, max-age=60"
    return response


@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def story_detail(request, slug):
    story = _visible().filter(slug=slug).first()
    if story is None:
        return Response({"detail": "No such story."}, status=status.HTTP_404_NOT_FOUND)
    return Response(StoryDetailSerializer(story).data)


@api_view(["POST"])
@permission_classes([permissions.AllowAny])
@throttle_classes([TellThrottle])
def story_tell(request):
    s = TellSerializer(data=request.data)
    s.is_valid(raise_exception=True)
    d = s.validated_data
    parent = _visible().filter(slug=d["parent"]).first() if d.get("parent") else None
    choice = d.get("narrator") or {}
    template_only = choice.get("provider") == "template"
    try:
        byok = None if template_only else _byok(request, choice, d)
        story, created = service.tell(
            d["subject_ref"],
            d["lens"],
            d["length"],
            parent=parent,
            via_predicate=d.get("via_predicate", ""),
            user=request.user,
            byok=byok,
            before_call=_before_model_call(request, story_tell),
            template_only=template_only,
        )
    except service.UnknownSubject:
        return Response(NOT_FOUND, status=status.HTTP_404_NOT_FOUND)
    except service.ChapterBusy:
        return Response(
            {"detail": "That story is being told. Try again in a moment."},
            status=status.HTTP_409_CONFLICT,
        )
    except providers.NarratorError as exc:
        return _narrator_error(exc)
    story = _visible().filter(pk=story.pk).first() or story
    body = StoryDetailSerializer(story).data
    body["opening"] = service.opening_line(parent, story, d.get("via_predicate", ""))
    # What this request cost (only when it created the telling), for the ceiling.
    body["cost_usd"] = float(story.cost_usd) if created else 0.0
    return Response(
        body, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK
    )


@api_view(["POST"])
@permission_classes([permissions.AllowAny])
@throttle_classes([TellThrottle])
def story_chapter(request, slug, n):
    story = _visible().filter(slug=slug).first()
    if story is None:
        return Response({"detail": "No such story."}, status=status.HTTP_404_NOT_FOUND)
    try:
        body = ChapterRequestSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        spend = body.validated_data
        byok = _byok(request, spend.get("narrator"), spend)
        chapter, saved = service.ensure_chapter(
            story,
            n,
            byok=byok,
            before_call=_before_model_call(request, story_chapter),
        )
    except service.NoSuchChapter:
        return Response(
            {"detail": "No such chapter."}, status=status.HTTP_404_NOT_FOUND
        )
    except service.ChapterBusy:
        return Response(
            {"detail": "That chapter is being told. Try again in a moment."},
            status=status.HTTP_409_CONFLICT,
        )
    except providers.NarratorError as exc:
        return _narrator_error(exc)
    return Response({"chapter": chapter, "saved": saved})


@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def story_plan(request):
    s = StoryQuerySerializer(data=request.query_params)
    s.is_valid(raise_exception=True)
    d = s.validated_data
    try:
        _kind, packet, the_plan, digest = service.prepare(
            d["subject_ref"], d["lens"], d["length"]
        )
    except service.UnknownSubject:
        return Response(NOT_FOUND, status=status.HTTP_404_NOT_FOUND)
    return Response(
        {
            "plan": the_plan,
            "packet": packet,
            "facts_hash": digest,
            # The plain telling: the fallback for a chapter a model cannot word.
            "template": template.tell(packet, the_plan),
            # For tellings made in the visitor's browser (spec 010 D12).
            "prompt": {
                "version": narrate.PROMPT_VERSION,
                "system": narrate.SYSTEM_PROMPT,
                "lens_note": narrate.lens_note(the_plan["lens"]),
                "max_tokens": narrate.MAX_CHAPTER_TOKENS,
            },
        }
    )


@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def provider_list(request):
    ok, why = budget.house_state()
    house_ready = ok and providers.house_config() is not None
    body = {
        "house": {
            "available": house_ready,
            "reason": ""
            if house_ready
            else (why or "The house narrator is not set up."),
        },
        "providers": [
            {
                "id": pid,
                "name": p["name"],
                "default_model": p["default_model"],
                "price": providers.price_for(p["default_model"]),
            }
            for pid, p in providers.registry().items()
        ],
        "pricing_note": "Prices are estimates in USD per million tokens.",
    }
    response = Response(body)
    response["Cache-Control"] = "no-store"
    return response


@api_view(["POST"])
@permission_classes([permissions.AllowAny])
@throttle_classes([TellThrottle])
def narrator_check(request):
    s = NarratorChoiceSerializer(data=request.data)
    s.is_valid(raise_exception=True)
    key = (request.META.get(KEY_HEADER) or "").strip()
    if not key or len(key) > 400 or not key.isprintable():
        return _narrator_error(providers.NarratorError("bad_key"))
    try:
        for cls in MODEL_THROTTLES:
            t = cls()
            if not t.allow_request(request, narrator_check):
                raise Throttled(wait=t.wait())
        provider, _model = providers.validate_choice(s.validated_data["provider"], "")
        models = providers.list_models(provider, key)
    except providers.NarratorError as exc:
        return _narrator_error(exc)
    default = providers.registry()[provider]["default_model"]
    return Response(
        {
            "provider": provider,
            "default_model": default,
            "estimate_per_story_usd": round(
                providers.cost_usd(default, 5 * 700, 5 * 250), 4
            ),
            "models": [{"id": m, "price": providers.price_for(m)} for m in models[:60]],
        }
    )


@api_view(["POST"])
@permission_classes([CanWithdrawStory])
def story_withdraw(request, slug):
    story = Story.objects.filter(slug=slug).first()
    if story is None:
        return Response({"detail": "No such story."}, status=status.HTTP_404_NOT_FOUND)
    try:
        transitions.withdraw(story)
    except transitions.InvalidTransition as exc:
        return Response({"detail": str(exc)}, status=status.HTTP_409_CONFLICT)
    return Response({"slug": story.slug, "status": story.status})


def _first_play_today(request, slug: str) -> bool:
    """True once per caller (IP, hashed) per story per day.

    If the shared cache cannot be reached the play is not counted.
    """
    from apps.assistant.sessions import ident_hash
    from apps.heritage_data.client_ip import get_client_ip

    who = ident_hash(get_client_ip(request))
    key = f"story:played:{timezone.now():%Y%m%d}:{slug}:{who}"
    try:
        return bool(cache.add(key, 1, 26 * 3600))
    except Exception:  # noqa: BLE001 - Redis unreachable
        logger.warning("play count skipped: shared cache not reachable")
        return False


@api_view(["POST"])
@permission_classes([permissions.AllowAny])
@throttle_classes([PlayedThrottle])
def story_played(request, slug):
    """Count a play: throttled, and once per caller per story per day.

    A repeat answers 204 like a first play, so a script learns nothing.
    """
    visible = Story.objects.filter(slug=slug, status__in=VISIBLE)
    if not visible.exists():
        return Response(status=status.HTTP_404_NOT_FOUND)
    if _first_play_today(request, slug):
        visible.update(play_count=F("play_count") + 1)
    return Response(status=status.HTTP_204_NO_CONTENT)
