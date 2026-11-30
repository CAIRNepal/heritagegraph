"""Django system checks for authentication configuration."""

import os

from django.core.checks import Error, Tags, register

_TRUTHY = {"1", "true", "yes", "y", "on"}


def google_client_id_required() -> bool:
    """Production always needs Google; dev only when Google auth is enabled."""
    if os.environ.get("DJANGO_ENV", "development") == "production":
        return True
    return os.environ.get("GOOGLE_AUTH_ENABLED", "").strip().lower() in _TRUTHY


@register(Tags.security)
def check_google_client_id(app_configs, **kwargs):
    if not google_client_id_required():
        return []
    if os.environ.get("GOOGLE_CLIENT_ID", "").strip():
        return []
    return [
        Error(
            "GOOGLE_CLIENT_ID is not set but Google sign-in is required.",
            hint=(
                "Set GOOGLE_CLIENT_ID (the OAuth client id used by the frontend). "
                "In development, leave GOOGLE_AUTH_ENABLED unset to use dev-only "
                "auth modes without Google."
            ),
            id="heritage_data.E001",
        )
    ]
