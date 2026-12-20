from apps.heritage_data.permissions import IsStaffOrExpertCurator
from rest_framework.permissions import BasePermission, IsAuthenticated


class CanWithdrawStory(BasePermission):
    """Staff or an active expert curator; never anonymous."""

    def has_permission(self, request, view) -> bool:
        return IsAuthenticated().has_permission(
            request, view
        ) and IsStaffOrExpertCurator().has_permission(request, view)
