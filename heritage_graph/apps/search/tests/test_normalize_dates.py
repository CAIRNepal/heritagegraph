from apps.search.dates import PERIOD_BY_KEY, combine, parse_years
from apps.search.normalize import clean_query, normalize, tokens
from django.test import SimpleTestCase


class NormalizeTest(SimpleTestCase):
    def test_casefold_and_whitespace(self):
        self.assertEqual(normalize("  Pashupati   NATH "), "pashupati nath")

    def test_strips_latin_accents(self):
        self.assertEqual(normalize("Pāṭan"), "patan")
        self.assertEqual(normalize("Kraków"), "krakow")

    def test_turkish_names_meet_an_english_keyboard(self):
        self.assertEqual(normalize("İstanbul"), "istanbul")
        self.assertEqual(normalize("Aydın Kapısı"), "aydin kapisi")

    def test_devanagari_is_left_intact(self):
        word = "इन्द्रजात्रा"
        self.assertEqual(normalize(word), word)

    def test_turkish_i_variants_meet(self):
        for text in ["İstanbul", "ISTANBUL", "ıstanbul", "istanbul"]:
            self.assertEqual(normalize(text), "istanbul")
        self.assertEqual(normalize("Şişli Ağaç"), "sisli agac")

    def test_arabic_script_folds_marks_and_letter_variants(self):
        # Vowelled and unvowelled Ottoman spellings meet; Arabic yeh/kaf become Persian forms.
        self.assertEqual(normalize("أَيَاصُوفْيَا"), normalize("ایاصوفیا"))
        self.assertEqual(normalize("كتاب"), "کتاب")
        self.assertEqual(normalize("كـتـاب"), "کتاب")  # tatweel

    def test_devanagari_drops_only_nukta_and_joiners(self):
        self.assertEqual(normalize("कि\u093cला"), "किला")
        self.assertEqual(normalize("क्\u200dष"), "क्ष")

    def test_native_digits_become_ascii(self):
        self.assertEqual(normalize("١٢٣ ۴۵ ९८"), "123 45 98")

    def test_idempotent(self):
        for text in ["Pāṭan Durbar", "  A  b ", "पाटन", "İstanbul", "أَيَاصُوفْيَا"]:
            self.assertEqual(normalize(normalize(text)), normalize(text))

    def test_empty_and_none(self):
        self.assertEqual(normalize(None), "")
        self.assertEqual(normalize(""), "")

    def test_clean_query_bounds_length(self):
        self.assertEqual(len(clean_query("a" * 500)), 80)

    def test_tokens(self):
        self.assertEqual(tokens("Pāṭan, Durbar-Square!"), ["patan", "durbar", "square"])


class ParseYearsTest(SimpleTestCase):
    def test_plain_years_and_precision(self):
        self.assertEqual(parse_years("1637"), (1637, 1637))
        self.assertEqual(parse_years("1637-05"), (1637, 1637))
        self.assertEqual(parse_years("1637-05-12"), (1637, 1637))

    def test_approximate_widens(self):
        self.assertEqual(parse_years("1637?"), (1632, 1642))
        self.assertEqual(parse_years("~1637"), (1632, 1642))
        self.assertEqual(parse_years("c. 1500"), (1495, 1505))

    def test_masked_years(self):
        self.assertEqual(parse_years("16XX"), (1600, 1699))
        self.assertEqual(parse_years("163X"), (1630, 1639))

    def test_intervals(self):
        self.assertEqual(parse_years("1600/1650"), (1600, 1650))
        self.assertEqual(parse_years("1600-1650"), (1600, 1650))
        self.assertEqual(parse_years("1500 to 1600"), (1500, 1600))

    def test_bce_and_negative(self):
        self.assertEqual(parse_years("-0250"), (-250, -250))
        self.assertEqual(parse_years("c. 1500 BCE"), (-1505, -1495))
        self.assertEqual(parse_years("250 BCE"), (-250, -250))

    def test_centuries(self):
        self.assertEqual(parse_years("12th century"), (1101, 1200))
        self.assertEqual(parse_years("5th century BCE"), (-500, -401))

    def test_unreadable_returns_none(self):
        for text in ["", None, "unknown", "Mon 3 Jan", "99999", "a/b/c", "x" * 100]:
            self.assertIsNone(parse_years(text), text)

    def test_start_never_after_end(self):
        for text in [
            "1637",
            "16XX",
            "1600/1650",
            "c. 1500 BCE",
            "12th century",
            "1650/1600",
        ]:
            start, end = parse_years(text)
            self.assertLessEqual(start, end, text)

    def test_combine(self):
        self.assertEqual(combine([(1723, 1723), (1775, 1775)]), (1723, 1775))
        self.assertIsNone(combine([]))

    def test_periods_cover_without_gaps(self):
        spans = sorted(PERIOD_BY_KEY.values())
        for (_, hi), (lo, _) in zip(spans, spans[1:]):
            self.assertEqual(hi + 1, lo)
