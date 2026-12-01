"""Dev mock identities: safety and role seeding.

Run:
    cd heritage_graph
    DJANGO_ENV=development python manage.py test apps.heritage_data.tests.test_dev_mock_roles -v2
"""

import os
from unittest import mock

from apps.heritage_data.dev_auth import DevLoginView
from apps.heritage_data.dev_auth_utils import dev_auth_enabled
from apps.heritage_data.dev_identities import DEV_IDENTITIES
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase, override_settings
from rest_framework.test import APIRequestFactory

User = get_user_model()
LOGIN = "/api/dev/login/"
ENV_ON = {"HERITAGEGRAPH_DEV_AUTH": "true", "DJANGO_ENV": "development"}


def _seed():
    with override_settings(DEBUG=True), mock.patch.dict(os.environ, ENV_ON):
        call_command("seed_dev_users", stdout=mock.MagicMock())


def _login(email, debug=True, env=None):
    request = APIRequestFactory().post(LOGIN, {"email": email}, format="json")
    with override_settings(DEBUG=debug), mock.patch.dict(os.environ, env or ENV_ON):
        return DevLoginView.as_view()(request)


class DevAuthGateTests(TestCase):
    def setUp(self):
        cache.clear()

    def test_gate_off_without_flag(self):
        env = {"HERITAGEGRAPH_DEV_AUTH": "", "DJANGO_ENV": "development"}
        with override_settings(DEBUG=True), mock.patch.dict(os.environ, env):
            self.assertFalse(dev_auth_enabled())

    def test_gate_off_when_debug_false(self):
        with override_settings(DEBUG=False), mock.patch.dict(os.environ, ENV_ON):
            self.assertFalse(dev_auth_enabled())

    def test_gate_off_in_production_even_if_debug_and_flag_set(self):
        env = {"HERITAGEGRAPH_DEV_AUTH": "true", "DJANGO_ENV": "production"}
        with override_settings(DEBUG=True), mock.patch.dict(os.environ, env):
            self.assertFalse(dev_auth_enabled())

    def test_login_returns_401_when_gate_off(self):
        resp = _login("developer@localhost", debug=False)
        self.assertEqual(resp.status_code, 401)
        self.assertFalse(User.objects.filter(email="developer@localhost").exists())

    def test_seed_refuses_when_gate_off(self):
        with override_settings(DEBUG=False), mock.patch.dict(os.environ, ENV_ON):
            with self.assertRaises(CommandError):
                call_command("seed_dev_users", stdout=mock.MagicMock())


class DevIdentityRoleTests(TestCase):
    def setUp(self):
        cache.clear()

    def test_unseeded_email_gets_no_elevated_role(self):
        resp = _login("stranger@example.com")
        self.assertEqual(resp.status_code, 200)
        user = User.objects.get(email="stranger@example.com")
        self.assertFalse(user.is_staff)
        self.assertFalse(user.is_superuser)
        self.assertEqual(user.groups.count(), 0)
        self.assertFalse(hasattr(user, "reviewer_role"))

    def test_login_alone_does_not_promote_identity_emails(self):
        resp = _login("developer@localhost")
        self.assertEqual(resp.status_code, 200)
        user = User.objects.get(email="developer@localhost")
        self.assertFalse(user.is_staff)
        self.assertFalse(user.is_superuser)
        self.assertEqual(user.groups.count(), 0)

    def test_seeded_roles(self):
        _seed()
        admin = User.objects.get(email="developer@localhost")
        self.assertTrue(admin.is_staff and admin.is_superuser)
        self.assertEqual(
            set(admin.groups.values_list("name", flat=True)),
            {"Contributors", "Reviewers", "Moderators"},
        )
        self.assertEqual(admin.reviewer_role.role, "expert_curator")

        curator = User.objects.get(email="curator@localhost")
        self.assertFalse(curator.is_staff or curator.is_superuser)
        self.assertEqual(
            set(curator.groups.values_list("name", flat=True)),
            {"Contributors", "Reviewers"},
        )
        self.assertTrue(curator.reviewer_role.is_active)

        researcher = User.objects.get(email="researcher@localhost")
        self.assertFalse(researcher.is_staff or researcher.is_superuser)
        self.assertEqual(
            set(researcher.groups.values_list("name", flat=True)), {"Contributors"}
        )
        self.assertFalse(hasattr(researcher, "reviewer_role"))

    def test_seed_is_idempotent(self):
        _seed()
        before = User.objects.count()
        _seed()
        self.assertEqual(User.objects.count(), before)
        self.assertEqual(
            User.objects.filter(email__in=[i.email for i in DEV_IDENTITIES]).count(),
            len(DEV_IDENTITIES),
        )
        self.assertEqual(
            User.objects.get(email="developer@localhost").groups.count(), 3
        )

    def test_seed_repairs_drifted_privileges(self):
        _seed()
        User.objects.filter(email="researcher@localhost").update(is_staff=True)
        _seed()
        self.assertFalse(User.objects.get(email="researcher@localhost").is_staff)

    def test_seeded_admin_login_returns_tokens(self):
        _seed()
        resp = _login("developer@localhost")
        self.assertEqual(resp.status_code, 200)
        self.assertIn("access", resp.data)
