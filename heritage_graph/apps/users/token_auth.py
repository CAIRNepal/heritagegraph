"""DRF authentication for ``hgu_`` tokens. Must come first in the class list:
the Google backend treats any bearer token it does not recognise as its own."""

from __future__ import annotations

from django.utils import timezone
from rest_framework import authentication, exceptions

from . import tokens
from .models import ApiToken


class ApiTokenAuthentication(authentication.BaseAuthentication):
    def authenticate_header(self, request):
        return "Bearer"

    def authenticate(self, request):
        header = request.headers.get("Authorization", "")
        if not header.startswith("Bearer " + tokens.PREFIX):
            return None
        secret = header[len("Bearer ") :].strip()
        token = (
            ApiToken.objects.select_related("user")
            .filter(token_hash=tokens.hash_secret(secret))
            .first()
        )
        now = timezone.now()
        if token is None or not tokens.is_usable(token, now):
            raise exceptions.AuthenticationFailed(
                {
                    "detail": "Invalid, expired or revoked token.",
                    "code": "token_invalid",
                }
            )
        scope = tokens.required_scope(request.method, request.path_info)
        if scope is None or scope not in token.scopes:
            raise exceptions.PermissionDenied(
                {
                    "detail": f"This token lacks the '{scope}' scope."
                    if scope
                    else "Tokens cannot be used for this action.",
                    "code": "insufficient_scope",
                    "required_scope": scope,
                }
            )
        if (
            token.last_used_at is None
            or now - token.last_used_at > tokens.TOUCH_INTERVAL
        ):
            ApiToken.objects.filter(pk=token.pk).update(last_used_at=now)
        return (token.user, token)
