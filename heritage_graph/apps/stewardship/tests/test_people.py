from datetime import date, timedelta

from apps.cidoc_data.models import HeritageAssertion, Person
from apps.heritage_data.models import Organization
from apps.stewardship.models import (
    AdminAction,
    AnonymisationRequest,
    CommunityAuthority,
)
from apps.users.models import ApiToken, AuthEvent
from django.utils import timezone

from .base import API, StewardshipTestCase, make_user


class AnonymisationTest(StewardshipTestCase):
    def ask(self, user, close=False):
        return self.as_user(user).post(
            API + "/anonymisation/mine/", {"close_account": close}, format="json"
        )

    def url(self, action):
        pending = AnonymisationRequest.objects.get(status="pending")
        return f"{API}/anonymisation/{pending.pk}/{action}/"

    def test_who_may_do_what(self):
        self.assertIn(
            self.anonymous().post(API + "/anonymisation/mine/").status_code, (401, 403)
        )
        self.ask(self.member)
        self.assert_closed_to("/anonymisation/", [self.member, self.curator])
        for user in (self.member, self.curator):
            self.assertEqual(
                self.as_user(user).post(self.url("preview")).status_code, 403
            )

    def test_a_person_has_one_request_and_may_cancel(self):
        self.assertEqual(self.ask(self.member).status_code, 201)
        self.assertEqual(self.ask(self.member).status_code, 400)
        self.assertIsNone(
            self.as_user(self.curator)
            .get(API + "/anonymisation/mine/")
            .json()["pending"]
        )
        self.assertEqual(
            self.as_user(self.member).delete(API + "/anonymisation/mine/").status_code,
            204,
        )
        self.assertEqual(self.ask(self.member).status_code, 201)

    def test_dry_run_then_typed_username(self):
        record = Person.objects.create(name="P", contributor="member")
        self.ask(self.member)
        client = self.as_user(self.staff)
        execute = self.url("execute")
        self.assertEqual(
            client.post(
                execute, {"confirm_username": "member"}, format="json"
            ).status_code,
            400,
        )
        preview = client.post(self.url("preview")).json()
        self.assertEqual((preview["records"], preview["username"]), (1, "member"))
        record.refresh_from_db()
        self.assertEqual(record.contributor, "member")
        self.assertEqual(
            client.post(
                execute, {"confirm_username": "Member"}, format="json"
            ).status_code,
            400,
        )
        response = client.post(execute, {"confirm_username": "member"}, format="json")
        self.assertEqual(response.status_code, 200, response.content)
        record.refresh_from_db()
        self.member.refresh_from_db()
        self.assertEqual(record.contributor, self.member.username)
        self.assertTrue(self.member.username.startswith("contributor-"))
        self.assertTrue(self.member.is_active)
        # The log names the account by id, so it now shows the pseudonym only.
        entries = client.get(API + "/log/?category=privacy").json()["results"]
        self.assertNotIn("'member'", str(entries))

    def test_two_accounts_can_be_closed(self):
        client = self.as_user(self.staff)
        for name in ("first", "second"):
            user = make_user(name)
            self.token_for(user)
            self.ask(user, close=True)
            client = self.as_user(self.staff)
            client.post(self.url("preview"))
            response = client.post(
                self.url("execute"), {"confirm_username": name}, format="json"
            )
            self.assertEqual(response.status_code, 200, response.content)
            user.refresh_from_db()
            self.assertFalse(user.is_active)
            self.assertNotIn(name, user.email)
        self.assertFalse(ApiToken.objects.filter(revoked_at__isnull=True).exists())

    def test_superuser_and_last_staff_are_protected(self):
        boss = make_user("boss", is_staff=True, is_superuser=True)
        self.ask(boss)
        self.assertEqual(
            self.as_user(self.staff).post(self.url("preview")).status_code, 403
        )
        AnonymisationRequest.objects.all().delete()
        boss.delete()
        self.ask(self.staff, close=True)
        client = self.as_user(self.staff)
        client.post(self.url("preview"))
        self.assertEqual(
            client.post(
                self.url("execute"), {"confirm_username": "staffer"}, format="json"
            ).status_code,
            400,
        )


class TokenOversightTest(StewardshipTestCase):
    def test_staff_only_and_secret_never_sent(self):
        secret, token = self.token_for(self.member)
        self.assert_closed_to("/tokens/", [self.member, self.curator])
        body = self.as_user(self.staff).get(API + "/tokens/?q=memb").content.decode()
        for hidden in (secret, token.token_hash, '"hint"', "token_hash"):
            self.assertNotIn(hidden, body)
        url = f"{API}/tokens/{token.pk}/revoke/"
        self.assertEqual(
            self.as_user(self.curator)
            .post(url, {"reason": "r"}, format="json")
            .status_code,
            403,
        )
        client = self.as_user(self.staff)
        self.assertEqual(client.post(url, {}, format="json").status_code, 400)
        self.assertEqual(
            client.post(url, {"reason": "Leaked"}, format="json").status_code, 200
        )
        self.assertEqual(
            client.post(url, {"reason": "Again"}, format="json").status_code, 400
        )
        self.assertEqual(AdminAction.objects.get().category, "token")


class SignInTest(StewardshipTestCase):
    def test_staff_see_failures_by_account_and_ip_within_the_period(self):
        for ip, email in (
            ("10.0.0.1", "a@x.org"),
            ("10.0.0.1", "b@x.org"),
            ("10.0.0.2", "a@x.org"),
        ):
            AuthEvent.objects.create(
                event_type="login_failure",
                provider="google",
                email=email,
                ip_address=ip,
            )
        old = AuthEvent.objects.create(
            event_type="login_failure", provider="google", email="old@x.org"
        )
        AuthEvent.objects.filter(pk=old.pk).update(
            created_at=timezone.now() - timedelta(days=20)
        )
        AuthEvent.objects.create(
            event_type="login_success", provider="google", email="a@x.org"
        )
        self.assert_closed_to("/sign-ins/", [self.member, self.curator])
        body = self.as_user(self.staff).get(API + "/sign-ins/").json()
        self.assertEqual(body["total"], 3)
        self.assertEqual(
            (body["by_account"][0]["key"], body["by_account"][0]["count"]),
            ("a@x.org", 2),
        )
        self.assertEqual(
            (body["by_ip"][0]["key"], body["by_ip"][0]["others"]), ("10.0.0.1", 2)
        )
        self.assertEqual(self.client.get(API + "/sign-ins/?days=30").json()["total"], 4)
        self.assertEqual(self.client.post(API + "/sign-ins/").status_code, 405)


class OrganisationTest(StewardshipTestCase):
    def test_staff_verify_with_a_reason(self):
        org = Organization.objects.create(name="Guthi Trust")
        url = f"{API}/organisations/{org.pk}/verification/"
        self.assert_closed_to("/organisations/", [self.member, self.curator])
        self.assertEqual(
            self.as_user(self.curator)
            .post(url, {"verified": True, "reason": "r"}, format="json")
            .status_code,
            403,
        )
        client = self.as_user(self.staff)
        self.assertEqual(
            client.post(url, {"verified": True}, format="json").status_code, 400
        )
        self.assertEqual(
            client.post(
                url, {"verified": True, "reason": "Checked"}, format="json"
            ).status_code,
            200,
        )
        self.assertEqual(
            client.post(
                url, {"verified": True, "reason": "Checked"}, format="json"
            ).status_code,
            400,
        )
        org.refresh_from_db()
        self.assertTrue(org.is_verified)
        self.assertEqual(
            client.get(API + "/organisations/?verified=true").json()["count"], 1
        )
        self.assertEqual(AdminAction.objects.get().action, "organisation_verified")


class WatchlistTest(StewardshipTestCase):
    def test_who_is_listed_and_consent_checks(self):
        def person(name, **extra):
            return Person.objects.create(name=name, status="accepted", **extra)

        living = person("Unknown Dates")
        recent = person("Born Recently", birth_date="1990")
        person("Long Ago", birth_date="1702")
        person("Has Died", death_date="1999")
        Person.objects.create(name="Unpublished", status="pending_review")
        person("Restricted", access_tier="restricted")
        self.assert_closed_to("/watchlist/", [self.member])
        client = self.as_user(self.curator)
        body = client.get(API + "/watchlist/").json()
        self.assertEqual({r["id"] for r in body["results"]}, {living.pk, recent.pk})
        url = f"{API}/watchlist/{living.pk}/checks/"
        self.assertEqual(
            self.as_user(self.member)
            .post(url, {"note": "n"}, format="json")
            .status_code,
            403,
        )
        client = self.as_user(self.curator)
        future = (date.today() + timedelta(days=2)).isoformat()
        self.assertEqual(
            client.post(
                url, {"note": "n", "checked_on": future}, format="json"
            ).status_code,
            400,
        )
        self.assertEqual(client.post(url, {}, format="json").status_code, 400)
        self.assertEqual(
            client.post(url, {"note": "Spoke to family"}, format="json").status_code,
            201,
        )
        client.post(
            f"{API}/watchlist/{recent.pk}/checks/",
            {"note": "old", "checked_on": "2000-01-01"},
            format="json",
        )
        body = client.get(API + "/watchlist/").json()
        self.assertEqual(body["state_counts"], {"never": 0, "stale": 1, "current": 1})
        self.assertEqual(
            client.get(API + "/watchlist/?state=stale").json()["results"][0]["id"],
            recent.pk,
        )
        self.assertEqual(client.get(url).json()[0]["note"], "Spoke to family")
        self.assertEqual(
            AdminAction.objects.filter(action="consent_checked").count(), 2
        )


class CommunityAuthorityTest(StewardshipTestCase):
    def test_stewards_record_consent_without_changing_visibility(self):
        person = Person.objects.create(name="Zz Elder", status="accepted")
        self.assert_closed_to("/authorities/", [self.member])
        self.assert_closed_to("/authorities/", [self.member], method="post")
        client = self.as_user(self.curator)
        data = {
            "name": "Sithi Guthi",
            "kind": "guthi",
            "stance": "objected",
            "records": [{"record_type": "person", "record_id": person.pk}],
        }
        self.assertEqual(
            client.post(API + "/authorities/", data, format="json").status_code, 400
        )
        data["stance_note"] = "Said at the meeting"
        response = client.post(API + "/authorities/", data, format="json")
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.json()["records"][0]["label"], "Zz Elder")
        person.refresh_from_db()
        self.assertEqual((person.access_tier, person.status), ("public", "accepted"))
        self.assertEqual(
            self.anonymous()
            .get(f"/api/v1/cidoc/public/records/hg-person-{person.pk}/")
            .status_code,
            200,
        )

        client = self.as_user(self.staff)
        url = f"{API}/authorities/{response.json()['id']}/"
        changed = client.patch(
            url, {"stance": "consented", "stance_note": "Agreed later"}, format="json"
        )
        self.assertEqual(changed.status_code, 200, changed.content)
        self.assertEqual(len(changed.json()["records"]), 1)
        self.assertEqual(
            client.patch(
                url,
                {"records": [{"record_type": "person", "record_id": 999}]},
                format="json",
            ).status_code,
            400,
        )
        self.assertEqual(client.delete(url).status_code, 400)
        self.assertEqual(client.delete(url + "?reason=Duplicate").status_code, 204)
        self.assertFalse(CommunityAuthority.objects.exists())
        self.assertEqual(
            list(
                AdminAction.objects.order_by("created_at").values_list(
                    "action", flat=True
                )
            ),
            ["authority_added", "authority_changed", "authority_removed"],
        )
        self.assertFalse(HeritageAssertion.objects.exists())
