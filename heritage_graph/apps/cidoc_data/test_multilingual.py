"""Multilingual record content: registry, validation and RDF projection (ADR 0003)."""

import languages
from django.test import SimpleTestCase, override_settings

from .models import Festival, Location
from .rdf_entity_projection import _language_labels, build_entity_projection
from .serializers import FestivalSerializer
from .translations import clean_label_map, clean_translations, translatable_fields

NOTE = "http://www.cidoc-crm.org/cidoc-crm/P3_has_note"


class LanguageRegistryTest(SimpleTestCase):
    def test_lookup_is_case_insensitive_and_falls_back_to_primary_tag(self):
        self.assertEqual(languages.get("NE").code, "ne")
        self.assertEqual(languages.get("ota-latn").code, "ota-Latn")
        self.assertEqual(languages.get("tr-TR").code, "tr")
        self.assertIsNone(languages.get("xx"))

    def test_turkish_and_nepali_are_content_languages(self):
        codes = languages.content_codes()
        for code in ("en", "ne", "tr", "ota", "new"):
            self.assertIn(code, codes)

    def test_interface_languages_keep_nepali_frozen(self):
        self.assertEqual(languages.interface_codes(include_frozen=False), ("en", "tr"))
        self.assertIn("ne", languages.interface_codes())

    def test_ottoman_is_right_to_left(self):
        self.assertEqual(languages.direction("ota"), "rtl")
        self.assertEqual(languages.direction("ota-Latn"), "ltr")
        self.assertEqual(languages.direction("unknown"), "ltr")

    def test_script_must_match_for_non_latin_languages(self):
        self.assertTrue(languages.script_matches("ne", "इन्द्रजात्रा"))
        self.assertFalse(languages.script_matches("ne", "gaijatra"))
        self.assertTrue(languages.script_matches("ota", "آیاصوفیه"))
        self.assertFalse(languages.script_matches("ota", "Ayasofya"))
        self.assertTrue(languages.script_matches("tr", "Ayasofya"))

    def test_pick_follows_preference_then_default(self):
        names = {"ne": "इन्द्रजात्रा", "en": "Indra Jatra"}
        self.assertEqual(languages.pick(names, ["tr", "ne"]), ("ne", "इन्द्रजात्रा"))
        self.assertEqual(languages.pick(names, ["tr"]), ("en", "Indra Jatra"))
        self.assertIsNone(languages.pick({}, ["en"]))


class LabelMapValidationTest(SimpleTestCase):
    def test_accepts_registered_languages_and_drops_blanks(self):
        cleaned, errors = clean_label_map({"en": " Hagia Sophia ", "TR": "Ayasofya", "ne": ""})
        self.assertEqual(errors, {})
        self.assertEqual(cleaned, {"en": "Hagia Sophia", "tr": "Ayasofya"})

    def test_refuses_unknown_tags_and_wrong_script(self):
        cleaned, errors = clean_label_map({"xx": "?", "ne": "gaijatra", "ota": "آیاصوفیه"})
        self.assertEqual(cleaned, {"ota": "آیاصوفیه"})
        self.assertIn("xx", errors)
        self.assertIn("ne", errors)


class TranslationsValidationTest(SimpleTestCase):
    def test_translatable_fields_come_from_the_ontology(self):
        fields = translatable_fields(Festival)
        self.assertIn("note", fields)
        self.assertIn("route_description", fields)
        self.assertNotIn("name", fields)  # other-language names are `labels`

    def test_refuses_name_and_untranslatable_slots(self):
        cleaned, errors = clean_translations(
            Festival,
            {"note": {"tr": "Araba çekilir"}, "name": {"tr": "x"}, "status": {"tr": "x"}},
        )
        self.assertEqual(cleaned, {"note": {"tr": "Araba çekilir"}})
        self.assertEqual(set(errors), {"name", "status"})

    def test_serializer_validates_language_fields(self):
        s = FestivalSerializer()
        self.assertEqual(s.validate_content_language("TR"), "tr")
        self.assertEqual(s.validate_content_language(""), "")
        self.assertEqual(
            s.validate_translations({"note": {"ne": "रथ तानिन्छ"}}), {"note": {"ne": "रथ तानिन्छ"}}
        )
        from rest_framework.exceptions import ValidationError

        with self.assertRaises(ValidationError):
            s.validate_content_language("xx")
        with self.assertRaises(ValidationError):
            s.validate_translations({"note": {"ne": "ratha"}})
        with self.assertRaises(ValidationError):
            s.validate_labels({"klingon": "x"})


@override_settings(RDF_DEFAULT_LANGUAGE="ne-Latn")
class ProjectionTest(SimpleTestCase):
    def _note_literals(self, instance):
        entry = {
            "fields": [
                {"key": "note", "slot_uri": "crm:P3_has_note", "type": "text", "translatable": True},
            ]
        }
        triples, _ = build_entity_projection(
            subject_uri="https://example.org/r/1",
            label_text="",
            instance=instance,
            registry_class_entry=entry,
            resource_uri_fn=lambda o: "https://example.org/r/x",
        )
        return sorted(t.literal for t in triples if t.pred == NOTE)

    def test_note_and_its_translations_are_language_tagged(self):
        fest = Festival(
            name="Indra Jatra",
            note="The chariot is pulled",
            content_language="en",
            translations={"note": {"tr": "Araba çekilir", "ne": "रथ तानिन्छ", "en": "dup"}},
        )
        self.assertEqual(
            self._note_literals(fest),
            sorted(
                [
                    ("The chariot is pulled", "@en"),
                    ("Araba çekilir", "@tr"),
                    ("रथ तानिन्छ", "@ne"),
                ]
            ),
        )

    def test_note_without_a_stated_language_stays_plain(self):
        fest = Festival(name="x", note="A note")
        self.assertEqual(self._note_literals(fest), [("A note", "")])

    def test_main_label_takes_content_language_then_default(self):
        loc = Location(name="Ayasofya", content_language="tr", labels={"en": "Hagia Sophia"})
        main, others = _language_labels(loc, "Ayasofya")
        self.assertEqual(main, ("Ayasofya", "@tr"))
        self.assertEqual(others, [("Hagia Sophia", "@en")])

        bare = Location(name="Pashupati")
        self.assertEqual(_language_labels(bare, "Pashupati")[0], ("Pashupati", "@ne-Latn"))

    def test_label_matching_a_labels_entry_takes_that_tag(self):
        loc = Location(name="Hagia Sophia", content_language="tr", labels={"en": "Hagia Sophia"})
        self.assertEqual(_language_labels(loc, "Hagia Sophia")[0], ("Hagia Sophia", "@en"))
