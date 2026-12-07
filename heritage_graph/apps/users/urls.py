from django.urls import path

from .views import UpdateUsernameView, UsernameAvailabilityView

urlpatterns = [
    path("username/", UpdateUsernameView.as_view(), name="update-username"),
    path(
        "username/check/",
        UsernameAvailabilityView.as_view(),
        name="username-check",
    ),
]
