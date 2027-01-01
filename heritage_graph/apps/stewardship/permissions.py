"""Who may use the stewardship API. Suspended accounts and API tokens may not."""

from apps.heritage_data.permissions import IsStaffOrExpertCurator
from apps.users.models import ApiToken
from rest_framework.permissions import BasePermission


def is_signed_in(request) -> bool:
    """A person signed in to the app: not anonymous, suspended or a script token."""
    user = request.user
    return bool(
        user
        and user.is_authenticated
        and user.is_active
        and not isinstance(request.auth, ApiToken)
    )


class IsSignedInPerson(BasePermission):
    def has_permission(self, request, view):
        return is_signed_in(request)


class IsAccountAdmin(BasePermission):
    """is_staff only."""

    def has_permission(self, request, view):
        return is_signed_in(request) and request.user.is_staff


class IsSteward(BasePermission):
    """is_staff or an active expert curator."""

    def has_permission(self, request, view):
        return is_signed_in(request) and IsStaffOrExpertCurator().has_permission(
            request, view
        )
