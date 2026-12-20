from apps.stories import transitions
from apps.stories.models import Story, StoryChapter
from django.contrib import admin, messages


class ChapterInline(admin.TabularInline):
    model = StoryChapter
    extra = 0
    can_delete = False
    fields = ("order", "title", "narrator", "model")
    readonly_fields = fields

    def has_add_permission(self, request, obj=None):
        return False


@admin.register(Story)
class StoryAdmin(admin.ModelAdmin):
    list_display = (
        "slug",
        "subject_label",
        "narrator",
        "model",
        "status",
        "play_count",
        "cost_usd",
    )
    list_filter = ("status", "narrator", "lens", "length")
    search_fields = ("slug", "subject_label", "subject_ref")
    readonly_fields = [f.name for f in Story._meta.fields]
    inlines = [ChapterInline]
    actions = ["withdraw"]

    def has_add_permission(self, request):
        return False

    @admin.action(description="Withdraw selected stories")
    def withdraw(self, request, queryset):
        done = 0
        for story in queryset:
            try:
                transitions.withdraw(story)
                done += 1
            except transitions.InvalidTransition:
                continue
        self.message_user(request, f"Withdrew {done} stories.", messages.SUCCESS)
