from apps.assistant import guard
from apps.assistant.models import AssistantSwitch
from django.contrib import admin


@admin.register(AssistantSwitch)
class AssistantSwitchAdmin(admin.ModelAdmin):
    list_display = ("enabled", "anonymous_enabled", "reason", "updated_at")
    fields = ("enabled", "anonymous_enabled", "reason")

    def has_add_permission(self, request):
        return not AssistantSwitch.objects.exists()

    def has_delete_permission(self, request, obj=None):
        return False

    def save_model(self, request, obj, form, change):
        super().save_model(request, obj, form, change)
        guard.refresh_cache(obj)
