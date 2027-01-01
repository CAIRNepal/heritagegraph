"""Read-only aids for the record review page.

``GET /data/api/review-aids/<entity_id>/<aid>/``: one aid per request, so a
failure in one leaves the others working. Same audience as the review
workspace; the record itself is also scoped by ``scope_entities_for_user``.
Every payload carries ``show``: false means there is nothing to say.
"""

from __future__ import annotations

from django.urls import path
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from . import review_aids_history as history
from . import review_aids_record as record
from .models import CulturalEntity
from .permissions import IsCommunityReviewer, scope_entities_for_user
from .review_aids_common import AidContext

AIDS = {
    "changes": record.changes,
    "sources": record.sources,
    "conflicts": record.conflicts,
    "duplicates": record.duplicates,
    "calendar": record.calendar,
    "sensitivity": record.sensitivity,
    "precedents": history.precedents,
    "dossier": history.dossier,
    "session": history.session,
    "agreement": history.agreement,
}


class ReviewAidView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsCommunityReviewer]

    def get(self, request, entity_id, aid):
        build = AIDS.get(aid)
        entity = None
        if build is not None:
            entity = (
                scope_entities_for_user(CulturalEntity.objects.all(), request.user)
                .select_related("current_revision", "contributor")
                .filter(entity_id=entity_id)
                .first()
            )
        if entity is None:
            return Response({"error": "Not found"}, status=status.HTTP_404_NOT_FOUND)
        return Response(build(AidContext(entity=entity, user=request.user)))


urlpatterns = [
    path("<uuid:entity_id>/<slug:aid>/", ReviewAidView.as_view(), name="review-aid"),
]
