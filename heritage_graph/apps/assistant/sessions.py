"""Anonymous chat sessions: signed ID, server-held history, limits and risk.

IP limits alone punish visitors who share an address and do nothing against
rotation. A session gives each conversation its own budget; session creation is
itself limited per IP and per subnet, so rotating sessions is bounded by
rotating networks, and the global spend caps bound the rest.

Counters key on an HMAC of the address with a salt that changes daily, so the
cache never holds a raw IP and the keys cannot be reversed or linked across
days.
"""

from __future__ import annotations

import hashlib
import hmac
import ipaddress
import os
import time
import uuid
from dataclasses import dataclass, field

from django.conf import settings
from django.core import signing
from django.core.cache import cache
from rest_framework import status
from rest_framework.exceptions import APIException

SALT = "assistant.session.v1"
SESSION_TTL = 2 * 3600
MAX_HISTORY = 12  # messages (user + assistant) kept per session
HEADER = "HTTP_X_HG_CHAT_SESSION"


class AssistantAPIError(APIException):
    """An error with a stable machine-readable ``code`` next to ``detail``."""

    code = "error"
    message = "Request failed."

    def __init__(self, message: str | None = None):
        super().__init__({"code": self.code, "detail": message or self.message})


class SessionRequired(AssistantAPIError):
    status_code = status.HTTP_401_UNAUTHORIZED
    code = "session_required"
    message = "Start a new conversation to continue."


class SessionLimited(AssistantAPIError):
    status_code = status.HTTP_429_TOO_MANY_REQUESTS
    code = "session_limit"
    message = "Too many messages. Please wait a moment."


class CaptchaRequired(AssistantAPIError):
    status_code = status.HTTP_428_PRECONDITION_REQUIRED
    code = "captcha_required"
    message = "Please complete the check to continue."


class Unavailable(AssistantAPIError):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    code = "assistant_unavailable"
    message = "The assistant is unavailable right now."


def _int_env(name: str, default: int) -> int:
    try:
        return int((os.environ.get(name) or "").strip() or default)
    except ValueError:
        return default


def limits(authenticated: bool) -> dict[str, int]:
    if authenticated:
        return {
            "per_minute": _int_env("ASSISTANT_SESSION_USER_PER_MIN", 12),
            "total": _int_env("ASSISTANT_SESSION_USER_TOTAL", 100),
        }
    return {
        "per_minute": _int_env("ASSISTANT_SESSION_ANON_PER_MIN", 6),
        "total": _int_env("ASSISTANT_SESSION_ANON_TOTAL", 30),
    }


# --- address hashing -----------------------------------------------------


def _salt() -> bytes:
    day = time.strftime("%Y%m%d", time.gmtime())
    return f"{settings.SECRET_KEY}:assistant:{day}".encode()


def ident_hash(value: str) -> str:
    return hmac.new(_salt(), value.encode(), hashlib.sha256).hexdigest()[:24]


def subnet_of(ip: str) -> str:
    """/24 for IPv4, /64 for IPv6. Unparseable input is its own bucket."""
    try:
        addr = ipaddress.ip_address(ip)
    except ValueError:
        return ip
    prefix = 24 if addr.version == 4 else 64
    return str(ipaddress.ip_network(f"{addr}/{prefix}", strict=False))


def _incr(key: str, ttl: int) -> int:
    cache.add(key, 0, ttl)
    try:
        return cache.incr(key)
    except ValueError:
        cache.set(key, 1, ttl)
        return 1


# --- session state -------------------------------------------------------


@dataclass
class Session:
    sid: str
    authenticated: bool
    count: int = 0
    risk: int = 0
    captcha_until: float = 0.0
    captcha_left: int = 0
    history: list[dict[str, str]] = field(default_factory=list)

    def captcha_valid(self) -> bool:
        return self.captcha_left > 0 and time.time() < self.captcha_until


def _key(sid: str) -> str:
    return f"assistant:sess:{sid}"


def _save(s: Session) -> None:
    cache.set(
        _key(s.sid),
        {
            "auth": s.authenticated,
            "count": s.count,
            "risk": s.risk,
            "captcha_until": s.captcha_until,
            "captcha_left": s.captcha_left,
            "history": s.history,
        },
        SESSION_TTL,
    )


def issue_token(sid: str) -> str:
    return signing.dumps({"sid": sid}, salt=SALT, compress=False)


def create_session(*, ip: str, authenticated: bool, has_origin: bool) -> str:
    """Create a session, enforcing the per-IP and per-subnet creation limits."""
    ip_n = _incr(f"assistant:mk:ip:{ident_hash(ip)}", 3600)
    net_n = _incr(f"assistant:mk:net:{ident_hash(subnet_of(ip))}", 86400)
    if ip_n > _int_env("ASSISTANT_SESSION_CREATE_PER_IP_HOUR", 5):
        raise SessionLimited("Too many new conversations. Please try again later.")
    if net_n > _int_env("ASSISTANT_SESSION_CREATE_PER_NET_DAY", 20):
        raise SessionLimited("Too many new conversations. Please try again later.")

    risk = 0
    if ip_n >= 3:
        risk += 2
    if net_n >= 10:
        risk += 2
    if not has_origin:
        risk += 1
    sid = uuid.uuid4().hex
    _save(Session(sid=sid, authenticated=authenticated, risk=risk))
    return issue_token(sid)


def load_session(token: str | None) -> Session:
    """The session for *token*, or raise SessionRequired."""
    if not token:
        raise SessionRequired()
    try:
        sid = signing.loads(token, salt=SALT, max_age=SESSION_TTL)["sid"]
    except (signing.BadSignature, KeyError, TypeError):
        raise SessionRequired() from None
    raw = cache.get(_key(sid))
    if not isinstance(raw, dict):
        raise SessionRequired()
    return Session(
        sid=sid,
        authenticated=bool(raw.get("auth")),
        count=int(raw.get("count", 0)),
        risk=int(raw.get("risk", 0)),
        captcha_until=float(raw.get("captcha_until", 0)),
        captcha_left=int(raw.get("captcha_left", 0)),
        history=list(raw.get("history", [])),
    )


def token_from_request(request) -> str | None:
    return (request.META.get(HEADER) or "").strip() or None


def add_risk_for_token(token: str | None, points: int) -> None:
    """Best effort: a rejected request from a known session raises its risk."""
    try:
        s = load_session(token)
    except AssistantAPIError:
        return
    s.risk += points
    _save(s)


def add_risk(s: Session, points: int) -> None:
    s.risk += points
    _save(s)


def captcha_threshold() -> int:
    return _int_env("ASSISTANT_CAPTCHA_RISK_THRESHOLD", 4)


def needs_captcha(s: Session) -> bool:
    from apps.assistant import captcha

    return (
        captcha.is_configured()
        and s.risk >= captcha_threshold()
        and not s.captcha_valid()
    )


def mark_captcha_passed(s: Session) -> None:
    s.risk = 0
    s.captcha_until = time.time() + 30 * 60
    s.captcha_left = 20
    _save(s)


def spend_message(s: Session) -> None:
    """Count one accepted message (used after all checks pass)."""
    s.count += 1
    if s.captcha_left > 0:
        s.captcha_left -= 1
    _save(s)


def check_message_limits(s: Session) -> bool:
    """True when the session may send. Counts the per-minute window."""
    lim = limits(s.authenticated)
    if s.count >= lim["total"]:
        return False
    minute = int(time.time() // 60)
    return _incr(f"assistant:smin:{s.sid}:{minute}", 120) <= lim["per_minute"]


def remaining(s: Session) -> int:
    return max(0, limits(s.authenticated)["total"] - s.count)


def note_prompt(text: str) -> int:
    """How often this (normalised) prompt was seen across sessions this hour."""
    norm = " ".join(text.lower().split())
    digest = hashlib.sha256(norm.encode()).hexdigest()[:24]
    return _incr(f"assistant:dup:{digest}", 3600)


def commit_turn(s: Session, user_text: str, reply: str) -> None:
    s.history = [
        *s.history,
        {"role": "user", "content": user_text},
        {"role": "assistant", "content": reply},
    ][-MAX_HISTORY:]
    spend_message(s)


def dup_threshold() -> int:
    return _int_env("ASSISTANT_DUPLICATE_PROMPT_THRESHOLD", 30)
