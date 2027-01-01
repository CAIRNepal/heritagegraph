import json

from django.contrib.auth import get_user_model
from django.contrib.auth.decorators import login_required
from django.core.cache import cache
from django.core.exceptions import ObjectDoesNotExist
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import Count, Q
from django.http import JsonResponse
from django.utils import timezone
from django.views.decorators.csrf import csrf_exempt
from django_filters.rest_framework import DjangoFilterBackend
from drf_yasg import openapi

# For Swagger documentation
from drf_yasg.utils import swagger_auto_schema
from rest_framework import (
    generics,
    mixins,
    parsers,
    permissions,
    serializers,
    status,
    viewsets,
)
from rest_framework.decorators import action
from rest_framework.exceptions import (
    MethodNotAllowed,
    NotFound,
    PermissionDenied,
    ValidationError,
)
from rest_framework.filters import OrderingFilter, SearchFilter
from rest_framework.permissions import AllowAny, IsAdminUser, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import RefreshToken

from . import review_queue
from .models import (
    Activity,
    CulturalEntity,
    EntityProposal,
    Fork,
    Notification,
    Organization,
    OrganizationMembership,
    PublicContribution,
    Reaction,
    RelationshipProposal,
    ReviewDecision,
    ReviewerApplication,
    ReviewerRole,
    ReviewFlag,
    Revision,
    SchemaExtensionProposal,
    Share,
)
from .permissions import (
    can_curate_qr,
    can_manage_project_members,
    forbid_own_proposal,
    forbid_self_review,
    is_reviewer_or_staff,
    private_entities,
    scope_entities_for_user,
    CanCurateQRContributions,
    IsAuthorOrStaff,
    IsCommunityReviewer,
    IsContributorOrReadOnly,
    IsEditor,
    IsExpertCurator,
    IsReviewerOrAdmin,
    IsSchemaExtensionModerator,
    IsStaffOrExpertCurator,
)
from apps.cidoc_data.pagination import OptInLimitOffsetPagination
from .contributor_terms import require_accepted as require_contributor_terms
from .reviewer_roles import (
    ACCESS_FILTERS,
    delete_reviewer_role,
    set_reviewer_role,
)
from .serializers import UserSerializer as _PublicUserSerializer
from .serializers import *
from .throttles import (
    ProjectAssetUploadThrottle,
    ProjectCreateThrottle,
)

User = get_user_model()

from .models import (
    ActivityLog,
    Comments,
    Moderation,
    Submission,
    SubmissionEditSuggestion,
    SubmissionVersion,
    UserProfile,
    UserStats,
)
from .serializers import (
    ActivityLogSerializer,
    CommentSerializer,
    CustomUserSerializer,
    ModerationSerializer,
    SubmissionEditSuggestionSerializer,
    SubmissionIdSerializer,
    SubmissionSerializer,
    SubmissionVersionSerializer,
    UserProfileSerializer,
    UserSerializer,
    UserSignupSerializer,
    UserStatsSerializer,
)

# from .models import UserProfile, Comments
# from .serializers import UserProfileSerializer


class SubmissionCreateView(generics.CreateAPIView):
    queryset = Submission.objects.all()
    serializer_class = SubmissionSerializer
    permission_classes = [AllowAny]

    def perform_create(self, serializer):
        serializer.save(contributor=self.request.user)

    def create(self, request, *args, **kwargs):
        response = super().create(request, *args, **kwargs)
        return Response(
            {
                "message": "Submission created successfully!",
                "submission": response.data,
            },
            status=status.HTTP_201_CREATED,
        )


class FormSubmissionAPIView(APIView):
    """
    Handles submission of cultural heritage form data.

    Accepts JSON payload with top-level fields
    Stores all submitted data in contribution_data and links optional CulturalHeritage.
    """

    permission_classes = [permissions.IsAuthenticated]

    @swagger_auto_schema(
        operation_summary="Submit cultural heritage form",
        operation_description="Creates a new submission",
        request_body=openapi.Schema(
            type=openapi.TYPE_OBJECT,
            properties={
                "title": openapi.Schema(
                    type=openapi.TYPE_STRING, description="Title of the submission"
                ),
                "description": openapi.Schema(
                    type=openapi.TYPE_STRING,
                    description="Description of the submission",
                ),
                "cultural_heritage_id": openapi.Schema(
                    type=openapi.TYPE_INTEGER,
                    description="ID of related CulturalHeritage",
                ),
                "heritage": openapi.Schema(
                    type=openapi.TYPE_OBJECT,
                    properties={
                        "title": openapi.Schema(type=openapi.TYPE_STRING),
                        "description": openapi.Schema(type=openapi.TYPE_STRING),
                    },
                    description="Fallback object for title and description",
                ),
                # Swagger won't list all 80+ new fields explicitly to avoid clutter
            },
            required=[],
        ),
        responses={
            201: openapi.Response("Created", SubmissionSerializer),
            400: openapi.Response("Bad Request"),
        },
    )
    def post(self, request):
        # Path D is retired: no new flat-field submissions (see SubmissionViewSet).
        return Response(
            {"error": _SUBMISSION_DEPRECATION},
            status=status.HTTP_410_GONE,
        )


# Public view: List all submissions (pending and reviewed)
class SubmissionListView(generics.ListAPIView):
    queryset = Submission.objects.all()
    serializer_class = SubmissionSerializer


# ---------------------------------------------------------------------
# Legacy workflow: ViewSets (preferred routing via DefaultRouter)
# ---------------------------------------------------------------------


_SUBMISSION_DEPRECATION = (
    "The legacy flat-field submission path is retired. Submit through the "
    "structured contribution forms (POST /api/v1/cidoc/<type>/), which feed "
    "the review queue and the knowledge graph."
)


_DATASET_SUBMISSIONS_PATH = "/api/v1/data/dataset-submissions/"


class SubmissionViewSet(viewsets.ModelViewSet):
    """
    Legacy `Submission` archive (Path D) — read-only.

    The flat-field submission pipeline is retired: existing rows remain
    browsable for audit/history, but every write action returns 410 Gone
    and points at the structured CIDOC contribution endpoints.

    Exposes:
      - /data/submissions/
      - /data/api/submissions/ (alias maintained in urls.py)
    """

    queryset = Submission.objects.all().order_by("-created_at")
    serializer_class = SubmissionSerializer
    permission_classes = [permissions.AllowAny]

    def _gone(self, request, *args, **kwargs):
        return Response(
            {"error": _SUBMISSION_DEPRECATION},
            status=status.HTTP_410_GONE,
        )

    create = _gone
    update = _gone
    partial_update = _gone
    destroy = _gone

    @action(detail=False, methods=["post"], url_path="form-submit")
    def form_submit(self, request):
        return self._gone(request)


class ActivityLogViewSet(viewsets.ReadOnlyModelViewSet):
    """
    Legacy activity log feed.

    Exposes:
      - /data/activity-logs/
      - /data/api/activity-logs/ (alias maintained in urls.py)
    """

    queryset = ActivityLog.objects.all().order_by("-timestamp")
    serializer_class = ActivityLogSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        qs = super().get_queryset()
        user = self.request.user
        return qs if user.is_staff else qs.filter(user=user)


class CommentViewSet(viewsets.ModelViewSet):
    """
    Legacy flat comments API (submission/entity scoped).

    List supports ?submission_id=<id> (kept for backwards compatibility).
    """

    queryset = Comments.objects.all().order_by("-created_at")
    serializer_class = CommentSerializer
    permission_classes = [permissions.IsAuthenticatedOrReadOnly, IsAuthorOrStaff]
    search_fields = ["comment", "submission__name"]
    ordering_fields = ["created_at"]

    def get_queryset(self):
        """Comments on records the caller may read, plus the caller's own.

        Filters: ``?submission_id=<record>`` (legacy name), ``?user_id=<uuid>``
        and ``?username=`` (a person's comments, for their profile). Without
        the scoping, anyone could list every comment on the site, including
        those on drafts and non-public projects.
        """
        from uuid import UUID

        user = self.request.user
        qs = Comments.objects.select_related("user", "submission").order_by("-created_at")
        if not (user.is_authenticated and user.is_staff):
            readable = scope_entities_for_user(
                CulturalEntity.objects.all(), user
            ).values("pk")
            visible = Q(submission_id__in=readable)
            if user.is_authenticated:
                visible |= Q(user=user)
            qs = qs.filter(visible)

        params = self.request.query_params
        submission_id = params.get("submission_id")
        if submission_id:
            try:
                qs = qs.filter(submission_id=UUID(str(submission_id)))
            except (ValueError, TypeError):
                return qs.none()
        user_id = (params.get("user_id") or "").strip()
        if user_id:
            try:
                qs = qs.filter(user_id=UUID(user_id))
            except (ValueError, TypeError):
                return qs.none()
        username = (params.get("username") or "").strip()
        if username:
            qs = qs.filter(user__username=username)
        return qs

    def perform_create(self, serializer):
        submission_id = self.request.data.get("submission_id")
        if not submission_id:
            raise ValidationError({"submission_id": "This field is required."})

        try:
            submission = Submission.objects.get(id=submission_id)
        except Submission.DoesNotExist:
            raise ValidationError({"submission_id": "Invalid submission ID."})

        serializer.save(user=self.request.user, submission=submission)


# Moderator view: Review a submission
class ModerationReviewView(generics.UpdateAPIView):
    queryset = Moderation.objects.all()
    serializer_class = ModerationSerializer
    permission_classes = [IsAdminUser]

    def update(self, request, *args, **kwargs):
        moderation = self.get_object()
        submission = moderation.submission
        data = request.data

        # Update moderation details
        moderation.moderator = request.user
        moderation.comment = data.get("comment", "")
        moderation.save()

        # Update submission status
        submission.status = data.get("status", submission.status)
        submission.save()

        return Response(
            {
                "submission": SubmissionSerializer(submission).data,
                "moderation": ModerationSerializer(moderation).data,
            }
        )


class CustomUserMeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        user = request.user
        serializer = CustomUserSerializer(user)
        return Response(serializer.data)


class ActivityLogView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        # Fetch the latest activity logs, !!! NEEDS Pagination here !!!
        logs = ActivityLog.objects.order_by("-timestamp")
        if not request.user.is_staff:
            logs = logs.filter(user=request.user)
        logs = logs[:50]
        serializer = ActivityLogSerializer(logs, many=True)
        return Response(serializer.data)


class LogoutView(APIView):
    permission_classes = (AllowAny,)
    authentication_classes = ()

    def post(self, request):
        try:
            refresh_token = request.data["refresh"]
            token = RefreshToken(refresh_token)
            token.blacklist()
            from apps.users.auth_audit import record_auth_event
            from apps.users.models import AuthEvent

            record_auth_event(
                request,
                event_type=AuthEvent.EVENT_LOGOUT,
                provider=AuthEvent.PROVIDER_JWT,
            )
            return Response(status=status.HTTP_200_OK)
        except (ObjectDoesNotExist, TokenError):
            return Response(status=status.HTTP_400_BAD_REQUEST)


class UserRegistrationView(APIView):
    """
    View to register a new user.
    """

    def post(self, request, *args, **kwargs):
        # Use the UserSignupSerializer to validate and process the incoming data
        serializer = UserSignupSerializer(data=request.data)

        if serializer.is_valid():
            # If the data is valid, create the user and user profile
            user, profile = serializer.save()

            # Return a response with the user and profile information
            return Response(
                {
                    "user": {
                        "id": user.id,
                        "username": user.username,
                        "email": user.email,
                        "first_name": user.first_name,
                        "last_name": user.last_name,
                    },
                    "profile": {
                        "organization": profile.organization,
                        "position": profile.position,
                        "birth_date": profile.birth_date,
                        "university_school": profile.university_school,
                    },
                    "message": "User created successfully",
                },
                status=status.HTTP_201_CREATED,
            )

        # If validation fails, return the validation errors
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


class ContributorConsentView(APIView):
    """The signed-in contributor's terms acceptance and leaderboard visibility.

    GET returns the current terms and the contributor's status; POST with
    ``{"accept": true}`` records acceptance of the current version, and
    ``{"show_on_leaderboard": false}`` leaves the public rankings.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        from .contributor_terms import status_for

        return Response(status_for(request.user))

    def post(self, request):
        from .contributor_terms import _profile, accept, status_for

        if request.data.get("accept") is True:
            accept(request.user)
        if "show_on_leaderboard" in request.data:
            value = request.data.get("show_on_leaderboard")
            if not isinstance(value, bool):
                raise ValidationError({"show_on_leaderboard": "Must be true or false."})
            profile = _profile(request.user)
            profile.show_on_leaderboard = value
            profile.save(update_fields=["show_on_leaderboard"])
        return Response(status_for(request.user))


class LeaderboardView(APIView):
    """
    Public leaderboard with server-side pagination, search, and filtering.

    Metric: **lifetime contribution volume**. Every contribution counts at full
    weight regardless of age.

    This is deliberately NOT the same number as `ProgressionView`, which reports
    a *current* score with exponential decay applied after a 180-day grace
    period (`_compute_score_with_decay`) and additionally counts fork
    contributions. The two answer different questions -- "how much has this
    person contributed in total" versus "how active are they now" -- and both
    surfaces must say which one they are showing. They were previously both
    labelled "score" with no distinction, so the same contributor could hold two
    different ranks on two pages with no explanation.

    Scoring (no decay):
      - Each accepted CulturalEntity    = 10 pts
      - Each submitted CulturalEntity    =  3 pts
      - Each review decision             =  5 pts
      - Each revision created            =  2 pts
      - Each accepted legacy Submission  = 10 pts
      - Each legacy Submission           =  3 pts

    Query params:
      - search: filter by username or full name
      - institution: filter by institution name
      - page: page number (default 1)
      - page_size: items per page (default 20, max 100)

    Ranks are always global (assigned before any filtering).
    """

    permission_classes = [AllowAny]

    def get(self, request):
        search = request.query_params.get("search", "").strip().lower()
        institution = request.query_params.get("institution", "").strip()
        try:
            page = max(1, int(request.query_params.get("page", 1)))
        except (TypeError, ValueError):
            page = 1
        try:
            page_size = min(100, max(1, int(request.query_params.get("page_size", 20))))
        except (TypeError, ValueError):
            page_size = 20

        qs = (
            User.objects.select_related("profile")
            .annotate(
                entity_count=Count("contributed_entities", distinct=True),
                accepted_entities=Count(
                    "contributed_entities",
                    filter=Q(contributed_entities__status="accepted"),
                    distinct=True,
                ),
                review_count=Count("review_decisions", distinct=True),
                revision_count=Count("created_revisions", distinct=True),
                submission_count=Count("submissions", distinct=True),
                accepted_submissions=Count(
                    "submissions",
                    filter=Q(submissions__status="accepted"),
                    distinct=True,
                ),
            )
            .filter(
                Q(entity_count__gt=0)
                | Q(review_count__gt=0)
                | Q(revision_count__gt=0)
                | Q(submission_count__gt=0)
            )
            # Contributors who left the leaderboard are not ranked publicly.
            .exclude(profile__show_on_leaderboard=False)
        )

        users = list(qs.order_by("username"))

        entries = []
        all_institutions = set()
        total_score = 0
        total_entities = 0
        total_reviews = 0

        for user in users:
            score = (
                user.accepted_entities * 10
                + (user.entity_count - user.accepted_entities) * 3
                + user.review_count * 5
                + user.revision_count * 2
                + user.accepted_submissions * 10
                + (user.submission_count - user.accepted_submissions) * 3
            )
            profile = getattr(user, "profile", None)
            inst = getattr(profile, "organization", "") or ""
            if inst:
                all_institutions.add(inst)
            total_score += score
            total_entities += user.entity_count
            total_reviews += user.review_count
            entries.append(
                {
                    "user_id": user.id,
                    "username": user.username,
                    "full_name": (
                        f"{profile.first_name} {profile.last_name}".strip()
                        if profile
                        else ""
                    ),
                    "institution": inst,
                    "country": getattr(profile, "country", "") or "",
                    "profile_image": (
                        profile.profile_image.url
                        if profile and profile.profile_image
                        else ""
                    ),
                    "score": score,
                    "entities": user.entity_count,
                    "accepted_entities": user.accepted_entities,
                    "reviews": user.review_count,
                    "revisions": user.revision_count,
                    "submissions": user.submission_count,
                    "accepted_submissions": user.accepted_submissions,
                }
            )

        entries.sort(
            key=lambda e: (-e["score"], -e["accepted_entities"], e["username"])
        )

        rank = 1
        for idx, entry in enumerate(entries):
            if idx > 0 and entries[idx - 1]["score"] != entry["score"]:
                rank = idx + 1
            entry["rank"] = rank

        stats = {
            "total_contributors": len(entries),
            "total_score": total_score,
            "total_entities": total_entities,
            "total_reviews": total_reviews,
        }

        if search:
            entries = [
                e
                for e in entries
                if search in e["username"].lower() or search in e["full_name"].lower()
            ]
        if institution:
            entries = [e for e in entries if e["institution"] == institution]

        total = len(entries)
        total_pages = max(1, (total + page_size - 1) // page_size)
        page = min(page, total_pages)
        start = (page - 1) * page_size
        paginated = entries[start : start + page_size]

        return Response(
            {
                "count": total,
                "page": page,
                "page_size": page_size,
                "total_pages": total_pages,
                "institutions": sorted(all_institutions),
                "stats": stats,
                "results": paginated,
            }
        )


class ContributorsListView(APIView):
    """
    List platform contributors with contribution, fork, and review stats.
    GET /data/api/contributors/?search=&page=&page_size=
    """

    permission_classes = [AllowAny]

    def get(self, request):
        search = request.query_params.get("search", "").strip().lower()
        try:
            page = max(1, int(request.query_params.get("page", 1)))
        except (TypeError, ValueError):
            page = 1
        try:
            page_size = min(100, max(1, int(request.query_params.get("page_size", 20))))
        except (TypeError, ValueError):
            page_size = 20

        qs = (
            User.objects.select_related("profile")
            .exclude(profile__show_on_leaderboard=False)
            .annotate(
                contributions_count=Count("contributed_entities", distinct=True),
                accepted_count=Count(
                    "contributed_entities",
                    filter=Q(contributed_entities__status="accepted"),
                    distinct=True,
                ),
                forks_count=Count("forked_entities", distinct=True),
                merged_forks_count=Count(
                    "forked_entities",
                    filter=Q(forked_entities__fork_status__in=["merged", "promoted"]),
                    distinct=True,
                ),
                reviews_count=Count("review_decisions", distinct=True),
                revisions_count=Count("created_revisions", distinct=True),
            )
            .filter(
                Q(contributions_count__gt=0)
                | Q(forks_count__gt=0)
                | Q(reviews_count__gt=0)
                | Q(revisions_count__gt=0)
            )
        )

        users = list(qs.order_by("username"))
        entries = []
        for user in users:
            profile = getattr(user, "profile", None)
            score = (
                user.accepted_count * 10
                + (user.contributions_count - user.accepted_count) * 3
                + user.reviews_count * 5
                + user.revisions_count * 2
                + user.merged_forks_count * 20
            )
            entries.append(
                {
                    "user_id": user.id,
                    "username": user.username,
                    "full_name": (
                        f"{profile.first_name} {profile.last_name}".strip()
                        if profile
                        else ""
                    ),
                    "profile_image": (
                        profile.profile_image.url
                        if profile and profile.profile_image
                        else ""
                    ),
                    "avatar_url": getattr(profile, "avatar_url", "") or "",
                    "contributions_count": user.contributions_count,
                    "accepted_count": user.accepted_count,
                    "forks_count": user.forks_count,
                    "merged_forks_count": user.merged_forks_count,
                    "reviews_count": user.reviews_count,
                    "revisions_count": user.revisions_count,
                    "score": score,
                    "date_joined": user.date_joined.isoformat(),
                }
            )

        entries.sort(key=lambda e: (-e["score"], e["username"]))

        rank = 1
        for idx, entry in enumerate(entries):
            if idx > 0 and entries[idx - 1]["score"] != entry["score"]:
                rank = idx + 1
            entry["rank"] = rank

        if search:
            entries = [
                e
                for e in entries
                if search in e["username"].lower() or search in e["full_name"].lower()
            ]

        total = len(entries)
        total_pages = max(1, (total + page_size - 1) // page_size)
        page = min(page, total_pages)
        start = (page - 1) * page_size
        paginated = entries[start : start + page_size]

        return Response(
            {
                "count": total,
                "page": page,
                "page_size": page_size,
                "total_pages": total_pages,
                "results": paginated,
            }
        )


class UserDetailView(generics.RetrieveAPIView):
    queryset = User.objects.all()
    serializer_class = UserSerializer

    def get_object(self):
        username = self.kwargs.get("username")
        try:
            user = User.objects.get(username=username)
            return user
        except User.DoesNotExist:
            raise NotFound(detail="User not found", code=404)


class SubmissionDetailView(generics.RetrieveAPIView):
    queryset = Submission.objects.all()
    serializer_class = SubmissionSerializer
    lookup_field = "submission_id"

    def get_queryset(self):
        submission_id = self.kwargs["submission_id"]
        return Submission.objects.filter(submission_id=submission_id)


class CurrentUserView(APIView):
    """
    get:
    Return the currently authenticated user's info including platform roles.

    This endpoint requires a valid JWT token in the Authorization header.
    Returns username, email, Django groups, staff status, and reviewer role.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        user = request.user
        groups = list(user.groups.values_list("name", flat=True))

        reviewer_role_data = None
        if hasattr(user, "reviewer_role"):
            rr = user.reviewer_role
            reviewer_role_data = {
                "role": rr.role,
                "is_active": rr.is_active,
                "can_override_confidence": rr.can_override_confidence,
                "can_resolve_conflicts": rr.can_resolve_conflicts,
                "can_manage_roles": rr.can_manage_roles,
            }

        application_data = None
        latest_app = (
            ReviewerApplication.objects.filter(user=user)
            .order_by("-created_at")
            .only("id", "status", "created_at", "message")
            .first()
        )
        if latest_app:
            application_data = {
                "id": str(latest_app.id),
                "status": latest_app.status,
                "message": (latest_app.message or "")[:500],
                "created_at": latest_app.created_at.isoformat(),
            }

        return Response(
            {
                "username": user.username,
                "email": user.email,
                "groups": groups,
                "is_staff": user.is_staff,
                "reviewer_role": reviewer_role_data,
                "reviewer_application": application_data,
            }
        )


class PlatformAdminUserViewSet(viewsets.ReadOnlyModelViewSet):
    """
    List/detail of Django users for the in-app platform admin UI.
    Staff or expert curators (read-only).

    ``?access=`` narrows the list: ``reviewer`` (active reviewer role, or the
    Reviewers/Moderators group), ``curator`` (active expert curators), ``staff``,
    ``inactive``, or ``leftover`` (role removed, still in a review group). Any
    other value is ignored. ``summary/`` counts each filter.
    """

    permission_classes = [IsAuthenticated, IsStaffOrExpertCurator]
    serializer_class = PlatformAdminUserSerializer
    filter_backends = [SearchFilter, OrderingFilter]
    search_fields = ["email", "username", "first_name", "last_name"]
    ordering_fields = ["date_joined", "email", "username"]
    ordering = ["-date_joined"]

    def get_queryset(self):
        queryset = User.objects.select_related(
            "reviewer_role__assigned_by"
        ).prefetch_related("groups")
        # summary/ counts every filter, so it starts from everyone.
        access = self.request.query_params.get("access")
        if self.action == "list" and access in ACCESS_FILTERS:
            return queryset.filter(ACCESS_FILTERS[access])
        return queryset

    @action(detail=False, methods=["get"])
    def summary(self, request):
        """How many people each ``?access=`` filter would list, for the same search."""
        people = self.filter_queryset(self.get_queryset())
        return Response(
            people.aggregate(
                all=Count("pk"),
                **{
                    name: Count("pk", filter=condition)
                    for name, condition in ACCESS_FILTERS.items()
                },
            )
        )


@csrf_exempt
@login_required
def create_submission(request):
    if request.method == "POST":
        try:
            data = json.loads(request.body)
            user = request.user

            heritage_data = data.get("heritage", {})
            title = heritage_data.get("title", "")
            description = heritage_data.get("description", "")
            status = data.get("status", "pending")

            Submission.objects.create(
                title=title,
                description=description,
                contributor=user,
                status=status,
                contribution_data=data,
            )

            return JsonResponse(
                {"message": "Submission saved successfully!"}, status=201
            )

        except json.JSONDecodeError:
            return JsonResponse({"error": "Invalid JSON format"}, status=400)

    return JsonResponse({"error": "Invalid request method"}, status=405)


class PersonalStatsView(APIView):
    """
    API endpoint that returns the logged-in user's personal stats
    including rank, total submissions, accepted submissions, and score.
    """

    permission_classes = [IsAuthenticated]

    @swagger_auto_schema(
        operation_summary="Get personal leaderboard stats",
        operation_description="Returns the leaderboard.",
        responses={
            200: openapi.Schema(
                type=openapi.TYPE_OBJECT,
                properties={
                    "rank": openapi.Schema(
                        type=openapi.TYPE_INTEGER,
                        description="User's rank in the leaderboard",
                    ),
                    "user_id": openapi.Schema(
                        type=openapi.TYPE_INTEGER, description="User ID"
                    ),
                    "username": openapi.Schema(
                        type=openapi.TYPE_STRING, description="Username"
                    ),
                    "total_submissions": openapi.Schema(
                        type=openapi.TYPE_INTEGER,
                        description="Total number of submissions",
                    ),
                    "accepted_submissions": openapi.Schema(
                        type=openapi.TYPE_INTEGER,
                        description="Number of accepted submissions",
                    ),
                    "score": openapi.Schema(
                        type=openapi.TYPE_INTEGER,
                        description="Calculated score",
                    ),
                },
            ),
            404: openapi.Response(description="User not found in leaderboard"),
            401: openapi.Response(
                description="Authentication credentials were not provided or invalid"
            ),
        },
    )
    def get(self, request):
        leaderboard = User.objects.annotate(
            total_submissions=Count("submissions", distinct=True),
            accepted_submissions=Count(
                "submissions", filter=Q(submissions__status="accepted")
            ),
            score=Count("submissions", filter=Q(submissions__status="accepted")) * 10,
        ).order_by("-total_submissions", "-accepted_submissions", "-score")

        current_rank = 1
        user_rank_info = None

        for idx, user in enumerate(leaderboard):
            if idx > 0 and (
                user.total_submissions != leaderboard[idx - 1].total_submissions
                or user.accepted_submissions
                != leaderboard[idx - 1].accepted_submissions
                or user.score != leaderboard[idx - 1].score
            ):
                current_rank = idx + 1

            if user.id == request.user.id:
                user_rank_info = {
                    "rank": current_rank,
                    "user_id": user.id,
                    "username": user.username,
                    "total_submissions": user.total_submissions,
                    "accepted_submissions": user.accepted_submissions,
                    "score": user.score,
                }
                break

        if user_rank_info:
            return Response(user_rank_info)
        else:
            return Response({"detail": "User not found in leaderboard"}, status=404)


class CommentListCreateView(generics.ListCreateAPIView):
    serializer_class = CommentSerializer
    permission_classes = [permissions.IsAuthenticatedOrReadOnly]

    def get_queryset(self):
        """List comments for a single entity (submission_id) or a user (username / user_id)."""
        params = self.request.query_params
        submission_id = (params.get("submission_id") or "").strip()
        username = (params.get("username") or "").strip()
        user_id = (params.get("user_id") or "").strip()

        base = Comments.objects.select_related("user", "submission").order_by(
            "-created_at"
        )

        if submission_id:
            return base.filter(submission_id=submission_id)
        if user_id:
            return base.filter(user_id=user_id)
        if username:
            return base.filter(user__username__iexact=username)
        return Comments.objects.none()

    def perform_create(self, serializer):
        submission_id = self.request.data.get("submission_id")
        if not submission_id:
            raise ValidationError({"submission_id": "This field is required."})

        try:
            submission = Submission.objects.get(id=submission_id)
        except Submission.DoesNotExist:
            raise ValidationError({"submission_id": "Invalid submission ID."})

        serializer.save(user=self.request.user, submission=submission)


class CommentDetailView(generics.RetrieveUpdateDestroyAPIView):
    queryset = Comments.objects.all()
    serializer_class = CommentSerializer
    permission_classes = [permissions.IsAuthenticatedOrReadOnly]

    def perform_update(self, serializer):
        # Only allow comment author to update
        if self.request.user != self.get_object().user:
            raise PermissionDenied("You can only update your own Comments.")
        serializer.save()

    def perform_destroy(self, instance):
        # Only allow comment author to delete
        if self.request.user != instance.user:
            raise PermissionDenied("You can only delete your own Comments.")
        instance.delete()


class SubmissionSuggestionViewSet(viewsets.ModelViewSet):
    queryset = SubmissionEditSuggestion.objects.all()
    serializer_class = SubmissionEditSuggestionSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_permissions(self):
        if self.action in ("approve", "reject", "update", "partial_update", "destroy"):
            return [permissions.IsAuthenticated(), IsReviewerOrAdmin()]
        return [permissions.IsAuthenticated()]

    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        suggestion = self.get_object()
        submission = suggestion.submission

        # Apply suggestion
        submission.title = suggestion.title
        submission.description = suggestion.description
        submission.contribution_data = suggestion.contribution_data
        submission.save()

        suggestion.approved = True
        suggestion.reviewed_by = request.user
        suggestion.reviewed_at = timezone.now()
        suggestion.save()

        return Response({"status": "approved"})

    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        suggestion = self.get_object()
        suggestion.approved = False
        suggestion.reviewed_by = request.user
        suggestion.reviewed_at = timezone.now()
        suggestion.save()

        return Response({"status": "rejected"})


class SubmissionVersionListView(APIView):
    def get(self, request, submission_id, *args, **kwargs):
        # Fetch the submission by its submission_id
        try:
            submission = Submission.objects.get(submission_id=submission_id)
        except Submission.DoesNotExist:
            return Response(
                {"detail": "Submission not found."}, status=status.HTTP_404_NOT_FOUND
            )

        # Get all versions for this submission
        versions = SubmissionVersion.objects.filter(submission=submission).order_by(
            "-version_number"
        )

        # Serialize the versions
        serializer = SubmissionVersionSerializer(versions, many=True)

        return Response(serializer.data, status=status.HTTP_200_OK)


class SubmissionEditSuggestionListView(APIView):
    def get(self, request, submission_id, *args, **kwargs):
        try:
            submission = Submission.objects.get(submission_id=submission_id)
        except Submission.DoesNotExist:
            return Response(
                {"detail": "Submission not found."}, status=status.HTTP_404_NOT_FOUND
            )

        # Get all edit suggestions for this submission
        suggestions = SubmissionEditSuggestion.objects.filter(
            submission=submission
        ).order_by("-created_at")

        # Serialize the suggestions
        serializer = SubmissionEditSuggestionSerializer(suggestions, many=True)

        return Response(serializer.data, status=status.HTTP_200_OK)


class SubmissionIdListView(APIView):
    def get(self, request):
        # Get all submissions, just the ID field
        submissions = Submission.objects.all()
        serializer = SubmissionIdSerializer(submissions, many=True)
        return Response(
            [submission["submission_id"] for submission in serializer.data],
            status=status.HTTP_200_OK,
        )


class UserSerializer(serializers.ModelSerializer):
    class Meta:
        model = User


class UserViewSet(viewsets.ModelViewSet):
    """
    API endpoint that allows users to be viewed or edited.
    """

    queryset = User.objects.all()
    serializer_class = UserSerializer
    permission_classes = [permissions.IsAuthenticated]


class UserStatsAPIView(APIView):
    """Contributor dashboard counters for the signed-in user.

    Recomputed on read: `refresh_user_stats` is signal-driven, so a user who has
    never saved a contribution (or whose rank moved because *other* people
    contributed) would otherwise be served a stale or all-zero row.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        from .signals import refresh_user_stats

        refresh_user_stats(request.user)
        stats, _ = UserStats.objects.get_or_create(user=request.user)
        serializer = UserStatsSerializer(stats)
        return Response(serializer.data)


class TestView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        # request.user is now a Django User object
        roles = []
        return Response({"message": f"Hello {request.user.username}, roles: {roles}"})


class UserProfileDetail(APIView):
    """
    GET: Public endpoint to fetch a user's profile by slug (UUID).
    POST: Protected endpoint to update user's own profile.
    """

    permission_classes = [AllowAny]  # default, overridden per method

    def get_permissions(self):
        if self.request.method == "POST":
            return [IsAuthenticated()]
        return [AllowAny()]

    def get(self, request, *args, **kwargs):
        slug = kwargs.get("slug")
        if not slug:
            return Response(
                {"error": "slug is required"}, status=status.HTTP_400_BAD_REQUEST
            )

        try:
            profile = UserProfile.objects.select_related("user").get(slug=slug)
        except UserProfile.DoesNotExist:
            return Response(
                {"error": "User not found"}, status=status.HTTP_404_NOT_FOUND
            )

        serializer = UserProfileSerializer(profile, context={"request": request})
        return Response(serializer.data, status=status.HTTP_200_OK)

    def post(self, request, *args, **kwargs):
        data = request.data
        slug = kwargs.get("slug")

        if not slug:
            return Response(
                {"error": "slug is required"}, status=status.HTTP_400_BAD_REQUEST
            )

        try:
            profile = UserProfile.objects.select_related("user").get(slug=slug)
        except UserProfile.DoesNotExist:
            return Response(
                {"error": "User not found"}, status=status.HTTP_404_NOT_FOUND
            )

        # Only allow the authenticated user to update their own profile
        if request.user != profile.user:
            return Response(
                {"error": "You do not have permission to update this profile."},
                status=status.HTTP_403_FORBIDDEN,
            )

        # Update fields with serializer
        serializer = UserProfileSerializer(
            profile, data=data, partial=True, context={"request": request}
        )
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data, status=status.HTTP_200_OK)
        else:
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


class UserProfileMeView(APIView):
    """
    GET: Returns the authenticated user's own profile (including slug).
    Used by the frontend to get the current user's slug for navigation
    and isOwn detection.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        profile, _ = UserProfile.objects.get_or_create(user=request.user)
        serializer = UserProfileSerializer(profile, context={"request": request})
        return Response(serializer.data, status=status.HTTP_200_OK)


class UserProfileByUsernameView(APIView):
    """
    GET: Public endpoint to fetch a user's profile by username string.
    Used by heritage tables and contributor links that only know the username.
    """

    permission_classes = [AllowAny]

    def get(self, request, username):
        try:
            user = User.objects.get(username=username)
        except User.DoesNotExist:
            return Response(
                {"error": "User not found"}, status=status.HTTP_404_NOT_FOUND
            )

        profile, _ = UserProfile.objects.get_or_create(user=user)
        serializer = UserProfileSerializer(profile, context={"request": request})
        return Response(serializer.data, status=status.HTTP_200_OK)


def _exclude_private_project_entities(queryset, user):
    """Drop records of non-public projects the user does not belong to.

    Unlike ``scope_entities_for_user`` this leaves the status rules to the
    caller (the entity list has its own tab semantics).
    """
    from .models import Project, ProjectEntity

    if user.is_authenticated and user.is_staff:
        return queryset
    member = Project.objects.none().values("pk")
    if user.is_authenticated:
        member = Project.objects.filter(
            Q(owner=user) | Q(memberships__user=user)
        ).values("pk")
    hidden = Project.objects.exclude(visibility=Project.VISIBILITY_PUBLIC).exclude(
        pk__in=member
    )
    hidden_entities = ProjectEntity.objects.filter(
        project__in=hidden.values("pk")
    ).values("entity_id")
    own = Q(contributor=user) if user.is_authenticated else Q(pk__in=[])
    return queryset.filter(~Q(pk__in=hidden_entities) | own)


class CulturalEntityViewSet(viewsets.ModelViewSet):
    """
    ViewSet for managing Cultural Entities
    """

    queryset = CulturalEntity.objects.all()
    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_fields = ["category", "status", "contributor"]
    search_fields = ["name", "description"]
    ordering_fields = ["created_at", "updated_at", "name"]
    ordering = ["-created_at"]

    def get_serializer_class(self):
        if self.action == "create":
            return CulturalEntityCreateSerializer
        elif self.action == "update" or self.action == "partial_update":
            return CulturalEntityUpdateSerializer
        elif self.action == "list":
            return CulturalEntityListSerializer
        return CulturalEntityDetailSerializer

    def get_permissions(self):
        if self.action in ["create", "my_contributions", "create_revision"]:
            permission_classes = [permissions.IsAuthenticated]
        elif self.action in ["update", "partial_update", "destroy"]:
            permission_classes = [permissions.IsAuthenticated, IsContributorOrReadOnly]
        elif self.action in ["lineage", "child_forks", "fork_diff"]:
            permission_classes = [permissions.IsAuthenticatedOrReadOnly]
        else:
            permission_classes = [permissions.IsAuthenticatedOrReadOnly]
        return [permission() for permission in permission_classes]

    def filter_queryset(self, queryset):
        """When filtering by contributor, hide non-accepted work except for the owner (or staff)."""
        qs = super().filter_queryset(queryset)
        if self.action != "list":
            return qs
        contributor_param = self.request.query_params.get("contributor")
        if not contributor_param:
            return qs
        from uuid import UUID

        try:
            cid = UUID(str(contributor_param))
        except (ValueError, TypeError):
            return qs
        is_owner = self.request.user.is_authenticated and self.request.user.id == cid
        if not is_owner and not self.request.user.is_staff:
            return qs.filter(status="accepted")
        return qs

    def get_queryset(self):
        queryset = CulturalEntity.objects.all()

        # Visibility for the list action:
        #  - staff see everything (a status= filter, if any, is applied by the filter backend);
        #  - an authenticated contributor viewing a non-accepted tab (e.g. "Pending"
        #    sends status=pending_review, or "All" sends all=1) also sees THEIR OWN
        #    non-accepted work alongside the public accepted set — so a just-submitted
        #    entity shows up under Pending instead of vanishing;
        #  - everyone else sees only accepted (the public, reviewed corpus).
        if self.action == "list":
            from apps.contributor_support.privacy import exclude_restricted_wrappers

            user = self.request.user
            params = self.request.query_params
            requested_status = (params.get("status") or "").strip().lower()
            wants_all = str(params.get("all", "")).lower() in ("1", "true", "yes")
            wants_nonpublic = wants_all or (
                bool(requested_status) and requested_status != "accepted"
            )
            if user.is_staff:
                pass
            elif user.is_authenticated and wants_nonpublic:
                from django.db.models import Q

                queryset = queryset.filter(Q(status="accepted") | Q(contributor=user))
            else:
                queryset = queryset.filter(status="accepted")
            if not is_reviewer_or_staff(user):
                hidden = private_entities()
                if user.is_authenticated:
                    hidden = hidden.exclude(contributor=user)
                queryset = queryset.exclude(pk__in=hidden.values("pk"))
            # Records linked to a private project stay with that project's members.
            queryset = _exclude_private_project_entities(queryset, user)
            # An accepted record can still be restricted to its community.
            queryset = exclude_restricted_wrappers(queryset, user)
        else:
            # Detail and custom actions: same scope as every other read path
            # (published, own, project member, or reviewer/staff review material).
            queryset = scope_entities_for_user(queryset, self.request.user)

        # Prefetch related data for performance
        if self.action == "list":
            from django.db.models import Prefetch

            queryset = queryset.select_related(
                "contributor", "current_revision"
            ).prefetch_related(
                Prefetch(
                    "revisions",
                    queryset=Revision.objects.order_by("-revision_number"),
                    to_attr="prefetched_revisions_newest_first",
                ),
                "activities",
            )
        elif self.action == "retrieve":
            queryset = queryset.select_related(
                "contributor", "current_revision"
            ).prefetch_related("revisions", "activities")

        return queryset

    def perform_create(self, serializer):
        entity = serializer.save(contributor=self.request.user)
        create_notification(
            user=self.request.user,
            actor=self.request.user,
            notification_type="submission_update",
            message=f'Your contribution "{entity.name}" has been created and is in draft status.',
            entity=entity,
            link=f"/contribute/my-contributions/entity/{entity.entity_id}",
        )
        reviewer_users = list(
            User.objects.filter(reviewer_role__is_active=True).exclude(
                id=self.request.user.id
            )
        )
        if not reviewer_users:
            # No active reviewers — fall back to staff so a contribution never sits
            # in the queue with nobody notified (the "silent dead end" gap).
            reviewer_users = list(
                User.objects.filter(is_staff=True).exclude(id=self.request.user.id)
            )
        for reviewer in reviewer_users:
            create_notification(
                user=reviewer,
                actor=self.request.user,
                notification_type="submission_update",
                message=f'New contribution "{entity.name}" submitted by {self.request.user.username} — awaiting review.',
                entity=entity,
                link=f"/curation/review/{entity.entity_id}",
            )

    @action(
        detail=False, methods=["get"], permission_classes=[permissions.IsAuthenticated]
    )
    def my_contributions(self, request):
        """
        Get contributions by the current user
        """
        from django.db.models import Prefetch

        contributions = (
            CulturalEntity.objects.filter(contributor=request.user)
            .select_related("contributor", "current_revision")
            .prefetch_related(
                Prefetch(
                    "revisions",
                    queryset=Revision.objects.order_by("-revision_number"),
                    to_attr="prefetched_revisions_newest_first",
                ),
                # Activity.Meta orders by -created_at, so the review timeline and
                # latest_feedback come back newest-first for free.
                "activities__user",
            )
        )
        page = self.paginate_queryset(contributions)
        if page is not None:
            serializer = MyContributionSerializer(page, many=True)
            return self.get_paginated_response(serializer.data)

        serializer = MyContributionSerializer(contributions, many=True)
        return Response(serializer.data)

    @action(
        detail=True,
        methods=["post"],
        permission_classes=[permissions.IsAuthenticated, IsContributorOrReadOnly],
    )
    def create_revision(self, request, pk=None):
        """
        Create a new revision for an existing entity
        """
        entity = self.get_object()

        # A contributor may rework any non-published wrapper state: rejected,
        # draft, or "changes requested" (pending_revision — the verdict the
        # My Contributions "Revise" button is shown for).
        if entity.status not in ["rejected", "draft", "pending_revision"]:
            return Response(
                {
                    "error": "Can only create revisions for rejected, draft, "
                    "or changes-requested entities"
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        serializer = RevisionCreateSerializer(
            data=request.data, context={"entity": entity, "request": request}
        )

        if serializer.is_valid():
            revision = serializer.save()
            return Response(
                RevisionSerializer(revision).data, status=status.HTTP_201_CREATED
            )

        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    @action(
        detail=True, methods=["post"], permission_classes=[permissions.IsAuthenticated]
    )
    def submit_for_review(self, request, pk=None):
        """
        Submit a draft entity for review
        """
        entity = self.get_object()

        if entity.status != "draft":
            return Response(
                {"error": "Only draft entities can be submitted for review"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if entity.contributor != request.user:
            return Response(
                {"error": "Only the contributor can submit for review"},
                status=status.HTTP_403_FORBIDDEN,
            )

        entity.submit_for_review()
        return Response(
            {"message": "Entity submitted for review successfully"},
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=["get"], url_path="lineage")
    def lineage(self, request, pk=None):
        """Return the fork tree this entity belongs to, as far as the caller may read."""
        entity = self.get_object()
        visible = scope_entities_for_user(CulturalEntity.objects.all(), request.user)
        root = visible.filter(pk=entity.root_entity_id).first() or entity
        serializer = ForkLineageNodeSerializer(root, context={"visible": visible})
        return Response(serializer.data)

    @action(detail=True, methods=["get"], url_path="child-forks")
    def child_forks(self, request, pk=None):
        """Return direct child forks of this entity."""
        entity = self.get_object()
        forks = Fork.objects.filter(
            original_entity=entity,
            forked_entity__in=scope_entities_for_user(
                CulturalEntity.objects.all(), request.user
            ).values("pk"),
        ).select_related("forked_by", "original_entity", "forked_entity")
        return Response(
            {
                "entity_id": str(entity.entity_id),
                "entity_name": entity.name,
                "forks": ForkSerializer(forks, many=True).data,
            }
        )

    @action(
        detail=True, methods=["get"], url_path="fork-diff/(?P<fork_entity_id>[^/.]+)"
    )
    def fork_diff(self, request, pk=None, fork_entity_id=None):
        """Cross-entity diff: compare current revision of this entity vs a fork."""
        entity = self.get_object()
        try:
            fork_entity = scope_entities_for_user(
                CulturalEntity.objects.all(), request.user
            ).get(entity_id=fork_entity_id)
        except (CulturalEntity.DoesNotExist, ValueError, DjangoValidationError):
            return Response(
                {"error": "Fork entity not found"}, status=status.HTTP_404_NOT_FOUND
            )

        entity_rev = entity.revisions.order_by("-revision_number").first()
        fork_rev = fork_entity.revisions.order_by("-revision_number").first()

        if not entity_rev or not fork_rev:
            return Response(
                {"error": "One or both entities have no revisions"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        entity_data = entity_rev.data if isinstance(entity_rev.data, dict) else {}
        fork_data = fork_rev.data if isinstance(fork_rev.data, dict) else {}

        diff = {}
        all_keys = set(entity_data.keys()) | set(fork_data.keys())
        for key in sorted(all_keys):
            old_val = entity_data.get(key)
            new_val = fork_data.get(key)
            if old_val != new_val:
                diff[key] = {"old": old_val, "new": new_val}

        return Response(
            {
                "entity_id": str(entity.entity_id),
                "entity_name": entity.name,
                "fork_entity_id": str(fork_entity.entity_id),
                "fork_entity_name": fork_entity.name,
                "entity_revision": RevisionSerializer(entity_rev).data,
                "fork_revision": RevisionSerializer(fork_rev).data,
                "diff": diff,
            }
        )


class ContributionQueueViewSet(viewsets.ReadOnlyModelViewSet):
    """
    ViewSet for viewing and moderating contributions.
    - GET requests need a signed-in user: reviewers and staff see the whole
      queue, everyone else only their own pending work.
    - POST /moderate requires authentication + editor permissions, and nobody
      may moderate a contribution they authored.
    """

    serializer_class = ContributionQueueSerializer
    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_fields = ["category", "status"]
    search_fields = ["name", "description"]
    ordering_fields = ["created_at", "name"]

    def get_permissions(self):
        """
        Reading needs a signed-in user (rows are scoped in ``_queue_base``);
        moderating is restricted to editors.
        """
        if self.request.method in permissions.SAFE_METHODS:
            return [permissions.IsAuthenticated()]
        return [permissions.IsAuthenticated(), IsEditor()]

    def _queue_base(self):
        """Pending records this user may see in the queue."""
        from apps.review_support.services.interest import exclude_declared

        qs = CulturalEntity.objects.filter(
            status__in=["pending_review", "pending_revision"]
        )
        user = self.request.user
        if is_reviewer_or_staff(user):
            return exclude_declared(scope_entities_for_user(qs, user), user)
        return qs.filter(contributor=user)

    def get_queryset(self):
        """
        Only include pending or pending-revision contributions in the queue.
        Optional ``queue_tab``: all | new_claims | conflicts | flagged | expiring | forks
        """
        from datetime import timedelta

        from django.db.models import Count
        from django.utils import timezone

        qs = (
            self._queue_base()
            .select_related("contributor")
            .prefetch_related("activities", "review_flags")
        )

        tab = (self.request.query_params.get("queue_tab") or "all").strip()
        if tab == "new_claims":
            qs = qs.filter(status="pending_review").annotate(
                _activity_total=Count("activities")
            ).filter(_activity_total__lte=1)
        elif tab == "conflicts":
            qs = qs.filter(
                review_flags__flag_type="contradiction",
                review_flags__is_resolved=False,
            ).distinct()
        elif tab == "flagged":
            qs = (
                qs.filter(review_flags__is_resolved=False)
                .exclude(review_flags__flag_type="contradiction")
                .distinct()
            )
        elif tab == "expiring":
            cutoff = timezone.now() - timedelta(days=14)
            qs = qs.filter(status="pending_review", created_at__lt=cutoff)
        elif tab == "forks":
            qs = qs.filter(parent_entity_id__isnull=False)

        return qs

    @action(detail=False, methods=["get"], url_path="queue-counts")
    def queue_counts(self, request):
        """Tab counts for the contribution moderation queue UI."""
        from datetime import timedelta

        from django.db.models import Count
        from django.utils import timezone

        base = self._queue_base()
        cutoff = timezone.now() - timedelta(days=14)

        new_claims = (
            base.filter(status="pending_review")
            .annotate(_activity_total=Count("activities"))
            .filter(_activity_total__lte=1)
            .count()
        )
        conflicts = (
            base.filter(
                review_flags__flag_type="contradiction",
                review_flags__is_resolved=False,
            )
            .distinct()
            .count()
        )
        flagged = (
            base.filter(review_flags__is_resolved=False)
            .exclude(review_flags__flag_type="contradiction")
            .distinct()
            .count()
        )
        expiring = base.filter(
            status="pending_review", created_at__lt=cutoff
        ).count()
        forks = base.filter(parent_entity_id__isnull=False).count()

        return Response(
            {
                "all": base.count(),
                "new_claims": new_claims,
                "conflicts": conflicts,
                "flagged": flagged,
                "expiring": expiring,
                "forks": forks,
            }
        )

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def moderate(self, request, pk=None):
        """
        Moderate a contribution (accept or reject).
        Only for authenticated editors.
        """
        from apps.review_support.services.decisions import guard_moderation

        # Scoped lookup first, then the row lock the decision view also takes.
        entity = CulturalEntity.objects.select_for_update().get(
            pk=self.get_object().pk
        )
        forbid_self_review(request.user, entity, "moderate")
        serializer = ModerationActionSerializer(data=request.data)

        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        action = serializer.validated_data["action"]
        comment = serializer.validated_data.get("comment", "")
        guard_moderation(request.user, entity, action)

        from apps.cidoc_data.registry_slots import MissingEvidence

        from .dual_review import AwaitingSecondReview
        from .models import IllegalStatusTransition

        try:
            if action == "accept":
                entity.accept_contribution(request.user, comment)
                return Response(
                    {"message": "Entity accepted successfully"},
                    status=status.HTTP_200_OK,
                )

            elif action == "reject":
                entity.reject_contribution(request.user, comment)
                return Response(
                    {"message": "Entity rejected successfully"},
                    status=status.HTTP_200_OK,
                )
        except (IllegalStatusTransition, MissingEvidence) as exc:
            return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        except AwaitingSecondReview:
            return Response(
                {
                    "error": "This record needs two independent reviewers. "
                    "Accept it from the review workspace, where each approval is recorded."
                },
                status=status.HTTP_409_CONFLICT,
            )

        return Response({"error": "Invalid action"}, status=status.HTTP_400_BAD_REQUEST)


class RevisionViewSet(viewsets.ReadOnlyModelViewSet):
    """
    ViewSet for viewing revisions
    """

    serializer_class = RevisionSerializer
    permission_classes = [permissions.IsAuthenticatedOrReadOnly]

    def get_queryset(self):
        qs = scope_entities_for_user(
            Revision.objects.select_related("created_by", "entity"),
            self.request.user,
            entity_path="entity",
        )
        entity_id = (self.request.query_params.get("entity") or "").strip()
        if entity_id:
            qs = qs.filter(entity_id=entity_id)
        return qs

    @action(detail=True, methods=["get"])
    def entity_history(self, request, pk=None):
        """
        Get complete history of an entity including revisions and activities
        """
        revision = self.get_object()
        entity = revision.entity

        entity_data = CulturalEntityDetailSerializer(entity).data
        return Response(entity_data)


class ActivityViewSet(viewsets.ReadOnlyModelViewSet):
    """
    ViewSet for viewing activities.

    Activities only ever show for records the caller may read (published
    records for the public, plus their own, their projects' and, for
    reviewers, review material). Without ``?username=`` a signed-in
    non-staff user sees their own activities and those on their own records.
    """

    serializer_class = ActivitySerializer
    filter_backends = [DjangoFilterBackend, OrderingFilter]
    filterset_fields = ["activity_type", "entity"]
    ordering_fields = ["created_at"]
    ordering = ["-created_at"]

    def get_queryset(self):
        user = self.request.user
        username = (self.request.query_params.get("username") or "").strip()

        qs = scope_entities_for_user(
            Activity.objects.all(), user, entity_path="entity"
        )
        if username:
            qs = qs.filter(user__username=username)
        elif user.is_authenticated and not user.is_staff:
            qs = qs.filter(Q(user=user) | Q(entity__contributor=user))

        from apps.review_support.services.blind import hide_blind_activities

        return hide_blind_activities(qs, user).select_related("user", "entity")


class UserReviewDecisionsListView(generics.ListAPIView):
    """
    List of a reviewer's decisions (for user profile), limited to records the
    caller may read.
    GET /data/api/review-decisions-profile/?reviewer=<user_uuid>
    Optional: ``verdict=``, ``search=`` (record name), ``ordering=created_at``.
    """

    permission_classes = [AllowAny]
    serializer_class = ReviewDecisionProfileSerializer
    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_fields = ["verdict"]
    search_fields = ["entity__name"]
    ordering_fields = ["created_at"]

    def get_queryset(self):
        reviewer = (self.request.query_params.get("reviewer") or "").strip()
        if not reviewer:
            return ReviewDecision.objects.none()

        from apps.review_support.services.blind import hide_blind_decisions

        return (
            hide_blind_decisions(
                scope_entities_for_user(
                    ReviewDecision.objects.filter(reviewer_id=reviewer),
                    self.request.user,
                    entity_path="entity",
                ),
                self.request.user,
            )
            .select_related("entity")
            .order_by("-created_at")
        )


# =====================================================================
# REVIEWER / CURATION VIEWS
# =====================================================================


class ReviewQueueViewSet(viewsets.ReadOnlyModelViewSet):
    """
    Triaged review queue with tabs: new_claims, conflicts, flagged, expiring.
    Replaces the flat ContributionQueue with epistemic review categories.

    Ordering: default triage_priority (desc). Also supports created_at / updated_at.
    Query precedence: status base → queue_type tab → stale_days / contradictions_only /
    min_worst_source_rank / my_domain → search (see spec FR-016).
    Pagination: ``page`` + ``limit`` (limit default 10, max 100).
    """

    serializer_class = ContributionQueueSerializer
    filter_backends = [DjangoFilterBackend, SearchFilter]
    filterset_fields = ["category", "status"]
    search_fields = ["name", "description"]
    pagination_class = None

    def get_permissions(self):
        if self.request.method in permissions.SAFE_METHODS:
            return [permissions.IsAuthenticated(), IsCommunityReviewer()]
        return [permissions.IsAuthenticated(), IsCommunityReviewer()]

    def get_queryset(self):
        from apps.review_support.services.escalation import escalated_to_me
        from apps.review_support.services.interest import exclude_declared

        queryset = (
            review_queue.pending_entities()
            .select_related(
                "contributor", "current_revision__created_by", "cidoc_content_type"
            )
            .prefetch_related(
                "activities", "review_flags", "review_decisions", "revisions"
            )
        )

        # Filter by queue tab type
        queue_type = self.request.query_params.get("queue_type", "all")

        queryset = exclude_declared(queryset, self.request.user)
        if queue_type == "escalated":
            queryset = escalated_to_me(queryset, self.request.user)
        else:
            queryset = review_queue.filter_queue(queryset, queue_type)

        stale_raw = (self.request.query_params.get("stale_days") or "").strip()
        if stale_raw.isdigit() and int(stale_raw) > 0:
            queryset = review_queue.waiting_longer_than(queryset, int(stale_raw))

        if (
            self.request.query_params.get("contradictions_only") or ""
        ).lower() == "true":
            queryset = queryset.filter(
                review_flags__flag_type="contradiction",
                review_flags__is_resolved=False,
            ).distinct()

        if hasattr(self.request.user, "reviewer_role"):
            expertise = self.request.query_params.get("my_domain", None)
            if expertise == "true":
                areas = self.request.user.reviewer_role.expertise_areas
                if areas:
                    queryset = queryset.filter(category__in=areas)

        return queryset

    def _ordered_rows(self, request):
        """Every row of the requested queue in display order, with its worst source."""
        from apps.heritage_data.services.triage_scoring import (
            get_active_triage_policy_dict,
            sort_key_for_entity,
        )
        from apps.heritage_data.services.triage_sources import (
            worst_source_type_for_entity,
        )

        queryset = self.filter_queryset(self.get_queryset())
        policy = get_active_triage_policy_dict()

        min_worst = (request.query_params.get("min_worst_source_rank") or "").strip()
        min_worst_i: int | None = int(min_worst) if min_worst.isdigit() else None
        max_trust = (request.query_params.get("max_trust_tier_rank") or "").strip()
        max_trust_i: int | None = int(max_trust) if max_trust.isdigit() else None

        rows = list(queryset)
        worst_map: dict[str, str | None] = {}
        for e in rows:
            worst_map[str(e.entity_id)] = worst_source_type_for_entity(e, policy=policy)

        if min_worst_i is not None:
            from apps.heritage_data.services.triage_scoring import (
                compute_triage_components,
            )

            keep: list = []
            for e in rows:
                c = compute_triage_components(
                    e, worst_source_type=worst_map[str(e.entity_id)], policy=policy
                )
                if c.source_rank >= min_worst_i:
                    keep.append(e)
            rows = keep

        if max_trust_i is not None:
            from apps.heritage_data.services.triage_scoring import (
                compute_triage_components,
            )

            keep = []
            for e in rows:
                c = compute_triage_components(
                    e, worst_source_type=worst_map[str(e.entity_id)], policy=policy
                )
                if c.source_rank <= max_trust_i:
                    keep.append(e)
            rows = keep

        ordering = (request.query_params.get("ordering") or "-triage_priority").strip()
        if "triage_priority" in ordering.replace("-", ""):
            reverse = not ordering.startswith("-")
            rows.sort(
                key=lambda ent: sort_key_for_entity(
                    ent, worst_source_type=worst_map[str(ent.entity_id)], policy=policy
                ),
                reverse=reverse,
            )
        elif ordering.lstrip("-") == "created_at":
            reverse = ordering.startswith("-")
            rows.sort(key=lambda ent: ent.created_at.timestamp(), reverse=reverse)
        elif ordering.lstrip("-") == "updated_at":
            reverse = ordering.startswith("-")
            rows.sort(key=lambda ent: ent.updated_at.timestamp(), reverse=reverse)
        else:
            # The key already sorts the highest priority first.
            rows.sort(
                key=lambda ent: sort_key_for_entity(
                    ent, worst_source_type=worst_map[str(ent.entity_id)], policy=policy
                )
            )
        return rows, worst_map

    def list(self, request, *args, **kwargs):
        rows, worst_map = self._ordered_rows(request)

        try:
            page = max(1, int(request.query_params.get("page", 1)))
        except ValueError:
            page = 1
        try:
            limit = min(100, max(1, int(request.query_params.get("limit", 10))))
        except ValueError:
            limit = 10
        total = len(rows)
        start = (page - 1) * limit
        chunk = rows[start : start + limit]

        ser = self.get_serializer(
            chunk,
            many=True,
            context={
                **self.get_serializer_context(),
                "triage_worst_sources": worst_map,
            },
        )
        next_page = page + 1 if start + limit < total else None
        prev_page = page - 1 if page > 1 else None
        base = request.build_absolute_uri(request.path)
        q = request.query_params.copy()

        def _url(p: int) -> str:
            q["page"] = str(p)
            return f"{base}?{q.urlencode()}"

        return Response(
            {
                "count": total,
                "next": _url(next_page) if next_page else None,
                "previous": _url(prev_page) if prev_page else None,
                "results": ser.data,
            }
        )

    @action(detail=False, methods=["get"], url_path="triage-policy")
    def triage_policy(self, request):
        from apps.heritage_data.services.triage_scoring import (
            get_active_triage_policy_dict,
        )

        policy = get_active_triage_policy_dict()
        return Response(policy)

    @action(detail=False, methods=["get"])
    def queue_counts(self, request):
        """Return counts for each queue tab."""
        from apps.review_support.services.interest import queue_counts_for

        return Response(queue_counts_for(request.user))

    @action(detail=True, methods=["get"])
    def position(self, request, pk=None):
        """Where a record sits in the requested queue, and what comes next.

        Takes the same filters and ordering as the list. ``next_open`` is the
        next record this reviewer can decide: not their own, not one they have
        decided, not one waiting on its contributor.
        """
        rows, _ = self._ordered_rows(request)
        index = next(
            (i for i, e in enumerate(rows) if str(e.entity_id) == str(pk)), None
        )
        # A record already decided has left the queue: start from the top.
        after = rows if index is None else rows[index + 1 :]

        def ref(entity):
            if entity is None:
                return None
            return {"entity_id": str(entity.entity_id), "name": entity.name}

        return Response(
            {
                "count": len(rows),
                "position": None if index is None else index + 1,
                "previous": ref(rows[index - 1]) if index else None,
                "next": ref(after[0]) if index is not None and after else None,
                "next_open": ref(
                    next(
                        (
                            e
                            for e in after
                            if str(e.entity_id) != str(pk)
                            and review_queue.is_open_to(e, request.user)
                        ),
                        None,
                    )
                ),
            }
        )


class SchemaExtensionProposalViewSet(viewsets.ModelViewSet):
    """
    Moderator-gated schema extension proposals (006).
    """

    queryset = SchemaExtensionProposal.objects.all().select_related("author")
    http_method_names = ["get", "post", "patch", "head", "options"]
    pagination_class = OptInLimitOffsetPagination

    def get_serializer_class(self):
        if self.action == "create":
            return SchemaExtensionProposalCreateSerializer
        if self.action in ("partial_update", "update"):
            return SchemaExtensionProposalPatchSerializer
        return SchemaExtensionProposalSerializer

    def get_permissions(self):
        if self.action in ("approve", "reject", "publish"):
            return [permissions.IsAuthenticated(), IsSchemaExtensionModerator()]
        return [permissions.IsAuthenticated()]

    def get_queryset(self):
        qs = super().get_queryset().order_by("-created_at")
        status_filter = self.request.query_params.get("status")
        if status_filter:
            qs = qs.filter(status=status_filter)
        user = self.request.user
        if user.is_staff or user.groups.filter(name="Moderators").exists():
            return qs
        return qs.filter(author=user)

    def perform_create(self, serializer):
        require_contributor_terms(self.request.user)
        serializer.save(author=self.request.user)

    def perform_update(self, serializer):
        proposal = serializer.instance
        if (
            proposal.author_id != self.request.user.id
            and not self.request.user.is_staff
        ):
            raise PermissionDenied()
        if proposal.status != SchemaExtensionProposal.STATUS_DRAFT:
            raise ValidationError("Only draft proposals can be edited.")
        serializer.save()

    @action(detail=True, methods=["post"], url_path="submit")
    def submit(self, request, pk=None):
        proposal = self.get_object()
        if proposal.author_id != request.user.id and not request.user.is_staff:
            return Response({"detail": "Forbidden"}, status=status.HTTP_403_FORBIDDEN)
        if proposal.status != SchemaExtensionProposal.STATUS_DRAFT:
            return Response(
                {"detail": "Not a draft"}, status=status.HTTP_400_BAD_REQUEST
            )
        from apps.cidoc_data.linkml_loader import build_fresh_payload
        from apps.heritage_data.services.schema_proposal_keys import (
            extract_conflict_keys,
        )
        from apps.heritage_data.services.schema_proposal_publish import (
            append_audit,
            overlapping_active_proposals,
        )

        keys = extract_conflict_keys(proposal.proposed_yaml)
        if overlapping_active_proposals(keys=keys, exclude_pk=proposal.pk):
            return Response(
                {"detail": "Overlaps another submitted or approved proposal."},
                status=status.HTTP_409_CONFLICT,
            )
        try:
            payload = build_fresh_payload()
            base_ver = payload.get("schema_version") or ""
        except Exception:
            base_ver = ""
        proposal.status = SchemaExtensionProposal.STATUS_SUBMITTED
        proposal.submitted_at = timezone.now()
        proposal.base_schema_version = base_ver
        proposal.conflict_keys = keys
        proposal.save(
            update_fields=[
                "status",
                "submitted_at",
                "base_schema_version",
                "conflict_keys",
                "updated_at",
            ]
        )
        append_audit(
            proposal,
            actor=request.user,
            action="submitted",
            from_status=SchemaExtensionProposal.STATUS_DRAFT,
            to_status=SchemaExtensionProposal.STATUS_SUBMITTED,
        )
        return Response(SchemaExtensionProposalSerializer(proposal).data)

    @action(detail=True, methods=["post"], url_path="withdraw")
    def withdraw(self, request, pk=None):
        proposal = self.get_object()
        if proposal.author_id != request.user.id and not request.user.is_staff:
            return Response({"detail": "Forbidden"}, status=status.HTTP_403_FORBIDDEN)
        if proposal.status not in (
            SchemaExtensionProposal.STATUS_DRAFT,
            SchemaExtensionProposal.STATUS_SUBMITTED,
        ):
            return Response(
                {"detail": "Cannot withdraw"}, status=status.HTTP_400_BAD_REQUEST
            )
        old = proposal.status
        proposal.status = SchemaExtensionProposal.STATUS_WITHDRAWN
        proposal.resolved_at = timezone.now()
        proposal.save(update_fields=["status", "resolved_at", "updated_at"])
        from apps.heritage_data.services.schema_proposal_publish import append_audit

        append_audit(
            proposal,
            actor=request.user,
            action="withdrawn",
            from_status=old,
            to_status=SchemaExtensionProposal.STATUS_WITHDRAWN,
        )
        return Response(SchemaExtensionProposalSerializer(proposal).data)

    @action(detail=True, methods=["post"], url_path="approve")
    def approve(self, request, pk=None):
        proposal = self.get_object()
        forbid_own_proposal(request.user, proposal)
        if proposal.status != SchemaExtensionProposal.STATUS_SUBMITTED:
            return Response(
                {"detail": "Not submitted"}, status=status.HTTP_400_BAD_REQUEST
            )
        comment = (request.data.get("comment") or "").strip()
        proposal.status = SchemaExtensionProposal.STATUS_APPROVED
        proposal.moderator_comment = comment
        proposal.save(update_fields=["status", "moderator_comment", "updated_at"])
        from apps.heritage_data.services.schema_proposal_publish import append_audit

        append_audit(
            proposal,
            actor=request.user,
            action="approved",
            from_status=SchemaExtensionProposal.STATUS_SUBMITTED,
            to_status=SchemaExtensionProposal.STATUS_APPROVED,
            comment=comment,
        )
        return Response(SchemaExtensionProposalSerializer(proposal).data)

    @action(detail=True, methods=["post"], url_path="reject")
    def reject(self, request, pk=None):
        proposal = self.get_object()
        forbid_own_proposal(request.user, proposal)
        if proposal.status != SchemaExtensionProposal.STATUS_SUBMITTED:
            return Response(
                {"detail": "Not submitted"}, status=status.HTTP_400_BAD_REQUEST
            )
        comment = (request.data.get("comment") or "").strip()
        if not comment:
            return Response(
                {"detail": "comment required"}, status=status.HTTP_400_BAD_REQUEST
            )
        proposal.status = SchemaExtensionProposal.STATUS_REJECTED
        proposal.moderator_comment = comment
        proposal.resolved_at = timezone.now()
        proposal.save(
            update_fields=["status", "moderator_comment", "resolved_at", "updated_at"]
        )
        from apps.heritage_data.services.schema_proposal_publish import append_audit

        append_audit(
            proposal,
            actor=request.user,
            action="rejected",
            from_status=SchemaExtensionProposal.STATUS_SUBMITTED,
            to_status=SchemaExtensionProposal.STATUS_REJECTED,
            comment=comment,
        )
        return Response(SchemaExtensionProposalSerializer(proposal).data)

    @action(detail=True, methods=["post"], url_path="publish")
    def publish(self, request, pk=None):
        proposal = self.get_object()
        if proposal.status != SchemaExtensionProposal.STATUS_APPROVED:
            return Response(
                {"detail": "Not approved"}, status=status.HTTP_400_BAD_REQUEST
            )
        from apps.heritage_data.services.schema_proposal_publish import publish_proposal

        try:
            info = publish_proposal(proposal, request.user)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response({**SchemaExtensionProposalSerializer(proposal).data, **info})

    @action(detail=True, methods=["get"], url_path="audit")
    def audit(self, request, pk=None):
        proposal = self.get_object()
        rows = proposal.audit_events.all()
        return Response(SchemaExtensionAuditEventSerializer(rows, many=True).data)


class EntityProposalViewSet(viewsets.ModelViewSet):
    """Contributor entity proposals; moderator approval materializes EntityCluster (007)."""

    queryset = EntityProposal.objects.select_related(
        "author",
        "existing_cluster",
        "materialized_cluster",
    ).all()
    http_method_names = ["get", "post", "patch", "head", "options"]
    pagination_class = OptInLimitOffsetPagination

    def get_serializer_class(self):
        if self.action == "create":
            return EntityProposalCreateSerializer
        if self.action in ("partial_update", "update"):
            return EntityProposalPatchSerializer
        return EntityProposalSerializer

    def get_permissions(self):
        if self.action in ("approve", "reject"):
            return [permissions.IsAuthenticated(), IsSchemaExtensionModerator()]
        return [permissions.IsAuthenticated()]

    def get_queryset(self):
        qs = super().get_queryset().order_by("-created_at")
        status_filter = self.request.query_params.get("status")
        if status_filter:
            qs = qs.filter(status=status_filter)
        user = self.request.user
        if user.is_staff or user.groups.filter(name="Moderators").exists():
            return qs
        return qs.filter(author=user)

    def perform_create(self, serializer):
        require_contributor_terms(self.request.user)
        serializer.save(author=self.request.user)

    def perform_update(self, serializer):
        proposal = serializer.instance
        if (
            proposal.author_id != self.request.user.id
            and not self.request.user.is_staff
        ):
            raise PermissionDenied()
        if proposal.status != EntityProposal.STATUS_DRAFT:
            raise ValidationError("Only draft proposals can be edited.")
        serializer.save()

    @action(detail=True, methods=["post"], url_path="submit")
    def submit(self, request, pk=None):
        proposal = self.get_object()
        if proposal.author_id != request.user.id and not request.user.is_staff:
            return Response({"detail": "Forbidden"}, status=status.HTTP_403_FORBIDDEN)
        if proposal.status != EntityProposal.STATUS_DRAFT:
            return Response(
                {"detail": "Not a draft"}, status=status.HTTP_400_BAD_REQUEST
            )
        from apps.heritage_data.services import kg_proposals as kg

        try:
            kg.validate_entity_proposal_ready(proposal)
        except ValidationError as exc:
            return Response(exc.detail, status=status.HTTP_400_BAD_REQUEST)
        old = proposal.status
        proposal.status = EntityProposal.STATUS_SUBMITTED
        proposal.submitted_at = timezone.now()
        proposal.save(update_fields=["status", "submitted_at", "updated_at"])
        kg.append_entity_audit(
            proposal,
            actor=request.user,
            action="submitted",
            from_status=old,
            to_status=EntityProposal.STATUS_SUBMITTED,
        )
        return Response(EntityProposalSerializer(proposal).data)

    @action(detail=True, methods=["post"], url_path="withdraw")
    def withdraw(self, request, pk=None):
        proposal = self.get_object()
        if proposal.author_id != request.user.id and not request.user.is_staff:
            return Response({"detail": "Forbidden"}, status=status.HTTP_403_FORBIDDEN)
        if proposal.status not in (
            EntityProposal.STATUS_DRAFT,
            EntityProposal.STATUS_SUBMITTED,
        ):
            return Response(
                {"detail": "Cannot withdraw"}, status=status.HTTP_400_BAD_REQUEST
            )
        old = proposal.status
        proposal.status = EntityProposal.STATUS_WITHDRAWN
        proposal.resolved_at = timezone.now()
        proposal.save(update_fields=["status", "resolved_at", "updated_at"])
        from apps.heritage_data.services import kg_proposals as kg

        kg.append_entity_audit(
            proposal,
            actor=request.user,
            action="withdrawn",
            from_status=old,
            to_status=EntityProposal.STATUS_WITHDRAWN,
        )
        return Response(EntityProposalSerializer(proposal).data)

    @action(detail=True, methods=["post"], url_path="approve")
    def approve(self, request, pk=None):
        proposal = self.get_object()
        forbid_own_proposal(request.user, proposal)
        if proposal.status != EntityProposal.STATUS_SUBMITTED:
            return Response(
                {"detail": "Not submitted"}, status=status.HTTP_400_BAD_REQUEST
            )
        comment = (request.data.get("comment") or "").strip()
        from apps.heritage_data.services import kg_proposals as kg

        try:
            kg.materialize_entity_proposal(proposal, request.user)
        except ValidationError as exc:
            return Response(exc.detail, status=status.HTTP_400_BAD_REQUEST)
        proposal.refresh_from_db()
        kg.append_entity_audit(
            proposal,
            actor=request.user,
            action="approved",
            from_status=EntityProposal.STATUS_SUBMITTED,
            to_status=EntityProposal.STATUS_APPROVED,
            comment=comment,
        )
        proposal.moderator_comment = comment
        proposal.save(update_fields=["moderator_comment", "updated_at"])
        return Response(EntityProposalSerializer(proposal).data)

    @action(detail=True, methods=["post"], url_path="reject")
    def reject(self, request, pk=None):
        proposal = self.get_object()
        forbid_own_proposal(request.user, proposal)
        if proposal.status != EntityProposal.STATUS_SUBMITTED:
            return Response(
                {"detail": "Not submitted"}, status=status.HTTP_400_BAD_REQUEST
            )
        comment = (request.data.get("comment") or "").strip()
        if not comment:
            return Response(
                {"detail": "comment required"}, status=status.HTTP_400_BAD_REQUEST
            )
        proposal.status = EntityProposal.STATUS_REJECTED
        proposal.moderator_comment = comment
        proposal.resolved_at = timezone.now()
        proposal.save(
            update_fields=["status", "moderator_comment", "resolved_at", "updated_at"]
        )
        from apps.heritage_data.services import kg_proposals as kg

        kg.append_entity_audit(
            proposal,
            actor=request.user,
            action="rejected",
            from_status=EntityProposal.STATUS_SUBMITTED,
            to_status=EntityProposal.STATUS_REJECTED,
            comment=comment,
        )
        return Response(EntityProposalSerializer(proposal).data)

    @action(detail=True, methods=["get"], url_path="audit")
    def audit(self, request, pk=None):
        proposal = self.get_object()
        rows = proposal.audit_events.all()
        return Response(EntityProposalAuditEventSerializer(rows, many=True).data)


class RelationshipProposalViewSet(viewsets.ModelViewSet):
    """Relationship proposals; moderator approval creates HeritageAssertion (007)."""

    queryset = RelationshipProposal.objects.select_related(
        "author",
        "predicate",
        "primary_source",
        "materialized_assertion",
    ).all()
    http_method_names = ["get", "post", "patch", "head", "options"]
    pagination_class = OptInLimitOffsetPagination

    def get_serializer_class(self):
        if self.action == "create":
            return RelationshipProposalCreateSerializer
        if self.action in ("partial_update", "update"):
            return RelationshipProposalPatchSerializer
        return RelationshipProposalSerializer

    def get_permissions(self):
        if self.action in ("approve", "reject"):
            return [permissions.IsAuthenticated(), IsSchemaExtensionModerator()]
        return [permissions.IsAuthenticated()]

    def get_queryset(self):
        qs = super().get_queryset().order_by("-created_at")
        status_filter = self.request.query_params.get("status")
        if status_filter:
            qs = qs.filter(status=status_filter)
        user = self.request.user
        if user.is_staff or user.groups.filter(name="Moderators").exists():
            return qs
        return qs.filter(author=user)

    def perform_create(self, serializer):
        require_contributor_terms(self.request.user)
        serializer.save(author=self.request.user)

    def perform_update(self, serializer):
        proposal = serializer.instance
        if (
            proposal.author_id != self.request.user.id
            and not self.request.user.is_staff
        ):
            raise PermissionDenied()
        if proposal.status != RelationshipProposal.STATUS_DRAFT:
            raise ValidationError("Only draft proposals can be edited.")
        serializer.save()

    @action(detail=True, methods=["post"], url_path="submit")
    def submit(self, request, pk=None):
        proposal = self.get_object()
        if proposal.author_id != request.user.id and not request.user.is_staff:
            return Response({"detail": "Forbidden"}, status=status.HTTP_403_FORBIDDEN)
        if proposal.status != RelationshipProposal.STATUS_DRAFT:
            return Response(
                {"detail": "Not a draft"}, status=status.HTTP_400_BAD_REQUEST
            )
        from apps.heritage_data.services import kg_proposals as kg

        try:
            kg.validate_relationship_proposal_ready(proposal)
        except ValidationError as exc:
            return Response(exc.detail, status=status.HTTP_400_BAD_REQUEST)
        old = proposal.status
        proposal.status = RelationshipProposal.STATUS_SUBMITTED
        proposal.submitted_at = timezone.now()
        proposal.save(update_fields=["status", "submitted_at", "updated_at"])
        kg.append_relationship_audit(
            proposal,
            actor=request.user,
            action="submitted",
            from_status=old,
            to_status=RelationshipProposal.STATUS_SUBMITTED,
        )
        return Response(RelationshipProposalSerializer(proposal).data)

    @action(detail=True, methods=["post"], url_path="withdraw")
    def withdraw(self, request, pk=None):
        proposal = self.get_object()
        if proposal.author_id != request.user.id and not request.user.is_staff:
            return Response({"detail": "Forbidden"}, status=status.HTTP_403_FORBIDDEN)
        if proposal.status not in (
            RelationshipProposal.STATUS_DRAFT,
            RelationshipProposal.STATUS_SUBMITTED,
        ):
            return Response(
                {"detail": "Cannot withdraw"}, status=status.HTTP_400_BAD_REQUEST
            )
        old = proposal.status
        proposal.status = RelationshipProposal.STATUS_WITHDRAWN
        proposal.resolved_at = timezone.now()
        proposal.save(update_fields=["status", "resolved_at", "updated_at"])
        from apps.heritage_data.services import kg_proposals as kg

        kg.append_relationship_audit(
            proposal,
            actor=request.user,
            action="withdrawn",
            from_status=old,
            to_status=RelationshipProposal.STATUS_WITHDRAWN,
        )
        return Response(RelationshipProposalSerializer(proposal).data)

    @action(detail=True, methods=["post"], url_path="approve")
    def approve(self, request, pk=None):
        proposal = self.get_object()
        forbid_own_proposal(request.user, proposal)
        if proposal.status != RelationshipProposal.STATUS_SUBMITTED:
            return Response(
                {"detail": "Not submitted"}, status=status.HTTP_400_BAD_REQUEST
            )
        comment = (request.data.get("comment") or "").strip()
        from apps.heritage_data.services import kg_proposals as kg

        try:
            kg.materialize_relationship_proposal(proposal, request.user)
        except ValidationError as exc:
            return Response(exc.detail, status=status.HTTP_400_BAD_REQUEST)
        proposal.refresh_from_db()
        kg.append_relationship_audit(
            proposal,
            actor=request.user,
            action="approved",
            from_status=RelationshipProposal.STATUS_SUBMITTED,
            to_status=RelationshipProposal.STATUS_APPROVED,
            comment=comment,
        )
        proposal.moderator_comment = comment
        proposal.save(update_fields=["moderator_comment", "updated_at"])
        return Response(RelationshipProposalSerializer(proposal).data)

    @action(detail=True, methods=["post"], url_path="reject")
    def reject(self, request, pk=None):
        proposal = self.get_object()
        forbid_own_proposal(request.user, proposal)
        if proposal.status != RelationshipProposal.STATUS_SUBMITTED:
            return Response(
                {"detail": "Not submitted"}, status=status.HTTP_400_BAD_REQUEST
            )
        comment = (request.data.get("comment") or "").strip()
        if not comment:
            return Response(
                {"detail": "comment required"}, status=status.HTTP_400_BAD_REQUEST
            )
        proposal.status = RelationshipProposal.STATUS_REJECTED
        proposal.moderator_comment = comment
        proposal.resolved_at = timezone.now()
        proposal.save(
            update_fields=["status", "moderator_comment", "resolved_at", "updated_at"]
        )
        from apps.heritage_data.services import kg_proposals as kg

        kg.append_relationship_audit(
            proposal,
            actor=request.user,
            action="rejected",
            from_status=RelationshipProposal.STATUS_SUBMITTED,
            to_status=RelationshipProposal.STATUS_REJECTED,
            comment=comment,
        )
        return Response(RelationshipProposalSerializer(proposal).data)

    @action(detail=True, methods=["get"], url_path="audit")
    def audit(self, request, pk=None):
        proposal = self.get_object()
        rows = proposal.audit_events.all()
        return Response(RelationshipProposalAuditEventSerializer(rows, many=True).data)


class ReviewWorkspaceView(generics.RetrieveAPIView):
    """
    Three-panel review workspace for a single entity.
    Returns full context: entity state, provenance history, submission detail,
    contributor stats, and review history.
    """

    serializer_class = ReviewWorkspaceSerializer
    permission_classes = [permissions.IsAuthenticated, IsCommunityReviewer]
    lookup_field = "entity_id"
    queryset = CulturalEntity.objects.select_related(
        "contributor", "current_revision"
    ).prefetch_related("revisions", "activities", "review_decisions", "review_flags")


class SubmitReviewDecisionView(generics.CreateAPIView):
    """
    Submit a review decision on an entity.
    Applies the verdict (accept/reject/escalate/request_changes) and
    logs the appropriate activity.
    """

    serializer_class = ReviewDecisionCreateSerializer
    permission_classes = [permissions.IsAuthenticated, IsCommunityReviewer]

    @transaction.atomic
    def create(self, request, entity_id=None, *args, **kwargs):
        # Lock the row: two reviewers deciding at once must see each other.
        try:
            entity = CulturalEntity.objects.select_for_update().get(entity_id=entity_id)
        except CulturalEntity.DoesNotExist:
            return Response(
                {"error": "Entity not found"}, status=status.HTTP_404_NOT_FOUND
            )

        serializer = self.get_serializer(
            data=request.data, context={"request": request, "entity": entity}
        )
        serializer.is_valid(raise_exception=True)

        from apps.review_support.services.decisions import ensure_can_decide
        from apps.review_support.services.escalation import (
            notify_expert,
            validate_escalation,
        )
        from apps.review_support.services.interest import declared_reviewer_ids
        from apps.review_support.services.reasons import (
            clean_reason_code,
            record_reason,
        )
        from apps.review_support.services.settlement import hold_for_settlement

        # Refused after declaring an interest, and while a dispute is open.
        ensure_can_decide(request.user, entity)

        verdict = serializer.validated_data["verdict"]
        feedback = serializer.validated_data.get("feedback", "")
        reason_code = clean_reason_code(request.data.get("reason_code"))

        # Nobody decides their own work (or a revision they wrote). Asking an
        # expert to look at it decides nothing, so that stays open.
        if verdict != "escalate":
            forbid_self_review(request.user, entity, "decide on")

        from apps.cidoc_data.canonical_status import (
            CanonicalStatus,
            to_canonical_status,
        )

        current = to_canonical_status(entity.status)
        # Sending back and escalating are steps inside a review. From a stale tab
        # they would pull a published record out of publication.
        if (
            verdict in ("request_changes", "escalate")
            and current != CanonicalStatus.PENDING_REVIEW
        ) or (
            verdict == "accept" and current == CanonicalStatus.ACCEPTED
        ):
            return Response(
                {
                    "error": "This record has already been decided "
                    f"({entity.status.replace('_', ' ')}), so nothing was changed. "
                    "Reload the page to see the outcome."
                },
                status=status.HTTP_409_CONFLICT,
            )

        expert = serializer.validated_data.get("escalated_to")
        if verdict == "escalate" and expert:
            validate_escalation(request.user, entity, expert)

        revision = entity.current_revision or entity.get_latest_revision()
        if verdict == "accept":
            from .dual_review import REQUIRED_APPROVALS, status_for

            dual = status_for(entity)
            if dual["required"] and request.user.username in dual["approvals"]:
                # Already counted: repeating it adds no approval and must not
                # log a second decision or notify the other reviewers again.
                return Response(
                    {
                        "status": "awaiting_second_review",
                        "detail": "Your approval is already recorded. A second "
                        "reviewer must also accept this record.",
                        "approvals": dual["approvals"],
                        "needed": REQUIRED_APPROVALS,
                    },
                    status=status.HTTP_202_ACCEPTED,
                )

        # Create the review decision record
        decision = ReviewDecision.objects.create(
            entity=entity,
            reviewer=request.user,
            revision_reviewed=revision,
            **serializer.validated_data,
        )
        record_reason(decision, reason_code)
        # A rejection against a first approval waits for an expert curator.
        held = hold_for_settlement(decision)
        if held:
            return Response(held, status=status.HTTP_202_ACCEPTED)

        from apps.cidoc_data.registry_slots import MissingEvidence

        from .dual_review import AwaitingSecondReview
        from .models import IllegalStatusTransition

        # Apply the verdict
        if verdict in ("accept", "reject"):
            try:
                if verdict == "reject":
                    entity.reject_contribution(request.user, feedback)
                else:
                    entity.accept_contribution(request.user, feedback)
            except AwaitingSecondReview as exc:
                # Keep the decision: it is the first of the two approvals.
                Activity.objects.create(
                    entity=entity,
                    user=request.user,
                    activity_type="commented",
                    comment=f"First approval by {request.user.username}; awaiting a second reviewer.",
                )
                others = (
                    User.objects.filter(reviewer_role__is_active=True)
                    .exclude(pk__in=[request.user.pk, entity.contributor_id])
                    .exclude(pk__in=declared_reviewer_ids(entity))
                )
                for other in others:
                    Notification.objects.create(
                        user=other,
                        # No actor: the second review is blind to the first.
                        actor=None,
                        notification_type="submission_update",
                        message=f'"{entity.name}" needs a second reviewer before it is published.',
                        entity=entity,
                        link=f"/curation/review/{entity.entity_id}",
                    )
                return Response(
                    {
                        "status": "awaiting_second_review",
                        "detail": str(exc),
                        "approvals": exc.approvals,
                        "needed": 2,
                    },
                    status=status.HTTP_202_ACCEPTED,
                )
            except (IllegalStatusTransition, MissingEvidence) as exc:
                decision.delete()
                return Response(
                    {"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST
                )
        elif verdict == "request_changes":
            entity.status = "pending_revision"
            entity.save()
            Activity.objects.create(
                entity=entity,
                user=request.user,
                activity_type="changes_requested",
                comment=feedback,
            )
        elif verdict == "escalate":
            Activity.objects.create(
                entity=entity,
                user=request.user,
                activity_type="escalated",
                comment=feedback,
            )
            notify_expert(decision)

        # Handle conflict resolution
        conflict_handling = serializer.validated_data.get(
            "conflict_handling", "not_applicable"
        )
        if conflict_handling != "not_applicable":
            # Resolve contradiction flags
            entity.review_flags.filter(
                flag_type="contradiction", is_resolved=False
            ).update(
                is_resolved=True, resolved_by=request.user, resolved_at=timezone.now()
            )
            Activity.objects.create(
                entity=entity,
                user=request.user,
                activity_type="conflict_resolved",
                comment=serializer.validated_data.get("reconciliation_note", ""),
            )

        # Notify contributor about the review decision
        verdict_labels = {
            "accept": "accepted",
            "reject": "rejected",
            "request_changes": "sent back for changes",
            "escalate": "escalated to an expert",
        }
        verdict_label = verdict_labels.get(verdict, verdict)
        create_notification(
            user=entity.contributor,
            actor=request.user,
            notification_type="review_decision",
            message=f'Your contribution "{entity.name}" has been {verdict_label} by {request.user.username}.'
            + (f" Feedback: {feedback[:200]}" if feedback else ""),
            entity=entity,
            # The tracker shows the full note and the way to act on it.
            link=f"/contribute/my-contributions/entity/{entity.entity_id}",
        )

        return Response(
            ReviewDecisionSerializer(decision).data, status=status.HTTP_201_CREATED
        )


class ReviewFlagViewSet(viewsets.ModelViewSet):
    """
    CRUD for review flags — community members can flag entities,
    reviewers can resolve flags.
    """

    filter_backends = [DjangoFilterBackend]
    filterset_fields = ["flag_type", "is_resolved", "entity"]

    def get_serializer_class(self):
        if self.action == "create":
            return ReviewFlagCreateSerializer
        return ReviewFlagSerializer

    def get_permissions(self):
        if self.action == "create":
            return [permissions.IsAuthenticated()]
        if self.action in ["update", "partial_update", "destroy", "resolve"]:
            return [permissions.IsAuthenticated(), IsCommunityReviewer()]
        return [permissions.IsAuthenticated()]

    def get_queryset(self):
        """Every flag for reviewers; anyone else sees only the flags they raised.

        A flag names its reporter and can describe a sensitive or unpublished
        record, so it is not for every signed-in account.
        """
        flags = ReviewFlag.objects.select_related(
            "entity", "flagged_by", "resolved_by"
        )
        if is_reviewer_or_staff(self.request.user):
            return flags
        return flags.filter(flagged_by=self.request.user)

    def perform_create(self, serializer):
        serializer.save(flagged_by=self.request.user)

    @action(detail=True, methods=["post"])
    def resolve(self, request, pk=None):
        """Resolve a flag."""
        flag = self.get_object()
        flag.is_resolved = True
        flag.resolved_by = request.user
        flag.resolved_at = timezone.now()
        flag.save()
        return Response(ReviewFlagSerializer(flag).data)


class ReviewerRoleViewSet(viewsets.ModelViewSet):
    """
    Manage reviewer roles. Only Expert Curators can assign/modify roles.
    """

    serializer_class = ReviewerRoleSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_permissions(self):
        if self.action == "my_role":
            return [permissions.IsAuthenticated()]
        if self.action in ["assign", "revoke"]:
            return [permissions.IsAuthenticated(), IsExpertCurator()]
        if self.action in ["create", "update", "partial_update", "destroy"]:
            return [permissions.IsAuthenticated(), IsExpertCurator()]
        if self.action in ["list", "retrieve"]:
            return [permissions.IsAuthenticated(), IsStaffOrExpertCurator()]
        return [permissions.IsAuthenticated(), IsStaffOrExpertCurator()]

    def get_queryset(self):
        return ReviewerRole.objects.select_related("user", "assigned_by")

    @action(detail=False, methods=["get"])
    def my_role(self, request):
        """Get the current user's reviewer role."""
        try:
            role = ReviewerRole.objects.get(user=request.user)
            return Response(ReviewerRoleSerializer(role).data)
        except ReviewerRole.DoesNotExist:
            return Response(
                {"detail": "No reviewer role assigned"},
                status=status.HTTP_404_NOT_FOUND,
            )

    @action(detail=False, methods=["post"])
    def assign(self, request):
        """Expert Curator assigns a reviewer role to a user."""
        serializer = ReviewerRoleAssignSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        try:
            user = User.objects.get(id=serializer.validated_data["user_id"])
        except User.DoesNotExist:
            return Response(
                {"error": "User not found"}, status=status.HTTP_404_NOT_FOUND
            )

        # Areas left out of the request keep what is already recorded.
        role, created = set_reviewer_role(
            request.user,
            user,
            role=serializer.validated_data["role"],
            expertise_areas=serializer.validated_data.get("expertise_areas"),
        )
        return Response(
            ReviewerRoleSerializer(role).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )

    @action(detail=True, methods=["post"])
    def revoke(self, request, pk=None):
        """Deactivate a role and leave both review groups. The role stays on
        record, so it can be restored with ``assign``."""
        role, _ = set_reviewer_role(
            request.user, self.get_object().user, is_active=False
        )
        return Response(ReviewerRoleSerializer(role).data)

    def create(self, request, *args, **kwargs):
        # ``user`` is read-only on the serializer, so this could only ever crash.
        raise MethodNotAllowed(
            "POST", detail="Use reviewer-roles/assign/ with a user_id and a role."
        )

    def perform_update(self, serializer):
        changes = serializer.validated_data
        serializer.instance, _ = set_reviewer_role(
            self.request.user,
            serializer.instance.user,
            role=changes.get("role"),
            is_active=changes.get("is_active", serializer.instance.is_active),
            expertise_areas=changes.get("expertise_areas"),
        )

    def perform_destroy(self, instance):
        delete_reviewer_role(self.request.user, instance.user)


class ReviewerApplicationViewSet(mixins.CreateModelMixin, viewsets.GenericViewSet):
    """
    Request reviewer access. Staff (or a curator) approves in Django admin.
    """

    permission_classes = [IsAuthenticated]
    http_method_names = ["post", "head", "options", "get"]

    def get_serializer_class(self):
        if self.action == "create":
            return ReviewerApplicationCreateSerializer
        return ReviewerApplicationSerializer

    @action(detail=False, methods=["get"])
    def mine(self, request):
        app = (
            ReviewerApplication.objects.filter(user=request.user)
            .order_by("-created_at")
            .first()
        )
        if not app:
            return Response(
                {
                    "id": None,
                    "message": None,
                    "status": None,
                    "created_at": None,
                    "updated_at": None,
                }
            )
        return Response(ReviewerApplicationSerializer(app).data)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        self.perform_create(serializer)
        return Response(
            ReviewerApplicationSerializer(serializer.instance).data,
            status=status.HTTP_201_CREATED,
        )

    @action(detail=False, methods=["post"], url_path="mine/withdraw")
    def withdraw_mine(self, request):
        """Remove the caller's pending application so they can submit again later."""
        app = ReviewerApplication.objects.filter(
            user=request.user, status="pending"
        ).first()
        if not app:
            return Response(
                {"detail": "No pending application to withdraw."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        app.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class ReviewerDashboardView(APIView):
    """
    Reviewer's homepage dashboard — queue stats, impact metrics,
    and recent activity in their domain.
    """

    permission_classes = [permissions.IsAuthenticated, IsCommunityReviewer]

    def get(self, request):
        user = request.user
        from datetime import timedelta

        now = timezone.now()
        week_ago = now - timedelta(days=7)

        from apps.review_support.services.blind import hide_blind_activities
        from apps.review_support.services.interest import queue_counts_for

        counts = queue_counts_for(user)

        # This week's stats
        decisions_this_week = ReviewDecision.objects.filter(
            reviewer=user, created_at__gte=week_ago
        )
        resolved_this_week = decisions_this_week.count()
        accepted_this_week = decisions_this_week.filter(
            verdict__in=["accept", "accept_with_edits"]
        ).count()
        rejected_this_week = decisions_this_week.filter(verdict="reject").count()

        # Lifetime stats
        all_decisions = ReviewDecision.objects.filter(reviewer=user)
        total_reviewed = all_decisions.count()
        total_accepted = all_decisions.filter(
            verdict__in=["accept", "accept_with_edits"]
        ).count()
        acceptance_rate = (
            round(total_accepted / total_reviewed * 100, 1) if total_reviewed > 0 else 0
        )
        conflicts_resolved = Activity.objects.filter(
            user=user, activity_type="conflict_resolved"
        ).count()

        # Reviewer role: the instance, not its serialized form. The dashboard
        # serializer nests ReviewerRoleSerializer, which reads attributes off a
        # model; handed an already-serialized dict it raised KeyError('email')
        # (UserSerializer hides the address from non-staff), a 500 for every
        # reviewer.
        reviewer_role = getattr(user, "reviewer_role", None)

        # Recent domain activity
        recent_activity = hide_blind_activities(
            Activity.objects.select_related("entity", "user"), user
        ).order_by("-created_at")[:10]

        recent_domain_activity = [
            {
                "entity_name": a.entity.name,
                "entity_id": str(a.entity.entity_id),
                "activity_type": a.activity_type,
                "user": a.user.username,
                "created_at": a.created_at.isoformat(),
                "comment": a.comment or "",
            }
            for a in recent_activity
        ]

        data = {
            "queue_count": counts["total"],
            "conflicts_count": counts["conflicts"],
            "flagged_count": counts["flagged"],
            "expiring_count": counts["expiring"],
            "resolved_this_week": resolved_this_week,
            "accepted_this_week": accepted_this_week,
            "rejected_this_week": rejected_this_week,
            "total_reviewed": total_reviewed,
            "acceptance_rate": acceptance_rate,
            "conflicts_resolved": conflicts_resolved,
            "reviewer_role": reviewer_role,
            "recent_domain_activity": recent_domain_activity,
        }

        serializer = ReviewerDashboardSerializer(data, context={"request": request})
        return Response(serializer.data)


# =====================================================================
# ORGANIZATION VIEWS
# =====================================================================


class OrganizationViewSet(viewsets.ModelViewSet):
    """
    CRUD for organizations.
    - List/retrieve: public
    - Create: authenticated users
    - Update/delete: org owner or admin
    """

    filter_backends = [SearchFilter, OrderingFilter]
    search_fields = ["name", "short_name", "description", "country"]
    ordering_fields = ["name", "created_at"]
    ordering = ["name"]

    def get_serializer_class(self):
        if self.action == "create":
            return OrganizationCreateSerializer
        if self.action in ["retrieve"]:
            return OrganizationDetailSerializer
        return OrganizationListSerializer

    def get_permissions(self):
        if self.action in ["list", "retrieve"]:
            return [permissions.AllowAny()]
        return [permissions.IsAuthenticated()]

    def get_queryset(self):
        return Organization.objects.annotate(
            members_total=Count("members")
        ).select_related("owner")

    def perform_create(self, serializer):
        org = serializer.save(owner=self.request.user)
        # Auto-add creator as admin member
        OrganizationMembership.objects.create(
            user=self.request.user, organization=org, role="admin"
        )

    def perform_update(self, serializer):
        org = self.get_object()
        if org.owner != self.request.user and not self.request.user.is_staff:
            is_admin = OrganizationMembership.objects.filter(
                user=self.request.user, organization=org, role="admin"
            ).exists()
            if not is_admin:
                from rest_framework.exceptions import PermissionDenied

                raise PermissionDenied("Only org admins can update this organization.")
        serializer.save()

    @action(detail=True, methods=["post"])
    def join(self, request, pk=None):
        """Join an organization as a member."""
        org = self.get_object()
        membership, created = OrganizationMembership.objects.get_or_create(
            user=request.user, organization=org, defaults={"role": "member"}
        )
        if not created:
            return Response(
                {"detail": "Already a member"}, status=status.HTTP_400_BAD_REQUEST
            )
        return Response(
            OrganizationMemberSerializer(
                membership, context={"request": request}
            ).data,
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=["post"])
    def leave(self, request, pk=None):
        """Leave an organization."""
        org = self.get_object()
        try:
            membership = OrganizationMembership.objects.get(
                user=request.user, organization=org
            )
            if org.owner == request.user:
                return Response(
                    {
                        "detail": "Organization owner cannot leave. Transfer ownership first."
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
            membership.delete()
            return Response({"detail": "Left organization"}, status=status.HTTP_200_OK)
        except OrganizationMembership.DoesNotExist:
            return Response(
                {"detail": "Not a member"}, status=status.HTTP_400_BAD_REQUEST
            )

    @action(detail=True, methods=["get"])
    def members(self, request, pk=None):
        """List all members of an organization."""
        org = self.get_object()
        memberships = org.members.select_related("user").order_by("-role", "joined_at")
        return Response(
            OrganizationMemberSerializer(
                memberships, many=True, context={"request": request}
            ).data
        )

    @action(
        detail=False, methods=["get"], permission_classes=[permissions.IsAuthenticated]
    )
    def my_organizations(self, request):
        """Get organizations the current user belongs to."""
        memberships = OrganizationMembership.objects.filter(
            user=request.user
        ).select_related("organization")
        orgs = [m.organization for m in memberships]
        # Re-query with annotation
        org_ids = [o.id for o in orgs]
        queryset = Organization.objects.filter(id__in=org_ids).annotate(
            members_total=Count("members")
        )
        return Response(OrganizationListSerializer(
                queryset, many=True, context={"request": request}
            ).data)


class UserProfileImageView(APIView):
    """Upload or remove profile image."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        profile, _ = UserProfile.objects.get_or_create(user=request.user)
        image = request.FILES.get("profile_image")
        if not image:
            return Response(
                {"error": "No image file provided"}, status=status.HTTP_400_BAD_REQUEST
            )
        profile.profile_image = image
        profile.save()
        return Response(
            {
                "profile_image": profile.profile_image.url
                if profile.profile_image
                else None
            }
        )

    def delete(self, request):
        profile, _ = UserProfile.objects.get_or_create(user=request.user)
        if profile.profile_image:
            profile.profile_image.delete()
        return Response({"detail": "Profile image removed"})


# =====================================================================
# NOTIFICATION VIEWS
# =====================================================================


class NotificationViewSet(viewsets.ReadOnlyModelViewSet):
    """
    ViewSet for user notifications.
    - list: All notifications for the authenticated user
    - unread_count: Count of unread notifications
    - mark_read: Mark specific or all notifications as read
    """

    serializer_class = NotificationSerializer
    permission_classes = [permissions.IsAuthenticated]
    filter_backends = [DjangoFilterBackend, OrderingFilter]
    filterset_fields = ["notification_type", "is_read"]
    ordering_fields = ["created_at"]
    ordering = ["-created_at"]

    def get_queryset(self):
        return Notification.objects.filter(user=self.request.user).select_related(
            "entity", "submission", "actor"
        )

    @action(detail=False, methods=["get"])
    def unread_count(self, request):
        count = Notification.objects.filter(user=request.user, is_read=False).count()
        return Response({"unread_count": count})

    @action(detail=False, methods=["post"])
    def mark_read(self, request):
        serializer = NotificationMarkReadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        notification_ids = serializer.validated_data.get("notification_ids", [])
        qs = Notification.objects.filter(user=request.user, is_read=False)
        if notification_ids:
            qs = qs.filter(notification_id__in=notification_ids)

        updated = qs.update(is_read=True)
        return Response({"marked_read": updated})

    @action(detail=False, methods=["post"])
    def mark_all_read(self, request):
        updated = Notification.objects.filter(user=request.user, is_read=False).update(
            is_read=True
        )
        return Response({"marked_read": updated})


def create_notification(
    user, notification_type, message, entity=None, submission=None, link="", actor=None
):
    """Helper function to create a notification."""
    return Notification.objects.create(
        user=user,
        actor=actor,
        notification_type=notification_type,
        message=message,
        entity=entity,
        submission=submission,
        link=link,
    )


# =====================================================================
# REACTION VIEWS
# =====================================================================


class ReactionViewSet(viewsets.ViewSet):
    """
    ViewSet for reactions (upvotes/downvotes) on entities and comments.
    - toggle: Create or switch a reaction (idempotent)
    - summary: Get reaction counts for an entity or comment
    """

    permission_classes = [permissions.IsAuthenticated]

    @action(detail=False, methods=["post"])
    def toggle(self, request):
        """Toggle a reaction. If the same type exists, remove it. If different, switch it."""
        serializer = ReactionCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        entity_id = serializer.validated_data.get("entity_id")
        comment_id = serializer.validated_data.get("comment_id")
        reaction_type = serializer.validated_data["reaction_type"]

        lookup = {"user": request.user}
        if entity_id:
            entity = CulturalEntity.objects.get(entity_id=entity_id)
            lookup["entity"] = entity
            lookup["comment"] = None
        elif comment_id:
            comment = Comments.objects.get(comment_id=comment_id)
            lookup["comment"] = comment
            lookup["entity"] = None

        try:
            existing = Reaction.objects.get(**lookup)
            if existing.reaction_type == reaction_type:
                # Same reaction — remove it (toggle off)
                existing.delete()
                return Response({"action": "removed", "reaction_type": None})
            else:
                # Different reaction — switch it
                existing.reaction_type = reaction_type
                existing.save()
                return Response({"action": "switched", "reaction_type": reaction_type})
        except Reaction.DoesNotExist:
            # New reaction
            Reaction.objects.create(
                user=request.user,
                entity=lookup.get("entity"),
                comment=lookup.get("comment"),
                reaction_type=reaction_type,
            )

            # Notify entity owner about upvote
            if entity_id and reaction_type == "upvote":
                entity = CulturalEntity.objects.get(entity_id=entity_id)
                if entity.contributor != request.user:
                    create_notification(
                        user=entity.contributor,
                        actor=request.user,
                        notification_type="reaction",
                        message=f'{request.user.username} upvoted your contribution "{entity.name}"',
                        entity=entity,
                        link=f"/knowledge/entity/view/{entity_id}",
                    )

            return Response(
                {"action": "created", "reaction_type": reaction_type},
                status=status.HTTP_201_CREATED,
            )

    @action(detail=False, methods=["get"])
    def summary(self, request):
        """Get reaction summary for an entity or comment."""
        entity_id = request.query_params.get("entity_id")
        comment_id = request.query_params.get("comment_id")

        if not entity_id and not comment_id:
            return Response(
                {"error": "Provide entity_id or comment_id"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if entity_id:
            qs = Reaction.objects.filter(entity_id=entity_id)
        else:
            qs = Reaction.objects.filter(comment__comment_id=comment_id)

        upvotes = qs.filter(reaction_type="upvote").count()
        downvotes = qs.filter(reaction_type="downvote").count()

        user_reaction = None
        if request.user.is_authenticated:
            r = qs.filter(user=request.user).first()
            if r:
                user_reaction = r.reaction_type

        return Response(
            {
                "upvotes": upvotes,
                "downvotes": downvotes,
                "user_reaction": user_reaction,
            }
        )


# =====================================================================
# FORK VIEWS
# =====================================================================


# Markers that describe one photo change to one record. A fork or a merge is a
# change of its own and must not be reviewed as that earlier photo change.
_PHOTO_CHANGE_KEYS = ("_change", "_photos", "_change_summary")


def _without_photo_change(data) -> dict:
    if not isinstance(data, dict):
        return {}
    return {k: v for k, v in data.items() if k not in _PHOTO_CHANGE_KEYS}


class _ForkConflict(Exception):
    """A fork is no longer in a state that allows the requested decision."""


class ForkViewSet(viewsets.ViewSet):
    """
    Fork a contribution to create a new entity based on an existing one.
    """

    permission_classes = [permissions.IsAuthenticated]

    def create(self, request):
        """Fork an entity. POST body: { entity_id, reason, fork_reason_tag, changes }"""
        entity_id = request.data.get("entity_id")
        if not entity_id:
            return Response(
                {"error": "entity_id is required"}, status=status.HTTP_400_BAD_REQUEST
            )

        try:
            original = scope_entities_for_user(
                CulturalEntity.objects.all(), request.user
            ).get(entity_id=entity_id)
        except (CulturalEntity.DoesNotExist, DjangoValidationError):
            return Response(
                {"error": "Entity not found"}, status=status.HTTP_404_NOT_FOUND
            )

        latest_revision = original.get_latest_revision()
        if not latest_revision:
            return Response(
                {"error": "No revision to fork"}, status=status.HTTP_400_BAD_REQUEST
            )

        reason = request.data.get("reason", "")
        fork_reason_tag = request.data.get("fork_reason_tag", "other")
        valid_tags = [c[0] for c in Fork.FORK_REASON_CHOICES]
        if fork_reason_tag not in valid_tags:
            fork_reason_tag = "other"

        changes = request.data.get("changes", {})

        original_data = _without_photo_change(latest_revision.data)
        fork_data = {**original_data, **changes}

        # Compute diff_summary
        diff_summary = {}
        all_keys = set(original_data.keys()) | set(fork_data.keys())
        for key in all_keys:
            old_val = original_data.get(key)
            new_val = fork_data.get(key)
            if old_val != new_val:
                diff_summary[key] = {"old": old_val, "new": new_val}

        # Determine lineage
        root = original.root_entity if original.root_entity_id else original

        forked_entity = CulturalEntity.objects.create(
            name=f"{original.name} (fork by {request.user.username})",
            description=original.description,
            category=original.category,
            contributor=request.user,
            status="draft",
            root_entity=root,
            parent_entity=original,
            fork_depth=original.fork_depth + 1,
        )

        forked_entity.create_revision(request.user, fork_data)

        fork = Fork.objects.create(
            original_entity=original,
            forked_entity=forked_entity,
            forked_by=request.user,
            forked_from_revision=latest_revision,
            reason=reason,
            fork_reason_tag=fork_reason_tag,
            diff_summary=diff_summary,
        )

        Activity.objects.create(
            entity=original,
            user=request.user,
            activity_type="commented",
            comment=f"Forked by {request.user.username} ({fork.get_fork_reason_tag_display()}): {reason}",
        )

        if original.contributor != request.user:
            create_notification(
                user=original.contributor,
                actor=request.user,
                notification_type="fork",
                message=f'{request.user.username} forked your contribution "{original.name}"',
                entity=original,
                link=f"/knowledge/entity/view/{forked_entity.entity_id}",
            )

        return Response(
            ForkSerializer(fork).data,
            status=status.HTTP_201_CREATED,
        )

    def list(self, request):
        """List forks of a specific entity."""
        entity_id = request.query_params.get("entity_id")
        if not entity_id:
            return Response(
                {"error": "entity_id query param required"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        visible = scope_entities_for_user(CulturalEntity.objects.all(), request.user)
        try:
            original = visible.get(entity_id=entity_id)
        except (CulturalEntity.DoesNotExist, DjangoValidationError):
            return Response(
                {"error": "Entity not found"}, status=status.HTTP_404_NOT_FOUND
            )
        forks = Fork.objects.filter(
            original_entity=original, forked_entity__in=visible.values("pk")
        ).select_related("forked_by", "original_entity", "forked_entity")
        return Response(ForkSerializer(forks, many=True).data)

    # -- fork decisions -------------------------------------------------
    # merge / promote / reject all follow the same rules:
    #   * the caller must be a reviewer or staff (permission class);
    #   * the fork row is locked for the whole decision, so two reviewers
    #     cannot both act on the same active fork (select_for_update; a no-op
    #     on SQLite, which serialises writers anyway);
    #   * nobody decides their own fork;
    #   * every status change goes through the same guards as a normal review
    #     (``_require_transition``; ``accept_contribution`` for acceptance, which
    #     also enforces evidence and the two-reviewer rule for sensitive records);
    #   * changes to the parent are staged with ``create_revision`` and wait
    #     for the normal review - they are never applied directly.

    def _locked_active_fork(self, request, pk):
        """Lock an active fork the caller may see; raises on any refusal."""
        visible = scope_entities_for_user(
            CulturalEntity.objects.all(), request.user
        ).values("pk")
        try:
            fork = (
                Fork.objects.select_for_update()
                .filter(original_entity__in=visible, forked_entity__in=visible)
                .get(pk=pk)
            )
        except (Fork.DoesNotExist, DjangoValidationError, ValueError) as exc:
            raise NotFound("Fork not found") from exc
        if fork.fork_status != "active":
            raise _ForkConflict(f"Fork is already {fork.fork_status}")
        if request.user.id == fork.forked_by_id:
            raise PermissionDenied("You cannot decide on your own fork.")
        return fork

    def _lock_entities(self, fork):
        entities = CulturalEntity.objects.select_for_update()
        return (
            entities.get(pk=fork.original_entity_id),
            entities.get(pk=fork.forked_entity_id),
        )

    @staticmethod
    def _conflict(exc):
        return Response({"error": str(exc)}, status=status.HTTP_409_CONFLICT)

    @action(detail=True, methods=["post"], permission_classes=[IsReviewerOrAdmin])
    def merge(self, request, pk=None):
        """Stage the fork's changes as a new revision on the parent."""
        from apps.review_support.services.decisions import ensure_can_decide

        from .models import IllegalStatusTransition, _require_transition

        try:
            with transaction.atomic():
                fork = self._locked_active_fork(request, pk)
                parent, forked = self._lock_entities(fork)
                ensure_can_decide(request.user, parent, forked)
                forked_rev = forked.revisions.order_by("-revision_number").first()
                if not forked_rev:
                    return Response(
                        {"error": "Fork has no revisions"},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                # The parent goes back into review; a superseded record cannot.
                _require_transition(parent, "pending_review")

                parent_rev = parent.revisions.order_by("-revision_number").first()
                parent_data = _without_photo_change(
                    parent_rev.data if parent_rev else None
                )
                forked_data = _without_photo_change(forked_rev.data)
                parent.create_revision(request.user, {**parent_data, **forked_data})

                # The fork's own wrapper is left as it is: "merged" is a
                # published status, and nothing here has been reviewed.
                fork.fork_status = "merged"
                fork.merged_at = timezone.now()
                fork.merged_by = request.user
                fork.save(update_fields=["fork_status", "merged_at", "merged_by"])

                Activity.objects.create(
                    entity=parent,
                    user=request.user,
                    activity_type="revised",
                    comment=f"Merged fork by {forked.contributor.username}: {fork.reason}",
                )
        except (_ForkConflict, IllegalStatusTransition) as exc:
            return self._conflict(exc)

        if forked.contributor != request.user:
            create_notification(
                user=forked.contributor,
                actor=request.user,
                notification_type="submission_update",
                message=f'Your fork of "{parent.name}" has been merged into a pending revision.',
                entity=parent,
                link=f"/knowledge/entity/view/{parent.entity_id}",
            )

        return Response(ForkSerializer(fork).data)

    @action(detail=True, methods=["post"], permission_classes=[IsReviewerOrAdmin])
    def promote(self, request, pk=None):
        """Fork becomes the canonical entity; original is superseded."""
        from apps.cidoc_data.registry_slots import MissingEvidence
        from apps.review_support.services.decisions import ensure_can_decide

        from .dual_review import AwaitingSecondReview
        from .models import IllegalStatusTransition, _require_transition

        try:
            with transaction.atomic():
                fork = self._locked_active_fork(request, pk)
                parent, forked = self._lock_entities(fork)
                ensure_can_decide(request.user, parent, forked)
                forbid_self_review(request.user, forked, "promote")
                _require_transition(parent, "superseded")
                # Acceptance runs the real accept path: legal transition,
                # evidence, and two independent reviewers for sensitive records.
                forked.accept_contribution(
                    request.user,
                    f'Promoted to canonical entity, superseding "{parent.name}"',
                )
                parent.status = "superseded"
                parent.save(update_fields=["status"])

                fork.fork_status = "promoted"
                fork.merged_at = timezone.now()
                fork.merged_by = request.user
                fork.save(update_fields=["fork_status", "merged_at", "merged_by"])
        except (_ForkConflict, IllegalStatusTransition, MissingEvidence) as exc:
            return self._conflict(exc)
        except AwaitingSecondReview:
            return Response(
                {
                    "error": "This record needs two independent reviewers. "
                    "Accept it from the review workspace, where each approval is recorded."
                },
                status=status.HTTP_409_CONFLICT,
            )

        if forked.contributor != request.user:
            create_notification(
                user=forked.contributor,
                actor=request.user,
                notification_type="submission_update",
                message=f'Your fork has been promoted as the canonical version of "{parent.name}"!',
                entity=forked,
                link=f"/knowledge/entity/view/{forked.entity_id}",
            )

        return Response(ForkSerializer(fork).data)

    @action(detail=True, methods=["post"], permission_classes=[IsReviewerOrAdmin])
    def reject(self, request, pk=None):
        """Reject a fork with required reason."""
        from apps.review_support.services.decisions import ensure_can_decide

        from .models import IllegalStatusTransition, _require_transition

        rejection_reason = request.data.get("reason", "")
        if not rejection_reason:
            return Response(
                {"error": "Reason is required when rejecting a fork"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            with transaction.atomic():
                fork = self._locked_active_fork(request, pk)
                parent, forked = self._lock_entities(fork)
                ensure_can_decide(request.user, parent, forked)
                _require_transition(forked, "rejected")

                fork.fork_status = "rejected"
                fork.save(update_fields=["fork_status"])

                # Written directly rather than via reject_contribution: that
                # path follows the fork's copied CIDOC back-link and would
                # treat the fork as an edit of the (published) original.
                forked.status = "rejected"
                forked.save(update_fields=["status"])

                Activity.objects.create(
                    entity=forked,
                    user=request.user,
                    activity_type="rejected",
                    comment=f"Fork rejected: {rejection_reason}",
                )
        except (_ForkConflict, IllegalStatusTransition) as exc:
            return self._conflict(exc)

        if forked.contributor != request.user:
            create_notification(
                user=forked.contributor,
                actor=request.user,
                notification_type="submission_update",
                message=f'Your fork of "{fork.original_entity.name}" was rejected: {rejection_reason}',
                entity=forked,
                link=f"/knowledge/entity/view/{forked.entity_id}",
            )

        return Response(ForkSerializer(fork).data)


# =====================================================================
# REVISION DIFF VIEWS
# =====================================================================


class RevisionDiffView(APIView):
    """
    Compare two revisions of the same entity.
    GET /api/revisions/<entity_id>/diff/?from=<rev_num>&to=<rev_num>
    """

    permission_classes = [permissions.IsAuthenticatedOrReadOnly]

    def get(self, request, entity_id):
        from_num = request.query_params.get("from")
        to_num = request.query_params.get("to")

        if not from_num or not to_num:
            return Response(
                {"error": 'Both "from" and "to" query params are required'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            entity = scope_entities_for_user(
                CulturalEntity.objects.all(), request.user
            ).get(entity_id=entity_id)
        except CulturalEntity.DoesNotExist:
            return Response(
                {"error": "Entity not found"}, status=status.HTTP_404_NOT_FOUND
            )

        try:
            rev_from = Revision.objects.get(
                entity=entity, revision_number=int(from_num)
            )
            rev_to = Revision.objects.get(entity=entity, revision_number=int(to_num))
        except Revision.DoesNotExist:
            return Response(
                {"error": "Revision not found"}, status=status.HTTP_404_NOT_FOUND
            )

        # Compute field-by-field diff (with lightweight provenance on the "to" side)
        diff = {}
        all_keys = set(list(rev_from.data.keys()) + list(rev_to.data.keys()))
        for key in sorted(all_keys):
            if str(key).startswith("_"):
                continue
            old_val = rev_from.data.get(key)
            new_val = rev_to.data.get(key)
            if old_val != new_val:
                diff[key] = {
                    "old": old_val,
                    "new": new_val,
                    "changed_at": rev_to.created_at.isoformat(),
                    "changed_by": (
                        _PublicUserSerializer(
                            rev_to.created_by, context={"request": request}
                        ).data
                        if rev_to.created_by
                        else None
                    ),
                    "revision_from_number": rev_from.revision_number,
                    "revision_to_number": rev_to.revision_number,
                }

        return Response(
            {
                "entity_id": str(entity.entity_id),
                "entity_name": entity.name,
                "revision_from": RevisionSerializer(rev_from).data,
                "revision_to": RevisionSerializer(rev_to).data,
                "diff": diff,
                "field_diffs": [
                    {"field": k, **v}
                    for k, v in sorted(diff.items(), key=lambda kv: kv[0])
                ],
            }
        )


# =====================================================================
# SHARE VIEWS
# =====================================================================


class ShareViewSet(viewsets.ViewSet):
    """Track shares of entities to external platforms."""

    # Anonymous visitors share too; declared rather than inherited.
    permission_classes = [permissions.AllowAny]

    def create(self, request):
        serializer = ShareCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        entity_id = serializer.validated_data["entity_id"]
        platform = serializer.validated_data["platform"]

        try:
            entity = CulturalEntity.objects.get(entity_id=entity_id)
        except CulturalEntity.DoesNotExist:
            return Response(
                {"error": "Entity not found"}, status=status.HTTP_404_NOT_FOUND
            )

        share = Share.objects.create(
            user=request.user if request.user.is_authenticated else None,
            entity=entity,
            platform=platform,
        )

        return Response(ShareSerializer(share).data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=["get"])
    def count(self, request):
        """Get share count for an entity."""
        entity_id = request.query_params.get("entity_id")
        if not entity_id:
            return Response(
                {"error": "entity_id required"}, status=status.HTTP_400_BAD_REQUEST
            )

        total = Share.objects.filter(entity_id=entity_id).count()
        by_platform = {}
        for choice in Share.PLATFORM_CHOICES:
            ct = Share.objects.filter(entity_id=entity_id, platform=choice[0]).count()
            if ct > 0:
                by_platform[choice[0]] = ct

        return Response({"total": total, "by_platform": by_platform})


# =====================================================================
# ENHANCED COMMENT VIEWS (with threading + reactions)
# =====================================================================


class EntityCommentViewSet(viewsets.ModelViewSet):
    """
    Comments on CulturalEntity with threaded replies and reactions.
    URL pattern: /data/api/entities/<entity_id>/comments/
    """

    serializer_class = CommentWithReactionsSerializer
    permission_classes = [permissions.IsAuthenticatedOrReadOnly, IsAuthorOrStaff]

    def get_queryset(self):
        entity_id = self.kwargs.get("entity_id")
        # Only top-level comments (no parent) — replies are nested
        return (
            Comments.objects.filter(
                submission__in=scope_entities_for_user(
                    CulturalEntity.objects.all(), self.request.user
                ).values("pk"),
                submission_id=entity_id,
                parent__isnull=True,
            )
            .select_related("user")
            .prefetch_related("replies", "reactions")
        )

    def perform_create(self, serializer):
        entity_id = self.kwargs.get("entity_id")
        try:
            entity = scope_entities_for_user(
                CulturalEntity.objects.all(), self.request.user
            ).get(entity_id=entity_id)
        except CulturalEntity.DoesNotExist as exc:
            raise NotFound("Entity not found.") from exc
        comment = serializer.save(
            user=self.request.user,
            submission=entity,
        )

        # Create activity
        Activity.objects.create(
            entity=entity,
            user=self.request.user,
            activity_type="commented",
            comment=comment.comment[:200],
        )

        # Notify entity contributor
        if entity.contributor != self.request.user:
            create_notification(
                user=entity.contributor,
                actor=self.request.user,
                notification_type="comment",
                message=f'{self.request.user.username} commented on "{entity.name}": {comment.comment[:100]}',
                entity=entity,
                link=f"/knowledge/entity/view/{entity_id}",
            )

        # If it's a reply, notify the parent comment's author
        if comment.parent and comment.parent.user != self.request.user:
            create_notification(
                user=comment.parent.user,
                actor=self.request.user,
                notification_type="comment",
                message=f'{self.request.user.username} replied to your comment on "{entity.name}"',
                entity=entity,
                link=f"/knowledge/entity/view/{entity_id}",
            )


# =====================================================================
# PUBLIC CONTRIBUTION VIEWS (QR Scan Contributions)
# =====================================================================


class PublicContributionViewSet(viewsets.ModelViewSet):
    """
    ViewSet for public contributions submitted via QR code scans.

    - POST /data/public-contributions/ — Anyone can create (no auth required)
    - GET /data/public-contributions/ (+ /<id>/, /stats/) — any signed-in user.
      Reviewers see everything; everyone else sees pending, approved and
      incorporated notes without the contributor's email, phone or GPS, and
      never rejected ones.
    - POST /data/public-contributions/<id>/review/ — reviewers and moderators
      only (``can_curate_qr``).
    """

    queryset = PublicContribution.objects.all()
    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_fields = ["status", "contribution_type", "submitted_via"]
    search_fields = ["entity_name", "content", "contributor_name"]
    ordering_fields = ["created_at", "status"]
    ordering = ["-created_at"]
    throttle_scope = "public_contribution"

    def get_throttles(self):
        # Per-IP scoped guard on the anonymous submission endpoint; every other
        # action keeps the project-wide default (anon/user) throttles.
        if self.action == "create":
            from rest_framework.throttling import ScopedRateThrottle

            return [ScopedRateThrottle()]
        return super().get_throttles()

    def _is_curator(self):
        return can_curate_qr(self.request.user)

    def get_serializer_class(self):
        if self.action == "create":
            return PublicContributionCreateSerializer
        elif self.action == "review":
            return PublicContributionReviewSerializer
        if self._is_curator():
            return PublicContributionListSerializer
        return PublicContributionPublicSerializer

    def get_permissions(self):
        if self.action == "create":
            # Anyone can submit a public contribution (QR scan)
            return [AllowAny()]
        if self.action in ("list", "retrieve", "stats"):
            # Readable by any signed-in user; get_queryset and the serializer
            # keep contact details and rejected notes for curators only.
            return [IsAuthenticated()]
        # review, update, delete: curation decisions.
        return [IsAuthenticated(), CanCurateQRContributions()]

    def get_queryset(self):
        queryset = super().get_queryset().select_related("entity", "reviewed_by")
        if not self._is_curator():
            queryset = queryset.exclude(status="rejected")

        # Filter by status if provided
        status_param = self.request.query_params.get("status")
        if status_param:
            queryset = queryset.filter(status=status_param)

        return queryset

    def create(self, request, *args, **kwargs):
        """Create a public contribution (no authentication required)."""
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        self.perform_create(serializer)

        return Response(
            {
                "message": "Thank you for your contribution!",
                "id": str(serializer.instance.id),
            },
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=["post"])
    def review(self, request, pk=None):
        """
        Review (approve/reject/incorporate) a public contribution.
        """
        contribution = self.get_object()

        if contribution.status not in ["pending"]:
            return Response(
                {"error": "This contribution has already been reviewed."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        serializer = PublicContributionReviewSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        new_status = serializer.validated_data["status"]
        review_notes = serializer.validated_data.get("review_notes", "")
        link_to_entity_id = serializer.validated_data.get("link_to_entity_id")
        target_type = (serializer.validated_data.get("target_type") or "").strip()

        # Update contribution status
        contribution.status = new_status
        contribution.reviewed_by = request.user
        contribution.reviewed_at = timezone.now()
        contribution.review_notes = review_notes

        # Optionally link to an entity
        if link_to_entity_id and not contribution.entity:
            try:
                entity = CulturalEntity.objects.get(entity_id=link_to_entity_id)
                contribution.entity = entity
            except CulturalEntity.DoesNotExist:
                pass

        # Promotion: an accepted/incorporated QR note with a target type rides
        # the same pipeline as a structured form submission (CIDOC row +
        # CulturalEntity + Revision #1 → review queue → accept → graph).
        # The status change and the promotion commit together or not at all.
        from django.db import transaction

        from .qr_promotion import PromotionError, promote_public_contribution

        promoted_entity_id = None
        try:
            with transaction.atomic():
                contribution.save()
                if new_status in ("approved", "incorporated") and target_type:
                    promoted = promote_public_contribution(
                        contribution, target_type=target_type, reviewer=request.user
                    )
                    promoted_entity_id = str(promoted.entity_id)
        except PromotionError as exc:
            return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        return Response(
            {
                "message": f"Contribution has been {new_status}.",
                "id": str(contribution.id),
                "status": new_status,
                "promoted_entity_id": promoted_entity_id,
            }
        )

    @action(detail=False, methods=["get"])
    def stats(self, request):
        """Counts for the QR page, over what the caller may see.

        ``can_review`` tells the page whether to offer review actions.
        """
        is_curator = self._is_curator()
        qs = PublicContribution.objects.all()
        if not is_curator:
            qs = qs.exclude(status="rejected")
        counts = dict(
            qs.values_list("status").annotate(n=Count("id")).values_list("status", "n")
        )
        pending = counts.get("pending", 0)
        approved = counts.get("approved", 0)
        rejected = counts.get("rejected", 0)
        incorporated = counts.get("incorporated", 0)
        total = sum(counts.values())

        by_type = qs.values("contribution_type").annotate(count=Count("id")).order_by("-count")
        by_source = qs.values("submitted_via").annotate(count=Count("id")).order_by("-count")

        return Response(
            {
                "total": total,
                "pending": pending,
                "approved": approved,
                "rejected": rejected,
                "incorporated": incorporated,
                "by_type": list(by_type),
                "by_source": list(by_source),
                "can_review": is_curator,
            }
        )


# =====================================================================
# PROGRESSION SYSTEM
# =====================================================================

import math
from datetime import timedelta as _td

from django.utils import timezone as _tz


def _compute_score_with_decay(user):
    """
    Compute per-track and total points for a user, applying temporal decay.
    P(t) = BaseScore × e^(−λt)   where t = days since created_at, λ = 0.004
    Contributions < 180 days old get full weight (no decay).
    """
    DECAY_LAMBDA = 0.004
    DECAY_THRESHOLD_DAYS = 180
    now = _tz.now()

    def _decayed(base_score, created_at):
        age_days = (now - created_at).days
        if age_days <= DECAY_THRESHOLD_DAYS:
            return base_score
        return base_score * math.exp(-DECAY_LAMBDA * (age_days - DECAY_THRESHOLD_DAYS))

    # --- Curation: entities submitted / accepted ---
    curation_pts = 0
    for e in CulturalEntity.objects.filter(contributor=user).only(
        "status", "created_at"
    ):
        base = 10 if e.status == "accepted" else 3
        curation_pts += _decayed(base, e.created_at)
    # Also count legacy submissions
    for s in Submission.objects.filter(contributor=user).only("status", "created_at"):
        base = 10 if s.status == "accepted" else 3
        curation_pts += _decayed(base, s.created_at)

    # --- Annotation: revisions authored ---
    annotation_pts = 0
    for r in Revision.objects.filter(created_by=user).only("created_at"):
        annotation_pts += _decayed(2, r.created_at)

    # --- Verification: review decisions ---
    verification_pts = 0
    for rd in ReviewDecision.objects.filter(reviewer=user).only("created_at"):
        verification_pts += _decayed(5, rd.created_at)

    # --- Exhibition: accepted entities that are published (treated as exhibition) ---
    exhibition_pts = 0
    for e in CulturalEntity.objects.filter(contributor=user, status="accepted").only(
        "created_at"
    ):
        exhibition_pts += _decayed(3, e.created_at)

    # --- Fork scoring: points for approved/merged forks based on reason tag ---
    FORK_SCORE_MAP = {
        "correction": 15,
        "expansion": 20,
        "translation": 25,
        "source_addition": 20,
        "dispute": 10,
        "other": 15,
    }
    fork_pts = 0
    for f in Fork.objects.filter(
        forked_by=user, fork_status__in=["merged", "promoted"]
    ).only("fork_reason_tag", "created_at"):
        base = FORK_SCORE_MAP.get(f.fork_reason_tag, 15)
        fork_pts += _decayed(base, f.created_at)

    curation_pts = round(curation_pts)
    annotation_pts = round(annotation_pts)
    verification_pts = round(verification_pts)
    exhibition_pts = round(exhibition_pts)
    fork_pts = round(fork_pts)
    total = curation_pts + annotation_pts + verification_pts + exhibition_pts + fork_pts

    return {
        "curation": curation_pts,
        "annotation": annotation_pts,
        "verification": verification_pts,
        "exhibition": exhibition_pts,
        "fork_contributions": fork_pts,
        "total": total,
    }


# Tier thresholds (total points)
_TIER_THRESHOLDS = [
    (5000, "Grand Keeper", "👑", "grandkeeper"),
    (1500, "Archivist", "📦", "archivist"),
    (500, "Curator", "🏛️", "curator"),
    (100, "Scholar", "📚", "scholar"),
    (0, "Apprentice", "🕯️", "apprentice"),
]

# Per-track tier thresholds
_TRACK_TIER_THRESHOLDS = [
    (200, "Grand Keeper"),
    (100, "Archivist"),
    (40, "Curator"),
    (15, "Scholar"),
    (0, "Apprentice"),
]


def _get_tier(total_points):
    for threshold, name, icon, tier_id in _TIER_THRESHOLDS:
        if total_points >= threshold:
            return {"name": name, "icon": icon, "id": tier_id}
    return {"name": "Apprentice", "icon": "🕯️", "id": "apprentice"}


def _get_track_tier(points):
    for threshold, name in _TRACK_TIER_THRESHOLDS:
        if points >= threshold:
            return name
    return "Apprentice"


def _next_tier_points(current_points, thresholds):
    """Return the point threshold for the next tier above current_points."""
    for threshold, *_ in reversed(thresholds):
        if threshold > current_points:
            return threshold
    return current_points  # already max


def _compute_medals_from_rank(rank, total_users):
    """Simplified medal computation based on overall ranking percentile."""
    if total_users == 0:
        return {"gold": 0, "silver": 0, "bronze": 0}
    percentile = rank / total_users
    gold = 1 if percentile <= 0.10 else 0
    silver = 1 if percentile <= 0.20 else 0
    bronze = 1 if percentile <= 0.40 else 0
    return {"gold": gold, "silver": silver, "bronze": bronze}


PROGRESSION_LEADERBOARD_CACHE_KEY = "progression:leaderboard_entries_v1"
# Short TTL: leaderboard is expensive (full-user scan + per-user scoring) but need not be real-time.
PROGRESSION_LEADERBOARD_CACHE_TTL = 300


def _build_leaderboard():
    """Build the full leaderboard, computing scores per user."""
    cached = cache.get(PROGRESSION_LEADERBOARD_CACHE_KEY)
    if cached is not None:
        return cached

    users = User.objects.select_related("profile").filter(is_active=True)
    entries = []
    for user in users:
        scores = _compute_score_with_decay(user)
        if scores["total"] == 0:
            continue
        tier = _get_tier(scores["total"])
        profile = getattr(user, "profile", None)
        entries.append(
            {
                "user_id": user.id,
                "username": user.username,
                "full_name": (
                    f"{profile.first_name} {profile.last_name}".strip()
                    if profile
                    else user.get_full_name() or user.username
                ),
                "institution": getattr(profile, "organization", "") or "",
                "profile_image": (
                    profile.profile_image.url
                    if profile and profile.profile_image
                    else ""
                ),
                "score": scores["total"],
                "tier_name": tier["name"],
                "tier_icon": tier["icon"],
                "tier_id": tier["id"],
                "tracks": scores,
            }
        )
    entries.sort(key=lambda e: -e["score"])
    # Assign ranks
    for idx, entry in enumerate(entries):
        if idx > 0 and entries[idx - 1]["score"] != entry["score"]:
            entry["rank"] = idx + 1
        else:
            entry["rank"] = entries[idx - 1]["rank"] if idx > 0 else 1
    # Compute medals based on rank
    total_users = len(entries)
    for entry in entries:
        entry["medals"] = _compute_medals_from_rank(entry["rank"], total_users)
    cache.set(
        PROGRESSION_LEADERBOARD_CACHE_KEY, entries, PROGRESSION_LEADERBOARD_CACHE_TTL
    )
    return entries


class ProgressionView(APIView):
    """
    Comprehensive progression data for the current user:
    - Overall tier, rank, total points
    - Per-track progress with tier and next-tier thresholds
    - Medals/seals based on ranking percentile
    - Recent activity (last 10 activities)
    - Contribution streak (consecutive days with contributions)
    - Next milestone description

    Also includes the leaderboard (top 50).
    Unauthenticated users get only the leaderboard.
    """

    permission_classes = [AllowAny]

    def get(self, request):
        # Build leaderboard
        leaderboard = _build_leaderboard()

        # If not authenticated, return leaderboard only
        if not request.user or not request.user.is_authenticated:
            return Response(
                {
                    "user_progress": None,
                    "leaderboard": leaderboard[:50],
                }
            )

        user = request.user
        scores = _compute_score_with_decay(user)
        tier = _get_tier(scores["total"])

        # Find user rank in leaderboard
        user_rank = None
        for entry in leaderboard:
            if entry["user_id"] == user.id:
                user_rank = entry["rank"]
                break
        if user_rank is None:
            user_rank = len(leaderboard) + 1

        # Per-track progress
        track_progress = []
        for track_id in ["curation", "annotation", "verification", "exhibition"]:
            pts = scores[track_id]
            track_tier = _get_track_tier(pts)
            next_pts = _next_tier_points(pts, _TRACK_TIER_THRESHOLDS)
            percentage = (
                min(round((pts / next_pts) * 100), 100) if next_pts > 0 else 100
            )
            track_progress.append(
                {
                    "id": track_id,
                    "tier": track_tier,
                    "points": pts,
                    "nextTierPoints": next_pts,
                    "percentage": percentage,
                }
            )

        # Medals
        total_users = len(leaderboard)
        medals = _compute_medals_from_rank(user_rank, total_users)

        # Next milestone computation
        next_tier_pts = _next_tier_points(scores["total"], _TIER_THRESHOLDS)
        points_needed = max(0, next_tier_pts - scores["total"])
        next_tier_info = _get_tier(next_tier_pts)
        if points_needed > 0:
            next_milestone = f"You need {points_needed} more points to reach {next_tier_info['name']} rank."
        else:
            next_milestone = "You have reached the highest rank! Keep contributing to maintain your standing."

        # Recent activity (last 10)
        recent_activities = []
        for a in Activity.objects.filter(user=user).order_by("-created_at")[:10]:
            pts_map = {
                "submitted": 3,
                "accepted": 10,
                "rejected": 0,
                "revised": 2,
                "commented": 1,
                "escalated": 5,
                "changes_requested": 2,
                "flagged": 2,
                "conflict_resolved": 5,
            }
            recent_activities.append(
                {
                    "type": a.activity_type,
                    "points": pts_map.get(a.activity_type, 0),
                    "label": f"{a.get_activity_type_display()} — {a.entity.name[:40]}",
                    "created_at": a.created_at.isoformat(),
                }
            )

        # Contribution streak (consecutive days with any activity)
        streak = 0
        today = _tz.now().date()
        day = today
        while True:
            has_activity = Activity.objects.filter(
                user=user,
                created_at__date=day,
            ).exists()
            if not has_activity:
                # Also check legacy submissions
                has_activity = Submission.objects.filter(
                    contributor=user,
                    created_at__date=day,
                ).exists()
            if has_activity:
                streak += 1
                day -= _td(days=1)
            else:
                break

        # Breakdown counts (raw)
        entity_count = CulturalEntity.objects.filter(contributor=user).count()
        accepted_entities = CulturalEntity.objects.filter(
            contributor=user, status="accepted"
        ).count()
        revision_count = Revision.objects.filter(created_by=user).count()
        review_count = ReviewDecision.objects.filter(reviewer=user).count()
        submission_count = Submission.objects.filter(contributor=user).count()

        profile = getattr(user, "profile", None)

        user_progress = {
            "tier": tier["name"],
            "tierIcon": tier["icon"],
            "tierId": tier["id"],
            "rank": user_rank,
            "totalPoints": scores["total"],
            "tracks": track_progress,
            "medals": medals,
            "nextMilestone": next_milestone,
            "nextTierPoints": next_tier_pts,
            "pointsToNextTier": points_needed,
            "progressPercent": min(round((scores["total"] / next_tier_pts) * 100), 100)
            if next_tier_pts > 0
            else 100,
            "streak": streak,
            "recentActivity": recent_activities,
            "breakdown": {
                "entities": entity_count,
                "acceptedEntities": accepted_entities,
                "revisions": revision_count,
                "reviews": review_count,
                "submissions": submission_count,
            },
            "fullName": (
                f"{profile.first_name} {profile.last_name}".strip()
                if profile
                else user.get_full_name() or user.username
            ),
            "institution": getattr(profile, "organization", "") or "",
            "profileImage": (
                profile.profile_image.url if profile and profile.profile_image else ""
            ),
        }

        return Response(
            {
                "user_progress": user_progress,
                "leaderboard": leaderboard[:50],
            }
        )


# =====================================================================
# PROJECT-BASED CONTRIBUTION VIEWSETS (final_plan.md §3)
# =====================================================================


from django.db import transaction  # noqa: E402
from django.http import FileResponse  # noqa: E402

from . import bundle_storage  # noqa: E402
from .models import (  # noqa: E402
    ContributionBundle,
    Media,
    Project,
    ProjectActivity,
    ProjectAsset,
    ProjectMembership,
    ProjectSnapshot,
)
from .project_services import (  # noqa: E402
    assert_project_ocr_quota,
    build_merge_snapshot_payload,
    can_transition_project,
    infer_media_type_from_filename,
    is_document_media_file,
    notify_project_review_webhook,
    queue_ocr_for_media,
    user_can_merge_project,
    validate_project_for_review,
)
from .project_services import (
    user_can_edit_project as _user_can_edit_project,
)
from .project_services import (
    user_can_view_project as _user_can_view_project,
)


class IsProjectOwnerOrReadOnly(permissions.BasePermission):
    """Owner can mutate; collaborators with editor role can mutate; others read if visible."""

    def has_object_permission(self, request, view, obj):
        if request.method in permissions.SAFE_METHODS:
            return _user_can_view_project(request.user, obj)
        return _user_can_edit_project(request.user, obj)


def _log_project_activity(project, actor, action, *, target_kind="", target_id="", payload=None):
    ProjectActivity.objects.create(
        project=project,
        actor=actor if actor and actor.is_authenticated else None,
        action=action,
        target_kind=target_kind,
        target_id=str(target_id) if target_id else "",
        payload=payload or {},
    )


class ProjectViewSet(viewsets.ModelViewSet):
    """CRUD + state machine for contributor projects."""

    queryset = Project.objects.all()
    lookup_field = "slug"
    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_fields = ["state", "visibility", "owner"]
    search_fields = ["title", "abstract", "intended_subject"]
    ordering_fields = ["created_at", "updated_at", "submitted_at", "merged_at"]
    ordering = ["-created_at"]

    def get_permissions(self):
        action = getattr(self, "action", None)
        # These actions authorize internally (can_transition_project /
        # user_can_merge_project) and intentionally allow non-owners such as
        # reviewers and moderators. The owner-only object permission would
        # otherwise reject them before their own checks run.
        if action in ("transition", "rollback_merge"):
            return [permissions.IsAuthenticated()]
        # Retired upload answers 410 to everyone, signed in or not.
        if action == "bundle_upload":
            return [AllowAny()]
        # Bundle download does its own uploader-or-reviewer checks.
        if action == "bundle_download":
            return [permissions.IsAuthenticated()]
        safe = self.request.method in permissions.SAFE_METHODS
        if action in ("list", "retrieve") and safe:
            return [AllowAny(), IsProjectOwnerOrReadOnly()]
        return [permissions.IsAuthenticated(), IsProjectOwnerOrReadOnly()]

    def get_throttles(self):
        throttles = list(super().get_throttles())
        if getattr(self, "action", None) == "create":
            throttles.append(ProjectCreateThrottle())
        return throttles

    def get_queryset(self):
        user = self.request.user
        qs = (
            Project.objects.all()
            .select_related("owner")
            .annotate(
                asset_count=Count("assets", distinct=True),
                entity_count=Count("entities", distinct=True),
                collaborator_count=Count("memberships", distinct=True),
            )
        )
        if not user.is_authenticated:
            return qs.filter(visibility=Project.VISIBILITY_PUBLIC)
        if user.is_staff:
            return qs
        return qs.filter(
            Q(visibility=Project.VISIBILITY_PUBLIC)
            | Q(owner=user)
            | Q(memberships__user=user)
        ).distinct()

    def get_serializer_class(self):
        if self.action == "list":
            return ProjectListSerializer
        if self.action == "create":
            return ProjectCreateSerializer
        if self.action in {"update", "partial_update"}:
            return ProjectUpdateSerializer
        return ProjectDetailSerializer

    def perform_create(self, serializer):
        with transaction.atomic():
            project = serializer.save(owner=self.request.user)
            ProjectMembership.objects.create(
                project=project,
                user=self.request.user,
                role=ProjectMembership.ROLE_OWNER,
                invited_by=self.request.user,
            )
            _log_project_activity(
                project, self.request.user, ProjectActivity.ACTION_CREATED
            )

    def perform_update(self, serializer):
        project = serializer.save()
        _log_project_activity(
            project, self.request.user, ProjectActivity.ACTION_UPDATED
        )

    def create(self, request, *args, **kwargs):
        key = (request.headers.get("Idempotency-Key") or "").strip()
        ck = f"project:create:idemp:{request.user.pk}:{key}" if key else ""

        if key:
            existing_id = cache.get(ck)
            if existing_id:
                try:
                    project = Project.objects.get(pk=existing_id)
                except Project.DoesNotExist:
                    cache.delete(ck)
                else:
                    self.check_object_permissions(request, project)
                    out = ProjectDetailSerializer(
                        project, context={"request": request}
                    ).data
                    return Response(out, status=status.HTTP_201_CREATED)

        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        self.perform_create(serializer)
        project = serializer.instance
        resp = Response(
            ProjectDetailSerializer(project, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )
        if key:
            cache.set(ck, str(project.pk), timeout=86400)
        return resp

    @action(
        detail=True,
        methods=["post"],
        url_path="transition",
        permission_classes=[permissions.IsAuthenticated],
    )
    def transition(self, request, slug=None):
        project = self.get_object()

        payload = ProjectStateTransitionSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        target = payload.validated_data["target_state"]
        comment = payload.validated_data.get("comment", "")

        if not can_transition_project(request.user, project, target):
            raise PermissionDenied(
                "You do not have permission to perform this state transition."
            )

        if (
            target in (Project.STATE_APPROVED, Project.STATE_MERGED)
            and project.owner_id == request.user.id
        ):
            raise PermissionDenied(
                "You cannot approve or merge your own project."
            )

        if target == Project.STATE_IN_REVIEW:
            blockers = validate_project_for_review(project)
            if blockers:
                return Response({"blockers": blockers}, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            previous = project.state

            if target == Project.STATE_MERGED:
                ProjectSnapshot.objects.create(
                    project=project,
                    merged_by=request.user,
                    snapshot=build_merge_snapshot_payload(project),
                )

            project.state = target
            if target == Project.STATE_IN_REVIEW and not project.submitted_at:
                project.submitted_at = timezone.now()
            if target == Project.STATE_MERGED and not project.merged_at:
                project.merged_at = timezone.now()
            project.save(update_fields=["state", "submitted_at", "merged_at", "updated_at"])

            _log_project_activity(
                project,
                request.user,
                ProjectActivity.ACTION_STATE_CHANGED,
                payload={"from": previous, "to": target, "comment": comment},
            )

            if target == Project.STATE_IN_REVIEW:
                saved = project

                transaction.on_commit(lambda p=saved: notify_project_review_webhook(p))

        return Response(ProjectDetailSerializer(project, context={"request": request}).data)

    @action(
        detail=True,
        methods=["post"],
        url_path="rollback-merge",
        permission_classes=[permissions.IsAuthenticated],
    )
    def rollback_merge(self, request, slug=None):
        project = self.get_object()
        if not user_can_merge_project(request.user, project):
            raise PermissionDenied("Only moderators can roll back a merge.")
        if project.state != Project.STATE_MERGED:
            raise ValidationError({"detail": "Project is not in merged state."})
        snapshot = ProjectSnapshot.objects.filter(project=project).order_by("-created_at").first()
        if snapshot is None:
            raise ValidationError({"detail": "No merge snapshot is available."})

        with transaction.atomic():
            previous = project.state
            project.state = Project.STATE_NEEDS_REVISION
            project.merged_at = None
            project.save(update_fields=["state", "merged_at", "updated_at"])
            _log_project_activity(
                project,
                request.user,
                ProjectActivity.ACTION_STATE_CHANGED,
                payload={
                    "from": previous,
                    "to": project.state,
                    "comment": "rollback_merge",
                    "snapshot_id": str(snapshot.id),
                },
            )

        return Response(ProjectDetailSerializer(project, context={"request": request}).data)

    @action(
        detail=False,
        methods=["post"],
        url_path="bundle-upload",
        throttle_classes=[],
    )
    def bundle_upload(self, request):
        """Retired: agent bundle uploads were replaced by dataset submissions.

        Existing bundles stay downloadable via ``GET <slug>/bundle/``.
        """
        return Response(
            {
                "error": "The agent bundle upload endpoint is retired.",
                "details": "Submit datasets through POST "
                f"{_DATASET_SUBMISSIONS_PATH} instead.",
            },
            status=status.HTTP_410_GONE,
        )

    @action(detail=True, methods=["get"], url_path="bundle", url_name="bundle-download")
    def bundle_download(self, request, slug=None):
        """Stream the stored bundle to its uploader or a reviewer; 404 for anyone else."""
        cb = ContributionBundle.objects.filter(project__slug=slug).first()
        if cb is None or not cb.archive_path:
            raise NotFound("Bundle not found.")
        allowed = cb.uploader_id == request.user.id or IsReviewerOrAdmin().has_permission(
            request, self
        )
        if not allowed:
            raise NotFound("Bundle not found.")
        try:
            handle = bundle_storage.bundle_storage().open(cb.archive_path, "rb")
        except FileNotFoundError:
            raise NotFound("Bundle not found.")
        response = FileResponse(
            handle,
            as_attachment=True,
            filename=f"contribution-bundle-{cb.bundle_id}.zip",
            content_type="application/zip",
        )
        response["Cache-Control"] = "private, no-store"
        return response

    @action(detail=True, methods=["get"], url_path="activity")
    def activity(self, request, slug=None):
        project = self.get_object()
        qs = project.activities.select_related("actor").all()
        page = self.paginate_queryset(qs)
        serializer = ProjectActivitySerializer(page or qs, many=True)
        if page is not None:
            return self.get_paginated_response(serializer.data)
        return Response(serializer.data)

    @action(detail=True, methods=["get"], url_path="graph")
    def graph(self, request, slug=None):
        from .project_graph_services import build_project_graph_payload

        project = self.get_object()
        return Response(build_project_graph_payload(project))


class _ProjectScopedViewSet(viewsets.ModelViewSet):
    """Base for viewsets that live under a single Project (resolved from URL kwarg)."""

    permission_classes = [permissions.IsAuthenticated]
    project_url_kwarg = "project_slug"

    def _get_project(self):
        slug = self.kwargs.get(self.project_url_kwarg)
        try:
            project = Project.objects.get(slug=slug)
        except Project.DoesNotExist as exc:
            raise NotFound("Project not found.") from exc
        return project

    def _require_view(self, project):
        if not _user_can_view_project(self.request.user, project):
            raise PermissionDenied("You cannot view this project.")

    def _require_edit(self, project):
        from .project_services import project_workspace_is_readonly

        if project_workspace_is_readonly(project):
            raise PermissionDenied(
                "This project workspace is read-only while it is in review or merged."
            )
        if not _user_can_edit_project(self.request.user, project):
            raise PermissionDenied("You cannot modify this project.")


class ProjectMembershipViewSet(_ProjectScopedViewSet):
    """Project members. Reading needs view access; every change is owner/staff only.

    Membership roles drive project authority (``editor`` can edit and submit,
    ``domain_expert`` can review), so nobody but the owner may grant, change or
    remove them, and nobody may change their own role.
    """

    serializer_class = ProjectMembershipSerializer

    def get_queryset(self):
        project = self._get_project()
        self._require_view(project)
        return project.memberships.select_related("user", "invited_by")

    def _require_manage(self, project):
        from .project_services import project_workspace_is_readonly

        if not can_manage_project_members(self.request.user, project):
            raise PermissionDenied("Only the project owner can manage members.")
        if project_workspace_is_readonly(project):
            raise PermissionDenied(
                "This project workspace is read-only while it is in review or merged."
            )

    def perform_create(self, serializer):
        project = self._get_project()
        self._require_manage(project)
        user = serializer.validated_data["user"]
        if project.memberships.filter(user=user).exists():
            raise ValidationError({"user_id": "This user is already a member."})
        membership = serializer.save(
            project=project,
            invited_by=self.request.user,
        )
        _log_project_activity(
            project,
            self.request.user,
            ProjectActivity.ACTION_MEMBER_ADDED,
            target_kind="membership",
            target_id=membership.id,
            payload={"user_id": str(membership.user_id), "role": membership.role},
        )

    def perform_update(self, serializer):
        project = self._get_project()
        self._require_manage(project)
        membership = serializer.instance
        if membership.user_id == project.owner_id:
            raise PermissionDenied("The project owner's membership cannot be changed.")
        if membership.user_id == self.request.user.id:
            raise PermissionDenied("You cannot change your own role.")
        serializer.save()

    def perform_destroy(self, instance):
        project = self._get_project()
        if instance.user_id == project.owner_id:
            raise ValidationError("The project owner's membership cannot be removed.")
        # A member may leave; removing anyone else is the owner's call.
        if instance.user_id != self.request.user.id:
            self._require_manage(project)
        _log_project_activity(
            project,
            self.request.user,
            ProjectActivity.ACTION_MEMBER_REMOVED,
            target_kind="membership",
            target_id=instance.id,
            payload={"user_id": str(instance.user_id)},
        )
        instance.delete()


class ProjectAssetViewSet(_ProjectScopedViewSet):
    serializer_class = ProjectAssetSerializer

    def get_throttles(self):
        throttles = list(super().get_throttles())
        if getattr(self, "action", None) == "upload":
            throttles.append(ProjectAssetUploadThrottle())
        return throttles

    def get_queryset(self):
        project = self._get_project()
        self._require_view(project)
        return project.assets.select_related(
            "media",
            "media__ocr_document",
            "uploaded_by",
        )

    @action(
        detail=False,
        methods=["post"],
        url_path="upload",
        parser_classes=[parsers.MultiPartParser, parsers.FormParser],
    )
    def upload(self, request, project_slug=None):
        from .serializers import ProjectAssetUploadSerializer

        project = self._get_project()
        self._require_edit(project)
        if project.state == Project.STATE_MERGED:
            raise ValidationError("Cannot upload assets to a merged project.")

        ser = ProjectAssetUploadSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        run_ocr = bool(data.get("run_ocr"))
        upload_file = data["file"]
        is_doc = is_document_media_file(upload_file)
        media_type = data.get("media_type") or infer_media_type_from_filename(
            upload_file.name
        )

        if run_ocr and is_doc:
            assert_project_ocr_quota(project)

        # Always defer auto-OCR on Media.save; start explicitly when run_ocr=True.
        provenance = {
            k: data.get(k) or ""
            for k in (
                "source_institution",
                "collection_name",
                "language",
                "ocr_language",
                "copyright_note",
            )
            if data.get(k)
        }

        with transaction.atomic():
            media = Media(
                ingestion_contributor=request.user,
                media_type=media_type,
                file=upload_file,
                description=data.get("caption") or "",
                ocr_deferred=is_doc,
            )
            media.full_clean()
            media.save()

            asset = ProjectAsset.objects.create(
                project=project,
                media=media,
                role=data.get("role") or ProjectAsset.ROLE_EVIDENCE,
                caption=data.get("caption") or "",
                version_label=(data.get("version_label") or "")[:120],
                uploaded_by=request.user,
            )

            uploaded_document_id = None
            ocr_status = "not_applicable"
            if is_doc:
                if run_ocr:
                    uploaded_document_id = queue_ocr_for_media(
                        media=media, project=project
                    )
                    ocr_status = "pending"
                    if provenance:
                        from apps.document_processing.models import UploadedDocument

                        doc = UploadedDocument.objects.get(id=uploaded_document_id)
                        doc.provenance = provenance
                        doc.save(update_fields=["provenance", "updated_at"])
                else:
                    ocr_status = "not_started"

            _log_project_activity(
                project,
                request.user,
                ProjectActivity.ACTION_ASSET_ADDED,
                target_kind="asset",
                target_id=asset.id,
                payload={
                    "media_id": str(media.id),
                    "role": asset.role,
                    "run_ocr": run_ocr,
                },
            )

        out = ProjectAssetSerializer(asset, context={"request": request}).data
        out["uploaded_document_id"] = uploaded_document_id
        out["ocr_status"] = ocr_status
        return Response(out, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"], url_path="start-ocr")
    def start_ocr(self, request, project_slug=None, pk=None):
        from apps.document_processing.models import UploadedDocument
        from apps.document_processing.services.ocr_settings import get_ocr_settings

        project = self._get_project()
        self._require_edit(project)
        if project.state == Project.STATE_MERGED:
            raise ValidationError("Cannot run OCR on a merged project.")

        asset = self.get_object()
        media = asset.media
        if not is_document_media_file(media.file):
            raise ValidationError("This asset is not eligible for text extraction.")

        confirm_vision = str(request.data.get("confirm_vision", "")).lower() in (
            "true",
            "1",
            "yes",
        )
        doc = UploadedDocument.objects.filter(media=media).first()
        if doc and doc.claude_vision_invocations >= get_ocr_settings().max_vision_calls:
            if not confirm_vision:
                raise ValidationError(
                    {
                        "confirm_vision": (
                            "Vision fallback was already used for this file. "
                            "Set confirm_vision=true to run extraction again."
                        )
                    }
                )

        if doc and doc.status in ("pending", "processing"):
            out = ProjectAssetSerializer(asset, context={"request": request}).data
            return Response(out)

        assert_project_ocr_quota(project)

        with transaction.atomic():
            media.ocr_deferred = False
            media.save(update_fields=["ocr_deferred"])
            doc_id = queue_ocr_for_media(media=media, project=project)

        asset.refresh_from_db()
        out = ProjectAssetSerializer(asset, context={"request": request}).data
        out["uploaded_document_id"] = doc_id
        return Response(out)

    def perform_create(self, serializer):
        project = self._get_project()
        self._require_edit(project)
        asset = serializer.save(
            project=project,
            uploaded_by=self.request.user,
        )
        _log_project_activity(
            project,
            self.request.user,
            ProjectActivity.ACTION_ASSET_ADDED,
            target_kind="asset",
            target_id=asset.id,
            payload={"media_id": str(asset.media_id), "role": asset.role},
        )

    def perform_update(self, serializer):
        self._require_edit(self._get_project())
        serializer.save()

    def perform_destroy(self, instance):
        project = self._get_project()
        self._require_edit(project)
        _log_project_activity(
            project,
            self.request.user,
            ProjectActivity.ACTION_ASSET_REMOVED,
            target_kind="asset",
            target_id=instance.id,
        )
        instance.delete()


class ProjectEntityViewSet(_ProjectScopedViewSet):
    serializer_class = ProjectEntitySerializer

    def get_queryset(self):
        project = self._get_project()
        self._require_view(project)
        return project.entities.select_related("entity", "added_by")

    def perform_create(self, serializer):
        project = self._get_project()
        self._require_edit(project)
        link = serializer.save(
            project=project,
            added_by=self.request.user,
        )
        _log_project_activity(
            project,
            self.request.user,
            ProjectActivity.ACTION_ENTITY_LINKED,
            target_kind="entity",
            target_id=link.id,
            payload={"entity_id": str(link.entity_id)},
        )

    def perform_update(self, serializer):
        self._require_edit(self._get_project())
        serializer.save()

    def perform_destroy(self, instance):
        project = self._get_project()
        self._require_edit(project)
        _log_project_activity(
            project,
            self.request.user,
            ProjectActivity.ACTION_ENTITY_UNLINKED,
            target_kind="entity",
            target_id=instance.id,
            payload={"entity_id": str(instance.entity_id)},
        )
        instance.delete()


class ProjectCommentViewSet(_ProjectScopedViewSet):
    """Threaded comments scoped to a project (final_plan.md §10.1)."""

    serializer_class = ProjectCommentSerializer
    lookup_field = "comment_id"

    def get_queryset(self):
        from .models import Comments
        project = self._get_project()
        self._require_view(project)
        return Comments.objects.filter(project=project, parent__isnull=True).select_related("user")

    def perform_create(self, serializer):
        project = self._get_project()
        self._require_view(project)
        serializer.save(project=project, user=self.request.user)
        _log_project_activity(
            project,
            self.request.user,
            ProjectActivity.ACTION_COMMENTED,
            target_kind="project",
            target_id=project.id,
        )


# ── MergeRequest ViewSet ───────────────────────────────────────────────────────

class MergeRequestViewSet(viewsets.ModelViewSet):
    """
    CRUD + lifecycle actions for MergeRequests.

    Routes:
      POST   /api/merge-requests/                   — open a MR (runs pre-flight)
      GET    /api/merge-requests/{id}/              — retrieve
      GET    /api/merge-requests/?project=<slug>    — list for project
      POST   /api/merge-requests/{id}/approve/      — reviewer approves
      POST   /api/merge-requests/{id}/reject/       — reviewer rejects
      POST   /api/merge-requests/{id}/request-changes/
      GET    /api/merge-requests/{id}/rdf-diff/     — live diff view
    """

    from .serializers import MergeRequestSerializer, MergeRequestCreateSerializer
    from .models import MergeRequest as _MRModel
    from .permissions import CannotApproveOwnMergeRequest

    queryset = _MRModel.objects.select_related("project", "opened_by", "reviewed_by").all()

    def get_serializer_class(self):
        from .serializers import MergeRequestCreateSerializer, MergeRequestSerializer
        if self.action == "create":
            return MergeRequestCreateSerializer
        return MergeRequestSerializer

    def get_permissions(self):
        from rest_framework.permissions import IsAuthenticated
        return [IsAuthenticated()]

    def _can_see(self, user, mr):
        from .project_services import user_can_merge_project

        return bool(
            mr.opened_by_id == user.id
            or user_can_merge_project(user, mr.project)
            or _user_can_view_project(user, mr.project)
        )

    def get_queryset(self):
        qs = super().get_queryset()
        user = self.request.user
        if self.action != "list" or user.is_staff:
            return qs
        if user.groups.filter(name="Moderators").exists():
            return qs
        # Opener, or anyone who can see the project (public, owner, member).
        return qs.filter(
            Q(opened_by=user)
            | Q(project__visibility=Project.VISIBILITY_PUBLIC)
            | Q(project__owner=user)
            | Q(project__memberships__user=user)
        ).distinct()

    def get_object(self):
        # Detail routes keep a 403 (not a 404) for outsiders, as before.
        mr = super().get_object()
        if not self._can_see(self.request.user, mr):
            raise PermissionDenied("You cannot view this merge request.")
        return mr

    def _require_merge_moderator(self, mr):
        from rest_framework.exceptions import PermissionDenied as DRFPermDenied

        from .project_services import user_can_merge_project

        # Approving runs the merge into the canonical graph; deciding is a
        # moderator's job, not any signed-in user's.
        if not user_can_merge_project(self.request.user, mr.project):
            raise DRFPermDenied("Only moderators can decide merge requests.")

    def perform_update(self, serializer):
        from rest_framework.exceptions import PermissionDenied as DRFPermDenied

        from .project_services import user_can_merge_project

        mr = serializer.instance
        if mr.opened_by_id != self.request.user.id and not user_can_merge_project(
            self.request.user, mr.project
        ):
            raise DRFPermDenied("Only the opener or a moderator can edit this merge request.")
        # What was reviewed is what gets merged: once a decision is made the
        # request is frozen, and it can never be moved to another project.
        if mr.status not in (
            self._MRModel.STATUS_PENDING,
            self._MRModel.STATUS_CHANGES_REQUESTED,
        ):
            raise DRFPermDenied("This merge request can no longer be edited.")
        new_project = serializer.validated_data.get("project")
        if new_project is not None and new_project.pk != mr.project_id:
            raise ValidationError({"project": "A merge request cannot change project."})
        serializer.save()

    def perform_destroy(self, instance):
        from rest_framework.exceptions import PermissionDenied as DRFPermDenied

        from .project_services import user_can_merge_project

        if instance.opened_by_id != self.request.user.id and not user_can_merge_project(
            self.request.user, instance.project
        ):
            raise DRFPermDenied("Only the opener or a moderator can delete this merge request.")
        if instance.status in (
            self._MRModel.STATUS_APPROVED,
            self._MRModel.STATUS_MERGED,
        ):
            raise DRFPermDenied("An approved or merged request cannot be deleted.")
        instance.delete()

    def perform_create(self, serializer):
        from apps.graph.conflict_diff import compute_diff
        from apps.graph.shacl_validate import check_pid_uniqueness, validate_project_graph
        from rest_framework.exceptions import ValidationError as DRFValidationError

        project = serializer.validated_data["project"]

        # Opening a merge request is an editor's act on that project.
        if not _user_can_edit_project(self.request.user, project):
            raise PermissionDenied("You cannot open a merge request for this project.")
        if project.state in (Project.STATE_MERGED, Project.STATE_WITHDRAWN):
            raise ValidationError(
                {"project": f"A {project.state} project cannot be merged."}
            )

        # Pre-flight: SHACL + PID uniqueness
        project_id = str(project.pk)
        shacl_report = validate_project_graph(project_id)
        if not shacl_report.conforms:
            raise DRFValidationError(
                {
                    "shacl_violations": shacl_report.as_dict()["violations"],
                    "detail": "SHACL validation failed. Resolve violations before opening a merge request.",
                },
                code="shacl_violation",
            )

        pid_collisions = check_pid_uniqueness(project_id)
        diff = compute_diff(project_id)

        serializer.save(
            opened_by=self.request.user,
            shacl_report=shacl_report.as_dict(),
            conflict_diff=diff.as_dict(),
            pid_collisions=pid_collisions,
        )

    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        from .models import MergeRequest as _MR
        from .permissions import CannotApproveOwnMergeRequest
        from apps.graph.merge import execute_merge
        from rest_framework.exceptions import PermissionDenied as DRFPermDenied

        mr = self.get_object()
        self._require_merge_moderator(mr)
        if request.user == mr.opened_by:
            raise DRFPermDenied("You cannot approve your own merge request.")

        # Re-read under a lock so two moderators cannot both approve/merge.
        with transaction.atomic():
            mr = _MR.objects.select_for_update().select_related("project").get(pk=mr.pk)
            if mr.status not in (_MR.STATUS_PENDING, _MR.STATUS_CHANGES_REQUESTED):
                return Response(
                    {"detail": f"Cannot approve from status '{mr.status}'."}, status=400
                )
            # Approving executes the merge, which moves the project to
            # "merged". The project state machine only allows that from
            # "approved" (reviewed and accepted), so require exactly that.
            if mr.project.state != Project.STATE_APPROVED:
                return Response(
                    {
                        "detail": "The project must be approved before its merge "
                        f"request can be approved (it is '{mr.project.state}')."
                    },
                    status=status.HTTP_409_CONFLICT,
                )
            mr.status = _MR.STATUS_APPROVED
            mr.reviewed_by = request.user
            mr.reviewer_note = request.data.get("reviewer_note", "")
            mr.save(update_fields=["status", "reviewed_by", "reviewer_note", "updated_at"])

        result = execute_merge(str(mr.pk))
        from .serializers import MergeRequestSerializer
        mr.refresh_from_db()
        return Response(MergeRequestSerializer(mr, context={"request": request}).data)

    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        from .models import MergeRequest as _MR

        mr = self.get_object()
        self._require_merge_moderator(mr)
        if mr.status not in (_MR.STATUS_PENDING, _MR.STATUS_CHANGES_REQUESTED):
            return Response({"detail": f"Cannot reject from status '{mr.status}'."}, status=400)

        mr.status = _MR.STATUS_REJECTED
        mr.reviewed_by = request.user
        mr.reviewer_note = request.data.get("reviewer_note", "")
        mr.save(update_fields=["status", "reviewed_by", "reviewer_note", "updated_at"])
        from .serializers import MergeRequestSerializer
        return Response(MergeRequestSerializer(mr, context={"request": request}).data)

    @action(detail=True, methods=["post"], url_path="request-changes")
    def request_changes(self, request, pk=None):
        from .models import MergeRequest as _MR

        mr = self.get_object()
        self._require_merge_moderator(mr)
        if mr.status != _MR.STATUS_PENDING:
            return Response({"detail": "Can only request changes on a pending MR."}, status=400)

        mr.status = _MR.STATUS_CHANGES_REQUESTED
        mr.reviewed_by = request.user
        mr.reviewer_note = request.data.get("reviewer_note", "")
        mr.save(update_fields=["status", "reviewed_by", "reviewer_note", "updated_at"])
        from .serializers import MergeRequestSerializer
        return Response(MergeRequestSerializer(mr, context={"request": request}).data)

    @action(detail=True, methods=["get"], url_path="rdf-diff")
    def rdf_diff(self, request, pk=None):
        """Return live RDF diff triples for the reviewer diff view."""
        mr = self.get_object()
        project_id = str(mr.project_id)
        try:
            from apps.graph.conflict_diff import compute_diff
            diff = compute_diff(project_id)
            return Response(diff.as_dict())
        except Exception as exc:
            return Response({"detail": str(exc)}, status=500)


# ── Reconciled Links & Curator Alerts ─────────────────────────────────────────

class ReconciledLinkViewSet(viewsets.ModelViewSet):
    """CRUD for skos:exactMatch / closeMatch / broadMatch links to authority files."""

    permission_classes = [IsAuthenticated]

    def get_permissions(self):
        # Links to external authorities feed skos:exactMatch; reading them is
        # open to signed-in users, changing them is a reviewer's job.
        if self.action in ("list", "retrieve"):
            return [IsAuthenticated()]
        return [IsAuthenticated(), IsReviewerOrAdmin()]
    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_fields = ["authority", "is_stale", "match_type"]
    search_fields = ["entity_uri", "target_uri", "target_label"]
    ordering_fields = ["created_at", "last_verified"]
    ordering = ["-created_at"]

    def get_queryset(self):
        from apps.heritage_data.models import ReconciledLink
        return ReconciledLink.objects.all()

    def get_serializer_class(self):
        from apps.heritage_data.serializers import ReconciledLinkSerializer
        return ReconciledLinkSerializer

    @action(detail=True, methods=["post"], url_path="mark-stale")
    def mark_stale(self, request, pk=None):
        link = self.get_object()
        link.is_stale = True
        link.save(update_fields=["is_stale", "updated_at"])
        from apps.heritage_data.serializers import ReconciledLinkSerializer
        return Response(ReconciledLinkSerializer(link).data)

    @action(detail=True, methods=["post"], url_path="update-target")
    def update_target(self, request, pk=None):
        link = self.get_object()
        new_uri = request.data.get("target_uri", "").strip()
        new_label = request.data.get("target_label", link.target_label)
        if not new_uri:
            return Response({"detail": "target_uri is required."}, status=400)
        link.target_uri = new_uri
        link.target_label = new_label
        link.is_stale = False
        link.save(update_fields=["target_uri", "target_label", "is_stale", "updated_at"])
        from apps.heritage_data.serializers import ReconciledLinkSerializer
        return Response(ReconciledLinkSerializer(link).data)


class CuratorAlertViewSet(viewsets.ReadOnlyModelViewSet):
    """Read + dismiss/resolve curator alerts created by the re-reconciliation beat task."""

    permission_classes = [IsAuthenticated]

    def get_permissions(self):
        if self.action in ("list", "retrieve"):
            return [IsAuthenticated()]
        return [IsAuthenticated(), IsReviewerOrAdmin()]
    filter_backends = [DjangoFilterBackend, OrderingFilter]
    filterset_fields = ["status", "issue_type"]
    ordering_fields = ["detected_at"]
    ordering = ["-detected_at"]

    def get_queryset(self):
        from apps.heritage_data.models import CuratorAlert
        return CuratorAlert.objects.select_related("reconciled_link", "resolved_by").all()

    def get_serializer_class(self):
        from apps.heritage_data.serializers import CuratorAlertSerializer
        return CuratorAlertSerializer

    @action(detail=True, methods=["post"])
    def resolve(self, request, pk=None):
        from django.utils import timezone
        from apps.heritage_data.models import CuratorAlert as _CA
        alert = self.get_object()
        alert.status = _CA.STATUS_RESOLVED
        alert.resolved_by = request.user
        alert.resolved_at = timezone.now()
        alert.save(update_fields=["status", "resolved_by", "resolved_at"])
        from apps.heritage_data.serializers import CuratorAlertSerializer
        return Response(CuratorAlertSerializer(alert).data)

    @action(detail=True, methods=["post"])
    def ignore(self, request, pk=None):
        from apps.heritage_data.models import CuratorAlert as _CA
        alert = self.get_object()
        alert.status = _CA.STATUS_IGNORED
        alert.save(update_fields=["status"])
        from apps.heritage_data.serializers import CuratorAlertSerializer
        return Response(CuratorAlertSerializer(alert).data)


# ── Project Assertion History ──────────────────────────────────────────────────

class ProjectAssertionHistoryViewSet(viewsets.ViewSet):
    """
    Returns HeritageAssertions for a project slug ordered by created_at desc.
    Used by the /contribute/projects/[slug]/history page.
    """

    permission_classes = [IsAuthenticated]

    def list(self, request):
        from apps.cidoc_data.models import HeritageAssertion
        from apps.heritage_data.models import Project

        slug = request.query_params.get("project_slug", "").strip()
        if not slug:
            return Response({"detail": "project_slug query param is required."}, status=400)

        try:
            project = Project.objects.get(slug=slug)
        except Project.DoesNotExist:
            raise NotFound("Project not found.")

        if project.owner != request.user and not request.user.is_staff:
            from apps.heritage_data.models import ProjectMembership
            if not ProjectMembership.objects.filter(project=project, user=request.user).exists():
                raise PermissionDenied("You are not a member of this project.")

        qs = HeritageAssertion.objects.filter(
            project_id=project.pk,
        ).select_related(
            "supersedes",
        ).order_by("-created_at")

        entity_type = request.query_params.get("entity_type", "").strip()
        if entity_type:
            from django.contrib.contenttypes.models import ContentType
            try:
                ct = ContentType.objects.get(model=entity_type)
                qs = qs.filter(content_type=ct)
            except ContentType.DoesNotExist:
                pass

        page_size = 20
        try:
            page = max(1, int(request.query_params.get("page", 1)))
        except (ValueError, TypeError):
            page = 1
        offset = (page - 1) * page_size
        total = qs.count()
        rows = qs[offset: offset + page_size]

        def _serialize(a):
            supersedes_info = None
            if a.supersedes_id:
                s = a.supersedes
                supersedes_info = {
                    "id": str(s.pk),
                    "asserted_property": s.asserted_property,
                    "asserted_value": s.asserted_value,
                    "reconciliation_status": s.reconciliation_status,
                }
            return {
                "id": str(a.pk),
                "asserted_property": a.asserted_property,
                "asserted_value": a.asserted_value,
                "confidence": a.confidence,
                "reconciliation_status": a.reconciliation_status,
                "created_at": a.created_at.isoformat() if a.created_at else None,
                "updated_at": a.updated_at.isoformat() if a.updated_at else None,
                "supersedes": supersedes_info,
                "content_type": a.content_type.model if a.content_type_id else None,
                "object_id": a.object_id,
            }

        return Response({
            "count": total,
            "page": page,
            "page_size": page_size,
            "results": [_serialize(a) for a in rows],
        })

