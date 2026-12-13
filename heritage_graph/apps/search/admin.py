from django.contrib import admin

from . import versioning
from .models import SearchQueryLog, SearchSuggestion


@admin.register(SearchSuggestion)
class SearchSuggestionAdmin(admin.ModelAdmin):
    """Editors add synonyms (source "curated") and boosts here.

    Curated rows survive a reindex. A curated row for an unpublished record is
    never shown: autocomplete re-checks publication on every query.
    """

    list_display = ("label", "kind", "object_id", "source", "is_primary", "weight")
    list_filter = ("kind", "source", "is_primary")
    search_fields = ("label", "normalized", "object_id")
    readonly_fields = ("normalized", "created_at", "updated_at")

    def save_model(self, request, obj, form, change):
        from .normalize import normalize

        obj.normalized = normalize(obj.label)
        if not change:
            obj.source = "curated"
        super().save_model(request, obj, form, change)
        versioning.bump()

    def delete_model(self, request, obj):
        super().delete_model(request, obj)
        versioning.bump()


@admin.register(SearchQueryLog)
class SearchQueryLogAdmin(admin.ModelAdmin):
    list_display = ("query", "channel", "result_count", "clicked_ref", "created_at")
    list_filter = ("channel",)
    search_fields = ("query",)

    def has_add_permission(self, request):
        return False
