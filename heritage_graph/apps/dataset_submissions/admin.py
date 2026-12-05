from django.contrib import admin

from .models import DatasetSubmission, DatasetSubmissionEvent


class _ReadOnlyAdmin(admin.ModelAdmin):
    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(DatasetSubmission)
class DatasetSubmissionAdmin(_ReadOnlyAdmin):
    list_display = ("title", "institution", "status", "contributor", "created_at")


@admin.register(DatasetSubmissionEvent)
class DatasetSubmissionEventAdmin(_ReadOnlyAdmin):
    list_display = ("submission", "from_status", "to_status", "actor", "created_at")
