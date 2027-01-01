"""API tokens: issuing them, and the scope each request needs.

Scopes are enforced by ``ApiTokenAuthentication`` rather than by permission
classes, because many views set their own ``permission_classes`` and would skip
a default one. A write whose path matches no rule below is refused.
"""

from __future__ import annotations

import hashlib
import re
import secrets
from datetime import timedelta

from django.utils import timezone

from .models import ApiToken

PREFIX = "hgu_"

READ = "read"
CONTRIBUTE = "contribute"
REVIEW = "review"
MODERATE = "moderate"
ADMIN = "admin"
ALL_SCOPES = (READ, CONTRIBUTE, REVIEW, MODERATE, ADMIN)
DEFAULT_SCOPES = (READ, CONTRIBUTE)
ELEVATED_SCOPES = frozenset({REVIEW, MODERATE, ADMIN})

LIFETIME = timedelta(days=90)
ELEVATED_LIFETIME = timedelta(hours=8)
IDLE_LIMIT = timedelta(days=30)
# Writing last_used_at on every request would be a write per read.
TOUCH_INTERVAL = timedelta(minutes=5)

SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})

_PREFIXES = re.compile(r"^/(?:api/v1/(?:data/api/|data/|cidoc/|graph/)?|data/api/|data/|cidoc/|graph/)?")
_PROPOSALS = r"(?:schema-extension|entity|relationship)-proposals"

# First match wins. Paths are matched after the API prefix is removed.
_WRITE_RULES: tuple[tuple[str, re.Pattern[str]], ...] = tuple(
    (scope, re.compile(pattern))
    for scope, pattern in (
        # Reading with a POST body, and ending this token's own session.
        (READ, r"^(?:kg/query|sparql|assistant/|stories/(?:tell|plan|narrator)/|search/(?:click|match)|auth/tokens/current)"),
        (ADMIN, r"^(?:reviewer-roles|platform-admin|partner-institutions)/"),
        # Anyone may report a record; every other stewardship write is for admins.
        (CONTRIBUTE, r"^stewardship/reports/$"),
        (ADMIN, r"^stewardship/"),
        (ADMIN, r"^reviewer-applications/[^/]+/(?:approve|reject)/"),
        (MODERATE, r"^dataset-submissions/(?:[^/]+/(?:approve|reject|retry-import|request-changes)|withdrawals/[^/]+/decide)/"),
        (MODERATE, rf"^{_PROPOSALS}/[^/]+/(?:approve|reject|publish)/"),
        (MODERATE, r"^merge-requests/[^/]+/(?:approve|reject|request-changes)/"),
        (MODERATE, r"^(?:moderations/|contribution-queue/[^/]+/moderate/|projects/[^/]+/rollback-merge/)"),
        (MODERATE, r"^submission-suggestions/[^/]+/(?:approve|reject)/"),
        (REVIEW, r"^(?:review-workspace|entity-clusters|identity-candidates|dbpedia|curator-alerts|reconciled-links)/"),
        (REVIEW, r"^review-support/"),
        (REVIEW, r"^contribute-support/(?:inscriptions|sightings)/[^/]+/review/"),
        (CONTRIBUTE, r"^contribute-support/"),
        (REVIEW, r"^(?:review-flags/[^/]+/resolve/|public-contributions/[^/]+/|forks/[^/]+/(?:merge|reject|promote)/)"),
        (REVIEW, r"^(?:gallery-media/[^/]+/withdraw/|stories/[^/]+/withdraw/|[a-z_]+/[^/]+/revert/)"),
        (
            CONTRIBUTE,
            r"^(?:persons|locations|events|historical_periods|traditions|sources|deities|guthis|structures"
            r"|rituals|festivals|productions|consecrations|enshrinements|transfers_of_custody"
            r"|iconographic_objects|monuments|objects|manuscripts|documents|kumari_tenures|kumari_selections|kumari_retirements"
            r"|syncretic_relationships|caste_groups|calendar_systems|person_revisions|data_sources"
            r"|assertions|contribute|assist)/",
        ),
        (
            CONTRIBUTE,
            r"^(?:cultural-entities|entities|comments|dataset-submissions|projects|merge-requests"
            r"|reactions|forks|shares|notifications|user|username|contributor-consent|public-contributions"
            r"|reviewer-applications|review-flags|organizations|tabular-import-jobs|ocr-documents"
            r"|ocr-chunk-uploads|submission-suggestions|submissions|form-submit)(?:/|$)",
        ),
        (CONTRIBUTE, rf"^{_PROPOSALS}/"),
        (CONTRIBUTE, r"^stories/[^/]+/(?:played|chapters)/"),
        (REVIEW, r"^translations/suggestions/[^/]+/(?:accept|reject)/"),
        (CONTRIBUTE, r"^translations/suggestions/"),
    )
)


def required_scope(method: str, path: str) -> str | None:
    """Scope needed for ``method path``; ``None`` means a token may not do it."""
    if method.upper() in SAFE_METHODS:
        return READ
    relative = _PREFIXES.sub("", path, count=1).lstrip("/")
    for scope, pattern in _WRITE_RULES:
        if pattern.match(relative):
            return scope
    return None


def hash_secret(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def normalise_scopes(scopes) -> list[str]:
    """Known scopes in a stable order, always including ``read``."""
    wanted = {str(s) for s in scopes or []} or set(DEFAULT_SCOPES)
    wanted.add(READ)
    unknown = wanted - set(ALL_SCOPES)
    if unknown:
        raise ValueError("Unknown scope: " + ", ".join(sorted(unknown)))
    return [s for s in ALL_SCOPES if s in wanted]


def issue_token(user, name: str, scopes) -> tuple[str, ApiToken]:
    """Create a token and return its secret, which is never readable again."""
    scopes = normalise_scopes(scopes)
    secret = PREFIX + secrets.token_urlsafe(32)
    lifetime = ELEVATED_LIFETIME if ELEVATED_SCOPES & set(scopes) else LIFETIME
    token = ApiToken.objects.create(
        user=user,
        name=name[:100] or "hg",
        token_hash=hash_secret(secret),
        hint=secret[-4:],
        scopes=scopes,
        expires_at=timezone.now() + lifetime,
    )
    return secret, token


def is_usable(token: ApiToken, now=None) -> bool:
    now = now or timezone.now()
    last = token.last_used_at or token.created_at
    return (
        token.revoked_at is None
        and token.expires_at > now
        and now - last <= IDLE_LIMIT
        and token.user.is_active
    )
