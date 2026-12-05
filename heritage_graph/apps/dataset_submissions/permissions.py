from rest_framework.permissions import BasePermission


def is_moderator(user) -> bool:
    """Staff or member of the Moderators group."""
    if not user or not user.is_authenticated:
        return False
    return user.is_staff or user.groups.filter(name="Moderators").exists()


class IsModerator(BasePermission):
    def has_permission(self, request, view):
        return is_moderator(request.user)


class IsOwnerOrModerator(BasePermission):
    def has_object_permission(self, request, view, obj):
        return obj.contributor_id == request.user.id or is_moderator(request.user)
