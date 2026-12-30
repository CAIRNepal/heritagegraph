"""A transaction writes each link and record to the graph store once.

Run:
    cd heritage_graph
    python manage.py test apps.cidoc_data.test_rdf_projection_once
"""

from unittest import mock

from apps.cidoc_data.models import ArchitecturalStructure, HeritageAssertion, Tradition
from apps.graph.kg_engine.engine import KnowledgeGraphEngine
from django.contrib.contenttypes.models import ContentType
from django.db import transaction
from django.test import TestCase, override_settings

ENTITY = "apps.cidoc_data.rdf_signals.persist_slot_projection"


@override_settings(RDF_SYNC_ENABLED=True)
class ProjectOnceTest(TestCase):
    def _publishes(self):
        return mock.patch.object(
            KnowledgeGraphEngine,
            "publish_assertion",
            autospec=True,
            return_value=True,
        )

    def _import(self, count=3):
        with transaction.atomic():
            tradition = Tradition.objects.create(name="Tradition", status="accepted")
            claims = []
            for number in range(count):
                record = ArchitecturalStructure.objects.create(
                    name=f"Structure {number}", status="accepted"
                )
                claims.append(
                    HeritageAssertion.objects.create(
                        content_type=ContentType.objects.get_for_model(record),
                        object_id=record.pk,
                        object_content_type=ContentType.objects.get_for_model(tradition),
                        object_object_id=tradition.pk,
                        asserted_property="relationship.has_religious_tradition",
                        reconciliation_status="accepted",
                        confidence="likely",
                    )
                )
        return tradition, claims

    def test_each_link_is_written_once(self):
        with self._publishes() as publish, mock.patch(ENTITY) as project:
            with self.captureOnCommitCallbacks(execute=True):
                _, claims = self._import()
        written = [call.args[1].pk for call in publish.call_args_list]
        self.assertCountEqual(written, [claim.pk for claim in claims])
        self.assertEqual(project.call_count, 4)

    def test_a_later_change_is_written_again(self):
        with self._publishes() as publish, mock.patch(ENTITY) as project:
            with self.captureOnCommitCallbacks(execute=True):
                tradition, claims = self._import(count=1)
            publish.reset_mock()
            project.reset_mock()
            with self.captureOnCommitCallbacks(execute=True):
                tradition.save()
            self.assertEqual((project.call_count, publish.call_count), (1, 1))
            publish.reset_mock()
            with self.captureOnCommitCallbacks(execute=True):
                claims[0].reconciliation_status = "rejected"
                claims[0].save()
        self.assertEqual(publish.call_count, 1)

    def test_the_last_save_of_a_record_is_what_is_written(self):
        with mock.patch(ENTITY) as project:
            with self.captureOnCommitCallbacks(execute=True):
                first = ArchitecturalStructure.objects.create(
                    name="Before", status="accepted"
                )
                second = ArchitecturalStructure.objects.get(pk=first.pk)
                second.name = "After"
                second.save()
        self.assertEqual(project.call_count, 1)
        literals = [str(t.literal) for t in project.call_args.kwargs["triples"]]
        self.assertTrue(any("After" in value for value in literals), literals)
