"""Dev-login gate per deployment mode: development, staging, production.

Run:
    cd heritage_graph
    DJANGO_ENV=development python manage.py test apps.heritage_data.tests.test_dev_auth_modes
"""

import importlib
import os
from unittest import mock

from django.test import TestCase, override_settings
from django.urls import clear_url_caches
from rest_framework.test import APIClient

import urls as root_urls
from apps.heritage_data.dev_auth_utils import (
    app_env,
    dev_auth_email_permitted,
    dev_auth_enabled,
)


def _env(**overrides):
    base = {
        "APP_ENV": "",
        "DJANGO_ENV": "development",
        "HERITAGEGRAPH_DEV_AUTH": "",
        "DEV_AUTH_ALLOWED_EMAILS": "",
    }
    base.update(overrides)
    return mock.patch.dict(os.environ, base)


class AppEnvTests(TestCase):
    def test_defaults_follow_django_env(self):
        with _env(DJANGO_ENV="development"):
            self.assertEqual(app_env(), "development")
        with _env(DJANGO_ENV="production"):
            self.assertEqual(app_env(), "production")

    def test_explicit_app_env_wins_and_garbage_is_ignored(self):
        with _env(APP_ENV="staging", DJANGO_ENV="production"):
            self.assertEqual(app_env(), "staging")
        with _env(APP_ENV="prod-ish", DJANGO_ENV="production"):
            self.assertEqual(app_env(), "production")


class DevAuthGateTests(TestCase):
    @override_settings(DEBUG=True)
    def test_development_needs_flag_and_debug(self):
        with _env(APP_ENV="development"):
            self.assertFalse(dev_auth_enabled())
        with _env(APP_ENV="development", HERITAGEGRAPH_DEV_AUTH="true"):
            self.assertTrue(dev_auth_enabled())
            self.assertTrue(dev_auth_email_permitted("anyone@example.com"))
        with override_settings(DEBUG=False):
            with _env(APP_ENV="development", HERITAGEGRAPH_DEV_AUTH="true"):
                self.assertFalse(dev_auth_enabled())

    @override_settings(DEBUG=False)
    def test_staging_needs_flag_and_allowlist(self):
        with _env(APP_ENV="staging", HERITAGEGRAPH_DEV_AUTH="true"):
            self.assertFalse(dev_auth_enabled(), "empty allowlist must keep it off")
        with _env(
            APP_ENV="staging",
            HERITAGEGRAPH_DEV_AUTH="true",
            DEV_AUTH_ALLOWED_EMAILS="qa@team.org, @cair-nepal.org",
        ):
            self.assertTrue(dev_auth_enabled())
            self.assertTrue(dev_auth_email_permitted("QA@team.org"))
            self.assertTrue(dev_auth_email_permitted("x@cair-nepal.org"))
            self.assertFalse(dev_auth_email_permitted("admin@evil.com"))
            self.assertFalse(dev_auth_email_permitted("x@notcair-nepal.org.evil.com"))
        with _env(
            APP_ENV="staging", DEV_AUTH_ALLOWED_EMAILS="qa@team.org"
        ):
            self.assertFalse(dev_auth_enabled(), "flag is still required")

    @override_settings(DEBUG=True)
    def test_production_is_always_off(self):
        with _env(
            APP_ENV="production",
            HERITAGEGRAPH_DEV_AUTH="true",
            DEV_AUTH_ALLOWED_EMAILS="@cair-nepal.org",
        ):
            self.assertFalse(dev_auth_enabled())
        with _env(
            DJANGO_ENV="production",
            HERITAGEGRAPH_DEV_AUTH="true",
            DEV_AUTH_ALLOWED_EMAILS="@cair-nepal.org",
        ):
            self.assertFalse(dev_auth_enabled())


class StagingLoginEndpointTests(TestCase):
    """Staging routes dev login without reopening the password token routes."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls._env = _env(
            APP_ENV="staging",
            HERITAGEGRAPH_DEV_AUTH="true",
            DEV_AUTH_ALLOWED_EMAILS="qa@team.org",
        )
        cls._env.start()
        cls._override = override_settings(
            DEBUG=False,
            PASSWORD_AUTH_PATHS_ENABLED=False,
            STORAGES={
                "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
                "staticfiles": {
                    "BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"
                },
            },
        )
        cls._override.enable()
        importlib.reload(root_urls)
        clear_url_caches()

    @classmethod
    def tearDownClass(cls):
        cls._override.disable()
        cls._env.stop()
        importlib.reload(root_urls)
        clear_url_caches()
        super().tearDownClass()

    def test_allowlisted_email_gets_tokens(self):
        resp = APIClient().post("/api/dev/login/", {"email": "qa@team.org"}, format="json")
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertIn("access", resp.json())

    def test_other_email_is_refused(self):
        resp = APIClient().post(
            "/api/dev/login/", {"email": "admin@real-user.org"}, format="json"
        )
        self.assertEqual(resp.status_code, 403)

    def test_password_token_routes_stay_closed(self):
        resp = APIClient().post("/api/token/", {}, format="json")
        self.assertEqual(resp.status_code, 404)
