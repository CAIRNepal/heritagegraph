"""Case file endpoints (spec 012). Read-only; unreviewed cases are reviewer-only."""

from __future__ import annotations

from apps.cases import loader
from apps.heritage_data.permissions import is_reviewer_or_staff
from django.http import Http404
from rest_framework import permissions
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

SUMMARY_FIELDS = ("slug", "status", "title", "date_label", "place", "summary")


def visible_cases(user) -> dict[str, dict]:
    """Published cases, plus the ones in review for reviewers and staff."""
    cases = loader.all_cases()
    if is_reviewer_or_staff(user):
        return cases
    return {k: c for k, c in cases.items() if c["status"] == loader.PUBLISHED}


@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def case_list(request):
    results = [
        {
            **{f: case[f] for f in SUMMARY_FIELDS},
            "claim_count": len(case["claims"]),
            "source_count": len(case["sources"]),
        }
        for case in visible_cases(request.user).values()
    ]
    return Response({"results": results})


@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def case_detail(request, slug: str):
    case = visible_cases(request.user).get(slug)
    if case is None:
        # The same answer for a hidden and a missing case.
        raise Http404
    return Response(case)
