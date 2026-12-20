from __future__ import annotations

import logging

from apps.assistant import captcha, guard, sessions
from apps.assistant.permissions import AssistantGate
from apps.assistant.serializers import ChatRequestSerializer, VerifyRequestSerializer
from apps.assistant.services.chat_completion import run_assistant_turn
from apps.assistant.stories import all_stories, story_summary
from apps.assistant.throttles import (
    AssistantBurstThrottle,
    AssistantDailyThrottle,
    AssistantGlobalDailyThrottle,
    AssistantSessionThrottle,
    AssistantSubnetThrottle,
)
from apps.heritage_data.client_ip import get_client_ip
from apps.heritage_data.throttles import AnonOrTrustedServerRateThrottle
from django.core.exceptions import ImproperlyConfigured
from openai import (
    APIConnectionError,
    APIError,
    APITimeoutError,
    AuthenticationError,
    BadRequestError,
    RateLimitError,
)
from rest_framework import status
from rest_framework.decorators import (
    api_view,
    parser_classes,
    permission_classes,
    throttle_classes,
)
from rest_framework.parsers import JSONParser
from rest_framework.permissions import AllowAny
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle

logger = logging.getLogger(__name__)

_UNAVAILABLE = "The assistant is temporarily unavailable. Please try again."


def _authenticated(request: Request) -> bool:
    user = getattr(request, "user", None)
    return bool(user and user.is_authenticated)


def _gate(serializer_class=None):
    """Attach the pre-throttle gate, and the schema it should enforce, to a view."""

    def wrap(view):
        view.cls.gate_serializer = serializer_class
        return view

    return wrap


@_gate(ChatRequestSerializer)
@api_view(["POST"])
@parser_classes([JSONParser])
@permission_classes([AssistantGate])
@throttle_classes(
    [
        # Replacing throttle_classes drops the project defaults, so keep them.
        AnonOrTrustedServerRateThrottle,
        UserRateThrottle,
        AssistantBurstThrottle,
        AssistantDailyThrottle,
        AssistantSubnetThrottle,
        AssistantSessionThrottle,
        AssistantGlobalDailyThrottle,
    ]
)
def chat_completion(request: Request) -> Response:
    data = request.assistant_data
    session: sessions.Session = request.assistant_session
    authenticated = _authenticated(request)
    text_in = data["message"]
    messages = [*session.history, {"role": "user", "content": text_in}]
    try:
        r = run_assistant_turn(
            messages,
            authenticated=authenticated,
            story=data.get("story"),
            surface=(data.get("context") or {}).get("surface"),
        )
    except ImproperlyConfigured:
        logger.error("Assistant is not configured (missing key or model id)")
        return Response(
            {"code": "assistant_unavailable", "detail": _UNAVAILABLE},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    except RateLimitError as e:
        logger.warning("Assistant provider rate limited: %s", type(e).__name__)
        return Response(
            {
                "code": "assistant_busy",
                "detail": "The assistant is busy. Please try again in a few moments.",
            },
            status=status.HTTP_429_TOO_MANY_REQUESTS,
        )
    except (AuthenticationError, BadRequestError) as e:
        logger.warning("Assistant provider config error: %s", type(e).__name__)
        return Response(
            {"code": "assistant_unavailable", "detail": _UNAVAILABLE},
            status=status.HTTP_502_BAD_GATEWAY,
        )
    except (APIConnectionError, APITimeoutError, APIError, RuntimeError) as e:
        logger.warning("Assistant provider error: %s", type(e).__name__)
        return Response(
            {"code": "assistant_unavailable", "detail": _UNAVAILABLE},
            status=status.HTTP_502_BAD_GATEWAY,
        )
    except Exception:  # noqa: BLE001
        logger.exception("Assistant failure")
        return Response(
            {"code": "assistant_unavailable", "detail": _UNAVAILABLE},
            status=status.HTTP_502_BAD_GATEWAY,
        )

    guard.record_spend(r.usage)
    if r.route_miss:
        sessions.add_risk(session, 1)
    sessions.commit_turn(session, text_in, r.text)

    actions = []
    if r.route:
        actions.append(
            {
                "type": "navigate",
                "route_id": r.route.route_id,
                "params": dict(r.route.params),
                "path": r.route.path,
                "label": r.route.label,
            }
        )
    for anchor in r.highlights:
        actions.append(
            {"type": "highlight", "anchor_id": anchor.anchor_id, "label": anchor.label}
        )
    if r.story_offer:
        # The visitor decides: the widget shows a button, nothing starts on its own.
        actions.append(
            {
                "type": "story_offer",
                "story_id": r.story_offer.story_id,
                "title": r.story_offer.title,
                "steps": len(r.story_offer.steps),
            }
        )
    body = {
        "message": {"role": "assistant", "content": r.text},
        "actions": actions,
        # Kept while the widgets move to `actions`.
        "nav": r.route.path if r.route else None,
        "sources": r.sources,
        "session": {"remaining": sessions.remaining(session)},
    }
    if r.story:
        body["story"] = r.story
    return Response(body)


@api_view(["POST"])
@parser_classes([JSONParser])
@permission_classes([AssistantGate])
def create_session(request: Request) -> Response:
    token = sessions.create_session(
        ip=get_client_ip(request),
        authenticated=_authenticated(request),
        has_origin=bool(request.META.get("HTTP_ORIGIN")),
    )
    limit = sessions.limits(_authenticated(request))
    return Response(
        {
            "session": token,
            "expires_in": sessions.SESSION_TTL,
            "remaining": limit["total"],
            "captcha_enabled": captcha.is_configured(),
        },
        status=status.HTTP_201_CREATED,
    )


@_gate(VerifyRequestSerializer)
@api_view(["POST"])
@parser_classes([JSONParser])
@permission_classes([AssistantGate])
def verify_captcha(request: Request) -> Response:
    session = sessions.load_session(sessions.token_from_request(request))
    attempts = sessions._incr(f"assistant:verify:{session.sid}", 3600)
    if attempts > 5:
        raise sessions.SessionLimited("Too many attempts. Start a new conversation.")
    passed = captcha.verify_token(
        request.assistant_data["token"], get_client_ip(request)
    )
    if not passed:
        return Response(
            {"code": "captcha_failed", "detail": "The check did not pass. Try again."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    sessions.mark_captcha_passed(session)
    return Response({"ok": True})


@api_view(["GET"])
@permission_classes([AllowAny])
def story_list(request: Request) -> Response:
    """The curated stories a visitor can start. Static data, nothing private."""
    response = Response({"stories": [story_summary(s) for s in all_stories()]})
    response["Cache-Control"] = "public, max-age=300"
    return response


@api_view(["GET"])
@permission_classes([AllowAny])
def assistant_status(request: Request) -> Response:
    """Whether the assistant is on for this caller, so widgets can show why not."""
    shared = guard.shared_cache_ok()
    ok, message = guard.availability(authenticated=_authenticated(request))
    return Response({"enabled": bool(ok and shared), "message": message})
