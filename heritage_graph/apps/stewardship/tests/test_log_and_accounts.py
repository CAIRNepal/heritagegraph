from apps.heritage_data.authentication import (
    DevSessionAuthentication,
    GoogleTokenAuthentication,
    SafeJWTAuthentication,
)
from apps.stewardship import log, services
from apps.stewardship.auth_guard import ensure_active
from apps.stewardship.models import AdminAction, AppendOnlyError
from apps.users.models import ApiToken, DeviceGrant
from apps.users.token_auth import ApiTokenAuthentication
from django.db import transaction
from django.utils import timezone
from rest_framework import exceptions
from rest_framework.test import APIRequestFactory
from rest_framework_simplejwt.tokens import RefreshToken

from .base import API, StewardshipTestCase, make_user


class ActionLogTest(StewardshipTestCase):
    def entry(self, category):
        with transaction.atomic():
            return log.record(
                self.staff, "did", category, "user", self.member.pk, reason="why"
            )

    def test_closed_to_anonymous_members_and_tokens(self):
        self.assert_closed_to("/log/", [self.member])
        secret, _ = self.token_for(self.staff)
        self.anonymous().credentials(HTTP_AUTHORIZATION=f"Bearer {secret}")
        self.assertEqual(self.client.get(API + "/log/").status_code, 403)

    def test_curators_do_not_see_account_token_signin_or_privacy_entries(self):
        for category in ("account", "token", "auth", "privacy", "record"):
            self.entry(category)
        staff = self.as_user(self.staff).get(API + "/log/").json()
        self.assertEqual(staff["count"], 5)
        self.assertEqual(staff["results"][0]["actor"], "staffer")
        self.assertEqual(staff["results"][0]["target"], "member")
        curator = self.as_user(self.curator).get(API + "/log/").json()
        self.assertEqual([r["category"] for r in curator["results"]], ["record"])
        self.assertEqual(
            self.as_user(self.curator)
            .get(API + "/log/?category=account")
            .json()["count"],
            0,
        )

    def test_append_only(self):
        row = self.entry("record")
        with self.assertRaises(AppendOnlyError):
            row.save()
        with self.assertRaises(AppendOnlyError):
            row.delete()
        with self.assertRaises(AppendOnlyError):
            AdminAction.objects.all().update(reason="")
        with self.assertRaises(AppendOnlyError):
            AdminAction.objects.all().delete()
        self.assertEqual(
            self.as_user(self.staff).delete(f"{API}/log/{row.pk}/").status_code, 404
        )


class SuspensionTest(StewardshipTestCase):
    def suspend(self, actor, target, reason="Spam"):
        return self.as_user(actor).post(
            f"{API}/accounts/{target.pk}/suspend/", {"reason": reason}, format="json"
        )

    def test_only_staff(self):
        self.assert_closed_to("/accounts/", [self.member, self.curator])
        self.assert_closed_to(
            f"/accounts/{self.member.pk}/suspend/", [self.curator], method="post"
        )

    def test_suspend_revokes_tokens_logs_and_reinstate_does_not_restore(self):
        _, token = self.token_for(self.member)
        DeviceGrant.objects.create(
            device_code_hash="x",
            user_code="AAAA-BBBB",
            client_name="hg",
            user=self.member,
            status=DeviceGrant.APPROVED,
            expires_at=timezone.now(),
        )
        response = self.suspend(self.staff, self.member)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["tokens_revoked"], 1)
        self.member.refresh_from_db()
        self.assertFalse(self.member.is_active)
        self.assertEqual(DeviceGrant.objects.get().status, DeviceGrant.DENIED)
        entry = AdminAction.objects.get(action="account_suspended")
        self.assertEqual((entry.actor_id, entry.reason), (self.staff.pk, "Spam"))
        row = (
            self.as_user(self.staff)
            .get(API + "/accounts/?state=suspended")
            .json()["results"][0]
        )
        self.assertEqual(row["suspension"]["reason"], "Spam")

        url = f"{API}/accounts/{self.member.pk}/reinstate/"
        self.assertEqual(self.client.post(url, {}, format="json").status_code, 400)
        self.assertEqual(
            self.client.post(url, {"reason": "Appeal"}, format="json").status_code, 200
        )
        token.refresh_from_db()
        self.assertIsNotNone(token.revoked_at)
        self.assertEqual(ApiToken.objects.filter(revoked_at__isnull=True).count(), 0)

    def test_reason_required(self):
        self.assertEqual(self.suspend(self.staff, self.member, "  ").status_code, 400)
        self.assertFalse(AdminAction.objects.exists())

    def test_not_yourself(self):
        self.assertEqual(self.suspend(self.staff, self.staff).status_code, 400)

    def test_superuser_only_by_superuser(self):
        boss = make_user("boss", is_staff=True, is_superuser=True)
        self.assertEqual(self.suspend(self.staff, boss).status_code, 403)
        other = make_user("boss2", is_staff=True, is_superuser=True)
        self.assertEqual(self.suspend(other, boss).status_code, 200)

    def test_last_active_staff_cannot_be_suspended(self):
        # Through the API the actor is a second staff account, so call the service.
        with self.assertRaises(exceptions.ValidationError):
            services.suspend(self.member, self.staff, "why")
        self.staff.refresh_from_db()
        self.assertTrue(self.staff.is_active)


class InactiveAccountAuthenticationTest(StewardshipTestCase):
    """Which sign-in paths refuse a suspended account."""

    def setUp(self):
        super().setUp()
        self.member.is_active = False
        self.member.save(update_fields=["is_active"])
        self.factory = APIRequestFactory()

    def test_api_token_refuses(self):
        secret, _ = self.token_for(self.member)
        request = self.factory.get("/", HTTP_AUTHORIZATION=f"Bearer {secret}")
        with self.assertRaises(exceptions.AuthenticationFailed):
            ApiTokenAuthentication().authenticate(request)

    def test_jwt_refuses(self):
        access = str(RefreshToken.for_user(self.member).access_token)
        request = self.factory.get("/", HTTP_AUTHORIZATION=f"Bearer {access}")
        with self.assertRaises(exceptions.AuthenticationFailed):
            SafeJWTAuthentication().authenticate(request)

    def test_session_refuses(self):
        request = self.factory.get("/")
        request._request = request
        request.user = self.member
        self.assertIsNone(DevSessionAuthentication().authenticate(request))

    def test_guard(self):
        with self.assertRaises(exceptions.AuthenticationFailed):
            ensure_active(self.member)
        ensure_active(self.staff)

    def test_google_path_refuses_once_the_guard_is_installed(self):
        with self.assertRaises(exceptions.AuthenticationFailed):
            GoogleTokenAuthentication._user_from_google_claims(
                {"email": self.member.email, "email_verified": True}
            )

    def test_stewardship_itself_refuses_a_suspended_admin(self):
        self.staff.is_active = False
        self.staff.save(update_fields=["is_active"])
        self.assertEqual(
            self.as_user(self.staff).get(API + "/accounts/").status_code, 403
        )
