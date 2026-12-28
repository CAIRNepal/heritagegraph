from django.apps import AppConfig


class DatasetSubmissionsConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.dataset_submissions"
    verbose_name = "Dataset submissions"

    def ready(self):
        from . import signals  # noqa: F401
