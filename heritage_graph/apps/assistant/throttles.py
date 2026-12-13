"""Throttles for the AI assistant, the only endpoint that costs money per call.

Anonymous callers get tighter limits than signed-in users. A per-minute and a
per-day budget apply to each caller, and one global daily bucket caps the total
spend if abuse comes from many IPs at once.
"""

from __future__ import annotations

from rest_framework.throttling import BaseThrottle, SimpleRateThrottle


class _AssistantThrottle(SimpleRateThrottle):
    """Picks the anon or user scope per request; subclasses set the suffix."""

    suffix = ""

    def __init__(self):
        # Rate is resolved per request (scope depends on who is calling).
        pass

    def _authenticated(self, request) -> bool:
        user = getattr(request, "user", None)
        return bool(user and user.is_authenticated)

    def allow_request(self, request, view):
        who = "user" if self._authenticated(request) else "anon"
        self.scope = f"assistant_{who}{self.suffix}"
        self.rate = self.get_rate()
        self.num_requests, self.duration = self.parse_rate(self.rate)
        return super().allow_request(request, view)

    def get_cache_key(self, request, view):
        if self._authenticated(request):
            ident = f"u{request.user.pk}"
        else:
            from apps.assistant.sessions import ident_hash

            ident = ident_hash(self.get_ident(request))
        return self.cache_format % {"scope": self.scope, "ident": ident}


class AssistantBurstThrottle(_AssistantThrottle):
    suffix = ""


class AssistantDailyThrottle(_AssistantThrottle):
    suffix = "_daily"


class AssistantGlobalDailyThrottle(SimpleRateThrottle):
    scope = "assistant_global_daily"

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": "all"}


class AssistantSubnetThrottle(SimpleRateThrottle):
    """One daily bucket per /24 (IPv4) or /64 (IPv6).

    A single IPv6 host can rotate through billions of addresses inside its /64,
    so a per-address limit alone does nothing against it.
    """

    scope = "assistant_subnet_daily"

    def get_cache_key(self, request, view):
        from apps.assistant.sessions import ident_hash, subnet_of
        from apps.heritage_data.client_ip import get_client_ip

        ident = ident_hash(subnet_of(get_client_ip(request)))
        return self.cache_format % {"scope": self.scope, "ident": ident}


class AssistantSessionThrottle(BaseThrottle):
    """Per-session budget, risk scoring and the suspicion-only CAPTCHA gate.

    Raises 401 for a missing or expired session and 428 when a challenge is
    due; returns False (429) when the session is over its own limits.
    """

    def allow_request(self, request, view):
        from apps.assistant import sessions

        if request.method != "POST":
            return True  # DRF answers 405 itself

        session = sessions.load_session(sessions.token_from_request(request))
        session.authenticated = self._authenticated(request)
        message = request.assistant_data["message"]

        extra = 0
        if sessions.note_prompt(message) >= sessions.dup_threshold():
            extra += 1
        if session.history and session.history[-2:][0].get("content") == message:
            extra += 1
        if extra:
            sessions.add_risk(session, extra)

        if not sessions.check_message_limits(session):
            return False
        if sessions.needs_captcha(session):
            raise sessions.CaptchaRequired()
        request.assistant_session = session
        return True

    @staticmethod
    def _authenticated(request) -> bool:
        user = getattr(request, "user", None)
        return bool(user and user.is_authenticated)

    def wait(self):
        return 30
