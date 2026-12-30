"""HTTP contract of the landing site's catalog API (``/cidoc/public/records/``).

Seams: anonymous GET of the list and the record. What matters to a visitor:
records resolve by Wikidata QID, unpublished and non-public records never
appear (in lists, by reference, or as a relation), and every record states its
ontology class and the evidence behind it.
"""

from apps.cidoc_data.models import (
    ArchitecturalStructure,
    Deity,
    HeritageAssertion,
    LodExternalIdentity,
    Person,
)
from apps.search import indexing
from datetime import timedelta

from django.contrib.contenttypes.models import ContentType
from django.utils import timezone
from rest_framework.test import APITestCase

LIST = "/api/v1/cidoc/public/records/"
WD = "http://www.wikidata.org/entity/"
IMG = "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Temple.jpg/1920px-Temple.jpg"


def link_qid(obj, qid):
    LodExternalIdentity.objects.create(
        external_iri=WD + qid,
        content_type=ContentType.objects.get_for_model(obj, for_concrete_model=True),
        object_id=str(obj.pk),
    )


def relate(subject, obj, code="dedicated_to"):
    return HeritageAssertion.objects.create(
        content_type=ContentType.objects.get_for_model(
            subject, for_concrete_model=True
        ),
        object_id=subject.pk,
        object_content_type=ContentType.objects.get_for_model(
            obj, for_concrete_model=True
        ),
        object_object_id=obj.pk,
        asserted_property=f"relationship.{code}",
        reconciliation_status="accepted",
        confidence="likely",
        source_citation="Test citation",
    )


class PublicCatalogTest(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.temple = ArchitecturalStructure.objects.create(
            name="Test Temple",
            structure_type="temple",
            construction_date="0325",
            description="An old temple.",
            status="accepted",
            labels={"en": "Test Temple", "ne": "परीक्षण मन्दिर"},
            media=[
                {
                    "url": IMG,
                    "license": "CC BY-SA 4.0",
                    "artist": "A. Photographer",
                    "descriptionUrl": "https://commons.wikimedia.org/wiki/File:Temple.jpg",
                },
                {"url": "http://insecure.example/x.jpg"},
            ],
        )
        link_qid(cls.temple, "Q123456")
        cls.deity = Deity.objects.create(name="Test Deity", status="accepted")
        cls.local_only = Person.objects.create(name="Local Person", status="accepted")
        cls.draft = ArchitecturalStructure.objects.create(
            name="Draft Temple", structure_type="temple", status="draft"
        )
        link_qid(cls.draft, "Q999")
        cls.restricted = Deity.objects.create(
            name="Secret Deity", status="accepted", access_tier="restricted"
        )
        relate(cls.temple, cls.deity)
        relate(cls.temple, cls.restricted)

    def get(self, path):
        return self.client.get(path)

    def test_record_resolves_by_wikidata_id(self):
        r = self.get(f"{LIST}Q123456/")
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertEqual(body["id"], "Q123456")
        self.assertEqual(body["wikidata_id"], "Q123456")
        self.assertEqual(body["name_ne"], "परीक्षण मन्दिर")
        self.assertEqual(
            body["external_ids"]["wikidata"], "https://www.wikidata.org/wiki/Q123456"
        )

    def test_record_without_wikidata_gets_a_local_reference(self):
        listed = self.get(f"{LIST}?category=persons").json()["results"]
        self.assertEqual(listed[0]["id"], f"hg-person-{self.local_only.pk}")
        self.assertIsNone(listed[0]["wikidata_id"])
        self.assertEqual(self.get(f"{LIST}{listed[0]['id']}/").status_code, 200)

    def test_record_states_its_ontology_class_and_evidence(self):
        body = self.get(f"{LIST}Q123456/").json()
        self.assertEqual(body["ontology"]["crm_label"], "E22 Human-Made Object")
        self.assertTrue(
            body["ontology"]["class_iri"].endswith("ArchitecturalStructure")
        )
        self.assertIn({"label": "Built", "value": "325"}, body["facts"])
        self.assertIn({"label": "Type", "value": "Temple"}, body["facts"])

    def test_only_secure_images_with_credit_are_returned(self):
        media = self.get(f"{LIST}Q123456/").json()["media"]
        self.assertEqual(len(media), 1)
        self.assertEqual(media[0]["license"], "CC BY-SA 4.0")
        self.assertEqual(media[0]["artist"], "A. Photographer")
        self.assertIn("/500px-", media[0]["thumb_url"])

    def test_unpublished_and_restricted_records_are_not_found(self):
        self.assertEqual(self.get(f"{LIST}Q999/").status_code, 404)
        self.assertEqual(
            self.get(f"{LIST}hg-deity-{self.restricted.pk}/").status_code, 404
        )

    def test_unpublished_and_restricted_records_are_not_listed(self):
        names = {r["name"] for r in self.get(LIST).json()["results"]}
        self.assertIn("Test Temple", names)
        self.assertNotIn("Draft Temple", names)
        self.assertNotIn("Secret Deity", names)

    def test_relations_skip_hidden_ends_and_label_direction(self):
        rels = self.get(f"{LIST}Q123456/").json()["relations"]
        self.assertEqual([r["target"]["name"] for r in rels], ["Test Deity"])
        self.assertEqual(rels[0]["label"], "Dedicated to")
        self.assertEqual(rels[0]["predicate"], "dedicated_to")
        back = self.get(f"{LIST}hg-deity-{self.deity.pk}/").json()["relations"]
        self.assertEqual(back[0]["direction"], "in")
        self.assertEqual(back[0]["target"]["id"], "Q123456")

    def test_relation_end_carries_its_date(self):
        back = self.get(f"{LIST}hg-deity-{self.deity.pk}/").json()["relations"]
        target = back[0]["target"]
        self.assertEqual(target["date_label"], "Built")
        self.assertTrue(target["date"])  # formatted construction_date of the temple
        fwd = self.get(f"{LIST}Q123456/").json()["relations"][0]["target"]
        self.assertEqual((fwd["date"], fwd["date_label"]), ("", ""))  # undated deity

    def test_recent_sort_merges_kinds_by_creation_time(self):
        # auto_now_add can tie on coarse clocks, so state the order explicitly.
        base = timezone.now()
        for offset, obj in enumerate((self.temple, self.deity, self.local_only)):
            type(obj).objects.filter(pk=obj.pk).update(
                created_at=base + timedelta(minutes=offset)
            )
        rows = self.get(f"{LIST}?sort=recent&page_size=60").json()["results"]
        names = [r["name"] for r in rows]
        # local_only (a Person) was created after the temple and the deity.
        self.assertLess(names.index("Local Person"), names.index("Test Temple"))
        self.assertLess(names.index("Test Deity"), names.index("Test Temple"))

    def test_names_that_do_not_start_with_a_letter_come_last(self):
        for name in ("(unnamed record)", '"T" plan', "12 Numbered", "\u0130stanbul", "Zeta"):
            ArchitecturalStructure.objects.create(name=name, status="accepted")
        rows = self.get(f"{LIST}?category=monuments&page_size=60").json()["results"]
        names = [r["name"] for r in rows]
        self.assertEqual(names[-3:], ['"T" plan', "(unnamed record)", "12 Numbered"])
        # Each page is cut in the same order as the whole list.
        paged = [
            self.get(f"{LIST}?category=monuments&page_size=1&page={i + 1}").json()["results"][0]["name"]
            for i in range(len(names))
        ]
        self.assertEqual(paged, names)

    def test_facets_and_filters_follow_the_country(self):
        for name, place, country in (
            ("A Hamam", "Fatih", "TR"), ("B Hamam", "Fatih", "TR"), ("A Stupa", "Patan", "NP"),
        ):  # fmt: skip
            ArchitecturalStructure.objects.create(
                name=name, location_name=place, country=country, status="accepted"
            )
        indexing.reindex()
        body = self.get(f"{LIST}?country=TR&facets=1").json()
        self.assertEqual(body["facets"]["place"], [{"place": "Fatih", "count": 2}])
        body = self.get(f"{LIST}?country=NP&facets=1&q=stupa").json()
        self.assertEqual(body["facets"]["place"], [{"place": "Patan", "count": 1}])
        body = self.get(f"{LIST}?country=TR&place=Fatih&facets=1").json()
        self.assertEqual((body["total"], len(body["results"])), (2, 2))
        both = self.get(f"{LIST}?facets=1").json()["facets"]["place"]
        self.assertEqual({p["place"] for p in both}, {"Fatih", "Patan"})

    def test_cards_carry_the_local_reference(self):
        row = next(
            r
            for r in self.get(f"{LIST}?q=temple").json()["results"]
            if r["name"] == "Test Temple"
        )
        self.assertEqual(row["id"], "Q123456")
        self.assertEqual(row["ref"], f"hg-structure-{self.temple.pk}")

    def test_search_and_category_counts(self):
        body = self.get(f"{LIST}?q=temple").json()
        self.assertEqual(body["counts"]["monuments"], 1)
        self.assertEqual(body["counts"]["deities"], 0)
        self.assertEqual(body["total"], 1)
        only = self.get(f"{LIST}?category=deities").json()
        self.assertEqual([r["name"] for r in only["results"]], ["Test Deity"])

    def test_has_image_filter(self):
        names = {r["name"] for r in self.get(f"{LIST}?has_image=1").json()["results"]}
        self.assertEqual(names, {"Test Temple"})

    def test_pagination(self):
        page1 = self.get(f"{LIST}?page_size=1&page=1").json()
        page2 = self.get(f"{LIST}?page_size=1&page=2").json()
        self.assertEqual(page1["total"], 3)
        self.assertEqual(page1["total_pages"], 3)
        self.assertNotEqual(page1["results"][0]["id"], page2["results"][0]["id"])

    def test_bad_input_is_a_400_not_a_500(self):
        for qs in ("category=nope", "page=abc", "sort=hot", "page=99999&page_size=60"):
            self.assertEqual(self.get(f"{LIST}?{qs}").status_code, 400, qs)

    def test_unknown_references_are_404(self):
        for ref in ("Q1", "hg-structure-99999", "hg-nothing-1", "not a ref", "Q12abc"):
            self.assertEqual(self.get(f"{LIST}{ref}/").status_code, 404, ref)


class PublicCatalogLanguageTest(APITestCase):
    """The record states its own language and any published translations (ADR 0003)."""

    @classmethod
    def setUpTestData(cls):
        cls.ota = Deity.objects.create(
            name="Ayasofya",
            status="accepted",
            content_language="ota",
            description="Ottoman inscription text",
            translations={
                "description": {"tr": "Osmanlica yazit", "xx": "unregistered", "en": " "},
                "name": {"tr": "never exposed"},
                "bogus_slot": {"tr": "never exposed"},
            },
        )
        cls.plain = Deity.objects.create(name="Plain", status="accepted")

    def test_record_states_content_language_and_clean_translations(self):
        body = self.client.get(f"{LIST}hg-deity-{self.ota.pk}/").json()
        self.assertEqual(body["content_language"], "ota")
        self.assertEqual(body["translations"], {"description": {"tr": "Osmanlica yazit"}})

    def test_cards_carry_content_language(self):
        cards = self.client.get(f"{LIST}?category=deities").json()["results"]
        by_name = {c["name"]: c for c in cards}
        self.assertEqual(by_name["Ayasofya"]["content_language"], "ota")
        self.assertEqual(by_name["Plain"]["content_language"], "")

    def test_narrative_is_offered_in_each_translated_language(self):
        body = self.client.get(f"{LIST}hg-deity-{self.ota.pk}/").json()
        self.assertEqual(body["paragraphs"], ["Ottoman inscription text"])
        self.assertEqual(
            body["paragraphs_by_language"],
            {"tr": [{"text": "Osmanlica yazit", "lang": "tr"}]},
        )

    def test_record_without_language_has_empty_defaults(self):
        body = self.client.get(f"{LIST}hg-deity-{self.plain.pk}/").json()
        self.assertEqual(body["content_language"], "")
        self.assertEqual(body["translations"], {})
        self.assertEqual(body["paragraphs_by_language"], {})


class PublicCatalogLicenceTest(APITestCase):
    def test_record_without_data_source_licence_keeps_the_default_line(self):
        obj = Deity.objects.create(name="Plain Deity", status="accepted")
        r = self.client.get(f"{LIST}hg-deity-{obj.pk}/")
        self.assertEqual(
            r.json()["license"],
            "Record data: CC BY 4.0 (CAIR-Nepal). Images carry their own licences.",
        )

    def test_record_shows_the_licence_of_its_data_source(self):
        from apps.cidoc_data.models import DataSource

        src = DataSource.objects.create(
            name="Survey",
            source_type="field_survey",
            datacite_publisher="Some Museum",
            license_iri="https://creativecommons.org/publicdomain/zero/1.0/",
        )
        obj = Deity.objects.create(name="Licensed Deity", status="accepted", source=src)
        text = self.client.get(f"{LIST}hg-deity-{obj.pk}/").json()["license"]
        self.assertIn("CC0 1.0", text)
        self.assertIn("Some Museum", text)
        self.assertNotIn("CAIR-Nepal", text)


class PublicCatalogCountryTest(APITestCase):
    @classmethod
    def setUpTestData(cls):
        ArchitecturalStructure.objects.create(
            name="Kathmandu Stupa", status="accepted", country="NP"
        )
        ArchitecturalStructure.objects.create(
            name="Pokhara Temple", status="accepted", country="NP"
        )
        ArchitecturalStructure.objects.create(
            name="Hagia Sophia", status="accepted", country="TR"
        )
        ArchitecturalStructure.objects.create(
            name="Unlabelled", status="accepted", country=""
        )
        Deity.objects.create(name="Turkish Deity", status="accepted", country="TR")
        ArchitecturalStructure.objects.create(
            name="Hidden Draft", status="draft", country="TR"
        )

    def test_countries_counts_published_records_only(self):
        body = self.client.get(LIST).json()
        self.assertEqual(body["countries"], {"NP": 2, "TR": 2})
        self.assertEqual(
            body["country_categories"],
            {"NP": {"monuments": 2}, "TR": {"monuments": 1, "deities": 1}},
        )

    def test_country_filter_narrows_results_and_totals(self):
        body = self.client.get(f"{LIST}?country=tr").json()
        names = {r["name"] for r in body["results"]}
        self.assertEqual(names, {"Hagia Sophia", "Turkish Deity"})
        self.assertEqual(body["total"], 2)
        self.assertEqual({r["country"] for r in body["results"]}, {"TR"})

    def test_country_counts_ignore_the_country_filter(self):
        body = self.client.get(f"{LIST}?country=NP&category=monuments").json()
        self.assertEqual(body["countries"], {"NP": 2, "TR": 1})

    def test_bad_country_is_a_400(self):
        for value in ("nepal", "N1", "N"):
            self.assertEqual(self.client.get(f"{LIST}?country={value}").status_code, 400)
