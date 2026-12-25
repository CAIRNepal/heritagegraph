from django.urls import path, register_converter

from . import token_views


class TokenIdConverter:
    regex = r"current|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"

    def to_python(self, value):
        return value

    def to_url(self, value):
        return str(value)


register_converter(TokenIdConverter, "tokenid")

urlpatterns = [
    path("device/code/", token_views.DeviceCodeView.as_view(), name="device-code"),
    path("device/token/", token_views.DeviceTokenView.as_view(), name="device-token"),
    path(
        "device/approve/",
        token_views.DeviceApproveView.as_view(),
        name="device-approve",
    ),
    path("tokens/", token_views.TokenListView.as_view(), name="api-tokens"),
    path(
        "tokens/<tokenid:token_id>/",
        token_views.TokenDetailView.as_view(),
        name="api-token",
    ),
]
