from rest_framework import generics
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle
from rest_framework.views import APIView

from .serializers import UpdateUsernameSerializer, check_username


class UsernameCheckThrottle(UserRateThrottle):
    scope = "username_check"


class UpdateUsernameView(generics.RetrieveUpdateAPIView):
    """GET: current username + whether the user has chosen one. PATCH: set it."""

    serializer_class = UpdateUsernameSerializer
    permission_classes = [IsAuthenticated]

    def get_object(self):
        return self.request.user


class UsernameAvailabilityView(APIView):
    """GET ?username=foo -> whether it is valid and free (for the user asking)."""

    permission_classes = [IsAuthenticated]
    throttle_classes = [UsernameCheckThrottle]

    def get(self, request):
        raw = request.query_params.get("username", "")
        if raw.strip() == request.user.username:
            return Response({"username": raw.strip(), "available": True, "reason": None})
        value, error = check_username(raw, exclude_pk=request.user.pk)
        return Response(
            {"username": value, "available": error is None, "reason": error}
        )
