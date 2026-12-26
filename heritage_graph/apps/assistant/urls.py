from django.urls import path

from . import views

urlpatterns = [
    path("chat/", views.chat_completion, name="assistant-chat"),
    path("context/", views.chat_context, name="assistant-context"),
    path("session/", views.create_session, name="assistant-session"),
    path("session/verify/", views.verify_captcha, name="assistant-verify"),
    path("status/", views.assistant_status, name="assistant-status"),
    path("stories/", views.story_list, name="assistant-stories"),
]
