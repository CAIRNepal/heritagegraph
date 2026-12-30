# ruff: noqa: E501  (long exemption reasons in ROUTE_COVERAGE)
"""Leak-proof public reads: one access-tier resolver, every read path.

Seam: the HTTP API (Django test client). One fixture hub entity carries
neighbours, assertions, clusters and sources at every access tier, and every
read endpoint is exercised as five viewers: anonymous, an ordinary user,
contributor A, contributor B and staff.

Every fixture string that must stay hidden starts with ``Zleak`` so a response
body can be scanned for it without knowing which field carried it.

``RouteCoverageMetaTest`` fails when a route or custom action is added to the
CIDOC data plane without being listed in ``ROUTE_COVERAGE``.
"""

import json

from apps.cidoc_data.models import (
    ArchitecturalStructure,
    DataSource,
    Deity,
    EntityCluster,
    HeritageAssertion,
    IconographicObject,
)
from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from django.urls import URLPattern, URLResolver, get_resolver
from rest_framework.test import APIClient, APITestCase

User = get_user_model()

API = "/api/v1/cidoc"
LEAK = "Zleak"
# Every tier except public. ``mystery`` stands in for null/unknown/future values:
# the filter is an allowlist on ``public``, so anything else must be withheld.
HIDDEN_TIERS = ["restricted", "community_only", "sensitive_indigenous", "mystery"]


def _client(user=None):
    client = APIClient()
    if user is not None:
        client.force_authenticate(user)
    return client


def _text(resp):
    return resp.content.decode("utf-8")


class AccessLayerFixture(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.alice = User.objects.create_user("alice", password="x")
        cls.bob = User.objects.create_user("bob", password="x")
        cls.dave = User.objects.create_user("dave", password="x")  # ordinary
        cls.staff = User.objects.create_user("staffer", password="x", is_staff=True)

        def deity(name, tier="public", contributor="carol"):
            return Deity.objects.create(
                name=name, status="accepted", access_tier=tier, contributor=contributor
            )

        cls.hub = deity("Zpub Hub Deity")
        cls.twin = deity("Zpub Twin Deity")
        cls.twin2 = deity("Zpub Twin Deity Two")
        cls.hidden_deity = {t: deity(f"{LEAK}-deity-{t}", t) for t in HIDDEN_TIERS}
        cls.own_a = deity(f"{LEAK}-own-A", "restricted", "alice")
        cls.own_b = deity(f"{LEAK}-own-B", "restricted", "bob")

        def icon(name, tier="public", contributor="carol"):
            return IconographicObject.objects.create(
                name=name,
                status="accepted",
                access_tier=tier,
                contributor=contributor,
                depicts_deity=str(cls.hub.pk),
            )

        cls.pub_icon = icon("Zpub-icon")
        cls.hidden_icon = {t: icon(f"{LEAK}-icon-{t}", t) for t in HIDDEN_TIERS}
        cls.icon_a = icon(f"{LEAK}-icon-A", "restricted", "alice")
        cls.icon_b = icon(f"{LEAK}-icon-B", "restricted", "bob")

        cls.deity_ct = ContentType.objects.get_for_model(Deity)

        def assertion(subject, text, obj=None, **extra):
            return HeritageAssertion.objects.create(
                content_type=ContentType.objects.get_for_model(subject),
                object_id=subject.pk,
                assertion_content=text,
                confidence="likely",
                object_content_type=(
                    ContentType.objects.get_for_model(obj) if obj else None
                ),
                object_object_id=obj.pk if obj else None,
                **extra,
            )

        cls.a_pub = assertion(
            cls.hub, "Zpub-assertion", reconciliation_status="accepted"
        )
        # Public ends, but not accepted: moderation must withhold these.
        cls.a_pending = assertion(
            cls.hub, f"{LEAK}-assert-pending", obj=cls.twin, contributed_by="bob"
        )
        cls.a_rejected = assertion(
            cls.hub,
            f"{LEAK}-assert-rejected",
            obj=cls.twin2,
            reconciliation_status="rejected",
        )
        cls.a_obj_hidden = assertion(
            cls.hub,
            f"{LEAK}-assert-object-hidden",
            obj=cls.hidden_deity["restricted"],
            reconciliation_status="accepted",
        )
        cls.a_subj_hidden = {
            t: assertion(cls.hidden_deity[t], f"{LEAK}-assert-subject-{t}")
            for t in HIDDEN_TIERS
        }
        cls.a_own_a = assertion(cls.own_a, f"{LEAK}-assert-ownA")
        cls.a_own_b = assertion(cls.own_b, f"{LEAK}-assert-ownB")

        # Cluster that links the hub to a restricted deity, and a clean one.
        cls.mixed_cluster = EntityCluster.objects.create(
            canonical_label=f"{LEAK}-cluster-label", type_scope="deity"
        )
        cls.clean_cluster = EntityCluster.objects.create(
            canonical_label="Zpub-cluster-label", type_scope="deity"
        )
        for cluster, members in [
            (cls.mixed_cluster, [cls.hub, cls.hidden_deity["restricted"]]),
            (cls.clean_cluster, [cls.twin, cls.twin2]),
        ]:
            for member in members:
                assertion(
                    member,
                    "membership",
                    asserted_property="identity.same_referent",
                    reconciliation_status="accepted",
                    entity_cluster=cluster,
                )

        # Public structure whose nested assertions include a hidden-object edge.
        cls.structure = ArchitecturalStructure.objects.create(
            name="Zpub Structure", status="accepted"
        )
        assertion(
            cls.structure,
            "Zpub-structure-assertion",
            reconciliation_status="accepted",
        )
        assertion(
            cls.structure,
            f"{LEAK}-structure-edge",
            obj=cls.hidden_deity["community_only"],
        )

        def source(name, tier="public", by=None):
            return DataSource.objects.create(
                name=name, access_tier=tier, contributed_by=by
            )

        cls.pub_source = source("Zpub-source")
        cls.hidden_source = {t: source(f"{LEAK}-source-{t}", t) for t in HIDDEN_TIERS}
        cls.source_a = source(f"{LEAK}-source-A", "restricted", cls.alice)
        cls.source_b = source(f"{LEAK}-source-B", "restricted", cls.bob)

    # viewers that must see no hidden data at all
    def strangers(self):
        return {
            "anonymous": _client(),
            "ordinary": _client(self.dave),
        }

    def assert_clean(self, resp, who, *, allow=()):
        self.assertEqual(resp.status_code, 200, f"{who}: {resp.content[:300]}")
        body = _text(resp)
        for marker in (LEAK,):
            stripped = body
            for ok in allow:
                stripped = stripped.replace(ok, "")
            self.assertNotIn(marker, stripped, f"{who} saw hidden data: {body[:500]}")


class RetrieveAndListTest(AccessLayerFixture):
    def test_non_public_entity_retrieve_is_404_for_strangers(self):
        for tier, ent in self.hidden_deity.items():
            for who, client in self.strangers().items():
                resp = client.get(f"{API}/deities/{ent.pk}/")
                self.assertEqual(resp.status_code, 404, f"{who} {tier}")

    def test_non_public_entity_retrieve_is_404_for_other_contributor(self):
        resp = _client(self.bob).get(f"{API}/deities/{self.own_a.pk}/")
        self.assertEqual(resp.status_code, 404)

    def test_owner_and_staff_can_retrieve_non_public_entity(self):
        self.assertEqual(
            _client(self.alice).get(f"{API}/deities/{self.own_a.pk}/").status_code, 200
        )
        for ent in self.hidden_deity.values():
            resp = _client(self.staff).get(f"{API}/deities/{ent.pk}/")
            self.assertEqual(resp.status_code, 200)

    def test_list_hides_non_public_rows_from_strangers(self):
        for who, client in self.strangers().items():
            for qs in ("", "?status=accepted", "?all=1", "?mine=1"):
                self.assert_clean(client.get(f"{API}/deities/{qs}"), f"{who}{qs}")
                self.assert_clean(client.get(f"{API}/iconographic_objects/{qs}"), who)

    def test_public_rows_still_listed(self):
        body = _client().get(f"{API}/deities/").json()
        names = {r["name"] for r in body["results"]}
        self.assertIn("Zpub Hub Deity", names)

    def test_contributors_never_see_each_others_rows(self):
        a = _text(_client(self.alice).get(f"{API}/deities/?mine=1"))
        b = _text(_client(self.bob).get(f"{API}/deities/?mine=1"))
        self.assertIn(f"{LEAK}-own-A", a)
        self.assertNotIn(f"{LEAK}-own-B", a)
        self.assertIn(f"{LEAK}-own-B", b)
        self.assertNotIn(f"{LEAK}-own-A", b)

    def test_contributor_cannot_widen_listing_with_status_or_all(self):
        for qs in ("?status=accepted", "?all=1", "?all=1&status=accepted", ""):
            body = _text(_client(self.alice).get(f"{API}/deities/{qs}"))
            self.assertNotIn(f"{LEAK}-own-B", body, qs)
            for tier in HIDDEN_TIERS:
                self.assertNotIn(f"{LEAK}-deity-{tier}", body, qs)

    def test_staff_sees_everything(self):
        body = _text(_client(self.staff).get(f"{API}/deities/?all=1"))
        for tier in HIDDEN_TIERS:
            self.assertIn(f"{LEAK}-deity-{tier}", body)

    def test_custom_action_on_entity_viewset_is_filtered(self):
        from apps.cidoc_data.views import ContributionFlowMixin
        from rest_framework import viewsets
        from rest_framework.decorators import action
        from rest_framework.response import Response
        from rest_framework.test import APIRequestFactory, force_authenticate

        class Probe(ContributionFlowMixin, viewsets.ReadOnlyModelViewSet):
            queryset = Deity.objects.all()

            @action(detail=False, methods=["get"])
            def probe(self, request):
                return Response(
                    sorted(self.get_queryset().values_list("name", flat=True))
                )

        view = Probe.as_view({"get": "probe"})
        request = APIRequestFactory().get("/probe/")
        response = view(request)
        self.assertNotIn(LEAK, json.dumps(response.data))
        self.assertIn("Zpub Hub Deity", response.data)
        request = APIRequestFactory().get("/probe/")
        force_authenticate(request, user=self.staff)
        self.assertIn(f"{LEAK}-deity-restricted", json.dumps(view(request).data))


class SearchAndDiscoveryTest(AccessLayerFixture):
    def test_search_discovery_featured_hide_non_public(self):
        for who, client in self.strangers().items():
            self.assert_clean(client.get(f"{API}/search/?q={LEAK}"), who)
            self.assert_clean(client.get(f"{API}/search/?q=Deity"), who)
            self.assert_clean(client.get(f"{API}/discovery/?type=deities"), who)
            self.assert_clean(client.get(f"{API}/discovery/?type=deities&q=deity"), who)
            self.assert_clean(client.get(f"{API}/featured/?type=deities&limit=24"), who)

    def test_search_shows_contributor_only_their_own(self):
        a = _text(_client(self.alice).get(f"{API}/search/?q={LEAK}-own"))
        self.assertIn(f"{LEAK}-own-A", a)
        self.assertNotIn(f"{LEAK}-own-B", a)


class RelatedTest(AccessLayerFixture):
    def related(self, client, domain="deity", pk=None):
        pk = pk or self.hub.pk
        return client.get(f"{API}/related/?domain={domain}&id={pk}")

    def test_public_entity_related_omits_non_public_neighbours(self):
        for who, client in self.strangers().items():
            resp = self.related(client)
            self.assert_clean(resp, who)
            body = resp.json()
            names = {r["name"] for g in body["groups"] for r in g["results"]}
            self.assertEqual(names, {"Zpub-icon"})
            self.assertEqual(body["total_related"], 1)
            self.assertEqual([g["count"] for g in body["groups"]], [1])

    def test_contributors_see_only_their_own_neighbours(self):
        a = self.related(_client(self.alice)).json()
        names = {r["name"] for g in a["groups"] for r in g["results"]}
        self.assertEqual(names, {"Zpub-icon", f"{LEAK}-icon-A"})
        self.assertEqual(a["total_related"], 2)

    def test_non_public_target_reveals_nothing(self):
        for who, client in self.strangers().items():
            resp = self.related(client, pk=self.own_a.pk)
            self.assertEqual(resp.json()["total_related"], 0, who)

    def test_staff_sees_all_neighbours(self):
        body = self.related(_client(self.staff)).json()
        self.assertEqual(body["total_related"], 1 + len(HIDDEN_TIERS) + 2)


class AssertionTest(AccessLayerFixture):
    def test_assertion_list_hides_hidden_subject_or_object(self):
        for who, client in self.strangers().items():
            self.assert_clean(client.get(f"{API}/assertions/"), who)
            self.assert_clean(client.get(f"{API}/assertions/?entity_type=deity"), who)
            self.assert_clean(
                client.get(
                    f"{API}/assertions/?entity_type=deity&entity_id={self.own_a.pk}"
                ),
                who,
            )

    def test_assertion_retrieve_by_id_is_404_when_either_end_hidden(self):
        hidden = [self.a_obj_hidden, self.a_own_a, *self.a_subj_hidden.values()]
        for who, client in self.strangers().items():
            for a in hidden:
                resp = client.get(f"{API}/assertions/{a.id}/")
                self.assertEqual(resp.status_code, 404, f"{who} {a.assertion_content}")

    def test_public_assertion_still_readable(self):
        resp = _client().get(f"{API}/assertions/{self.a_pub.id}/")
        self.assertEqual(resp.status_code, 200)
        listed = _client().get(f"{API}/assertions/").json()
        rows = listed["results"] if isinstance(listed, dict) else listed
        self.assertIn("Zpub-assertion", {r["assertion_content"] for r in rows})

    def test_pending_and_rejected_assertions_hidden_from_public(self):
        withheld = [self.a_pending, self.a_rejected]
        for who, client in {"anon": _client(), "dave": _client(self.dave)}.items():
            body = _text(client.get(f"{API}/assertions/"))
            for a in withheld:
                self.assertNotIn(a.assertion_content, body, who)
                resp = client.get(f"{API}/assertions/{a.id}/")
                self.assertEqual(resp.status_code, 404, f"{who} {a.assertion_content}")
            # The model-field spelling of the filter must not widen the list.
            body = _text(client.get(f"{API}/assertions/?reconciliation_status=pending"))
            self.assertNotIn(self.a_pending.assertion_content, body, who)

    def test_reconciliation_status_param_filters(self):
        rows = _client(self.staff).get(
            f"{API}/assertions/?reconciliation_status=accepted&limit=500"
        ).json()
        rows = rows["results"] if isinstance(rows, dict) else rows
        self.assertTrue(rows)
        self.assertEqual({r["reconciliation_status"] for r in rows}, {"accepted"})

    def test_contributor_sees_own_pending_assertion(self):
        body = _text(_client(self.bob).get(f"{API}/assertions/"))
        self.assertIn(self.a_pending.assertion_content, body)
        self.assertNotIn(self.a_rejected.assertion_content, body)

    def test_staff_see_every_moderation_state(self):
        body = _text(_client(self.staff).get(f"{API}/assertions/?limit=500"))
        self.assertIn(self.a_pending.assertion_content, body)
        self.assertIn(self.a_rejected.assertion_content, body)

    def test_contributors_see_only_assertions_on_their_own_rows(self):
        a = _text(_client(self.alice).get(f"{API}/assertions/"))
        self.assertIn(f"{LEAK}-assert-ownA", a)
        self.assertNotIn(f"{LEAK}-assert-ownB", a)
        self.assertEqual(
            _client(self.alice).get(f"{API}/assertions/{self.a_own_b.id}/").status_code,
            404,
        )

    def test_hidden_object_edge_needs_both_ends_visible_even_for_owner_of_subject(self):
        # alice owns neither end of the hub -> restricted-object edge
        resp = _client(self.alice).get(f"{API}/assertions/{self.a_obj_hidden.id}/")
        self.assertEqual(resp.status_code, 404)

    def test_staff_sees_all_assertions(self):
        body = _text(_client(self.staff).get(f"{API}/assertions/"))
        self.assertIn(f"{LEAK}-assert-object-hidden", body)
        for t in HIDDEN_TIERS:
            self.assertIn(f"{LEAK}-assert-subject-{t}", body)

    def test_nested_assertions_on_entity_payload_are_filtered(self):
        url = f"{API}/contribute/structures/{self.structure.pk}/"
        for who, client in self.strangers().items():
            resp = client.get(url)
            self.assert_clean(resp, who)
            self.assertIn("Zpub-structure-assertion", _text(resp))
        staff = _text(_client(self.staff).get(url))
        self.assertIn(f"{LEAK}-structure-edge", staff)


class IdentityTest(AccessLayerFixture):
    def test_identity_summary_of_non_public_subject_is_404(self):
        for who, client in self.strangers().items():
            resp = client.get(
                f"{API}/identity-summary/?entity_type=deity&entity_id={self.own_a.pk}"
            )
            self.assertEqual(resp.status_code, 404, who)

    def test_identity_summary_hides_clusters_that_touch_hidden_members(self):
        for who, client in self.strangers().items():
            resp = client.get(
                f"{API}/identity-summary/?entity_type=deity&entity_id={self.hub.pk}"
            )
            self.assert_clean(resp, who)

    def test_identity_summary_for_staff_shows_cluster(self):
        resp = _client(self.staff).get(
            f"{API}/identity-summary/?entity_type=deity&entity_id={self.hub.pk}"
        )
        self.assertIn(f"{LEAK}-cluster-label", _text(resp))

    def test_clean_cluster_stays_public(self):
        resp = _client().get(f"{API}/entity-clusters/{self.clean_cluster.pk}/")
        self.assertEqual(resp.status_code, 200)
        members = _client().get(
            f"{API}/entity-clusters/{self.clean_cluster.pk}/members/"
        )
        self.assertEqual(members.status_code, 200)

    def test_cluster_endpoints_hide_cluster_with_hidden_member(self):
        pk = self.mixed_cluster.pk
        for who, client in self.strangers().items():
            self.assert_clean(client.get(f"{API}/entity-clusters/"), who)
            for suffix in ("", "members/", "audit/"):
                resp = client.get(f"{API}/entity-clusters/{pk}/{suffix}")
                self.assertEqual(resp.status_code, 404, f"{who} {suffix}")

    def test_staff_sees_mixed_cluster(self):
        resp = _client(self.staff).get(
            f"{API}/entity-clusters/{self.mixed_cluster.pk}/"
        )
        self.assertEqual(resp.status_code, 200)


class DataSourceTest(AccessLayerFixture):
    def test_strangers_see_only_public_sources(self):
        for who, client in self.strangers().items():
            self.assert_clean(client.get(f"{API}/data_sources/"), who)
            for src in [*self.hidden_source.values(), self.source_a]:
                resp = client.get(f"{API}/data_sources/{src.pk}/")
                self.assertEqual(resp.status_code, 404, who)
                resp = client.get(f"{API}/data_sources/{src.pk}/manifest/")
                self.assertEqual(resp.status_code, 404, who)

    def test_query_param_cannot_widen_source_listing(self):
        for t in HIDDEN_TIERS:
            resp = _client().get(f"{API}/data_sources/?access_tier={t}")
            self.assert_clean(resp, t)

    def test_contributors_see_only_their_own_sources(self):
        a = _text(_client(self.alice).get(f"{API}/data_sources/"))
        self.assertIn(f"{LEAK}-source-A", a)
        self.assertNotIn(f"{LEAK}-source-B", a)
        self.assertNotIn(f"{LEAK}-source-restricted", a)

    def test_public_source_still_listed_and_staff_sees_all(self):
        self.assertIn("Zpub-source", _text(_client().get(f"{API}/data_sources/")))
        staff = _text(_client(self.staff).get(f"{API}/data_sources/"))
        for t in HIDDEN_TIERS:
            self.assertIn(f"{LEAK}-source-{t}", staff)


class UnknownTierTest(AccessLayerFixture):
    def test_unknown_tier_is_never_visible_to_non_staff(self):
        ent = self.hidden_deity["mystery"]
        for who, client in {**self.strangers(), "bob": _client(self.bob)}.items():
            self.assertEqual(client.get(f"{API}/deities/{ent.pk}/").status_code, 404)
        self.assertEqual(
            _client(self.staff).get(f"{API}/deities/{ent.pk}/").status_code, 200
        )


class EntityPageTest(AccessLayerFixture):
    """The public entity page (``/<domain>/<id>/page/``): header, signals, facts."""

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.page_structure = ArchitecturalStructure.objects.create(
            name="Zpub Page Structure",
            structure_type="Temple",
            architectural_style="Newar",
            existence_status="Extant",
            labels={"en": "Zpub Page Structure Alt", "ne": "Zpub नेपाली नाम", "fr": "Zpub Fr"},
            status="accepted",
        )
        cls.hidden_structure = ArchitecturalStructure.objects.create(
            name=f"{LEAK}-structure-hidden",
            structure_type="Temple",
            status="accepted",
            access_tier="restricted",
            contributor="carol",
        )
        cls.own_structure = ArchitecturalStructure.objects.create(
            name=f"{LEAK}-structure-own-A",
            structure_type="Temple",
            status="accepted",
            access_tier="restricted",
            contributor="alice",
        )
        cls.mystery_structure = ArchitecturalStructure.objects.create(
            name=f"{LEAK}-structure-mystery",
            structure_type="Temple",
            status="accepted",
            access_tier="mystery",
            contributor="carol",
        )

    def url(self, ent):
        return f"{API}/structures/{ent.pk}/page/"

    def sections(self, resp):
        return {s["type"]: s["data"] for s in resp.json()["sections"]}

    def test_anonymous_gets_header_signals_and_facts(self):
        resp = _client().get(self.url(self.page_structure))
        self.assertEqual(resp.status_code, 200, resp.content[:300])
        body = resp.json()
        self.assertEqual(body["domain"], "structure")
        secs = self.sections(resp)
        header = secs["header"]
        self.assertEqual(header["name"], "Zpub Page Structure")
        self.assertEqual(
            header["alternate_names"],
            [
                {"lang": "en", "dir": "ltr", "value": "Zpub Page Structure Alt"},
                {"lang": "ne", "dir": "ltr", "value": "Zpub नेपाली नाम"},
            ],
        )
        chip_values = {c["value"] for c in header["chips"]}
        self.assertIn("Extant", chip_values)
        self.assertEqual(
            [s["value"] for s in secs["signals"]["items"] if s["key"] == "vitality"],
            ["Extant"],
        )
        facts = {f["field"]: f["value"] for f in secs["facts"]["items"]}
        self.assertEqual(facts["existence_status"], "Extant")
        self.assertNotIn("last_known_existence_date", facts)  # empty facts omitted

    def test_anonymous_page_has_no_restricted_data(self):
        self.assert_clean(_client().get(self.url(self.page_structure)), "anonymous")

    def test_restricted_entity_is_404_for_strangers(self):
        for ent in (self.hidden_structure, self.own_structure, self.mystery_structure):
            for who, client in self.strangers().items():
                resp = client.get(self.url(ent))
                self.assertEqual(resp.status_code, 404, f"{who} {ent.name}")
                self.assertNotIn(LEAK, _text(resp))

    def test_contributor_sees_only_own_and_staff_sees_all(self):
        self.assertEqual(_client(self.alice).get(self.url(self.own_structure)).status_code, 200)
        self.assertEqual(_client(self.bob).get(self.url(self.own_structure)).status_code, 404)
        for ent in (self.hidden_structure, self.mystery_structure):
            self.assertEqual(_client(self.staff).get(self.url(ent)).status_code, 200)

    def test_facts_are_driven_by_the_pagemap_for_a_second_domain(self):
        from apps.cidoc_data.models import RitualEvent

        ritual = RitualEvent.objects.create(
            name="Zpub Ritual",
            ritual_type="NityaPuja",
            lunar_date_tithi="Purnima",
            status="accepted",
        )
        resp = _client().get(f"{API}/rituals/{ritual.pk}/page/")
        self.assertEqual(resp.status_code, 200)
        facts = {f["field"]: f["display"] for f in self.sections(resp)["facts"]["items"]}
        self.assertEqual(facts["lunar_date_tithi"], "Purnima")
        self.assertIn("Nitya Puja", facts["ritual_type"])

    def test_unknown_id_is_404(self):
        self.assertEqual(_client().get(f"{API}/structures/99999999/page/").status_code, 404)

    def test_cache_headers_are_private_and_vary_on_viewer(self):
        for ent, expected in ((self.page_structure, 200), (self.hidden_structure, 404)):
            resp = _client().get(self.url(ent))
            self.assertEqual(resp.status_code, expected)
            cache = resp["Cache-Control"]
            self.assertIn("private", cache)
            self.assertNotIn("public", cache)
            vary = {v.strip().lower() for v in resp["Vary"].split(",")}
            self.assertTrue({"authorization", "cookie"} <= vary, resp["Vary"])

    def test_domain_without_pagemap_still_returns_header(self):
        resp = _client().get(f"{API}/deities/{self.hub.pk}/page/")
        self.assertEqual(resp.status_code, 200)
        secs = self.sections(resp)
        self.assertEqual(secs["header"]["name"], "Zpub Hub Deity")
        self.assertNotIn("facts", secs)  # no facts configured: no hollow section

    def test_registering_a_section_adds_it_without_new_code_paths(self):
        from apps.cidoc_data import entity_page

        def build(entity, ctx):
            return {"hello": entity.name}

        entity_page.register_section(
            entity_page.SectionSpec(key="demo", domains={"structure"}, build=build)
        )
        entity_page.register_section(
            entity_page.SectionSpec(
                key="staff_demo", domains=None, build=build, min_tier="staff"
            )
        )
        self.addCleanup(entity_page.unregister_section, "demo")
        self.addCleanup(entity_page.unregister_section, "staff_demo")

        anon = self.sections(_client().get(self.url(self.page_structure)))
        self.assertEqual(anon["demo"], {"hello": "Zpub Page Structure"})
        self.assertNotIn("staff_demo", anon)  # below the section's minimum tier
        staff = self.sections(_client(self.staff).get(self.url(self.page_structure)))
        self.assertIn("staff_demo", staff)
        # applies-to-domain: not offered for a deity
        deity = self.sections(_client().get(f"{API}/deities/{self.hub.pk}/page/"))
        self.assertNotIn("demo", deity)

    def test_constants_live_in_one_config_module(self):
        from apps.cidoc_data import entity_page_config as cfg

        self.assertEqual(cfg.CAROUSEL_PREVIEW_SIZE, 10)
        self.assertEqual(cfg.SEE_ALL_PAGE_SIZE, 24)


# --------------------------------------------------------------------------
# Route coverage meta-test
# --------------------------------------------------------------------------

#: Every route/action on the data plane -> the test class that exercises it for
#: leaks, or ``"exempt: <reason>"``. Keys are ``<View class or function>`` for
#: plain views and ``<ViewSet>.<action>`` for viewset routes.
_ENTITY_VIEWSETS = [
    "HistoricalPeriodViewSet",
    "LocationViewSet",
    "PersonViewSet",
    "EventViewSet",
    "TraditionViewSet",
    "SourceViewSet",
    "DeityViewSet",
    "GuthiViewSet",
    "ArchitecturalStructureViewSet",
    "RitualEventViewSet",
    "FestivalViewSet",
    "ProductionViewSet",
    "ConsecrationViewSet",
    "EnshrinementViewSet",
    "TransferOfCustodyViewSet",
    "IconographicObjectViewSet",
    "MonumentViewSet",
    "KumariTenureViewSet",
    "KumariSelectionViewSet",
    "KumariRetirementViewSet",
    "SyncreticRelationshipViewSet",
    "CasteGroupViewSet",
    "CalendarSystemViewSet",
    "AssertionAwareStructureViewSet",
    "AssertionAwareRitualViewSet",
    "AssertionAwareDeityViewSet",
    "AssertionAwareGuthiViewSet",
    "HeritageObjectViewSet",
    "ManuscriptViewSet",
    "DocumentViewSet",
]
_WRITE_ACTIONS = ["create", "update", "partial_update", "destroy"]

ROUTE_COVERAGE: dict[str, str] = {}
for _vs in _ENTITY_VIEWSETS:
    # list/retrieve through the shared mixin; DeityViewSet + IconographicObject +
    # ArchitecturalStructure (via contribute/) are exercised directly, the rest
    # share ContributionFlowMixin.get_queryset (RetrieveAndListTest probe).
    ROUTE_COVERAGE[f"{_vs}.list"] = "RetrieveAndListTest"
    ROUTE_COVERAGE[f"{_vs}.retrieve"] = "RetrieveAndListTest"
    for _a in _WRITE_ACTIONS:
        ROUTE_COVERAGE[f"{_vs}.{_a}"] = "exempt: write; owner/staff permission class"

for _vs in _ENTITY_VIEWSETS:
    ROUTE_COVERAGE[f"{_vs}.page"] = "EntityPageTest"

ROUTE_COVERAGE.update(
    {
        "DataSourceViewSet.list": "DataSourceTest",
        "DataSourceViewSet.retrieve": "DataSourceTest",
        "DataSourceViewSet.manifest": "DataSourceTest",
        "DataSourceViewSet.create": "exempt: write",
        "DataSourceViewSet.update": "exempt: write",
        "DataSourceViewSet.partial_update": "exempt: write",
        "DataSourceViewSet.destroy": "exempt: write",
        "RelationshipPredicateViewSet.list": "exempt: controlled vocabulary, no entity data",
        "RelationshipPredicateViewSet.retrieve": "exempt: controlled vocabulary, no entity data",
        "HeritageAssertionViewSet.list": "AssertionTest",
        "HeritageAssertionViewSet.retrieve": "AssertionTest",
        "HeritageAssertionViewSet.create": "exempt: write",
        "HeritageAssertionViewSet.update": "exempt: write",
        "HeritageAssertionViewSet.partial_update": "exempt: write",
        "HeritageAssertionViewSet.destroy": "exempt: write",
        "EntityClusterViewSet.list": "IdentityTest",
        "EntityClusterViewSet.retrieve": "IdentityTest",
        "EntityClusterViewSet.members": "IdentityTest",
        "EntityClusterViewSet.audit": "IdentityTest",
        "EntityClusterViewSet.suggest_duplicates": "exempt: authenticated; reviewer tooling (see IdentityTest cluster rule)",
        "EntityClusterViewSet.suggest_external": "exempt: authenticated; external lookup only",
        "EntityClusterViewSet.conflict_check": "exempt: authenticated; reviewer tooling",
        "EntityClusterViewSet.create": "exempt: write",
        "EntityClusterViewSet.update": "exempt: write",
        "EntityClusterViewSet.partial_update": "exempt: write",
        "EntityClusterViewSet.destroy": "exempt: write",
        "EntityClusterViewSet.merge": "exempt: write",
        "EntityClusterViewSet.split": "exempt: write",
        "EntityClusterViewSet.lock": "exempt: write",
        "EntityClusterViewSet.unlock": "exempt: write",
        "IdentityCandidateViewSet.list": "exempt: reviewers only",
        "IdentityCandidateViewSet.retrieve": "exempt: reviewers only",
        "IdentityCandidateViewSet.resolve": "exempt: write",
        "PersonRevisionViewSet.list": "exempt: revision log, no tiered rows",
        "PersonRevisionViewSet.retrieve": "exempt: revision log, no tiered rows",
        "PersonRevisionViewSet.create": "exempt: write",
        "PersonRevisionViewSet.update": "exempt: write",
        "PersonRevisionViewSet.partial_update": "exempt: write",
        "PersonRevisionViewSet.destroy": "exempt: write",
        "EntityIdentitySummaryView": "IdentityTest",
        "OntologySchemaRegistryView": "exempt: schema only, no records",
        "SparqlProxyView": "exempt: RDF store (503 when unconfigured); CARE-filtered, see sparql tests note",
        "KnowledgeGraphStatsView": "exempt: RDF store aggregate counts of PUBLIC graph",
        "KnowledgeGraphNeighborhoodView": "exempt: RDF store, PUBLIC graph only (projection gate)",
        "KnowledgeGraphQueryView": "exempt: RDF store, PUBLIC graph only (projection gate)",
        "KnowledgeGraphGraphView": "exempt: RDF store; scope=all is staff-only",
        "public_records": "PublicCatalogLeakTest",
        "public_record": "PublicCatalogLeakTest",
        "public_record_relations": "PublicCatalogLeakTest",
        "public_record_related": "PublicCatalogLeakTest",
        "public_suggest": "PublicCatalogLeakTest",
        "public_record_ids": "PublicCatalogLeakTest",
        "dbpedia_candidates": "exempt: curators only (test_dbpedia: anonymous and ordinary user are refused)",
        "dbpedia_link": "exempt: write; curators only (test_dbpedia)",
        "AssistSuggestFieldView": "exempt: write-side authoring assist",
        "CidocRevertView": "exempt: write",
        "universal_search": "SearchAndDiscoveryTest",
        "public_discovery": "SearchAndDiscoveryTest",
        "public_featured": "SearchAndDiscoveryTest",
        "related_entities": "RelatedTest",
        "APIRootView": "exempt: link index",
        "PartnerInstitutionViewSet.list": "exempt: partner directory, no tiered rows",
        "PartnerInstitutionViewSet.retrieve": "exempt: partner directory, no tiered rows",
        "PartnerInstitutionViewSet.create": "exempt: write",
        "PartnerInstitutionViewSet.update": "exempt: write",
        "PartnerInstitutionViewSet.partial_update": "exempt: write",
        "PartnerInstitutionViewSet.destroy": "exempt: write",
        "CARESparqlProxyView": "exempt: RDF store; CARE tier filter injected",
        "LodResourceView": "exempt: RDF store, PUBLIC graph only (projection gate)",
        "VoidDatasetView": "exempt: dataset description, no records",
        "chat_completion": "exempt: assistant corpus is the published catalog (test_public_surface_visibility)",
        "chat_context": "exempt: same retrieval as chat_completion, published catalog only",
    }
)

#: Route prefixes the meta-test inspects, and prefixes proven not to serve
#: CIDOC entity data. A new top-level prefix in neither list fails the test.
DATA_PLANE_PREFIXES = (
    "api/v1/cidoc/",
    "cidoc/",
    "api/v1/graph/",
    "graph/",
    "api/v1/lod/",
    "lod/",
    "api/v1/sparql/",
    "sparql/",
    "api/v1/assistant/",
)
NON_ENTITY_PREFIXES = (
    "admin/",
    "health/",
    "schema/",
    "^docs",
    "redoc/",
    "metrics",
    "data/",  # heritage_data workflow wrappers (CulturalEntity); no access_tier
    "api/v1/data/",
    # Story mode reads only through public_catalog (published, care-label free);
    # its routes are listed with anonymous and forbidden cases in
    # apps/stories/tests/test_hardening.py (ROUTE_COVERAGE, LibraryAccessTest).
    "api/v1/stories/",
    # Translation suggestions resolve their target only through public_catalog
    # (published, public-tier rows) and decisions need a privileged curator;
    # see apps/translation_review/tests/test_suggestions.py.
    "api/v1/translations/",
    # Curated text files, no CIDOC rows; anonymous and forbidden cases are in
    # apps/cases/tests.py (CaseAccessTest).
    "api/v1/cases/",
    "auth/",
    "api/user/",
    "api/token/",
    "api/dev/",
    "user/",
    "^$",
)


class PublicCatalogLeakTest(AccessLayerFixture):
    """The landing site's public catalog: published rows, accepted claims only."""

    def test_list_is_clean_for_strangers(self):
        for who, client in self.strangers().items():
            self.assert_clean(
                client.get(f"{API}/public/records/?page_size=60"), who
            )

    def test_record_is_clean_and_hidden_rows_are_404(self):
        for who, client in self.strangers().items():
            self.assert_clean(
                client.get(f"{API}/public/records/hg-deity-{self.hub.pk}/"), who
            )
            for t in HIDDEN_TIERS:
                pk = self.hidden_deity[t].pk
                resp = client.get(f"{API}/public/records/hg-deity-{pk}/")
                self.assertEqual(resp.status_code, 404, f"{who} {t}")

    def test_relation_pages_are_clean_and_hidden_rows_are_404(self):
        for who, client in self.strangers().items():
            self.assert_clean(
                client.get(
                    f"{API}/public/records/hg-deity-{self.hub.pk}/relations/?page_size=100"
                ),
                who,
            )
            for t in HIDDEN_TIERS:
                pk = self.hidden_deity[t].pk
                resp = client.get(f"{API}/public/records/hg-deity-{pk}/relations/")
                self.assertEqual(resp.status_code, 404, f"{who} {t}")

    def test_related_records_are_clean_and_hidden_rows_are_404(self):
        for who, client in self.strangers().items():
            self.assert_clean(
                client.get(f"{API}/public/records/hg-deity-{self.hub.pk}/related/"),
                who,
            )
            for t in HIDDEN_TIERS:
                pk = self.hidden_deity[t].pk
                resp = client.get(f"{API}/public/records/hg-deity-{pk}/related/")
                self.assertEqual(resp.status_code, 404, f"{who} {t}")

    def test_filters_facets_and_map_are_clean_for_strangers(self):
        url = f"{API}/public/records/"
        for who, client in self.strangers().items():
            for params in (
                {"facets": 1, "map": 1},
                {"facets": 1, "map": 1, "deity": f"hg-deity-{self.hub.pk}"},
            ):
                self.assert_clean(client.get(url, params), who)
            for t in HIDDEN_TIERS:
                resp = client.get(url, {"deity": f"hg-deity-{self.hidden_deity[t].pk}"})
                self.assertEqual(resp.status_code, 400, f"{who} {t}")

    def test_the_id_list_names_no_hidden_row(self):
        for who, client in self.strangers().items():
            body = client.get(f"{API}/public/record-ids/", {"category": "deities"}).json()
            listed = {row["id"] for row in body["ids"]}
            self.assertIn(f"hg-deity-{self.hub.pk}", listed, who)
            for t in HIDDEN_TIERS:
                self.assertNotIn(f"hg-deity-{self.hidden_deity[t].pk}", listed, f"{who} {t}")

    def test_suggest_is_clean_and_never_offers_hidden_rows(self):
        for who, client in self.strangers().items():
            self.assert_clean(
                client.get(f"{API}/public/suggest/", {"q": self.hub.name[:3]}), who
            )
            for t in HIDDEN_TIERS:
                name = self.hidden_deity[t].name
                resp = client.get(f"{API}/public/suggest/", {"q": name})
                offered = [r["name"] for r in resp.json()["results"]]
                self.assertNotIn(name, offered, f"{who} {t}")


def _walk(patterns, prefix=""):
    for p in patterns:
        if isinstance(p, URLResolver):
            yield from _walk(p.url_patterns, prefix + str(p.pattern))
        elif isinstance(p, URLPattern):
            yield prefix + str(p.pattern), p.callback


def _route_keys():
    keys: dict[str, set[str]] = {}
    unknown_prefixes = set()
    for route, cb in _walk(get_resolver().url_patterns):
        if not route.startswith(DATA_PLANE_PREFIXES):
            if not route.startswith(NON_ENTITY_PREFIXES):
                unknown_prefixes.add(route)
            continue
        cls = getattr(cb, "cls", None) or getattr(cb, "view_class", None)
        actions = getattr(cb, "actions", None)
        if cls is not None and actions:
            for action_name in actions.values():
                keys.setdefault(f"{cls.__name__}.{action_name}", set()).add(route)
        elif cls is not None:
            keys.setdefault(cls.__name__, set()).add(route)
        else:
            keys.setdefault(getattr(cb, "__name__", repr(cb)), set()).add(route)
    return keys, unknown_prefixes


class RouteCoverageMetaTest(APITestCase):
    def test_every_data_plane_route_and_action_is_covered_or_exempted(self):
        keys, unknown_prefixes = _route_keys()
        uncovered = sorted(set(keys) - set(ROUTE_COVERAGE))
        self.assertEqual(
            uncovered,
            [],
            "Routes/actions with no leak coverage or explicit exemption: "
            f"{uncovered}. Add a case to test_access_layer.py and list it in "
            "ROUTE_COVERAGE.",
        )
        self.assertEqual(
            sorted(unknown_prefixes),
            [],
            "Unclassified route prefixes (add to DATA_PLANE_PREFIXES or "
            "NON_ENTITY_PREFIXES).",
        )

    def test_coverage_table_has_no_stale_entries_and_names_real_tests(self):
        keys, _ = _route_keys()
        stale = sorted(set(ROUTE_COVERAGE) - set(keys))
        self.assertEqual(
            stale, [], f"ROUTE_COVERAGE lists routes that no longer exist: {stale}"
        )
        import sys

        module = sys.modules[__name__]
        for key, how in ROUTE_COVERAGE.items():
            if how.startswith("exempt:"):
                self.assertGreater(len(how), len("exempt: ") + 3, key)
            else:
                self.assertTrue(
                    hasattr(module, how), f"{key} names missing test class {how}"
                )
