from django.conf import settings
from django.contrib import admin
from django.urls import include, path, re_path
from drf_spectacular.views import (
    SpectacularAPIView,
    SpectacularRedocView,
    SpectacularSwaggerView,
)
from apps.health_check import (
    deployment_index,
    health_check,
    health_check_detailed,
    liveness_check,
    readiness_check,
)
from apps.heritage_data.auth_views import (
    ThrottledTokenObtainPairView,
    ThrottledTokenRefreshView,
)
from apps.heritage_data.dev_auth import DevLoginView
from apps.heritage_data.dev_auth_utils import dev_auth_enabled
from apps.heritage_data.views import CurrentUserView, LogoutView
from apps.graph.lod_views import LodResourceView, VoidDatasetView
from apps.graph.sparql_proxy import CARESparqlProxyView

urlpatterns = [
    # Root: deployment index (admin + docs links); must stay before prometheus '' include
    re_path(r"^$", deployment_index, name="deployment-index"),
    # Health check endpoints (used by Docker, Traefik, and monitoring)
    path("health/", health_check, name="health"),
    path("health/detailed/", health_check_detailed, name="health-detailed"),
    path("health/ready/", readiness_check, name="readiness"),
    path("health/live/", liveness_check, name="liveness"),
    # OpenAPI / Swagger / ReDoc — register before prometheus '' include; optional /docs slash
    path("schema/", SpectacularAPIView.as_view(), name="schema"),
    # Public, anonymous read subset only (see apps/cidoc_data/openapi_public.py).
    path(
        "schema/public/",
        SpectacularAPIView.as_view(
            custom_settings={
                "TITLE": "HeritageGraph Public API",
                "DESCRIPTION": "Anonymous, read-only endpoints for published records.",
                "PREPROCESSING_HOOKS": [
                    "apps.cidoc_data.openapi_public.public_endpoints_only"
                ],
            }
        ),
        name="schema-public",
    ),
    re_path(
        r"^docs/?$",
        SpectacularSwaggerView.as_view(url_name="schema"),
        name="swagger-ui",
    ),
    path("redoc/", SpectacularRedocView.as_view(url_name="schema"), name="redoc"),
    path("", include("django_prometheus.urls")),
    # Admin
    path("admin/", admin.site.urls),
    # API Endpoints
    path(
        "data/", include("apps.heritage_data.urls")
    ),  # Heritage Data App
    path("data/", include("apps.document_processing.urls")),  # OCR / document processing
    path(
        "cidoc/", include("apps.cidoc_data.urls")
    ),  # Heritage Data App
    path("graph/", include("apps.graph.urls")),
    # Versioned API (recommended for new clients)
    path("api/v1/data/", include("apps.heritage_data.urls")),
    path("api/v1/data/", include("apps.dataset_submissions.urls")),
    path("api/v1/data/", include("apps.document_processing.urls")),
    path("api/v1/data/review-support/", include("apps.review_support.urls")),
    path("api/v1/cidoc/", include("apps.cidoc_data.urls")),
    path("api/v1/graph/", include("apps.graph.urls")),
    path("api/v1/assistant/", include("apps.assistant.urls")),
    path("api/v1/stories/", include("apps.stories.urls")),
    path("api/v1/translations/", include("apps.translation_review.urls")),
    path("api/v1/cases/", include("apps.cases.urls")),
    path("api/v1/search/", include("apps.search.urls")),
    path("api/v1/stewardship/", include("apps.stewardship.urls")),
    path("api/v1/contribute-support/", include("apps.contributor_support.urls")),
    # Device sign-in and API tokens for tools such as the hg command line
    path("api/v1/auth/", include("apps.users.auth_urls")),

    # Authentication: Google is the only public login. Logout stays public-API.
    path("auth/logout/", LogoutView.as_view(), name="logout"),
    path("api/user/info", CurrentUserView.as_view(), name="current-user"),
    path("user/", include("apps.users.urls")),
    # Linked Open Data (Phase 1–2) — content negotiation + VoID/DCAT
    path("lod/resource/<path:path>", LodResourceView.as_view(), name="lod-resource"),
    path("lod/dataset/", VoidDatasetView.as_view(), name="lod-dataset"),
    path("api/v1/lod/resource/<path:path>", LodResourceView.as_view()),
    path("api/v1/lod/dataset/", VoidDatasetView.as_view()),
    # CARE-aware SPARQL proxy (Phase 10–11)
    path("sparql/", CARESparqlProxyView.as_view(), name="sparql-proxy"),
    path("api/v1/sparql/", CARESparqlProxyView.as_view(), name="sparql-proxy-v1"),
]

# Password-based paths (SimpleJWT token pair, dev email login) are mounted only
# when settings opt in (development). In production they are simply not routed,
# so they answer 404. Django admin password login is unaffected. Djoser URLs
# (registration, password reset, jwt) and /api/register/ are removed entirely:
# no frontend caller exists.
if getattr(settings, "PASSWORD_AUTH_PATHS_ENABLED", False):
    urlpatterns += [
        path(
            "api/token/",
            ThrottledTokenObtainPairView.as_view(),
            name="token_obtain_pair",
        ),
        path(
            "api/token/refresh/",
            ThrottledTokenRefreshView.as_view(),
            name="token_refresh",
        ),
    ]

# Dev login is gated by its own rule (APP_ENV: development, or allowlisted staging;
# never production), independent of the password token routes above, so staging can
# use it without reopening /api/token/.
if dev_auth_enabled():
    urlpatterns.append(path("api/dev/login/", DevLoginView.as_view(), name="dev_login"))
