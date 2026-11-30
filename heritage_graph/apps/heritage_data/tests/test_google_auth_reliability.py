"""Google bearer-token auth must distinguish "bad token" from "Google is down".

Rules asserted here (issue #53):

1. Invalid / expired / malformed token -> 401, code ``token_invalid``.
2. Google unreachable, timing out or answering 5xx -> 503 with ``Retry-After``
   and code ``auth_provider_unavailable``.
3. Verified tokens are cached ~60s so a brief outage does not break users who
   were just verified; failures are never cached.
4. A missing GOOGLE_CLIENT_ID fails the Django system check in production (and
   in dev when Google auth is enabled).
5. No Authorization header stays anonymous.

Google is stubbed only at the HTTP boundary (``requests.get`` for userinfo and
``google.oauth2.id_token.verify_oauth2_token`` for ID tokens).

Run:
    cd heritage_graph
    DJANGO_ENV=development python manage.py test \
        apps.heritage_data.tests.test_google_auth_reliability -v2
"""

import os
from unittest import mock

import requests
from apps.heritage_data import authentication
from apps.heritage_data.checks import check_google_client_id
from django.test import SimpleTestCase, override_settings
from rest_framework.test import APITestCase

ENDPOINT = "/api/v1/data/api/testme/"
GOOGLE_HTTP = "apps.heritage_data.authentication.http_requests.get"
VERIFY_ID_TOKEN = "google.oauth2.id_token.verify_oauth2_token"

CLAIMS = {
    "email": "reader@example.com",
    "email_verified": True,
    "given_name": "Rita",
    "family_name": "Reader",
    "sub": "123",
}


def _response(status, body=None):
    resp = mock.Mock()
    resp.status_code = status
    resp.json.return_value = body or {}
    return resp


@mock.patch.dict(os.environ, {"GOOGLE_CLIENT_ID": "client-id"})
class GoogleBearerAuthTests(APITestCase):
    def setUp(self):
        authentication.clear_google_token_cache()
        self.addCleanup(authentication.clear_google_token_cache)

    def _get(self, token="opaque-access-token"):
        return self.client.get(ENDPOINT, HTTP_AUTHORIZATION=f"Bearer {token}")

    def test_valid_access_token_authenticates(self):
        with mock.patch(GOOGLE_HTTP, return_value=_response(200, CLAIMS)):
            resp = self._get()
        self.assertEqual(resp.status_code, 200)

    def test_no_authorization_header_stays_anonymous(self):
        with mock.patch(GOOGLE_HTTP) as http:
            resp = self.client.get(ENDPOINT)
        http.assert_not_called()
        self.assertIn(resp.status_code, (401, 403))
        self.assertNotEqual(resp.data.get("code"), "token_invalid")

    def test_rejected_access_token_is_401_token_invalid(self):
        with mock.patch(GOOGLE_HTTP, return_value=_response(401)):
            resp = self._get("not-a-jwt")
        self.assertEqual(resp.status_code, 401)
        self.assertEqual(resp.data["code"], "token_invalid")

    def test_expired_id_token_is_401_token_invalid(self):
        with (
            mock.patch(GOOGLE_HTTP, return_value=_response(401)),
            mock.patch(VERIFY_ID_TOKEN, side_effect=ValueError("Token expired")),
        ):
            resp = self._get("aaa.bbb.ccc")
        self.assertEqual(resp.status_code, 401)
        self.assertEqual(resp.data["code"], "token_invalid")

    def test_error_body_does_not_leak_detail(self):
        with (
            mock.patch(GOOGLE_HTTP, return_value=_response(401)),
            mock.patch(
                VERIFY_ID_TOKEN, side_effect=ValueError("secret-audience-mismatch")
            ),
        ):
            resp = self._get("aaa.bbb.ccc")
        self.assertNotIn("secret", resp.content.decode())
        self.assertNotIn("client-id", resp.content.decode())

    def test_google_timeout_is_503_with_retry_after(self):
        with mock.patch(GOOGLE_HTTP, side_effect=requests.Timeout("boom host")):
            resp = self._get()
        self.assertEqual(resp.status_code, 503)
        self.assertEqual(resp.data["code"], "auth_provider_unavailable")
        self.assertTrue(int(resp["Retry-After"]) > 0)
        self.assertNotIn("boom", resp.content.decode())

    def test_google_connection_error_is_503(self):
        with mock.patch(GOOGLE_HTTP, side_effect=requests.ConnectionError()):
            resp = self._get()
        self.assertEqual(resp.status_code, 503)
        self.assertEqual(resp.data["code"], "auth_provider_unavailable")

    def test_google_5xx_is_503(self):
        with mock.patch(GOOGLE_HTTP, return_value=_response(502)):
            resp = self._get()
        self.assertEqual(resp.status_code, 503)
        self.assertEqual(resp["Retry-After"], str(authentication.RETRY_AFTER_SECONDS))

    def test_id_token_cert_fetch_failure_is_503(self):
        from google.auth.exceptions import TransportError

        with (
            mock.patch(GOOGLE_HTTP, return_value=_response(401)),
            mock.patch(VERIFY_ID_TOKEN, side_effect=TransportError("certs down")),
        ):
            resp = self._get("aaa.bbb.ccc")
        self.assertEqual(resp.status_code, 503)
        self.assertEqual(resp.data["code"], "auth_provider_unavailable")

    def test_verified_token_survives_brief_google_outage(self):
        with mock.patch(GOOGLE_HTTP, return_value=_response(200, CLAIMS)):
            self.assertEqual(self._get().status_code, 200)
        with mock.patch(GOOGLE_HTTP, side_effect=requests.Timeout()) as http:
            resp = self._get()
        http.assert_not_called()
        self.assertEqual(resp.status_code, 200)

    def test_cache_expires_after_ttl(self):
        with mock.patch(GOOGLE_HTTP, return_value=_response(200, CLAIMS)):
            self._get()
        later = authentication.time.monotonic() + authentication.TOKEN_CACHE_TTL + 1
        with (
            mock.patch.object(authentication.time, "monotonic", return_value=later),
            mock.patch(GOOGLE_HTTP, side_effect=requests.Timeout()),
        ):
            resp = self._get()
        self.assertEqual(resp.status_code, 503)

    def test_failures_are_never_cached(self):
        with mock.patch(GOOGLE_HTTP, return_value=_response(401)):
            self.assertEqual(self._get().status_code, 401)
        with mock.patch(GOOGLE_HTTP, return_value=_response(200, CLAIMS)):
            self.assertEqual(self._get().status_code, 200)

    def test_cache_is_bounded(self):
        with mock.patch.object(authentication, "TOKEN_CACHE_MAX_SIZE", 3):
            with mock.patch(GOOGLE_HTTP, return_value=_response(200, CLAIMS)):
                for i in range(10):
                    self._get(f"token-{i}")
            self.assertLessEqual(authentication.google_token_cache_size(), 3)

    def test_cache_key_is_not_the_raw_token(self):
        with mock.patch(GOOGLE_HTTP, return_value=_response(200, CLAIMS)):
            self._get("super-secret-token")
        self.assertNotIn("super-secret-token", authentication.google_token_cache_keys())


class GoogleClientIdCheckTests(SimpleTestCase):
    def _run(self, **env):
        base = {
            k: "" for k in ("DJANGO_ENV", "GOOGLE_CLIENT_ID", "GOOGLE_AUTH_ENABLED")
        }
        with mock.patch.dict(os.environ, {**base, **env}):
            return check_google_client_id(None)

    def test_production_without_client_id_is_an_error(self):
        errors = self._run(DJANGO_ENV="production")
        self.assertEqual([e.id for e in errors], ["heritage_data.E001"])
        self.assertIn("GOOGLE_CLIENT_ID", errors[0].msg)

    def test_production_with_client_id_passes(self):
        self.assertEqual(self._run(DJANGO_ENV="production", GOOGLE_CLIENT_ID="x"), [])

    def test_dev_without_google_auth_does_not_require_client_id(self):
        self.assertEqual(self._run(DJANGO_ENV="development"), [])

    def test_dev_with_google_auth_enabled_requires_client_id(self):
        errors = self._run(DJANGO_ENV="development", GOOGLE_AUTH_ENABLED="true")
        self.assertEqual(len(errors), 1)


class DevOnlyAuthTests(APITestCase):
    @override_settings(DEBUG=True)
    def test_dev_only_auth_modes_still_work_without_client_id(self):
        with mock.patch.dict(
            os.environ, {"GOOGLE_CLIENT_ID": "", "HERITAGEGRAPH_DEV_AUTH": "true"}
        ):
            resp = self.client.get(ENDPOINT, HTTP_X_DEV_USER="dev@example.com")
        self.assertNotEqual(resp.status_code, 503)
