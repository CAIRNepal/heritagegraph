"""System checks for the assistant's abuse controls."""

from django.conf import settings
from django.core.checks import Error, register


@register()
def check_assistant_proxy_count(app_configs, **kwargs):
    """Behind Traefik, NUM_PROXIES=0 puts every visitor in one IP bucket."""
    if not getattr(settings, "ASSISTANT_REQUIRE_SHARED_CACHE", False):
        return []  # not a production configuration
    if int(settings.REST_FRAMEWORK.get("NUM_PROXIES") or 0) < 1:
        return [
            Error(
                "NUM_PROXIES is 0 in production, so all visitors share one IP.",
                hint="Set NUM_PROXIES=1 behind Traefik (2 with Cloudflare).",
                id="assistant.E001",
            )
        ]
    return []
