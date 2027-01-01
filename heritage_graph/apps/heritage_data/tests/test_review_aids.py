"""The read-only aids on the record review page.

Run:
    cd heritage_graph
    PYTHONUTF8=1 python manage.py test apps.heritage_data.tests.test_review_aids
"""

from apps.cidoc_data.models import (
    CasteGroup,
    DataSource,
    Deity,
    HeritageAssertion,
    Person,
)
from apps.heritage_data.models import (
    CulturalEntity,
    ReviewDecision,
    ReviewerRole,
    Revision,
)
from apps.heritage_data.review_aids import AIDS
from apps.heritage_data.review_aids_record import parse_year
from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from django.db import connection
from django.test import SimpleTestCase, override_settings
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APITestCase

User = get_user_model()


def url(entity, aid):
    return f"/api/v1/data/api/review-aids/{entity.entity_id}/{aid}/"


@override_settings(RDF_SYNC_ENABLED=False)
class ReviewAidBase(APITestCase):
    def setUp(self):
        self.author = self._user("author")
        self.r1 = self._user("rev1", "expert_curator")
        self.r2 = self._user("rev2", "expert_curator")
        self.client.force_authenticate(self.r1)

    def _user(self, name, role=None):
        user = User.objects.create_user(f"{name}@example.com", "pw", username=name)
        if role:
            ReviewerRole.objects.create(user=user, role=role)
        return user

    def make(self, name="Record", *, record=None, data=None, status="pending_review"):
        entity = CulturalEntity.objects.create(
            name=name, category="other", status=status, contributor=self.author
        )
        if record is not None:
            entity.cidoc_content_type = ContentType.objects.get_for_model(record)
            entity.cidoc_object_id = record.pk
            entity.save()
        self.revise(entity, {"name": name, "source_citation": "Notes", **(data or {})})
        return entity

    def revise(self, entity, data):
        revision = Revision.objects.create(
            entity=entity,
            data=data,
            revision_number=entity.revisions.count() + 1,
            created_by=self.author,
        )
        CulturalEntity.objects.filter(pk=entity.pk).update(current_revision=revision)
        entity.refresh_from_db()
        return revision

    def decide(self, entity, verdict, user=None, revision=None, **extra):
        return ReviewDecision.objects.create(
            entity=entity,
            reviewer=user or self.r1,
            verdict=verdict,
            revision_reviewed=revision or entity.current_revision,
            **extra,
        )

    def aid(self, entity, name):
        response = self.client.get(url(entity, name))
        self.assertEqual(response.status_code, 200, response.content)
        return response.data

    def assertion(self, record, **extra):
        return HeritageAssertion.objects.create(
            content_type=ContentType.objects.get_for_model(record),
            object_id=record.pk,
            reconciliation_status=extra.pop("status", "accepted"),
            confidence="likely",
            **extra,
        )


class AccessTests(ReviewAidBase):
    def test_every_aid_by_audience(self):
        entity = self.make(record=Deity.objects.create(name="Ganesh"))
        for name in AIDS:
            with self.subTest(aid=name):
                self.client.force_authenticate(None)
                self.assertIn(
                    self.client.get(url(entity, name)).status_code, (401, 403)
                )
                self.client.force_authenticate(self.author)
                self.assertEqual(self.client.get(url(entity, name)).status_code, 403)
                self.client.force_authenticate(self.r1)
                self.assertIn("show", self.aid(entity, name))

    def test_unknown_aid_and_draft_of_another_user_are_not_found(self):
        draft = self.make(status="draft")
        self.assertEqual(self.client.get(url(draft, "changes")).status_code, 404)
        entity = self.make()
        self.assertEqual(self.client.get(url(entity, "nothing")).status_code, 404)

    def test_aids_do_not_change_anything(self):
        entity = self.make(record=Deity.objects.create(name="Ganesh"))
        before = (
            entity.status,
            ReviewDecision.objects.count(),
            Revision.objects.count(),
        )
        for name in AIDS:
            self.aid(entity, name)
        entity.refresh_from_db()
        self.assertEqual(
            (entity.status, ReviewDecision.objects.count(), Revision.objects.count()),
            before,
        )


class ChangesTests(ReviewAidBase):
    def test_compares_with_the_revision_last_decided_including_links(self):
        target = Deity.objects.create(name="Bhairav", status="accepted")
        entity = self.make(data={"note": "old", "same": "x"})
        self.assertFalse(self.aid(entity, "changes")["show"])
        self.decide(entity, "request_changes", feedback="Add the link.")
        self.revise(
            entity,
            {
                "name": "Record",
                "source_citation": "Notes",
                "note": "new",
                "same": "x",
                "_links": [
                    {
                        "slot": "dedicated_to",
                        "target": "cidoc_data.deity",
                        "id": target.pk,
                    }
                ],
            },
        )
        data = self.aid(entity, "changes")
        self.assertEqual((data["from_revision"], data["to_revision"]), (1, 2))
        self.assertEqual(data["feedback"], "Add the link.")
        changed = {c["kind"]: c for c in data["changes"]}
        self.assertEqual(
            (changed["changed"]["before"], changed["changed"]["after"]), ("old", "new")
        )
        self.assertEqual(changed["added"]["after"], "Bhairav")


class SourceTests(ReviewAidBase):
    def test_shows_cited_source_and_only_safe_links(self):
        source = DataSource.objects.create(
            name="Survey", source_type="field_survey", url="javascript:alert(1)"
        )
        entity = self.make(
            data={"source": str(source.pk), "_source_kind": "field_survey"}
        )
        data = self.aid(entity, "sources")
        self.assertEqual(data["sources"][0]["name"], "Survey")
        self.assertEqual(data["sources"][0]["url"], "")
        self.assertEqual(data["restricted"], 0)

    def test_a_source_the_reviewer_cannot_read_is_only_counted(self):
        source = DataSource.objects.create(
            name="Secret", source_type="web", access_tier="restricted"
        )
        entity = self.make(data={"source": str(source.pk)})
        # A reviewer role without the Reviewers group: no curator access to sources.
        self.r1.groups.clear()
        data = self.aid(entity, "sources")
        self.assertEqual((data["sources"], data["restricted"]), ([], 1))
        self.assertNotIn("Secret", str(data))


class ConflictAndDossierTests(ReviewAidBase):
    def setUp(self):
        super().setUp()
        self.source = DataSource.objects.create(
            name="Chronicle", source_type="published"
        )
        self.record = Deity.objects.create(name="Taleju")
        self.other = Deity.objects.create(name="Kumari", status="accepted")
        self.assertion(
            self.record,
            asserted_property="construction_date",
            asserted_value="1564",
            source=self.source,
        )
        self.entity = self.make(record=self.record, data={"construction_date": "1620"})

    def test_competing_values_include_the_submission(self):
        data = self.aid(self.entity, "conflicts")
        claims = data["groups"][0]["claims"]
        self.assertEqual([c["value"] for c in claims], ["1564", "1620"])
        self.assertTrue(claims[1]["proposed"])
        self.assertEqual(claims[0]["tier"], 3)

    def test_agreeing_values_stay_out_of_the_way(self):
        self.revise(self.entity, {"name": "Taleju", "construction_date": "1564"})
        self.assertFalse(self.aid(self.entity, "conflicts")["show"])

    def test_dossier_lists_other_claims_and_contributions(self):
        self.assertion(
            self.other,
            asserted_property="alternate_names",
            asserted_value="Devi",
            source=self.source,
            status="disputed",
        )
        twin = self.make("Same notes", status="accepted")
        data = self.aid(self.entity, "dossier")
        self.assertEqual(data["claim_counts"], {"disputed": 1})
        self.assertEqual(data["claims"][0]["subject"], "Kumari")
        self.assertEqual(data["records"][0]["entity_id"], str(twin.entity_id))


class DuplicateSessionTests(ReviewAidBase):
    def test_finds_a_waiting_record_with_the_same_name(self):
        entity = self.make("Nyatapola Temple")
        twin = self.make("Nyatapola temple")
        data = self.aid(entity, "duplicates")
        self.assertEqual(data["candidates"][0]["ref"], str(twin.entity_id))
        self.assertIn("same name", data["candidates"][0]["reasons"])

    def test_session_batches_open_records_from_one_citation(self):
        entity = self.make("A")
        self.assertFalse(self.aid(entity, "session")["show"])
        b, c = self.make("B"), self.make("C")
        data = self.aid(entity, "session")
        self.assertEqual(data["basis"], "source")
        self.assertEqual(
            {r["entity_id"] for r in data["records"]},
            {str(b.entity_id), str(c.entity_id)},
        )

    def test_queries_do_not_grow_with_the_batch(self):
        entity = self.make("A")
        self.make("B")
        self.make("C")
        with CaptureQueriesContext(connection) as small:
            self.aid(entity, "session")
        for i in range(4):
            self.make(f"More {i}")
        with CaptureQueriesContext(connection) as large:
            self.assertEqual(len(self.aid(entity, "session")["records"]), 6)
        self.assertEqual(len(large), len(small))


class CalendarAndSensitivityTests(ReviewAidBase):
    def test_death_before_birth_is_reported_and_wording_kept(self):
        entity = self.make(data={"birth_date": "NS 900", "death_date": "1700"})
        data = self.aid(entity, "calendar")
        self.assertEqual(data["dates"][0]["original"], "NS 900")
        self.assertEqual(data["dates"][0]["equivalents"]["ad"], [1779, 1780])
        self.assertEqual(data["dates"][0]["equivalents"]["ns"], [900, 900])
        self.assertEqual(data["warnings"], [{"code": "death_before_birth"}])

    def test_no_dates_stays_out_of_the_way(self):
        self.assertFalse(self.aid(self.make(), "calendar")["show"])

    def test_person_without_a_death_date_is_only_possibly_living(self):
        person = self.make(record=Person.objects.create(name="P"))
        codes = [s["code"] for s in self.aid(person, "sensitivity")["signals"]]
        self.assertEqual(codes, ["possibly_living"])
        old = self.make(
            record=Person.objects.create(name="Q"), data={"birth_date": "1700"}
        )
        self.assertFalse(self.aid(old, "sensitivity")["show"])

    def test_caste_records_need_two_reviewers(self):
        entity = self.make(record=CasteGroup.objects.create(name="C"))
        data = self.aid(entity, "sensitivity")
        self.assertTrue(data["two_reviewers"])
        self.assertEqual(data["signals"][0]["code"], "record_type")


class PrecedentAgreementTests(ReviewAidBase):
    def test_precedents_never_carry_the_internal_note(self):
        past = self.make(record=Deity.objects.create(name="Past"))
        self.decide(past, "reject", feedback="No source.", internal_note="hush-hush")
        entity = self.make(record=Deity.objects.create(name="Now"))
        data = self.aid(entity, "precedents")
        self.assertEqual(data["tally"], {"reject": 1})
        self.assertEqual(data["decisions"][0]["feedback"], "No source.")
        self.assertNotIn("hush-hush", str(data))

    def test_a_blind_first_verdict_is_not_a_precedent(self):
        waiting = self.make(record=CasteGroup.objects.create(name="W"))
        self.decide(waiting, "accept", self.r2, feedback="first view")
        entity = self.make(record=CasteGroup.objects.create(name="N"))
        self.assertNotIn("first view", str(self.aid(entity, "precedents")))

    def test_agreement_is_silent_until_the_sample_is_large_enough(self):
        entity = self.make()
        for i in range(10):
            row = self.make(f"R{i}")
            self.decide(row, "accept", self.r1)
            self.decide(row, "reject" if i < 3 else "accept", self.r2)
            if i == 8:
                self.assertFalse(self.aid(entity, "agreement")["show"])
        data = self.aid(entity, "agreement")
        self.assertEqual((data["sample"], data["agreed"], data["percent"]), (10, 7, 70))


class ParseYearTests(SimpleTestCase):
    def test_calendars_become_gregorian_ranges(self):
        self.assertEqual(parse_year("BS 2072")["ad"], [2015, 2016])
        self.assertEqual(parse_year("वि.सं. २०७२")["ad"], [2015, 2016])
        self.assertEqual(parse_year("1934~")["ad"], [1934, 1934])
        self.assertEqual(parse_year("193X")["ad"], [1930, 1939])
        self.assertEqual(parse_year("300 BCE")["ad"], [-300, -300])
        self.assertTrue(parse_year("1500")["assumed"])

    def test_unreadable_dates_are_not_guessed(self):
        self.assertIsNone(parse_year("Licchavi period"))
        self.assertIsNone(parse_year("17th century"))
