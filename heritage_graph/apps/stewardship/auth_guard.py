"""Refuse suspended accounts on sign-in paths that do not check ``is_active``."""

from rest_framework import exceptions


def ensure_active(user) -> None:
    if not user.is_active:
        raise exceptions.AuthenticationFailed(
            {"detail": "This account is suspended.", "code": "account_suspended"}
        )
