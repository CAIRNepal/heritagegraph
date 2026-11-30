"""Public password auth paths are closed in production; Google/admin keep working.

Run:
    cd heritage_graph
    DJANGO_ENV=development python manage.py test \n        apps.users.tests_public_password_paths -v2
"""

import importlib

import urls as root_urls
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import TestCase, override_settings
from django.urls import clear_url_caches
from rest_framework.test import APIClient

User = get_user_model()

PASSWORD_PATHS = [
    "/api/register/",
    "/api/token/",
    "/api/token/refresh/",
    "/api/dev/login/",
    "/auth/users/",
    "/auth/users/reset_password/",
    "/auth/jwt/create/",
    "/auth/jwt/refresh/",
    "/auth/token/login/",
]


def _reload_urls():
    importlib.reload(root_urls)
    clear_url_caches()


class ProductionLikeUrlsTests(TestCase):
    """Routes are built at import time; reload urls with production-like settings."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls._override = override_settings(
            PASSWORD_AUTH_PATHS_ENABLED=False,
            DEBUG=False,
            STORAGES={
                "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
                "staticfiles": {
                    "BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"
                },
            },
        )
        cls._override.enable()
        _reload_urls()

    @classmethod
    def tearDownClass(cls):
        cls._override.disable()
        _reload_urls()
        super().tearDownClass()

    def test_public_password_paths_are_not_routed(self):
        client = APIClient()
        for path in PASSWORD_PATHS:
            for method in ("get", "post"):
                resp = getattr(client, method)(path, {}, format="json")
                self.assertEqual(resp.status_code, 404, f"{method.upper()} {path}")

    def test_admin_password_login_still_works(self):
        User.objects.create_superuser(email="root@example.com", password="s3cret-pass")
        client = self.client
        self.assertEqual(client.get("/admin/login/").status_code, 200)
        self.assertTrue(
            client.login(username="root@example.com", password="s3cret-pass")
        )
        self.assertEqual(client.get("/admin/").status_code, 200)

    def test_createsuperuser_command_unaffected(self):
        call_command(
            "createsuperuser",
            interactive=False,
            email="cli@example.com",
        )
        self.assertTrue(User.objects.get(email="cli@example.com").is_superuser)

    def test_google_authenticated_endpoints_unaffected(self):
        client = APIClient()
        for path in ("/data/api/testme/", "/data/testme/", "/api/user/info"):
            resp = client.get(path)
            self.assertIn(resp.status_code, (401, 403), path)
        # logout is still routed (rejects anonymous, not 404)
        self.assertNotEqual(
            APIClient().post("/auth/logout/", {"refresh": "bad"}).status_code, 404
        )


class DevelopmentUrlsTests(TestCase):
    """Dev keeps the token endpoints; dev login stays gated by the dev-auth flag."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls._override = override_settings(PASSWORD_AUTH_PATHS_ENABLED=True)
        cls._override.enable()
        _reload_urls()

    @classmethod
    def tearDownClass(cls):
        cls._override.disable()
        _reload_urls()
        super().tearDownClass()

    def test_token_endpoint_routed_in_development(self):
        resp = APIClient().post("/api/token/", {}, format="json")
        self.assertNotEqual(resp.status_code, 404)

    def test_registration_and_djoser_stay_removed(self):
        client = APIClient()
        for path in ("/api/register/", "/auth/users/", "/auth/jwt/create/"):
            self.assertEqual(client.post(path, {}, format="json").status_code, 404)
