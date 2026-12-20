from apps.stories import views
from django.urls import path

urlpatterns = [
    path("", views.story_list, name="story-list"),
    path("tell/", views.story_tell, name="story-tell"),
    path("plan/", views.story_plan, name="story-plan"),
    path("providers/", views.provider_list, name="story-providers"),
    path("narrator/check/", views.narrator_check, name="story-narrator-check"),
    path("<slug:slug>/", views.story_detail, name="story-detail"),
    path("<slug:slug>/played/", views.story_played, name="story-played"),
    path("<slug:slug>/withdraw/", views.story_withdraw, name="story-withdraw"),
    path("<slug:slug>/chapters/<int:n>/", views.story_chapter, name="story-chapter"),
]
