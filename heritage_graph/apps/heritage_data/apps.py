import logging

from django.apps import AppConfig


class HeritageDataConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.heritage_data"

    def ready(self):
        from django.conf import settings

        from . import checks, signals  # noqa: F401

        if not (getattr(settings, "LANDING_SERVER_KEY", "") or "").strip():
            logging.getLogger(__name__).warning(
                "LANDING_SERVER_KEY is not set: catalog facet and map reads have no "
                "budget of their own, and the landing site shares the anonymous one."
            )
