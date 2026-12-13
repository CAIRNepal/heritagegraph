"""Cheap checks that run before any rate-limit counter or model call.

DRF runs permissions before throttles, so a switched-off assistant, a missing
shared cache, an oversized body or a malformed request is refused without
spending a throttle slot or a token.
"""

from __future__ import annotations

from apps.assistant import guard, sessions
from apps.assistant.serializers import MAX_BODY_BYTES
from rest_framework import status
from rest_framework.permissions import BasePermission


class PayloadTooLarge(sessions.AssistantAPIError):
    status_code = status.HTTP_413_REQUEST_ENTITY_TOO_LARGE
    code = "payload_too_large"
    message = "That request is too large."


class InvalidRequest(sessions.AssistantAPIError):
    status_code = status.HTTP_400_BAD_REQUEST
    code = "invalid_request"
    message = "That request could not be processed."

    def __init__(self, errors=None):
        super().__init__()
        if errors is not None:
            self.detail = {
                "code": self.code,
                "detail": self.message,
                "errors": errors,
            }


def _body_size(request) -> int:
    try:
        return int(request.META.get("CONTENT_LENGTH") or 0)
    except ValueError:
        return len(request._request.body)


class AssistantGate(BasePermission):
    """Availability, size and (when the view names a serializer) schema checks."""

    def has_permission(self, request, view) -> bool:
        if request.method != "POST":
            return True  # let DRF answer 405 (or OPTIONS) itself
        if not guard.shared_cache_ok():
            raise sessions.Unavailable()
        user = getattr(request, "user", None)
        ok, message = guard.availability(
            authenticated=bool(user and user.is_authenticated)
        )
        if not ok:
            raise sessions.Unavailable(message)
        if _body_size(request) > MAX_BODY_BYTES:
            raise PayloadTooLarge()
        serializer_class = getattr(view, "gate_serializer", None)
        if serializer_class is not None:
            ser = serializer_class(data=request.data)
            if not ser.is_valid():
                sessions.add_risk_for_token(sessions.token_from_request(request), 2)
                raise InvalidRequest(ser.errors)
            request.assistant_data = ser.validated_data
        return True
