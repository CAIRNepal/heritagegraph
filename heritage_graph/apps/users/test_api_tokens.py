import re
from datetime import timedelta

from django.conf import settings
from django.core.cache import cache
from django.urls import URLPattern, get_resolver
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.users import tokens
from apps.users.models import ApiToken, DeviceGrant, User
from apps.users.token_auth import ApiTokenAuthentication

BASE = "/api/v1/auth"


class TokenTestCase(APITestCase):
    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user(email="dev@example.org")

    def bearer(self, secret):
        return {"HTTP_AUTHORIZATION": f"Bearer {secret}"}


class DeviceFlowTests(TokenTestCase):
    def start(self, **body):
        response = self.client.post(f"{BASE}/device/code/", body, format="json")
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()

    def poll(self, code):
        DeviceGrant.objects.update(last_polled_at=None)
        return self.client.post(
            f"{BASE}/device/token/", {"device_code": code}, format="json"
        )

    def approve(self, user_code, approve=True):
        self.client.force_authenticate(self.user)
        response = self.client.post(
            f"{BASE}/device/approve/",
            {"user_code": user_code.lower(), "approve": approve},
            format="json",
        )
        self.client.force_authenticate(None)
        return response

    def test_full_flow_issues_one_token(self):
        grant = self.start(client_name="hg on laptop")
        self.assertEqual(
            self.poll(grant["device_code"]).json()["error"], "authorization_pending"
        )
        self.assertEqual(self.approve(grant["user_code"]).status_code, 200)
        issued = self.poll(grant["device_code"]).json()
        self.assertTrue(issued["access_token"].startswith("hgu_"))
        self.assertEqual(issued["scopes"], ["read", "contribute"])
        self.assertFalse(
            ApiToken.objects.filter(token_hash=issued["access_token"]).exists()
        )
        self.assertEqual(
            self.poll(grant["device_code"]).json()["error"], "invalid_grant"
        )

    def test_denied_and_expired(self):
        grant = self.start()
        self.approve(grant["user_code"], approve=False)
        self.assertEqual(
            self.poll(grant["device_code"]).json()["error"], "access_denied"
        )
        other = self.start()
        DeviceGrant.objects.update(expires_at=timezone.now() - timedelta(seconds=1))
        self.assertEqual(
            self.poll(other["device_code"]).json()["error"], "expired_token"
        )

    def test_unknown_scope_refused(self):
        response = self.client.post(
            f"{BASE}/device/code/", {"scopes": ["root"]}, format="json"
        )
        self.assertEqual(response.status_code, 400)

    def test_approval_needs_a_signed_in_browser(self):
        grant = self.start()
        response = self.client.post(
            f"{BASE}/device/approve/",
            {"user_code": grant["user_code"], "approve": True},
            format="json",
        )
        self.assertIn(response.status_code, (401, 403))
        secret, _ = tokens.issue_token(self.user, "t", ["read", "contribute"])
        response = self.client.post(
            f"{BASE}/device/approve/",
            {"user_code": grant["user_code"], "approve": True},
            format="json",
            **self.bearer(secret),
        )
        self.assertEqual(response.status_code, 403)
        self.assertEqual(DeviceGrant.objects.get().status, DeviceGrant.PENDING)


class TokenUseTests(TokenTestCase):
    def test_token_authenticates_and_revokes_itself(self):
        secret, token = tokens.issue_token(self.user, "t", ["read"])
        listed = self.client.get(f"{BASE}/tokens/", **self.bearer(secret))
        self.assertEqual(listed.status_code, 200, listed.content)
        self.assertTrue(listed.json()["results"][0]["current"])
        _, other = tokens.issue_token(self.user, "other", ["read"])
        refused = self.client.delete(
            f"{BASE}/tokens/{other.pk}/", **self.bearer(secret)
        )
        self.assertIn(refused.status_code, (403,))
        gone = self.client.delete(f"{BASE}/tokens/current/", **self.bearer(secret))
        self.assertEqual(gone.status_code, 204, gone.content)
        after = self.client.get(f"{BASE}/tokens/", **self.bearer(secret))
        self.assertEqual(after.status_code, 401)

    def test_expired_idle_and_inactive_are_refused(self):
        for change in (
            {"expires_at": timezone.now() - timedelta(seconds=1)},
            {"last_used_at": timezone.now() - timedelta(days=31)},
        ):
            secret, token = tokens.issue_token(self.user, "t", ["read"])
            ApiToken.objects.filter(pk=token.pk).update(**change)
            response = self.client.get(f"{BASE}/tokens/", **self.bearer(secret))
            self.assertEqual(response.status_code, 401, change)
        secret, _ = tokens.issue_token(self.user, "t", ["read"])
        self.user.is_active = False
        self.user.save()
        response = self.client.get(f"{BASE}/tokens/", **self.bearer(secret))
        self.assertEqual(response.status_code, 401)

    def test_read_token_cannot_write(self):
        secret, _ = tokens.issue_token(self.user, "t", ["read"])
        response = self.client.post(
            "/api/v1/data/organizations/",
            {"name": "x"},
            format="json",
            **self.bearer(secret),
        )
        self.assertEqual(response.status_code, 403, response.content)
        self.assertIn("insufficient_scope", response.content.decode())

    def test_elevated_tokens_are_short_lived(self):
        _, token = tokens.issue_token(self.user, "t", ["review"])
        self.assertLess(token.expires_at - timezone.now(), timedelta(hours=9))
        self.assertEqual(token.scopes, ["read", "review"])


class ScopeMapTests(APITestCase):
    def test_review_and_admin_paths(self):
        cases = {
            "/api/v1/data/api/review-workspace/x/decide/": "review",
            "/api/v1/data/dataset-submissions/x/approve/": "moderate",
            "/data/dataset-submissions/": "contribute",
            "/api/v1/data/reviewer-roles/assign/": "admin",
            "/cidoc/structures/": "contribute",
            "/api/v1/cidoc/entity-clusters/1/merge/": "review",
            "/api/v1/cidoc/structures/1/revert/": "review",
            "/api/v1/cidoc/structures/1/photos/": "contribute",
            "/api/v1/auth/device/approve/": None,
            "/api/v1/stewardship/reports/": "contribute",
            "/api/v1/stewardship/reports/x/resolve/": "admin",
            "/api/v1/stewardship/accounts/x/suspend/": "admin",
            "/api/v1/data/review-support/x/settlement/": "review",
            "/api/v1/contribute-support/sightings/x/review/": "review",
            "/api/v1/contribute-support/sightings/": "contribute",
            "/api/v1/translations/suggestions/x/accept/": "review",
            "/api/v1/translations/suggestions/x/reject/": "review",
            "/api/v1/translations/suggestions/": "contribute",
            "/api/v1/translations/suggestions/machine/": "contribute",
        }
        for path, scope in cases.items():
            self.assertEqual(tokens.required_scope("POST", path), scope, path)

    def test_every_api_write_route_has_a_scope(self):
        """A new write route must be mapped, or tokens silently cannot use it."""
        unmapped = []

        def walk(patterns, prefix):
            for pattern in patterns:
                route = prefix + str(pattern.pattern)
                if isinstance(pattern, URLPattern):
                    check(pattern, route)
                else:
                    walk(pattern.url_patterns, route)

        def check(pattern, route):
            view = pattern.callback
            if "format" in route:
                return  # DRF repeats every route with a .json suffix
            actions = getattr(view, "actions", None)
            cls = getattr(view, "cls", None) or getattr(view, "view_class", None)
            if actions is not None:
                methods = set(actions)
            elif cls is not None:
                methods = {m for m in cls.http_method_names if hasattr(cls, m)}
            else:
                return
            writes = methods & {"post", "put", "patch", "delete"}
            path = "/" + re.sub(r"\(\?P<\w+>[^)]*\)|<[^>]+>", "x", route)
            path = re.sub(r"[\^$?]|\\\.", "", path)
            if not writes or not path.startswith(
                ("/api/v1/", "/data/", "/cidoc/", "/graph/")
            ):
                return
            if path.startswith(("/api/v1/auth/device", "/api/v1/auth/tokens")):
                return
            for method in writes:
                if tokens.required_scope(method, path) is None:
                    unmapped.append(f"{method.upper()} {path}")

        walk(get_resolver().url_patterns, "")
        self.maxDiff = None
        self.assertEqual(sorted(set(unmapped)), [])

    def test_token_class_is_first_in_production(self):
        with open(settings.BASE_DIR / "settings" / "production.py", encoding="utf8") as f:
            body = f.read().split('["DEFAULT_AUTHENTICATION_CLASSES"] = (')[1]
        first = next(
            line.strip().strip('",')
            for line in body.splitlines()
            if line.strip().startswith('"')
        )
        self.assertEqual(
            first,
            f"{ApiTokenAuthentication.__module__}.{ApiTokenAuthentication.__name__}",
        )
