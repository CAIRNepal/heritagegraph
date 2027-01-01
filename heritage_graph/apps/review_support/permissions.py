from rest_framework import permissions

from .services.common import is_curator


class IsActiveExpertCurator(permissions.BasePermission):
    """An active expert-curator role. Which record they may settle is a rule."""

    message = "Only an expert curator can settle a disagreement."

    def has_permission(self, request, view):
        return bool(request.user.is_authenticated and is_curator(request.user))


class IsDecisionAuthor(permissions.BasePermission):
    message = "Only the reviewer who made a decision can set its reason code."

    def has_object_permission(self, request, view, obj):
        return obj.reviewer_id == request.user.pk
