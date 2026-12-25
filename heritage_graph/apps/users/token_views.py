"""Device-flow sign-in (RFC 8628) and token management."""

from __future__ import annotations

import logging
import secrets
from datetime import timedelta

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import SimpleRateThrottle, UserRateThrottle
from rest_framework.views import APIView

from . import tokens
from .models import ApiToken, DeviceGrant

logger = logging.getLogger(__name__)

GRANT_LIFETIME = timedelta(minutes=10)
POLL_INTERVAL = 5
# No vowels or look-alike characters: the code is read off a screen and typed.
USER_CODE_ALPHABET = "BCDFGHJKLMNPQRSTVWXZ"


class _IpThrottle(SimpleRateThrottle):
    def get_cache_key(self, request, view):
        return self.cache_format % {
            "scope": self.scope,
            "ident": self.get_ident(request),
        }


class DeviceCodeThrottle(_IpThrottle):
    scope = "device_code"


class DeviceTokenThrottle(_IpThrottle):
    scope = "device_token"


class DeviceApproveThrottle(UserRateThrottle):
    scope = "device_approve"


def _new_user_code() -> str:
    raw = "".join(secrets.choice(USER_CODE_ALPHABET) for _ in range(8))
    return f"{raw[:4]}-{raw[4:]}"


def _clean_user_code(value) -> str:
    raw = "".join(c for c in str(value or "").upper() if c.isalnum())
    return f"{raw[:4]}-{raw[4:8]}"


def _verification_uri() -> str:
    return f"{settings.CURATOR_APP_URL.rstrip('/')}/device"


def _error(code: str, detail: str, http=status.HTTP_400_BAD_REQUEST) -> Response:
    return Response({"error": code, "detail": detail}, status=http)


class DeviceCodeView(APIView):
    """Start a sign-in: returns the code to show and the secret to poll with."""

    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [DeviceCodeThrottle]

    @extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
    def post(self, request):
        try:
            requested = request.data.get("scopes") or []
            if isinstance(requested, str):
                requested = requested.replace(",", " ").split()
            scopes = tokens.normalise_scopes(requested)
        except (ValueError, TypeError, AttributeError) as exc:
            return _error("invalid_scope", str(exc))
        client = str(request.data.get("client_name") or "hg")[:100]
        DeviceGrant.objects.filter(expires_at__lt=timezone.now()).delete()
        device_code = secrets.token_urlsafe(32)
        for _ in range(5):
            try:
                with transaction.atomic():
                    grant = DeviceGrant.objects.create(
                        device_code_hash=tokens.hash_secret(device_code),
                        user_code=_new_user_code(),
                        client_name=client,
                        scopes=scopes,
                        expires_at=timezone.now() + GRANT_LIFETIME,
                    )
                break
            except IntegrityError:
                continue
        else:
            return _error("server_error", "Could not create a code; try again.", 503)
        uri = _verification_uri()
        return Response(
            {
                "device_code": device_code,
                "user_code": grant.user_code,
                "verification_uri": uri,
                "verification_uri_complete": f"{uri}?code={grant.user_code}",
                "expires_in": int(GRANT_LIFETIME.total_seconds()),
                "interval": POLL_INTERVAL,
            }
        )


class DeviceTokenView(APIView):
    """Polled by the tool until the person approves or denies."""

    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [DeviceTokenThrottle]

    @extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
    def post(self, request):
        code = str(request.data.get("device_code") or "")
        now = timezone.now()
        with transaction.atomic():
            grant = (
                DeviceGrant.objects.select_for_update()
                .filter(device_code_hash=tokens.hash_secret(code))
                .first()
            )
            if grant is None or grant.status == DeviceGrant.USED:
                return _error("invalid_grant", "Unknown or already used code.")
            if grant.expires_at <= now:
                return _error("expired_token", "The code expired; start again.")
            if grant.status == DeviceGrant.DENIED:
                return _error("access_denied", "The sign-in was refused.")
            if grant.status == DeviceGrant.PENDING:
                too_fast = (
                    grant.last_polled_at is not None
                    and (now - grant.last_polled_at).total_seconds() < POLL_INTERVAL - 1
                )
                grant.last_polled_at = now
                grant.save(update_fields=["last_polled_at", "updated_at"])
                if too_fast:
                    return _error("slow_down", "Poll less often.")
                return _error("authorization_pending", "Waiting for approval.")
            secret, token = tokens.issue_token(
                grant.user, grant.client_name, grant.scopes
            )
            grant.status = DeviceGrant.USED
            grant.save(update_fields=["status", "updated_at"])
        logger.info("Issued API token %s to user %s", token.pk, token.user_id)
        return Response(
            {
                "access_token": secret,
                "token_type": "bearer",
                "scopes": token.scopes,
                "expires_at": token.expires_at,
                "username": token.user.username,
            }
        )


class DeviceApproveView(APIView):
    """What the approval page calls. A token can never approve another token."""

    permission_classes = [IsAuthenticated]
    throttle_classes = [DeviceApproveThrottle]

    def _pending(self, request, value):
        if isinstance(request.auth, ApiToken):
            return None, _error(
                "browser_required", "Approve this in the web app.", 403
            )
        grant = DeviceGrant.objects.filter(
            user_code=_clean_user_code(value),
            status=DeviceGrant.PENDING,
            expires_at__gt=timezone.now(),
        ).first()
        if grant is None:
            return None, _error("invalid_code", "Unknown or expired code.", 404)
        return grant, None

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        grant, error = self._pending(request, request.query_params.get("code"))
        if error:
            return error
        return Response(
            {
                "user_code": grant.user_code,
                "client_name": grant.client_name,
                "scopes": grant.scopes,
                "expires_at": grant.expires_at,
            }
        )

    @extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
    def post(self, request):
        grant, error = self._pending(request, request.data.get("user_code"))
        if error:
            return error
        approve = request.data.get("approve") in (True, "true", "1")
        updated = DeviceGrant.objects.filter(
            pk=grant.pk, status=DeviceGrant.PENDING
        ).update(
            status=DeviceGrant.APPROVED if approve else DeviceGrant.DENIED,
            user=request.user,
            updated_at=timezone.now(),
        )
        if not updated:
            return _error("invalid_code", "This code was already answered.", 409)
        return Response({"status": "approved" if approve else "denied"})


def _describe(token: ApiToken, current=None) -> dict:
    return {
        "id": str(token.pk),
        "name": token.name,
        "hint": token.hint,
        "scopes": token.scopes,
        "created_at": token.created_at,
        "last_used_at": token.last_used_at,
        "expires_at": token.expires_at,
        "active": tokens.is_usable(token),
        "current": current is not None and token.pk == current.pk,
    }


class TokenListView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        current = request.auth if isinstance(request.auth, ApiToken) else None
        rows = ApiToken.objects.filter(
            user=request.user, revoked_at__isnull=True
        ).select_related("user")[:100]
        return Response({"results": [_describe(t, current) for t in rows]})


class TokenDetailView(APIView):
    """DELETE revokes. ``current`` means the token making the request; a token
    may revoke only itself."""

    permission_classes = [IsAuthenticated]

    @extend_schema(responses={204: None})
    def delete(self, request, token_id):
        current = request.auth if isinstance(request.auth, ApiToken) else None
        if current is not None and token_id != "current":
            return _error(
                "browser_required",
                "Revoke other tokens from your account page.",
                403,
            )
        if token_id == "current":
            token = current
        else:
            token = ApiToken.objects.filter(
                user=request.user, pk=token_id, revoked_at__isnull=True
            ).first()
        if token is None:
            return _error("not_found", "No such token.", 404)
        ApiToken.objects.filter(pk=token.pk).update(revoked_at=timezone.now())
        return Response(status=status.HTTP_204_NO_CONTENT)
