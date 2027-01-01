from django.apps import AppConfig


class ReviewSupportConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.review_support"

    def ready(self):
        from . import signals  # noqa: F401
