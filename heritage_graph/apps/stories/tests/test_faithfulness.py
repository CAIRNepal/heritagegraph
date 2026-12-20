# ruff: noqa: E501  (long literal sentences are the test data)
"""Tradition, attribution, disagreement and dates (spec 010 D3 to D6)."""

from apps.cidoc_data import public_catalog as pc
from apps.cidoc_data.models import (
    ArchitecturalStructure,
    DataSource,
    HeritageAssertion,
    Person,
)
from apps.stories import narrate, packet, plan, template
from apps.stories.validator import check_chapter
from django.contrib.contenttypes.models import ContentType
from rest_framework.test import APITestCase


def _fact(i, p="commissioned_by", **extra):
    base = {
        "id": f"f{i}",
        "s": "hg-monument-1",
        "p": p,
        "dir": "out",
        "o": "",
        "o_label": "",
        "o_class": "",
        "when": "",
        "confidence": "certain",
        "sources": [],
    }
    return {**base, **extra}


def _packet(*facts):
    return {
        "subject": {
            "ref": "hg-monument-1",
            "label": "Nyatapola",
            "class": "Monument",
            "category": "monuments",
            "image": "",
        },
        "facts": list(facts),
        "sources": [],
    }


def _check(pk, text, *ids):
    return check_chapter(
        {"title": "t", "sentences": [{"text": text, "facts": list(ids)}]}, pk
    )


class WordingTest(APITestCase):
    def test_tradition_fact_needs_tradition_wording_in_its_clause(self):
        pk = _packet(
            _fact(1, "dedicated_to", o_label="Siddhi Lakshmi", tradition=True),
            _fact(2, "attribute", label="Built", value="1702", when="1702"),
        )
        self.assertFalse(
            _check(pk, "Nyatapola is dedicated to Siddhi Lakshmi.", "f1").ok
        )
        self.assertTrue(
            _check(
                pk,
                "Tradition holds that Nyatapola is dedicated to Siddhi Lakshmi.",
                "f1",
            ).ok
        )
        # The wording sits in another clause than the tradition fact: rejected.
        bad = _check(
            pk,
            "According to tradition it was built in 1702, and Nyatapola is dedicated to Siddhi Lakshmi.",
            "f1",
            "f2",
        )
        self.assertFalse(bad.ok)

    def test_attributed_fact_needs_attribution_wording(self):
        pk = _packet(
            _fact(1, "commissioned_by", o_label="Bhupatindra Malla", attributed=True)
        )
        self.assertFalse(
            _check(pk, "Nyatapola was commissioned by Bhupatindra Malla.", "f1").ok
        )
        self.assertTrue(
            _check(
                pk,
                "According to the source, Nyatapola was commissioned by Bhupatindra Malla.",
                "f1",
            ).ok
        )

    def test_hedge_must_be_in_the_clause_of_the_uncertain_fact(self):
        pk = _packet(
            _fact(1, "attribute", label="Built", value="1702", when="1702"),
            _fact(2, "dedicated_to", o_label="Siddhi Lakshmi", confidence="likely"),
        )
        # "likely" appears, but only on the certain clause.
        wrong = _check(
            pk,
            "Nyatapola is likely a large temple built in 1702; Nyatapola is dedicated to Siddhi Lakshmi.",
            "f1",
            "f2",
        )
        self.assertFalse(wrong.ok)
        right = _check(
            pk,
            "Nyatapola was built in 1702; records suggest Nyatapola is dedicated to Siddhi Lakshmi.",
            "f1",
            "f2",
        )
        self.assertTrue(right.ok, right.errors)

    def test_disagreeing_sources_must_both_be_given_and_said_to_differ(self):
        pk = _packet(
            _fact(1, o_label="Bhupatindra Malla", differs_from=["f2"]),
            _fact(2, o_label="Jagat Prakash", differs_from=["f1"]),
        )
        only_one = _check(pk, "Nyatapola was commissioned by Bhupatindra Malla.", "f1")
        self.assertFalse(only_one.ok)
        no_word = _check(
            pk,
            "Nyatapola was commissioned by Bhupatindra Malla; Nyatapola was commissioned by Jagat Prakash.",
            "f1",
            "f2",
        )
        self.assertFalse(no_word.ok)
        good = _check(
            pk,
            "The sources differ: Nyatapola was commissioned by Bhupatindra Malla; Nyatapola was commissioned by Jagat Prakash.",
            "f1",
            "f2",
        )
        self.assertTrue(good.ok, good.errors)

    def test_template_telling_meets_the_same_contract(self):
        pk = _packet(
            _fact(1, o_label="Bhupatindra Malla", o="hg-person-2", differs_from=["f2"]),
            _fact(2, o_label="Jagat Prakash", o="hg-person-3", differs_from=["f1"]),
            _fact(
                3,
                "dedicated_to",
                o_label="Siddhi Lakshmi",
                tradition=True,
                confidence="likely",
            ),
        )
        the_plan = plan.build_plan(pk, "default", "standard")
        chapters = template.tell(pk, the_plan)
        text = " ".join(s["text"] for c in chapters for s in c["segments"])
        self.assertIn("The sources differ", text)
        self.assertIn("Tradition holds that", text)
        # Every template sentence passes the validator that guards model ones.
        by_id = {f["id"]: f for f in pk["facts"]}
        for c in chapters:
            for seg in c["segments"]:
                if not seg["facts"]:
                    continue
                self.assertTrue(
                    _check(pk, _with_markup(seg), *seg["facts"]).ok,
                    seg["text"],
                )
        self.assertEqual(len(by_id), 3)

    def test_model_message_carries_the_flags(self):
        pk = _packet(_fact(1, "dedicated_to", o_label="Siddhi Lakshmi", tradition=True))
        the_plan = plan.build_plan(pk, "default", "standard")
        import json

        user, _sub, _gaps = narrate._user_message(pk, the_plan, 0, None)
        self.assertTrue(json.loads(user)["facts"][0]["tradition"])
        self.assertEqual(narrate.PROMPT_VERSION, "narrator_v2")
        self.assertIn("tradition", narrate.SYSTEM_PROMPT)


def _with_markup(seg):
    """The segment's text with its mentions written back as {{ref|Name}}."""
    text, out, pos = seg["text"], [], 0
    for m in seg["mentions"]:
        out.append(text[pos : m["start"]])
        out.append("{{%s|%s}}" % (m["ref"], m["label"]))
        pos = m["end"]
    out.append(text[pos:])
    return "".join(out)


class DateOrderTest(APITestCase):
    def test_date_keys(self):
        k = plan.date_key
        self.assertLess(k("325 BCE"), k("1702"))
        self.assertLess(k("1702"), k("1702-03"))
        self.assertLess(k("1702-03"), k("1702-03-04"))
        self.assertEqual(k("1702?"), k("1702"))
        self.assertIsNone(k("sometime"))
        self.assertIsNone(k(""))

    def test_events_are_ordered_by_date_and_undated_come_last(self):
        pk = _packet(
            _fact(1, "active_during", o_label="Late Period", when="1850"),
            _fact(2, "active_during", o_label="Mystery Period", when=""),
            _fact(3, "active_during", o_label="Early Period", when="1100"),
        )
        the_plan = plan.build_plan(pk, "history", "standard")
        beat = next(b for b in the_plan["beats"] if b["beat"] == "time")
        self.assertEqual(beat["facts"], ["f3", "f1", "f2"])
        self.assertEqual(beat["undated"], ["f2"])
        chapter = next(c for c in template.tell(pk, the_plan) if c["beat"] == "time")
        texts = [seg["text"] for seg in chapter["segments"]]
        self.assertEqual(texts.index("The records do not say when."), 3)
        self.assertIn("Early Period", texts[0])
        self.assertIn("Late Period", texts[1])
        self.assertIn("Mystery Period", texts[2])
        self.assertEqual(chapter["segments"][3]["facts"], [])

    def test_no_dates_at_all_gives_the_fixed_line_without_a_model(self):
        pk = _packet(_fact(1, "active_during", o_label="Mystery Period"))
        the_plan = plan.build_plan(pk, "history", "standard")
        chapter = next(c for c in template.tell(pk, the_plan) if c["beat"] == "time")
        self.assertEqual(chapter["segments"][1]["text"], template.UNDATED_LINE)
        self.assertEqual(chapter["segments"][1]["facts"], [])
        # A model chapter is told to end on that exact line, and may.
        _user, _sub, gaps = narrate._user_message(
            pk,
            the_plan,
            next(i for i, b in enumerate(the_plan["beats"]) if b["beat"] == "time"),
            None,
        )
        self.assertIn(template.UNDATED_LINE, gaps)

    def test_a_missing_time_beat_is_said_in_the_same_words(self):
        pk = _packet(_fact(1, "commissioned_by", o_label="Someone", o="hg-person-1"))
        the_plan = plan.build_plan(pk, "history", "standard")
        self.assertIn(template.UNDATED_LINE, [g["missing"] for g in the_plan["gaps"]])


class PacketFromRecordsTest(APITestCase):
    def setUp(self):
        self.temple = ArchitecturalStructure.objects.create(
            name="Fact Temple", access_tier="public", description="A temple."
        )
        self.ref = f"hg-structure-{self.temple.pk}"

    def _relate(self, target, code="commissioned_by", **extra):
        return HeritageAssertion.objects.create(
            content_type=ContentType.objects.get_for_model(self.temple),
            object_id=self.temple.pk,
            object_content_type=ContentType.objects.get_for_model(target),
            object_object_id=target.pk,
            asserted_property=f"relationship.{code}",
            reconciliation_status="accepted",
            confidence="certain",
            **extra,
        )

    def _packet(self):
        kind, obj = pc.resolve(self.ref)
        return packet.build_packet(kind, obj, self.ref)

    def test_flags_from_the_record_and_care_labels_on_related_records(self):
        public = Person.objects.create(name="Public Maker", access_tier="public")
        labelled = Person.objects.create(
            name="Labelled Maker",
            access_tier="public",
            care_labels=["https://localcontexts.org/labels/tk-secret-sacred/"],
        )
        oral = DataSource.objects.create(name="Oral", source_type="oral_history")
        self._relate(public, source=oral)
        self._relate(labelled)
        pk = self._packet()
        names = [f.get("o_label") for f in pk["facts"]]
        self.assertIn("Public Maker", names)
        self.assertNotIn("Labelled Maker", names)
        fact = next(f for f in pk["facts"] if f.get("o_label") == "Public Maker")
        self.assertTrue(fact["tradition"])
        self.assertFalse(fact["attributed"])

    def test_attribution_flag_and_disagreement(self):
        a = Person.objects.create(name="Maker A", access_tier="public")
        b = Person.objects.create(name="Maker B", access_tier="public")
        self._relate(a, crminf_conclusion="attributed")
        self._relate(b)
        pk = self._packet()
        by_name = {f["o_label"]: f for f in pk["facts"] if f.get("o_label")}
        self.assertTrue(by_name["Maker A"]["attributed"])
        self.assertEqual(by_name["Maker A"]["differs_from"], [by_name["Maker B"]["id"]])
        self.assertEqual(by_name["Maker B"]["differs_from"], [by_name["Maker A"]["id"]])
