from django.apps import AppConfig


class StewardshipConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.stewardship"

    def ready(self):
        from . import signals  # noqa: F401
