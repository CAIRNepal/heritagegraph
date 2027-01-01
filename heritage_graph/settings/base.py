import os
from pathlib import Path

import environ

BASE_DIR = Path(__file__).resolve().parent.parent.parent


env = environ.Env(DEBUG=(bool, False))
environ.Env.read_env(os.path.join(BASE_DIR, ".env"))

INSTALLED_APPS = [
    "rest_framework",
    "apps.users",
    "apps.heritage_data",
    "apps.dataset_submissions",
    "apps.cidoc_data",
    "apps.search",
    "apps.document_processing",
    "apps.assistant",
    "apps.stories",
    "apps.translation_review",
    "apps.cases",
    "apps.graph",
    "apps.review_support",
    "apps.stewardship",
    "apps.contributor_support",
    "django_prometheus",
    # "djoser",
    "rest_framework_simplejwt.token_blacklist",
    "corsheaders",
    "django_extensions",
    "drf_spectacular",
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
]

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.locale.LocaleMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    # prometheus
    "django_prometheus.middleware.PrometheusBeforeMiddleware",
    "django_prometheus.middleware.PrometheusAfterMiddleware",
]

ROOT_URLCONF = "urls"

CSRF_TRUSTED_ORIGINS = [
    "https://heritagegraph.xyz",
    "https://api.heritagegraph.xyz",
    "https://www.heritagegraph.xyz",
    # dev domains
    "https://dev.heritagegraph.xyz",
    "https://devapi.heritagegraph.xyz",
]

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.debug",
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    }
]

WSGI_APPLICATION = "wsgi.application"

AUTH_PASSWORD_VALIDATORS = [
    {
        "NAME": (
            "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"
        )
    },
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

# ── Internationalization ─────────────────────────────────────────────────────
LANGUAGE_CODE = "en"
# Deployment-configurable; defaults to UTC. Set DJANGO_TIME_ZONE per deployment
# (e.g. "Asia/Kathmandu") to re-home the instance.
TIME_ZONE = os.environ.get("DJANGO_TIME_ZONE", "UTC").strip() or "UTC"
USE_I18N = True
USE_L10N = True
USE_TZ = True

# Interface languages come from the language registry (tools/languages.yaml,
# ADR 0003): active ones (English, Turkish) and frozen ones (Nepali, kept but
# getting no new strings). Content languages are a separate, longer list.
def _interface_languages():
    import languages

    return [(lang.code, lang.native) for lang in languages.all_languages() if lang.interface != "none"]


LANGUAGES = _interface_languages()

# Machine translation drafts for reviewers (apps.translation_review). An
# OpenRouter model id; empty turns the feature off. A draft is never published
# until a reviewer accepts it (ADR 0003).
MACHINE_TRANSLATION_MODEL = os.environ.get("MACHINE_TRANSLATION_MODEL", "").strip()

LOCALE_PATHS = [
    BASE_DIR / "locale",
]

STATIC_URL = "static/"

# WhiteNoise: serve and compress static files from the app itself
STORAGES = {
    # Uploaded files (data sources, profile images). Overriding STORAGES drops
    # Django's default entry, without which every such upload fails.
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {
        "BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage",
    },
}

MEDIA_ROOT = BASE_DIR / "media"
MEDIA_URL = "/media/"

# Gallery media (heritage_data.Media) lives OUTSIDE the public MEDIA_ROOT and is
# served only by the gated /gallery-media/ endpoint. Distinct from any bundle
# private-storage setting.
GALLERY_MEDIA_PRIVATE_ROOT = os.environ.get(
    "GALLERY_MEDIA_PRIVATE_ROOT", str(BASE_DIR / "private_media" / "gallery")
)
# Internal web-server location Django hands authorized files to via
# X-Accel-Redirect (e.g. "/_gallery_private/"). Empty = Django streams the file
# itself (dev/test fallback).
GALLERY_MEDIA_ACCEL_PREFIX = os.environ.get("GALLERY_MEDIA_ACCEL_PREFIX", "")

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

AUTH_USER_MODEL = "users.User"

REST_FRAMEWORK = {
    # Auth classes are set per-environment in development.py / production.py
    "DEFAULT_SCHEMA_CLASS": "apps.heritage_data.schema.AutoSchema",
    # Fail closed: a view that forgets to declare permissions is read-only to
    # anonymous callers, never writable (DRF's own default is AllowAny).
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.IsAuthenticatedOrReadOnly",
    ],
    # Versioning: prefer URL-based (/api/v1/...)
    "DEFAULT_VERSIONING_CLASS": "rest_framework.versioning.URLPathVersioning",
    "DEFAULT_VERSION": "v1",
    "ALLOWED_VERSIONS": ["v1"],
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.LimitOffsetPagination",
    "PAGE_SIZE": 20,
    "DEFAULT_FILTER_BACKENDS": [
        "rest_framework.filters.SearchFilter",
        "rest_framework.filters.OrderingFilter",
    ],
    # Baseline limits apply to every endpoint that does not opt into a named
    # scope. Without these the public read surface -- the SPARQL proxy, the KG
    # query endpoint, LOD dereference and graph projection, all AllowAny -- had
    # no rate limit at all, leaving unbounded expensive queries against Oxigraph
    # open to any caller.
    "DEFAULT_THROTTLE_CLASSES": [
        # AnonRateThrottle, plus one shared budget for the landing site's
        # server when it presents LANDING_SERVER_KEY (see the class).
        "apps.heritage_data.throttles.AnonOrTrustedServerRateThrottle",
        "rest_framework.throttling.UserRateThrottle",
    ],
    "DEFAULT_THROTTLE_RATES": {
        # Generous enough for a reviewer clicking through the platform or a
        # researcher running competency queries by hand; low enough that
        # scripted abuse is throttled. Override per-environment if needed.
        "anon": os.environ.get("THROTTLE_ANON", "120/min"),
        "user": os.environ.get("THROTTLE_USER", "600/min"),
        # The landing site's server-side catalog reads (one bucket, all pages).
        "trusted_server": os.environ.get("THROTTLE_TRUSTED_SERVER", "3000/min"),
        # Anonymous catalog reads that compute facets or map points (per IP).
        "catalog_facets": os.environ.get("THROTTLE_CATALOG_FACETS", "60/min"),
        # SPARQL is the expensive surface: each request can scan the store.
        "sparql": os.environ.get("THROTTLE_SPARQL", "20/min"),
        # Telling a story saves a row; bounded by the cache key, still limited.
        "story_tell": os.environ.get("THROTTLE_STORY_TELL", "40/hour"),
        # One play counts once a day per caller; this bounds the requests.
        "story_played": os.environ.get("THROTTLE_STORY_PLAYED", "120/hour"),
        "project_create": "10/hour",
        "project_asset_upload": "50/day",
        "dataset_upload": os.environ.get("THROTTLE_DATASET_UPLOAD", "20/day"),
        "open_data": os.environ.get("THROTTLE_OPEN_DATA", "30/min"),
        "search_match": os.environ.get("THROTTLE_SEARCH_MATCH", "20/min"),
        "dataset_validate": os.environ.get("THROTTLE_DATASET_VALIDATE", "60/hour"),
        "token_obtain": "10/min",
        # Device sign-in for the hg command line (per IP, per IP, per user).
        "device_code": os.environ.get("THROTTLE_DEVICE_CODE", "10/min"),
        "device_token": os.environ.get("THROTTLE_DEVICE_TOKEN", "60/min"),
        "device_approve": "20/min",
        "register": "5/hour",
        "dev_login": "20/hour",
        # Anonymous QR submissions (AllowAny POST) — per-IP abuse guard.
        "public_contribution": "20/hour",
        # Live "is this username free?" lookups while typing.
        "username_check": os.environ.get("THROTTLE_USERNAME_CHECK", "60/min"),
        # Paid LLM calls (OpenRouter). Anonymous callers get the tighter budget.
        "assistant_anon": os.environ.get("THROTTLE_ASSISTANT_ANON", "10/min"),
        "assistant_anon_daily": os.environ.get(
            "THROTTLE_ASSISTANT_ANON_DAILY", "50/day"
        ),
        "assistant_user": os.environ.get("THROTTLE_ASSISTANT_USER", "20/min"),
        "assistant_user_daily": os.environ.get(
            "THROTTLE_ASSISTANT_USER_DAILY", "200/day"
        ),
        # Paid machine-translation drafts (reviewed before anything is published).
        "translation_machine": os.environ.get("THROTTLE_TRANSLATION_MACHINE", "30/day"),
        # One bucket per /24 (IPv4) or /64 (IPv6) for chat requests.
        "assistant_subnet_daily": os.environ.get(
            "THROTTLE_ASSISTANT_SUBNET_DAILY", "150/day"
        ),
        # One bucket for everyone: caps the bill if many IPs are used at once.
        "assistant_global_daily": os.environ.get(
            "THROTTLE_ASSISTANT_GLOBAL_DAILY", "5000/day"
        ),
    },
    # Number of trusted proxies in front of Django, for client-IP detection
    # (throttles, SPARQL proxy, audit log). 0 = trust no X-Forwarded-For.
    # production.py defaults this to 1 (Traefik); set 2 behind Cloudflare too.
    "NUM_PROXIES": int(os.environ.get("NUM_PROXIES", "0")),
}

# Where the curator app lives; the device sign-in page is <this>/device.
CURATOR_APP_URL = os.environ.get("CURATOR_APP_URL", "http://localhost:3000")

# Shared secret the landing site's server sends as X-HeritageGraph-Server-Key
# to get the trusted_server throttle scope. Empty disables it (anon rules).
LANDING_SERVER_KEY = os.environ.get("LANDING_SERVER_KEY", "")

# Catalog facet and map requests one worker process serves at once; the rest get
# 503. Keep it below the threads per worker (apps/cidoc_data/catalog_cache.py).
CATALOG_EXPLORE_SLOTS = int(os.environ.get("CATALOG_EXPLORE_SLOTS") or 2)

# The public SPARQL proxy is a plain Django view, outside DRF throttling, so it
# reads its own limit. Every request there can scan the whole store.
SPARQL_THROTTLE_RATE = os.environ.get("THROTTLE_SPARQL", "20/min")

# Shared secret a trusted service (the MCP server) sends to the SPARQL proxy as
# X-HeritageGraph-Server-Key. All its users arrive from one IP, so it gets one
# bucket of its own at SPARQL_SERVICE_THROTTLE_RATE instead of the per-IP limit.
# Separate from LANDING_SERVER_KEY so each key unlocks only its own budget.
# Empty disables it. The CARE filter is the same as for any anonymous caller.
SPARQL_SERVICE_KEY = os.environ.get("SPARQL_SERVICE_KEY", "")
SPARQL_SERVICE_THROTTLE_RATE = os.environ.get("THROTTLE_SPARQL_SERVICE", "600/min")

# Sessions: Redis-backed when REDIS_URL is set (see caching.py); DB fallback otherwise.
_redis_url = os.environ.get("REDIS_URL", "").strip()
if _redis_url:
    SESSION_ENGINE = "django.contrib.sessions.backends.cache"
    SESSION_CACHE_ALIAS = "default"

SESSION_COOKIE_AGE = 60 * 60 * 12  # 12 hours absolute
SESSION_SAVE_EVERY_REQUEST = True

SPECTACULAR_SETTINGS = {
    "TITLE": "HeritageGraph API Documentation",
    "DESCRIPTION": "Detailed documentation for all available APIs.",
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
    # /schema/ documents every API. The public, anonymous read subset is served
    # separately at /schema/public/ (see urls.py, PUBLIC_SCHEMA_SETTINGS).
    # Register custom auth extensions so Spectacular resolves our custom authenticators
    "EXTENSIONS": [
        "apps.heritage_data.openapi_extensions",
    ],
}

SIMPLE_JWT = {
    "AUTH_HEADER_TYPES": ("Bearer",),
}

EMAIL_BACKEND = "django.core.mail.backends.console.EmailBackend"

DJOSER = {
    "PASSWORD_RESET_CONFIRM_URL": (
        "auth/password/reset-password-confirmation/?uid={uid}&token={token}"
    ),
    "ACTIVATION_URL": "#/activate/{uid}/{token}",
    "SEND_ACTIVATION_EMAIL": False,
    "SERIALIZERS": {},
    "LOGIN_FIELD": "email",
}

SITE_NAME = "Heritage Graph"
DOMAIN = "localhost:3000"

CORS_ALLOWED_ORIGINS = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:3001",
    "http://127.0.0.1:3001",
    "http://localhost",
    "http://app.localhost",
    "http://heritagegraph.olinabin.com.np",
]

# The frontend fetches several endpoints (e.g. the ontology schema registry) with
# `credentials: "include"`. Browsers block such responses unless the server sends
# `Access-Control-Allow-Credentials: true`; without it the fetch throws and the UI
# falls back to the stale ontology snapshot. (Production also sets this.)
CORS_ALLOW_CREDENTIALS = True

# Custom headers the frontend sends that aren't in the django-cors-headers default
# (which only allows accept, authorization, content-type, user-agent, x-csrftoken,
# x-requested-with). Idempotency-Key is required by /projects/ POST and several
# contribution endpoints; without it the browser blocks the preflight and fetch
# throws "Unable to reach the server".
from corsheaders.defaults import default_headers as _cors_default_headers  # noqa: E402

CORS_ALLOW_HEADERS = (
    *_cors_default_headers,
    "idempotency-key",
    # The assistant widget sends its signed chat session on every call
    # (apps/assistant/sessions.py HEADER); without it the browser blocks them all.
    "x-hg-chat-session",
)

from celery.schedules import crontab  # noqa: E402

# ── Celery Configuration ──────────────────────────────────────────────────────
# Async task queue for OCR, NER extraction, and heavy processing
CELERY_BROKER_URL = os.environ.get("CELERY_BROKER_URL", "redis://localhost:6379/0")
CELERY_RESULT_BACKEND = os.environ.get(
    "CELERY_RESULT_BACKEND", "redis://localhost:6379/1"
)
# ASYNC_TASKS_ENABLED -- optional background worker (RDF export, reconciliation,
# DOI minting, OCR routing). Default: OFF unless CELERY_BROKER_URL is explicitly
# set in the environment (no compose file ships a worker). When off, task
# dispatch is skipped with a log line and never opens a connection; when on, a
# broker error is logged and swallowed instead of failing the request. See
# task_dispatch.safe_delay. CELERY_TASK_ALWAYS_EAGER (dev/tests) bypasses this.
_async_env = os.environ.get("ASYNC_TASKS_ENABLED", "").strip().lower()
if _async_env:
    ASYNC_TASKS_ENABLED = _async_env in {"1", "true", "yes", "y", "on"}
else:
    ASYNC_TASKS_ENABLED = bool(os.environ.get("CELERY_BROKER_URL", "").strip())
# Fail fast when the broker is unreachable instead of blocking the request.
CELERY_TASK_PUBLISH_RETRY_POLICY = {
    "max_retries": 1,
    "interval_start": 0,
    "interval_step": 0.2,
    "interval_max": 0.5,
}
CELERY_BROKER_TRANSPORT_OPTIONS = {
    "socket_connect_timeout": 2,
    "socket_timeout": 2,
}
CELERY_ACCEPT_CONTENT = ["json"]
CELERY_TASK_SERIALIZER = "json"
CELERY_RESULT_SERIALIZER = "json"
CELERY_TIMEZONE = TIME_ZONE
CELERY_ENABLE_UTC = True
# Periodic work, read by `celery -A celery_app beat` (no compose file ships a
# beat service; see AGENTS.md "Story mode" for the beat or cron line). Times are UTC.
CELERY_BEAT_SCHEDULE = {
    # Mark told stories stale or withdraw them when their record changed.
    "stories-refresh": {
        "task": "apps.stories.tasks.refresh_stories",
        "schedule": crontab(hour=3, minute=30),
    },
    # Word the most played and newest records with the house narrator, under
    # STORY_PRETELL_MONTHLY_USD. A no-op while the house narrator is off.
    "stories-pretell": {
        "task": "apps.stories.tasks.pretell_stories",
        "schedule": crontab(hour=4, minute=0),
        "kwargs": {"limit": 20},
    },
}
CELERY_TASK_TRACK_STARTED = True
CELERY_TASK_TIME_LIMIT = 30 * 60  # 30 minutes hard limit
CELERY_TASK_SOFT_TIME_LIMIT = 25 * 60  # 25 minutes soft limit
CELERY_WORKER_PREFETCH_MULTIPLIER = 1  # Process one task at a time
CELERY_WORKER_MAX_TASKS_PER_CHILD = (
    1000  # Restart worker after 1000 tasks to prevent memory leaks
)

# ── Document OCR / processing ────────────────────────────────────────────────
# These are *defaults*; tune per environment via .env
# OCR / document-to-graph ingestion is SUSPENDED (future functionality), so it is
# disabled by default. The upload signal short-circuits gracefully when off
# (uploads still succeed; no OCR task is enqueued). Set OCR_ENABLED=true to revive.
OCR_ENABLED = os.environ.get("OCR_ENABLED", "false").lower() in {
    "1",
    "true",
    "yes",
    "y",
    "on",
}
OCR_CONFIDENCE_THRESHOLD = float(os.environ.get("OCR_CONFIDENCE_THRESHOLD", "0.6"))
OCR_MAX_PAGES_PER_DOCUMENT = int(os.environ.get("OCR_MAX_PAGES_PER_DOCUMENT", "100"))
OCR_CLAUDE_VISION_MAX_CALLS_PER_DOCUMENT = int(
    os.environ.get("OCR_CLAUDE_VISION_MAX_CALLS_PER_DOCUMENT", "1")
)
OCR_MAX_FILE_BYTES = int(
    os.environ.get(
        "OCR_MAX_FILE_BYTES",
        str(25 * 1024 * 1024),
    )
)
OCR_MAX_RUNS_PER_PROJECT_PER_DAY = int(
    os.environ.get("OCR_MAX_RUNS_PER_PROJECT_PER_DAY", "10")
)
# Project workspace asset uploads (separate ceiling from OCR pipeline max)
PROJECT_ASSET_UPLOAD_MAX_BYTES = int(
    os.environ.get(
        "PROJECT_ASSET_UPLOAD_MAX_BYTES",
        str(50 * 1024 * 1024),
    )
)
# Optional override for the Tesseract binary location (useful in containers)
TESSERACT_PATH = os.environ.get("TESSERACT_PATH", "")

# POST target when a project enters ``in_review`` (moderation bridge)
REVIEW_WEBHOOK_URL = os.environ.get("REVIEW_WEBHOOK_URL", "")

# ── Ontology / schema registry (LinkML YAML → API, see specs/004-yaml-driven-schema) ──
HERITAGEGRAPH_SCHEMA_PATH = os.environ.get(
    "HERITAGEGRAPH_SCHEMA_PATH",
    str(BASE_DIR / "ontology" / "HeritageGraph.yaml"),
)
HERITAGEGRAPH_SCHEMA_EXTENSION_PATH = os.environ.get(
    "HERITAGEGRAPH_SCHEMA_EXTENSION_PATH", ""
)
HERITAGEGRAPH_SCHEMA_CACHE_TTL = int(
    os.environ.get("HERITAGEGRAPH_SCHEMA_CACHE_TTL", "60")
)
HERITAGEGRAPH_SCHEMA_REGISTRY_PREFER_FRESH = os.environ.get(
    "HERITAGEGRAPH_SCHEMA_REGISTRY_PREFER_FRESH", "false"
).lower() in {"1", "true", "yes", "y", "on"}

# ── Oxigraph / RDF graph store ────────────────────────────────────────────────
# Canonical namespaces must match published ontology and resolvers.
OXIGRAPH_URL = os.environ.get("OXIGRAPH_URL", "http://localhost:7878")
HERITAGE_NAMESPACE = os.environ.get(
    "HERITAGE_NAMESPACE", "https://cair-nepal.org/heritagegraph/"
)
# Other spellings of the same namespace. Uploads using them are stored under
# HERITAGE_NAMESPACE, so there is one address per entity in the graph.
HERITAGE_NAMESPACE_ALIASES = [
    ns for ns in os.environ.get(
        "HERITAGE_NAMESPACE_ALIASES", "https://w3id.org/heritagegraph/"
    ).split(",") if ns
]
HERITAGE_RESOURCE_NS = os.environ.get(
    "HERITAGE_RESOURCE_NS",
    "https://cair-nepal.org/heritagegraph/resource/",
)

# RDF_ENDPOINT_URL is the SPARQL UPDATE endpoint used by post_save signals to
# write contributions as triples. Oxigraph exposes updates at `/update` and
# queries at `/query`; older configs that point at a combined `/sparql` still
# work. Leave empty to use the local pyoxigraph file store at
# OXIGRAPH_STORE_PATH (good for laptop dev without the oxigraph container).
RDF_ENDPOINT_URL = os.environ.get("RDF_ENDPOINT_URL", "")
# RDF_QUERY_URL is the SPARQL QUERY endpoint used by SparqlProxyView for reads.
# Falls back to RDF_ENDPOINT_URL (legacy), then to the local file store.
RDF_QUERY_URL = os.environ.get("RDF_QUERY_URL", "")
RDF_RESOURCE_BASE_URI = os.environ.get(
    "RDF_RESOURCE_BASE_URI",
    HERITAGE_RESOURCE_NS,
)
# Primary natural-language of the corpus — emitted as a BCP-47 language tag on
# rdfs:label literals (FAIR/datatype hygiene: language-tagged strings instead of
# plain xsd:string). The corpus is romanised Nepali/Newari heritage names, hence
# ne-Latn (Nepali, Latin script). Override per-deployment with RDF_DEFAULT_LANGUAGE.
RDF_DEFAULT_LANGUAGE = os.environ.get("RDF_DEFAULT_LANGUAGE", "ne-Latn").strip()
# RDF_SYNC_ENABLED -- optional graph projection (core flows never need it).
# Default: OFF unless an RDF endpoint (RDF_ENDPOINT_URL) is explicitly
# configured. Set RDF_SYNC_ENABLED=true to also project into the local
# pyoxigraph file store at OXIGRAPH_STORE_PATH (laptop dev), or =false to force
# it off even when an endpoint is configured. When off, post_save projection,
# SHACL-on-write, and the SPARQL / LOD / kg endpoints (503 "optional service
# not configured") are all inert.
_rdf_sync_env = os.environ.get("RDF_SYNC_ENABLED", "").strip().lower()
if _rdf_sync_env:
    RDF_SYNC_ENABLED = _rdf_sync_env in {"1", "true", "yes", "y", "on"}
else:
    RDF_SYNC_ENABLED = bool(RDF_ENDPOINT_URL.strip())
# Where the local file Oxigraph store lives when no HTTP endpoint is set.
# Defaults to <BASE_DIR>/oxigraph_db so the path is stable regardless of cwd.
OXIGRAPH_STORE_PATH = os.environ.get(
    "OXIGRAPH_STORE_PATH",
    str(BASE_DIR / "oxigraph_db"),
)
# Published instance triples go into this named graph (empty = default graph only).
RDF_PUBLIC_GRAPH_URI = os.environ.get(
    "RDF_PUBLIC_GRAPH_URI",
    "https://cair-nepal.org/heritagegraph/graph/public",
)
# Optional SHACL gate on contribution projection (uses generated minimal shapes).
RDF_SHACL_VALIDATE_ON_WRITE = os.environ.get(
    "RDF_SHACL_VALIDATE_ON_WRITE", "true"
).lower() in {"1", "true", "yes", "y", "on"}
RDF_SHACL_STRICT_ON_WRITE = os.environ.get(
    "RDF_SHACL_STRICT_ON_WRITE", "false"
).lower() in {
    "1",
    "true",
    "yes",
    "y",
    "on",
}
RDF_SHACL_FAIL_OPEN_ON_ERROR = os.environ.get(
    "RDF_SHACL_FAIL_OPEN_ON_ERROR", "true"
).lower() in {"1", "true", "yes", "y", "on"}
RDF_SCHEMA_GRAPH_URI = os.environ.get(
    "RDF_SCHEMA_GRAPH_URI",
    "https://cair-nepal.org/heritagegraph/graph/schema",
)
RDF_DOCUMENT_GRAPH_BASE_URI = os.environ.get(
    "RDF_DOCUMENT_GRAPH_BASE_URI",
    "https://cair-nepal.org/heritagegraph/graph/document",
)
RDF_PROVENANCE_GRAPH_BASE_URI = os.environ.get(
    "RDF_PROVENANCE_GRAPH_BASE_URI",
    "https://cair-nepal.org/heritagegraph/graph/prov",
)
RDF_ASSERTION_GRAPH_BASE_URI = os.environ.get(
    "RDF_ASSERTION_GRAPH_BASE_URI",
    "https://cair-nepal.org/heritagegraph/graph/assertion",
)
RDF_SNAPSHOT_GRAPH_BASE_URI = os.environ.get(
    "RDF_SNAPSHOT_GRAPH_BASE_URI",
    "https://cair-nepal.org/heritagegraph/graph/snapshot",
)
# Copy public triples to snapshot graph on assertion publish (Phase 2 versioning).
RDF_SNAPSHOT_ON_PUBLISH = os.environ.get("RDF_SNAPSHOT_ON_PUBLISH", "true").lower() in {
    "1",
    "true",
    "yes",
    "y",
    "on",
}
RDF_PUBLIC_SPARQL_URL = os.environ.get(
    "RDF_PUBLIC_SPARQL_URL",
    "https://cair-nepal.org/heritagegraph/sparql",
)
# Legacy Submission rows are not projected to RDF when true (Phase 2).
RDF_EXCLUDE_LEGACY_SUBMISSION = os.environ.get(
    "RDF_EXCLUDE_LEGACY_SUBMISSION", "true"
).lower() in {"1", "true", "yes", "y", "on"}
RDF_INFERRED_GRAPH_URI = os.environ.get(
    "RDF_INFERRED_GRAPH_URI",
    "https://cair-nepal.org/heritagegraph/graph/inferred",
)
# Machine output is never auto-accepted, so this stays off by default; promotion to
# the public graph follows human reviewer acceptance, not a confidence score.
RDF_KG_PROMOTE_ON_AUTO_ACCEPT = os.environ.get(
    "RDF_KG_PROMOTE_ON_AUTO_ACCEPT", "false"
).lower() in {"1", "true", "yes", "y", "on"}
# Enqueue failed Oxigraph writes for ``manage.py rdf_drain_outbox``.
RDF_KG_OUTBOX_ENABLED = os.environ.get("RDF_KG_OUTBOX_ENABLED", "true").lower() in {
    "1",
    "true",
    "yes",
    "y",
    "on",
}
# Heritage museum: attach Yale LUX stubs linked to curated entities (not the full dump).
RDF_MUSEUM_INCLUDE_LUX = os.environ.get("RDF_MUSEUM_INCLUDE_LUX", "true").lower() in {
    "1",
    "true",
    "yes",
    "y",
    "on",
}
RDF_LUX_IMPORTED_GRAPH_URI = os.environ.get("RDF_LUX_IMPORTED_GRAPH_URI", "")
# Optional separate SPARQL read endpoint for Yale LUX (local curated + remote LUX).
RDF_LUX_QUERY_URL = os.environ.get("RDF_LUX_QUERY_URL", "")
RDF_LUX_LINKED_NODE_LIMIT = int(os.environ.get("RDF_LUX_LINKED_NODE_LIMIT", "150"))
RDF_LUX_LABEL_MATCH_LIMIT = int(os.environ.get("RDF_LUX_LABEL_MATCH_LIMIT", "40"))

GRAPH_MODELS = {
    "all_applications": True,
    "graph_models": True,
}

# Contribution bundle uploads (agent-assisted contribution). Safe defaults only;
# the private storage location is set per environment (development/production).
BUNDLE_MAX_UPLOAD_BYTES = 25 * 1024 * 1024
BUNDLE_MAX_UNCOMPRESSED_BYTES = 100 * 1024 * 1024
BUNDLE_MAX_QUADS = 500_000
# Dataset submissions (Turtle upload -> review -> publish); apps/dataset_submissions.
DATASET_MAX_UPLOAD_BYTES = int(os.environ.get("DATASET_MAX_UPLOAD_BYTES", 20 * 1024 * 1024))
# Triple cap and parse/validation time budget (seconds, cooperative; see turtle.py).
DATASET_MAX_TRIPLES = int(os.environ.get("DATASET_MAX_TRIPLES", 500_000))
DATASET_MAX_ATTACHMENT_BYTES = int(
    os.environ.get("DATASET_MAX_ATTACHMENT_BYTES", 5 * 1024 * 1024)
)
DATASET_PARSE_TIMEOUT_SECONDS = float(os.environ.get("DATASET_PARSE_TIMEOUT_SECONDS", 30))
# Files of at least this many bytes are stored as SUBMITTED and validated later by
# `manage.py validate_submissions --loop` instead of inside the upload request.
# 0 (the default) validates every upload in the request, as before; only enable it
# where that worker runs.
DATASET_BACKGROUND_VALIDATION_MIN_BYTES = int(
    os.environ.get("DATASET_BACKGROUND_VALIDATION_MIN_BYTES", 0)
)
# Time budget for one background validation, and how many times the worker may
# start one submission before giving up on it (a file that kills the worker).
DATASET_BACKGROUND_TIMEOUT_SECONDS = float(
    os.environ.get("DATASET_BACKGROUND_TIMEOUT_SECONDS", 900)
)
DATASET_BACKGROUND_MAX_ATTEMPTS = int(os.environ.get("DATASET_BACKGROUND_MAX_ATTEMPTS", 3))
# Named-graph namespace for imported submissions: <namespace><submission uuid>.
DATASET_GRAPH_NAMESPACE = os.environ.get(
    "DATASET_GRAPH_NAMESPACE", "https://cair-nepal.org/heritagegraph/graph/submission/"
)
DATASET_ALLOWED_LICENCES = [
    "https://creativecommons.org/publicdomain/zero/1.0/",  # CC0 1.0
    "https://creativecommons.org/licenses/by/4.0/",  # CC BY 4.0
    "https://creativecommons.org/licenses/by-sa/4.0/",  # CC BY-SA 4.0
    "https://opendatacommons.org/licenses/odbl/1-0/",  # ODbL 1.0
    "https://creativecommons.org/licenses/by-sa/3.0/igo/",  # CC BY-SA 3.0 IGO
    "https://www.etalab.gouv.fr/licence-ouverte-open-licence",  # Licence Ouverte 2.0
]
CONTRIBUTION_BUNDLE_RETENTION_DAYS = int(
    os.environ.get("CONTRIBUTION_BUNDLE_RETENTION_DAYS", "90")
)

# Assistant counters must be shared across gunicorn workers. When true (set in
# production.py) the assistant refuses requests unless the cache is Redis.
ASSISTANT_REQUIRE_SHARED_CACHE = False


# Search (apps/search). Keyword search needs nothing here. Semantic search also
# needs PostgreSQL with pgvector and OPENROUTER_API_KEY.
SEARCH_SEMANTIC_ENABLED = os.environ.get("SEARCH_SEMANTIC_ENABLED", "").lower() in (
    "1",
    "true",
    "yes",
)
SEARCH_EMBEDDING_MODEL = os.environ.get("SEARCH_EMBEDDING_MODEL", "baai/bge-m3")
SEARCH_EMBEDDING_DIMENSIONS = int(os.environ.get("SEARCH_EMBEDDING_DIMENSIONS", "1024"))
