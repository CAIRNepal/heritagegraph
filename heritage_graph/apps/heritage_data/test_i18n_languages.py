"""Interface languages come from the language registry (ADR 0003)."""

from django.test import SimpleTestCase
from django.urls import reverse
from rest_framework.test import APIClient


class LocaleInfoTest(SimpleTestCase):
    def _get(self, **params):
        return APIClient().get(reverse("locale-info"), params).json()

    def test_lists_english_turkish_and_frozen_nepali(self):
        body = self._get()
        codes = {loc["code"]: loc for loc in body["available_locales"]}
        self.assertEqual(set(codes), {"en", "tr", "ne"})
        self.assertFalse(codes["tr"]["frozen"])
        self.assertTrue(codes["ne"]["frozen"])
        self.assertEqual(codes["tr"]["dir"], "ltr")

    def test_turkish_is_accepted_and_unknown_falls_back_to_english(self):
        self.assertEqual(self._get(lang="tr")["locale"], "tr")
        self.assertEqual(self._get(lang="TR")["locale"], "tr")
        self.assertEqual(self._get(lang="ota")["locale"], "en")  # content language only
        self.assertEqual(self._get(lang="xx")["locale"], "en")
