"""
Authentication backends for Django REST Framework.

Three backends are provided:

- **Primary:** `GoogleTokenAuthentication`
  Verifies Google-issued ID tokens (sent by NextAuth frontend as
  Bearer tokens) and auto-creates/syncs Django User + UserProfile.
  This is the main auth method for all environments.

- **Secondary (placeholder):** `GitHubTokenAuthentication`
  Verifies GitHub OAuth access tokens (sent by NextAuth frontend as
  Bearer tokens) and auto-creates/syncs Django User + UserProfile.
  Ready for use — enable by setting GITHUB_ID / GITHUB_SECRET env vars.

- **Dev helper:** `DevSessionAuthentication`
  Uses Django's built-in session auth for admin panel access.
  Included in the dev auth chain for convenience.
"""

import base64
import hashlib
import json
import logging
import os
import threading
import time
from collections import OrderedDict

import requests as http_requests
from apps.stewardship.auth_guard import ensure_active
from apps.users.auth_audit import record_auth_event
from apps.users.models import AuthEvent
from django.contrib.auth import get_user_model
from rest_framework import authentication, exceptions
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError

from .dev_auth_utils import dev_auth_email_permitted, dev_auth_enabled
from .models import UserProfile

logger = logging.getLogger(__name__)
User = get_user_model()


# ====================================================================
# Development Authentication — X-Dev-User header (DEBUG only)
# ====================================================================


class DevHeaderAuthentication(authentication.BaseAuthentication):
    """
    Authenticate via ``X-Dev-User: email@example.com`` when dev auth is enabled.

    Useful for curl/Postman without OAuth. Disabled when ``DEBUG=False``.
    """

    def authenticate(self, request):
        if not dev_auth_enabled():
            return None

        email = (request.headers.get("X-Dev-User") or "").strip().lower()
        if not email or not dev_auth_email_permitted(email):
            return None

        user, _created = User.objects.get_or_create(email=email)
        ensure_active(user)
        UserProfile.objects.get_or_create(user=user)
        record_auth_event(
            request,
            event_type=AuthEvent.EVENT_LOGIN_SUCCESS,
            provider=AuthEvent.PROVIDER_DEV,
            email=email,
        )
        return (user, None)


# ====================================================================
# Development Authentication — Session + SimpleJWT (no Google needed)
# ====================================================================


class DevSessionAuthentication(authentication.SessionAuthentication):
    """
    Wraps Django's session auth for development use.

    Allows login via:
      - Django admin (/admin/) — session cookie
      - SimpleJWT (/api/token/) — Bearer token
      - DRF browsable API login

    Also auto-creates a UserProfile for newly authenticated users
    so downstream code that expects profile data doesn't break.
    """

    def authenticate(self, request):
        result = super().authenticate(request)
        if result is not None:
            user, _ = result
            # Ensure UserProfile exists (mirrors GoogleTokenAuth behavior)
            UserProfile.objects.get_or_create(user=user)
        return result


# ====================================================================
# Production Authentication — Google OAuth Access Token
# ====================================================================

GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v3/userinfo"
GOOGLE_ISSUERS = {"accounts.google.com", "https://accounts.google.com"}
GOOGLE_HTTP_TIMEOUT = 5
RETRY_AFTER_SECONDS = 5

# In-memory cache of verified claims so a brief Google blip does not log out
# users who were just verified. Keyed by sha256(token); failures are never stored.
TOKEN_CACHE_TTL = 60
TOKEN_CACHE_MAX_SIZE = 1024
_token_cache: "OrderedDict[str, tuple[float, dict]]" = OrderedDict()
_token_cache_lock = threading.Lock()


class TokenInvalid(exceptions.APIException):
    """Bearer token is invalid, expired or malformed (401)."""

    status_code = 401
    default_code = "token_invalid"
    auth_header = "Bearer"

    def __init__(self):
        super().__init__(
            {"detail": "Invalid or expired token.", "code": self.default_code}
        )


class AuthProviderUnavailable(exceptions.APIException):
    """Google could not be reached or answered 5xx (503, retry later)."""

    status_code = 503
    default_code = "auth_provider_unavailable"

    def __init__(self):
        super().__init__(
            {
                "detail": "Authentication provider is temporarily unavailable.",
                "code": self.default_code,
            }
        )
        self.wait = RETRY_AFTER_SECONDS


def _cache_key(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def clear_google_token_cache() -> None:
    with _token_cache_lock:
        _token_cache.clear()


def google_token_cache_size() -> int:
    with _token_cache_lock:
        return len(_token_cache)


def google_token_cache_keys() -> list[str]:
    with _token_cache_lock:
        return list(_token_cache)


def _cache_get(token: str) -> dict | None:
    key = _cache_key(token)
    with _token_cache_lock:
        entry = _token_cache.get(key)
        if entry is None:
            return None
        if entry[0] <= time.monotonic():
            del _token_cache[key]
            return None
        return entry[1]


def _cache_put(token: str, claims: dict) -> None:
    now = time.monotonic()
    ttl = TOKEN_CACHE_TTL
    exp = claims.get("exp")
    if exp is not None:
        try:
            ttl = min(ttl, float(exp) - time.time())
        except (TypeError, ValueError):
            pass
    if ttl <= 0:
        return
    with _token_cache_lock:
        _token_cache[_cache_key(token)] = (now + ttl, claims)
        for k in [k for k, (at, _) in _token_cache.items() if at <= now]:
            del _token_cache[k]
        while len(_token_cache) > TOKEN_CACHE_MAX_SIZE:
            _token_cache.popitem(last=False)


def _is_foreign_token(token: str) -> bool:
    """True for bearer tokens clearly not Google's (let other backends try)."""
    if token.startswith(("hgu_", "gho_", "ghp_", "ghu_", "ghs_", "github_pat_")):
        return True
    parts = token.split(".")
    if len(parts) != 3:
        return False
    try:
        body = parts[1] + "=" * (-len(parts[1]) % 4)
        iss = json.loads(base64.urlsafe_b64decode(body)).get("iss")
    except (ValueError, TypeError, AttributeError):
        return False  # undecodable: treat as a malformed Google candidate
    return iss is not None and iss not in GOOGLE_ISSUERS


def _email_verified_from_google_payload(payload: dict) -> bool:
    """Whether Google claims mark the email verified (bool or string in payload)."""
    raw = payload.get("email_verified", False)
    if isinstance(raw, bool):
        return raw
    if isinstance(raw, str):
        return raw.strip().lower() in ("true", "1", "yes")
    return False


class GoogleTokenAuthentication(authentication.BaseAuthentication):
    """
    Authenticate Bearer tokens from NextAuth + Google.

    Accepts either:
    - **OAuth access token** — verified via Google's userinfo endpoint, or
    - **OIDC ID token (JWT)** — verified with `google-auth` against `GOOGLE_CLIENT_ID`.

    Outcomes: no/unrelated credentials -> anonymous (None); invalid or expired
    token -> 401 ``token_invalid``; Google unreachable or 5xx -> 503
    ``auth_provider_unavailable`` with ``Retry-After``. Verified claims are
    cached for ~60s.
    """

    def authenticate_header(self, request):
        return "Bearer"

    @staticmethod
    def _claims_from_bearer_token(token: str, google_client_id: str) -> dict:
        try:
            resp = http_requests.get(
                GOOGLE_USERINFO_URL,
                headers={"Authorization": f"Bearer {token}"},
                timeout=GOOGLE_HTTP_TIMEOUT,
            )
        except http_requests.RequestException:
            logger.warning("Google userinfo unreachable")
            raise AuthProviderUnavailable() from None

        if resp.status_code == 200:
            try:
                claims = resp.json()
            except ValueError:
                raise AuthProviderUnavailable() from None
            if isinstance(claims, dict):
                return claims
            raise TokenInvalid()

        if resp.status_code >= 500 or resp.status_code == 429:
            logger.warning("Google userinfo returned %s", resp.status_code)
            raise AuthProviderUnavailable()

        # ID token (JWT): userinfo returns 401; verify audience with google-auth
        if token.count(".") == 2:
            from google.auth.exceptions import TransportError
            from google.auth.transport import requests as google_requests
            from google.oauth2 import id_token as google_id_token

            try:
                return google_id_token.verify_oauth2_token(
                    token, google_requests.Request(), google_client_id
                )
            except TransportError:
                logger.warning("Google certificate fetch failed")
                raise AuthProviderUnavailable() from None
            except ValueError:
                logger.debug("Google Bearer token is not a valid access or ID token")
                raise TokenInvalid() from None

        raise TokenInvalid()

    @staticmethod
    def _user_from_google_claims(payload: dict, request=None):
        email = payload.get("email")
        if not email:
            record_auth_event(
                request,
                event_type=AuthEvent.EVENT_LOGIN_FAILURE,
                provider=AuthEvent.PROVIDER_GOOGLE,
                failure_reason="missing_email",
            )
            raise exceptions.AuthenticationFailed("Token missing email claim.")

        if not _email_verified_from_google_payload(payload):
            record_auth_event(
                request,
                event_type=AuthEvent.EVENT_LOGIN_FAILURE,
                provider=AuthEvent.PROVIDER_GOOGLE,
                email=email,
                failure_reason="email_unverified",
            )
            raise exceptions.AuthenticationFailed("Google email not verified.")

        user, created = User.objects.get_or_create(
            email=email,
        )
        ensure_active(user)

        user.email = email
        if hasattr(user, "first_name"):
            user.first_name = (
                payload.get("given_name", getattr(user, "first_name", "")) or ""
            )
        if hasattr(user, "last_name"):
            user.last_name = (
                payload.get("family_name", getattr(user, "last_name", "")) or ""
            )
        user.save()

        if created:
            logger.info("Created new Django user from Google sign-in: %s", email)

        profile, _ = UserProfile.objects.get_or_create(user=user)
        profile.first_name = payload.get("given_name", profile.first_name) or ""
        profile.last_name = payload.get("family_name", profile.last_name) or ""
        profile.email = email
        profile.avatar_url = payload.get("picture", profile.avatar_url)
        profile.clerk_user_id = payload.get("sub", profile.clerk_user_id)
        profile.save()

        record_auth_event(
            request,
            event_type=AuthEvent.EVENT_LOGIN_SUCCESS,
            provider=AuthEvent.PROVIDER_GOOGLE,
            email=email,
        )

        return (user, None)

    def authenticate(self, request):
        auth_header = request.headers.get("Authorization")
        if not auth_header or not auth_header.startswith("Bearer "):
            return None

        google_client_id = os.environ.get("GOOGLE_CLIENT_ID", "").strip()
        if not google_client_id:
            return None

        token = auth_header.split(" ", 1)[1].strip()
        if not token:
            return None

        if _is_foreign_token(token):
            return None

        payload = _cache_get(token)
        if payload is None:
            payload = self._claims_from_bearer_token(token, google_client_id)
            _cache_put(token, payload)

        return self._user_from_google_claims(payload, request=request)


# ====================================================================
# Production Authentication — GitHub OAuth Access Token
# ====================================================================

GITHUB_CLIENT_ID = os.environ.get("GITHUB_CLIENT_ID", "")
GITHUB_CLIENT_SECRET = os.environ.get("GITHUB_CLIENT_SECRET", "")


class GitHubTokenAuthentication(authentication.BaseAuthentication):
    """
    Authenticate requests using GitHub OAuth access tokens.

    The frontend (NextAuth + GitHubProvider) sends the GitHub access_token
    as a Bearer token in the Authorization header. This backend:

    1. Calls GitHub's /user API to verify the token and get user info
    2. Maps GitHub claims → Django User fields
    3. Auto-creates User + UserProfile on first login (get_or_create)

    This backend returns None (instead of raising) for tokens that aren't
    GitHub tokens, so the next auth class in the DRF chain can try.
    """

    GITHUB_USER_API = "https://api.github.com/user"
    GITHUB_EMAILS_API = "https://api.github.com/user/emails"

    def authenticate(self, request):
        auth_header = request.headers.get("Authorization")
        if not auth_header or not auth_header.startswith("Bearer "):
            return None

        # If GitHub auth is not configured, skip entirely
        if not GITHUB_CLIENT_ID:
            return None

        token = auth_header.split(" ")[1]

        # Try to get user info from GitHub API
        try:
            resp = http_requests.get(
                self.GITHUB_USER_API,
                headers={
                    "Authorization": f"Bearer {token}",
                    "Accept": "application/json",
                },
                timeout=10,
            )
        except http_requests.RequestException:
            return None

        # If GitHub rejects the token, let the next auth class try
        if resp.status_code != 200:
            return None

        gh_user = resp.json()

        # Verify this is a real GitHub response (has expected fields)
        github_id = gh_user.get("id")
        github_login = gh_user.get("login")
        if not github_id or not github_login:
            return None

        # Get primary verified email
        email = gh_user.get("email")
        if not email:
            # Some GitHub users have private emails — fetch from /user/emails
            try:
                email_resp = http_requests.get(
                    self.GITHUB_EMAILS_API,
                    headers={
                        "Authorization": f"Bearer {token}",
                        "Accept": "application/json",
                    },
                    timeout=10,
                )
                if email_resp.status_code == 200:
                    emails = email_resp.json()
                    for em in emails:
                        if em.get("primary") and em.get("verified"):
                            email = em["email"]
                            break
                    if not email and emails:
                        email = emails[0].get("email")
            except http_requests.RequestException:
                pass

        if not email:
            raise exceptions.AuthenticationFailed(
                "Could not retrieve email from GitHub. "
                "Please make sure your GitHub account has a verified email."
            )

        # Parse name
        full_name = gh_user.get("name") or github_login
        name_parts = full_name.split(" ", 1)
        first_name = name_parts[0]
        last_name = name_parts[1] if len(name_parts) > 1 else ""

        user, created = User.objects.get_or_create(
            email=email,
        )
        ensure_active(user)

        # Always sync core fields from GitHub
        user.email = email
        if hasattr(user, "first_name"):
            user.first_name = first_name
        if hasattr(user, "last_name"):
            user.last_name = last_name
        user.save()

        if created:
            logger.info(
                "Created new Django user from GitHub sign-in: %s (gh: %s)",
                email,
                github_login,
            )

        record_auth_event(
            request,
            event_type=AuthEvent.EVENT_LOGIN_SUCCESS,
            provider=AuthEvent.PROVIDER_GITHUB,
            email=email,
        )

        # --- Sync UserProfile ---
        profile, _ = UserProfile.objects.get_or_create(user=user)
        profile.first_name = first_name
        profile.last_name = last_name
        profile.email = email
        profile.avatar_url = gh_user.get("avatar_url", profile.avatar_url)
        # Store GitHub's unique ID for reference
        profile.clerk_user_id = str(github_id)
        profile.save()

        return (user, None)


# ====================================================================
# Safe SimpleJWT — decline (return None) instead of raising on tokens
# that are not valid SimpleJWT access tokens.
# ====================================================================


class SafeJWTAuthentication(JWTAuthentication):
    """SimpleJWT authentication that fails *soft*.

    The default ``JWTAuthentication`` **raises** ``InvalidToken`` for any Bearer
    token it cannot parse as a SimpleJWT access token. Because HeritageGraph also
    accepts **Google ID tokens** as Bearer credentials, an expired or non-SimpleJWT
    token would otherwise reach this backend and 403 the request with the confusing
    ``"Given token not valid for any token type"`` — even on public endpoints, since
    DRF runs authentication before permission checks.

    Returning ``None`` instead lets the request fall through to anonymous access:
    public endpoints still serve, and protected endpoints respond with the clear
    ``"Authentication credentials were not provided."`` (re-authenticate / refresh).
    Genuine SimpleJWT access tokens still authenticate normally.
    """

    def authenticate(self, request):
        try:
            return super().authenticate(request)
        except (InvalidToken, TokenError):
            return None
