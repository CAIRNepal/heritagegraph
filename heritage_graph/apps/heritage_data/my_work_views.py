"""Read-only endpoints for a contributor's own work across every contribution kind."""

from __future__ import annotations

from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from . import my_work


class MyWorkListView(APIView):
    """GET my-work/?limit=&cursor= : the caller's own contributions, newest first.

    With ``offset`` the response is a numbered page instead of a cursor page:
    ``count``, ``stage_counts`` and ``results``, filtered by ``stage`` (comma
    separated) and ``search``.
    """

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        try:
            limit = int(request.query_params.get("limit", my_work.DEFAULT_LIMIT))
        except ValueError:
            return Response(
                {"detail": "limit must be a number."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if "offset" in request.query_params:
            return self._numbered_page(request, limit)
        try:
            items, next_cursor = my_work.list_my_work(
                request.user,
                limit=limit,
                cursor=request.query_params.get("cursor") or None,
            )
        except my_work.InvalidCursor:
            return Response(
                {"detail": "Invalid cursor."}, status=status.HTTP_400_BAD_REQUEST
            )
        body = {"next": next_cursor, "results": items}
        if not request.query_params.get("cursor"):
            body["typical_wait"] = my_work.typical_review_wait()
        return Response(body)

    @staticmethod
    def _numbered_page(request, limit):
        try:
            offset = int(request.query_params["offset"])
        except ValueError:
            return Response(
                {"detail": "offset must be a number."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        stages = {
            s.strip()
            for s in request.query_params.get("stage", "").split(",")
            if s.strip()
        }
        body = my_work.page_my_work(
            request.user,
            limit=limit,
            offset=offset,
            stages=stages or None,
            search=request.query_params.get("search", ""),
        )
        body["next"] = None  # the cursor belongs to the other mode
        body["typical_wait"] = my_work.typical_review_wait()
        return Response(body)


class MyWorkDetailView(APIView):
    """GET my-work/<kind>/<id>/ : one of the caller's contributions, with timeline."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, kind, pk):
        item = my_work.get_my_work_item(request.user, kind, pk)
        if item is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        return Response(item)
