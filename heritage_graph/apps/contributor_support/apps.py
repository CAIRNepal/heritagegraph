from django.apps import AppConfig


class ContributorSupportConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.contributor_support"
    label = "contributor_support"
    verbose_name = "Contributor support"

    def ready(self):
        from . import signals  # noqa: F401
