"""
HeritageGraph Knowledge Graph Engine — unified Oxigraph orchestration.

All contribution, merge, and agent-promotion paths should go through this module.
"""

from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

from apps.graph.kg_engine.lux_museum import (
    fetch_federated_neighborhood,
    fetch_museum_projection_with_lux,
)
from apps.graph.kg_engine.partitions import GraphPartition
from apps.graph.kg_engine.projector import (
    tripleset_for_cultural_entity,
    tripleset_for_metadata,
)
from apps.graph.kg_engine.promotion import (
    promote_document_graph_to_public,
    promote_ntriples_to_public,
)
from apps.graph.kg_engine.queries import (
    fetch_graph_projection,
    fetch_neighborhood,
    fetch_type_counts,
)
from apps.graph.kg_engine.store import KnowledgeGraphStore, StoreStats
from apps.graph.kg_engine.uris import (
    label_for_instance,
    relationship_predicate_uri,
    resource_uri_for_instance,
)
from django.conf import settings
from django.contrib.contenttypes.models import ContentType
from django.db.models import Q
from django.utils import timezone
from rdflib import BNode, Graph, URIRef
from rdflib.namespace import RDF

logger = logging.getLogger(__name__)

CRM = "http://www.cidoc-crm.org/cidoc-crm/"
HG = "https://cair-nepal.org/heritagegraph/"
RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type"

# Map property names → (CRM class IRI, linking predicate IRI, event slug)
# Used by materialise_event_node to decide which event type to insert.
EVENT_TRIGGER_MAP: dict[str, tuple[str, str, str]] = {
    "was_produced_by": (CRM + "E12_Production", CRM + "P108_has_produced", "production"),
    "enshrined_deity": (CRM + "E90_Symbolic_Object", HG + "enshrined_in_structure", "enshrinement"),
    "makes_deity_present": (CRM + "E90_Symbolic_Object", HG + "enshrined_in_structure", "consecration"),
    "commissioned_by": (CRM + "E12_Production", CRM + "P108_has_produced", "production"),
}


def resource_uri_for_instance_from_assertion(assertion: Any) -> str | None:
    inst = django_instance_from_assertion(assertion, as_object=False)
    return resource_uri_for_instance(inst) if inst else None


def resource_uri_for_object_assertion(assertion: Any) -> str | None:
    inst = django_instance_from_assertion(assertion, as_object=True)
    return resource_uri_for_instance(inst) if inst else None


def _withheld_predicate_uris() -> set[str]:
    """Every IRI a withheld slot has been projected under."""
    from apps.cidoc_data.publication_policy import WITHHELD_SLOTS
    from apps.graph.kg_engine.uris import (
        legacy_property_predicate_uri,
        relationship_predicate_uri,
    )

    out: set[str] = set()
    for slot in WITHHELD_SLOTS:
        first, *rest = slot.split("_")
        for name in (slot, first + "".join(w.capitalize() for w in rest)):
            out.add(relationship_predicate_uri(name))
            out.add(HG + name)
            out.add(legacy_property_predicate_uri(name))
            out.add(legacy_property_predicate_uri(f"relationship.{name}"))
    return out


def private_resource_iris() -> set[str]:
    """Every IRI that names a private record."""
    from apps.cidoc_data.publication_policy import is_private_model
    from apps.graph.kg_engine.uris import cultural_entity_uri
    from apps.heritage_data.permissions import private_entities
    from django.apps import apps as django_apps

    iris = {
        cultural_entity_uri(entity_id)
        for entity_id in private_entities().values_list("entity_id", flat=True)
    }
    for model in django_apps.get_app_config("cidoc_data").get_models():
        if is_private_model(model):
            iris.update(resource_uri_for_instance(o) for o in model.objects.iterator())
    return iris


def private_resource_prefixes() -> tuple[str, ...]:
    """Where private records' IRIs live, whichever ids exist."""
    from apps.cidoc_data.publication_policy import is_private_model
    from django.apps import apps as django_apps

    return tuple(
        resource_uri_for_instance(model(pk=0)).removesuffix("0")
        for model in django_apps.get_app_config("cidoc_data").get_models()
        if is_private_model(model)
    )


def without_private_triples(graph: Graph) -> Graph:
    """``graph`` without private records and withheld claims, for loading.

    A blank node left unreachable by a removal goes with it: it held part of
    what was removed (a date, a reified statement).
    """
    from apps.cidoc_data.publication_policy import (
        PRIVATE_CLASS_NAMES,
        is_withheld_property,
        private_file_subjects,
        without_living_people,
    )

    graph = without_living_people(graph)
    private = {URIRef(iri) for iri in private_resource_iris()}
    # By path as well, so what is left out does not tell an uploader which ids exist.
    prefixes = private_resource_prefixes()
    private |= {
        term
        for triple in graph
        for term in (triple[0], triple[2])
        if isinstance(term, URIRef) and str(term).startswith(prefixes)
    }
    private |= {
        subject
        for subject, _, cls in graph.triples((None, RDF.type, None))
        if str(cls).startswith(HG) and str(cls)[len(HG) :] in PRIVATE_CLASS_NAMES
    }

    private |= private_file_subjects(graph)  # the people a private record names

    # Only HeritageGraph's own terms: another vocabulary may use the same words.
    def withheld(term) -> bool:
        return str(term).startswith(HG) and is_withheld_property(str(term))

    private |= {s for s, _, o in graph.triples((None, RDF.predicate, None)) if withheld(o)}
    # A type naming a withheld slot goes by itself; the record it types stays.
    typed = URIRef(CRM + "P2_has_type")
    drop = {
        (s, p, o)
        for s, p, o in graph
        if s in private or o in private or withheld(p) or (p == typed and withheld(o))
    }
    kept = Graph()
    for triple in graph:
        if triple not in drop:
            kept.add(triple)
    orphans = {o for _, _, o in drop if isinstance(o, BNode)}
    while orphans:
        node = orphans.pop()
        if (None, None, node) in kept:
            continue
        for triple in list(kept.triples((node, None, None))):
            kept.remove(triple)
            if isinstance(triple[2], BNode):
                orphans.add(triple[2])
    return kept


def _event_graphs(assertion: Any) -> set[str]:
    """The named graphs an assertion's event node may be written to."""
    graphs = {GraphPartition.ASSERTION.uri(suffix=str(assertion.pk))}
    if assertion.project_id:
        graphs.add(GraphPartition.PROJECT.uri(suffix=str(assertion.project_id)))
    return {g for g in graphs if g}


def _event_uri(assertion: Any, event_slug: str) -> str:
    """One event IRI per assertion, so publishing again replaces it."""
    return f"{HG}{event_slug}/{uuid.uuid5(uuid.NAMESPACE_URL, str(assertion.pk))}"


def _edge_predicate_uri(asserted_property: str) -> str:
    """The predicate IRI a ``relationship.*`` property projects to.

    Several spellings resolve to one IRI, so claims are compared by this.
    """
    raw = asserted_property or ""
    return relationship_predicate_uri(raw.removeprefix("relationship."))


def _edge_stated_elsewhere(assertion: Any) -> bool:
    """Whether something else still puts the same edge in the public graph.

    Either another accepted claim, or a column of the subject record.
    """
    from apps.cidoc_data.models import HeritageAssertion
    from apps.cidoc_data.publication_policy import (
        is_curated_assertion,
        is_published_for_rdf,
    )
    from apps.cidoc_data.rdf_entity_projection import tripleset_for_metadata_instance

    subject, obj = (
        django_instance_from_assertion(assertion, as_object=side)
        for side in (False, True)
    )
    if not all(end is not None and is_published_for_rdf(end) for end in (subject, obj)):
        return False
    predicate = _edge_predicate_uri(assertion.asserted_property)
    others = HeritageAssertion.objects.filter(
        content_type_id=assertion.content_type_id,
        object_id=assertion.object_id,
        object_content_type_id=assertion.object_content_type_id,
        object_object_id=assertion.object_object_id,
        asserted_property__startswith="relationship.",
        reconciliation_status="accepted",
    ).exclude(pk=assertion.pk).exclude(
        superseded_by__reconciliation_status="accepted"
    )
    if any(
        is_curated_assertion(other)
        and _edge_predicate_uri(other.asserted_property) == predicate
        for other in others
    ):
        return True
    triples, _ = tripleset_for_metadata_instance(
        subject,
        resource_uri_fn=resource_uri_for_instance,
        label_fn=label_for_instance,
    )
    obj_uri = resource_uri_for_instance(obj)
    return any(t.pred == predicate and t.obj_uri == obj_uri for t in triples)


def django_instance_from_assertion(assertion: Any, *, as_object: bool = False) -> Any | None:
    if as_object:
        ct_id = assertion.object_content_type_id
        pk = assertion.object_object_id
    else:
        ct_id = assertion.content_type_id
        pk = assertion.object_id
    if ct_id is None or pk is None:
        return None
    from django.contrib.contenttypes.models import ContentType

    ct = ContentType.objects.get(pk=ct_id)
    model = ct.model_class()
    if model is None:
        return None
    try:
        return model.objects.get(pk=pk)
    except model.DoesNotExist:
        return None


def _linked_cidoc_instance(entity: Any) -> Any | None:
    """The CIDOC MetaData row a CulturalEntity wrapper represents, or None.

    Prefers the explicit FK link set by ContributionFlowMixin; falls back to
    the ``_cidoc_model``/``_cidoc_id`` markers stored in the newest revision
    (legacy wrappers created before the FK existed).
    """
    ct = getattr(entity, "cidoc_content_type", None)
    pk = getattr(entity, "cidoc_object_id", None)
    if ct is not None and pk is not None:
        model = ct.model_class()
        if model is not None:
            row = model.objects.filter(pk=pk).first()
            if row is not None:
                return row

    try:
        from apps.heritage_data.models import Revision
        from django.apps import apps as django_apps

        revision = (
            Revision.objects.filter(entity_id=entity.entity_id)
            .order_by("-revision_number")
            .first()
        )
        data = revision.data if revision and isinstance(revision.data, dict) else {}
        model_name = (data.get("_cidoc_model") or "").strip()
        cidoc_id = data.get("_cidoc_id")
        if model_name and cidoc_id is not None:
            model = django_apps.get_model("cidoc_data", model_name)
            return model.objects.filter(pk=cidoc_id).first()
    except Exception:
        pass
    return None


@dataclass
class PublishResult:
    subject_uri: str
    triple_count: int
    stored: bool
    shacl_conforms: bool | None = None
    shacl_report: str = ""


class KnowledgeGraphEngine:
    def __init__(self, store: KnowledgeGraphStore | None = None) -> None:
        self.store = store or KnowledgeGraphStore()

    def enabled(self) -> bool:
        return bool(getattr(settings, "RDF_SYNC_ENABLED", False))

    def publish_metadata_instance(self, instance: Any) -> PublishResult:
        from apps.cidoc_data.publication_policy import is_private_model

        if is_private_model(instance):
            uri = resource_uri_for_instance(instance)
            self.delete_resource(uri)
            return PublishResult(subject_uri=uri, triple_count=0, stored=False)
        triples, managed, uri = tripleset_for_metadata(instance)
        stored = self.publish_slot_projection(
            subject_uri=uri,
            triples=triples,
            managed_predicate_iris=managed,
        )
        return PublishResult(
            subject_uri=uri,
            triple_count=len(triples),
            stored=stored,
        )

    def publish_cultural_entity(self, entity: Any) -> PublishResult:
        # A wrapper that is FK-linked to a CIDOC row must not project its own
        # `resource/entity/<uuid>` node: the CIDOC row already projects the
        # canonical node, and a second one duplicates every approved
        # contribution in the museum/atlas (same label, no coordinates).
        from apps.cidoc_data.publication_policy import is_private_model

        linked = _linked_cidoc_instance(entity)
        if is_private_model(linked):
            from apps.graph.kg_engine.uris import cultural_entity_uri

            uri = cultural_entity_uri(entity.entity_id)
            self.delete_resource(uri)
            self.publish_metadata_instance(linked)
            return PublishResult(subject_uri=uri, triple_count=0, stored=False)
        if linked is not None:
            from apps.graph.kg_engine.uris import cultural_entity_uri

            # Remove any duplicate written by earlier code versions.
            self.delete_resource(cultural_entity_uri(entity.entity_id))
            return self.publish_metadata_instance(linked)

        triples, managed, uri = tripleset_for_cultural_entity(entity)
        stored = self.publish_slot_projection(
            subject_uri=uri,
            triples=triples,
            managed_predicate_iris=managed,
        )
        return PublishResult(
            subject_uri=uri,
            triple_count=len(triples),
            stored=stored,
        )

    def publish_slot_projection(
        self,
        *,
        subject_uri: str,
        triples: list[Any],
        managed_predicate_iris: set[str],
        graph: GraphPartition = GraphPartition.PUBLIC,
    ) -> bool:
        if not self.enabled():
            return False
        graph_uri = graph.uri()
        conforms, report = self._validate_shacl(triples)
        if conforms is False and getattr(settings, "RDF_SHACL_STRICT_ON_WRITE", False):
            logger.error("SHACL blocked publish for <%s>", subject_uri)
            return False

        ok = self._store_replace(
            subject_uri=subject_uri,
            triples=triples,
            managed_predicate_iris=managed_predicate_iris,
            graph_uri=graph_uri,
            skip_shacl=True,
        )
        if not ok:
            from apps.graph.kg_engine.outbox import enqueue_replace_slot

            enqueue_replace_slot(
                subject_uri=subject_uri,
                graph_uri=graph_uri,
                managed_predicate_iris=managed_predicate_iris,
                triples=triples,
                error="store replace failed",
            )
        return ok

    def _ensure_public_resource(self, instance: Any) -> None:
        """Project subject/object if missing rdf:type in the public graph (avoids dangling edges)."""
        if not self.enabled() or instance is None:
            return
        from apps.cidoc_data.publication_policy import is_published_for_rdf

        if not is_published_for_rdf(instance):
            return
        from apps.graph.ontology_config import RDF_PREFIXES

        uri = resource_uri_for_instance(instance)
        public = GraphPartition.PUBLIC.uri()
        if not public:
            return
        rdf_type = RDF_PREFIXES["rdf"] + "type"
        rows = self.store.select(
            f"SELECT ?t WHERE {{ GRAPH <{public}> {{ <{uri}> <{rdf_type}> ?t }} }} LIMIT 1"
        )
        if rows:
            return
        self.publish_metadata_instance(instance)

    def publish_relationship(
        self, *, subject_uri: str, pred_suffix: str, object_uri: str
    ) -> bool:
        if not self.enabled():
            return False
        pred_uri = relationship_predicate_uri(pred_suffix)
        graph_uri = GraphPartition.PUBLIC.uri()
        return self.store.upsert_object_triple(
            subject_uri=subject_uri,
            pred_uri=pred_uri,
            object_uri=object_uri,
            graph_uri=graph_uri,
        )

    def _purge_legacy_property_edges(
        self, *, subject_uri: str, object_uri: str, suffix: str, raw: str
    ) -> None:
        """Remove deprecated ``{base}/property/…`` edges left by older projection code."""
        from apps.graph.kg_engine.uris import legacy_property_predicate_uri

        public_graph = GraphPartition.PUBLIC.uri()
        if not public_graph:
            return
        candidates = {
            legacy_property_predicate_uri(suffix),
            legacy_property_predicate_uri(raw),
            legacy_property_predicate_uri(f"relationship.{suffix}"),
        }
        for pred_uri in candidates:
            sparql = (
                f"DELETE WHERE {{ GRAPH <{public_graph}> {{ "
                f"<{subject_uri}> <{pred_uri}> <{object_uri}> . }} }}\n"
            )
            self.store.update(sparql)

    def publish_assertion(self, assertion: Any) -> bool:
        """Project an accepted HeritageAssertion to public + assertion + prov graphs."""
        if not self.enabled():
            return False
        from apps.cidoc_data.assertion_validation import is_relationship_property
        from apps.graph.kg_engine.assertion_projection import (
            build_relationship_assertion_triples,
            build_slot_assertion_triples,
        )

        if assertion.reconciliation_status != "accepted":
            return self.unpublish_assertion(assertion)

        from apps.cidoc_data.publication_policy import (
            is_curated_assertion,
            is_published_for_rdf,
        )

        if not is_curated_assertion(assertion):
            return self.unpublish_assertion(assertion)

        subj_inst = django_instance_from_assertion(assertion, as_object=False)
        if not subj_inst:
            return False
        obj_inst = django_instance_from_assertion(assertion, as_object=True)
        if obj_inst is not None and not is_published_for_rdf(obj_inst):
            return self.unpublish_assertion(assertion)
        if not is_published_for_rdf(subj_inst):
            return self.unpublish_assertion(assertion)
        self._ensure_public_resource(subj_inst)
        subj_uri = resource_uri_for_instance(subj_inst)

        if is_relationship_property(assertion.asserted_property):
            obj_inst = django_instance_from_assertion(assertion, as_object=True)
            if not obj_inst:
                return False
            self._ensure_public_resource(obj_inst)
            obj_uri = resource_uri_for_instance(obj_inst)
            if not obj_uri:
                return False
            raw = assertion.asserted_property or ""
            suffix = raw[len("relationship.") :] if "relationship." in raw else raw
            pred_uri = relationship_predicate_uri(suffix)
            self._purge_legacy_property_edges(
                subject_uri=subj_uri,
                object_uri=obj_uri,
                suffix=suffix,
                raw=raw,
            )
            public, assertion_triples, prov_triples = build_relationship_assertion_triples(
                assertion,
                subject_uri=subj_uri,
                pred_uri=pred_uri,
                object_uri=obj_uri,
                resource_uri_fn=resource_uri_for_instance,
            )
        else:
            prop = (assertion.asserted_property or "").strip()
            if not prop or not (assertion.asserted_value or "").strip():
                return False
            pred_uri = relationship_predicate_uri(prop)
            public, assertion_triples, prov_triples = build_slot_assertion_triples(
                assertion,
                subject_uri=subj_uri,
                pred_uri=pred_uri,
                literal_value=assertion.asserted_value,
                resource_uri_fn=resource_uri_for_instance,
            )

        public_graph = GraphPartition.PUBLIC.uri()
        assertion_graph = GraphPartition.ASSERTION.uri(suffix=str(assertion.pk))
        prov_graph = GraphPartition.PROVENANCE.uri(suffix=str(assertion.pk))

        conforms, _ = self._validate_shacl(public)
        if conforms is False and getattr(settings, "RDF_SHACL_STRICT_ON_WRITE", False):
            return False

        ok_pub = True
        if public and public_graph:
            edge = public[0]
            if edge.obj_uri:
                ok_pub = self.store.upsert_object_triple(
                    subject_uri=edge.subj,
                    pred_uri=edge.pred,
                    object_uri=edge.obj_uri,
                    graph_uri=public_graph,
                )
            elif edge.literal:
                lex, dtype = edge.literal
                ok_pub = self.store.upsert_literal_triple(
                    subject_uri=edge.subj,
                    pred_uri=edge.pred,
                    lexical=lex,
                    datatype=dtype or "",
                    graph_uri=public_graph,
                )

        ok_assert = self.store.replace_named_graph_triples(
            graph_uri=assertion_graph or "",
            triples=assertion_triples,
        )
        ok_prov = self.store.replace_named_graph_triples(
            graph_uri=prov_graph or "",
            triples=prov_triples,
        )

        if getattr(settings, "RDF_SNAPSHOT_ON_PUBLISH", False) and public_graph:
            snap = GraphPartition.SNAPSHOT.uri(suffix=str(assertion.pk))
            if snap:
                self.store.replace_named_graph_triples(graph_uri=snap, triples=public)

        return bool(ok_pub and ok_assert and ok_prov)

    def materialise_event_node(self, assertion: Any) -> bool:
        """
        INSERT a CIDOC event blank-node into the project (or assertion) named graph
        when an assertion's property is an event-triggering predicate.

        Triggered by: was_produced_by, enshrined_deity, makes_deity_present, commissioned_by.

        Returns True if triples were written, False otherwise.
        """
        if not self.enabled():
            return False

        prop = (getattr(assertion, "asserted_property", "") or "").strip()
        if prop not in EVENT_TRIGGER_MAP:
            return False

        crm_class_iri, link_pred_iri, event_slug = EVENT_TRIGGER_MAP[prop]

        from apps.cidoc_data.publication_policy import is_private_model

        if any(
            is_private_model(django_instance_from_assertion(assertion, as_object=end))
            for end in (False, True)
        ):
            return False

        subj_uri = resource_uri_for_instance_from_assertion(assertion)
        if not subj_uri:
            return False

        from apps.graph.kg_engine.assertion_projection import resolve_assertion_named_graph
        from apps.cidoc_data.rdf_entity_projection import _Triple

        target_graph = resolve_assertion_named_graph(assertion)
        if target_graph not in _event_graphs(assertion):
            # Also covers rows stored before named_graph was restricted.
            logger.warning(
                "materialise_event_node: assertion %s names a graph it may not write to",
                assertion.pk,
            )
            return False
        event_uri = _event_uri(assertion, event_slug)

        triples: list[_Triple] = [
            _Triple(event_uri, RDF_TYPE, crm_class_iri, None),
            _Triple(event_uri, link_pred_iri, subj_uri, None),
        ]

        # Link the object entity (e.g. the deity) when present.
        obj_uri = resource_uri_for_object_assertion(assertion)
        if obj_uri:
            triples.append(_Triple(event_uri, HG + "enshrined_deity", obj_uri, None))

        # Attach TimeSpan when calendar fields are present.
        from apps.cidoc_data.timespan import (
            timespan_from_assertion,
            timespan_uri_for_assertion,
        )

        ts = timespan_from_assertion(assertion)
        if ts is not None:
            ts_uri = timespan_uri_for_assertion(assertion.pk)
            crm_p4 = CRM + "P4_has_time-span"
            triples.append(_Triple(event_uri, crm_p4, ts_uri, None))
            for s, p, o_uri, lit in ts.to_rdf_triples(timespan_uri=ts_uri):
                triples.append(_Triple(s, p, o_uri, lit))  # type: ignore[arg-type]

        subjects = {t.subj for t in triples}
        for subject in subjects:
            self.store.delete_subject(subject_uri=subject, graph_uri=target_graph)
        ok = self.store.insert_triples(graph_uri=target_graph, triples=triples)
        if ok:
            logger.info(
                "materialise_event_node: inserted %s node %s for assertion %s",
                event_slug,
                event_uri,
                assertion.pk,
            )
        return ok

    def unpublish_assertion(self, assertion: Any) -> bool:
        """Remove assertion triples from all graphs when not accepted."""
        if not self.enabled():
            return False
        from apps.cidoc_data.assertion_validation import is_relationship_property

        assertion_graph = GraphPartition.ASSERTION.uri(suffix=str(assertion.pk))
        prov_graph = GraphPartition.PROVENANCE.uri(suffix=str(assertion.pk))
        snap_graph = GraphPartition.SNAPSHOT.uri(suffix=str(assertion.pk))
        if assertion_graph:
            self.store.clear_named_graph(assertion_graph)
        if prov_graph:
            self.store.clear_named_graph(prov_graph)
        if snap_graph:
            self.store.clear_named_graph(snap_graph)
        self.remove_event_node(assertion)
        self._retract_literal(assertion)

        if is_relationship_property(assertion.asserted_property):
            subj_uri = resource_uri_for_instance_from_assertion(assertion)
            obj_uri = resource_uri_for_object_assertion(assertion)
            if subj_uri and obj_uri and not _edge_stated_elsewhere(assertion):
                raw = assertion.asserted_property or ""
                suffix = raw[len("relationship.") :] if "relationship." in raw else raw
                pred_uri = relationship_predicate_uri(suffix)
                public_graph = GraphPartition.PUBLIC.uri()
                if public_graph:
                    from apps.graph.kg_engine.uris import legacy_property_predicate_uri

                    for ghost in {
                        pred_uri,
                        legacy_property_predicate_uri(suffix),
                        legacy_property_predicate_uri(raw),
                        legacy_property_predicate_uri(f"relationship.{suffix}"),
                    }:
                        sparql = (
                            f"DELETE WHERE {{ GRAPH <{public_graph}> {{ "
                            f"<{subj_uri}> <{ghost}> <{obj_uri}> . }} }}\n"
                        )
                        self.store.update(sparql)
        return True

    def _retract_literal(self, assertion: Any) -> None:
        """Take a literal claim's value out of the public graph.

        The same value may still be stated by the record's own column or by
        another accepted claim, and publishing this claim replaced whatever
        else was stated for the predicate, links included, so the columns,
        the other accepted claims and the accepted relationship edges are
        written back.
        """
        from apps.cidoc_data.assertion_validation import is_relationship_property
        from apps.cidoc_data.models import HeritageAssertion
        from apps.cidoc_data.publication_policy import (
            is_curated_assertion,
            is_published_for_rdf,
        )
        from apps.cidoc_data.rdf_entity_projection import (
            _escape_literal_lexical,
            _Triple,
            tripleset_for_metadata_instance,
        )
        from apps.graph.kg_engine.assertion_projection import XSD_STRING

        prop = (assertion.asserted_property or "").strip()
        # The value published may be the one the row held before this save.
        values = [
            v
            for v in {
                assertion.asserted_value or "",
                getattr(assertion, "_value_before_save", ""),
            }
            if v.strip()
        ]
        public = GraphPartition.PUBLIC.uri()
        if not public or not values or is_relationship_property(prop):
            return
        subject = django_instance_from_assertion(assertion, as_object=False)
        if subject is None:
            return
        uri = resource_uri_for_instance(subject)
        predicate = relationship_predicate_uri(prop)
        for value in values:
            self.store.update(
                f"DELETE WHERE {{ GRAPH <{public}> {{ <{uri}> <{predicate}> "
                f'"{_escape_literal_lexical(value)}"^^<{XSD_STRING}> . }} }}\n'
            )
        if not is_published_for_rdf(subject):
            return
        columns, _ = tripleset_for_metadata_instance(
            subject,
            resource_uri_fn=resource_uri_for_instance,
            label_fn=label_for_instance,
        )
        stated = [t for t in columns if t.subj == uri and t.pred == predicate]
        others = (
            HeritageAssertion.objects.filter(
                content_type_id=assertion.content_type_id,
                object_id=assertion.object_id,
                reconciliation_status="accepted",
            )
            .exclude(pk=assertion.pk)
            .exclude(superseded_by__reconciliation_status="accepted")
        )
        stated += [
            _Triple(uri, predicate, None, (other.asserted_value, XSD_STRING))
            for other in others
            if (other.asserted_value or "").strip()
            and not is_relationship_property(other.asserted_property)
            and relationship_predicate_uri(other.asserted_property) == predicate
            and is_curated_assertion(other)
        ]
        self.store.insert_triples(graph_uri=public, triples=stated)
        edges = (
            HeritageAssertion.objects.filter(
                content_type_id=assertion.content_type_id,
                object_id=assertion.object_id,
                reconciliation_status="accepted",
                asserted_property__startswith="relationship.",
            )
            .exclude(superseded_by__reconciliation_status="accepted")
            .select_related("source")
        )
        for edge in edges:
            if relationship_predicate_uri(edge.asserted_property) == predicate:
                self.publish_assertion(edge)

    def remove_event_node(self, assertion: Any) -> None:
        """Take this assertion's event node out of its project graph."""
        prop = (assertion.asserted_property or "").strip()
        if prop not in EVENT_TRIGGER_MAP or not assertion.project_id:
            return
        from apps.cidoc_data.timespan import timespan_uri_for_assertion

        graph = GraphPartition.PROJECT.uri(suffix=str(assertion.project_id))
        for subject in (
            _event_uri(assertion, EVENT_TRIGGER_MAP[prop][2]),
            timespan_uri_for_assertion(assertion.pk),
        ):
            self.store.delete_subject(subject_uri=subject, graph_uri=graph)

    def delete_resource(self, uri: str, graph: GraphPartition = GraphPartition.PUBLIC) -> bool:
        if not self.enabled():
            return False
        graph_uri = graph.uri()
        ok = self.store.delete_subject(subject_uri=uri, graph_uri=graph_uri)
        if not ok:
            from apps.graph.kg_engine.outbox import enqueue_delete_subject

            enqueue_delete_subject(
                subject_uri=uri, graph_uri=graph_uri, error="delete failed"
            )
        return ok

    def promote_agent_ntriples(self, ntriples: str) -> bool:
        return promote_ntriples_to_public(ntriples, store=self.store)

    def promote_document(self, document_id: str) -> bool:
        return promote_document_graph_to_public(document_id, store=self.store)

    def rebuild_public_graph(self, *, include_unpublished: bool = False) -> int:
        from apps.cidoc_data.models import MetaData
        from apps.cidoc_data.publication_policy import is_published_for_rdf
        from apps.graph.open_data import discard_snapshot
        from django.apps import apps as django_apps

        if not self.enabled():
            return 0
        count = 0
        cfg = django_apps.get_app_config("cidoc_data")
        for model in cfg.get_models():
            if (
                not issubclass(model, MetaData)
                or model is MetaData
                or model._meta.abstract
            ):
                continue
            for obj in model.objects.all().iterator():
                uri = resource_uri_for_instance(obj)
                if not include_unpublished and not is_published_for_rdf(obj):
                    self.delete_resource(uri)
                    continue
                result = self.publish_metadata_instance(obj)
                if result.stored:
                    count += 1
        # Last, so nothing projected above can put a reference back.
        self.purge_private_references()
        discard_snapshot()
        return count

    def purge_private_references(self) -> None:
        """Take private records and withheld claims out of every graph.

        Earlier projections, project and dataset graphs and queued inserts can
        all still carry them.
        """
        from apps.cidoc_data.models import HeritageAssertion
        from apps.cidoc_data.publication_policy import (
            is_private_model,
            withheld_property_q,
        )
        from apps.graph.models import RDFSyncOutbox
        from django.apps import apps as django_apps

        iris = private_resource_iris()
        ends = withheld_property_q()
        for model in django_apps.get_app_config("cidoc_data").get_models():
            if not is_private_model(model):
                continue
            ct = ContentType.objects.get_for_model(model)
            ends |= Q(content_type=ct) | Q(object_content_type=ct)

        # A claim's own graphs describe it even where they name no record.
        for pk in HeritageAssertion.objects.filter(ends).values_list("pk", flat=True):
            for partition in (
                GraphPartition.ASSERTION,
                GraphPartition.PROVENANCE,
                GraphPartition.SNAPSHOT,
            ):
                self.store.clear_named_graph(partition.uri(suffix=str(pk)))

        predicates = _withheld_predicate_uris()
        patterns = [
            pattern
            for iri in sorted(iris)
            for pattern in (f"<{iri}> ?p ?o", f"?s ?p <{iri}>")
        ] + [f"?s <{predicate}> ?o" for predicate in sorted(predicates)]
        for pattern in patterns:
            for where in (f"GRAPH ?g {{ {pattern} . }}", f"{pattern} ."):
                if not self.store.update(f"DELETE WHERE {{ {where} }}\n"):
                    raise RuntimeError(
                        "Could not remove private records from the graph."
                    )

        queued = RDFSyncOutbox.objects.filter(
            processed_at__isnull=True,
            operation=RDFSyncOutbox.Operation.INSERT_NT,
        )
        for row in queued.iterator():
            body = row.payload.get("ntriples") or ""
            if any(f"<{iri}>" in body for iri in iris | predicates):
                row.processed_at = timezone.now()
                row.last_error = "Not replayed: names a private record."
                row.save(update_fields=["processed_at", "last_error"])

    def load_schema_tbox(self, ontology_path: Path | None = None) -> bool:
        from django.core.management import call_command

        call_command(
            "rdf_load_tbox",
            ontology_path=str(ontology_path) if ontology_path else "",
        )
        return True

    def stats(self) -> StoreStats:
        return self.store.stats(
            public_graph_uri=GraphPartition.PUBLIC.uri(),
            schema_graph_uri=GraphPartition.SCHEMA.uri(),
        )

    def neighborhood(
        self, subject_uri: str, *, limit: int = 50, include_lux: bool = False
    ) -> list[dict[str, str]]:
        if include_lux:
            return fetch_federated_neighborhood(
                subject_uri, limit=limit, store=self.store, include_lux=True
            )
        return fetch_neighborhood(subject_uri, limit=limit, store=self.store)

    def type_histogram(self) -> list[dict[str, str]]:
        return fetch_type_counts(store=self.store)

    def graph(
        self,
        *,
        node_limit: int = 600,
        edge_limit: int = 3000,
        include_lux: bool = False,
    ) -> dict[str, list[dict[str, str]]]:
        """Whole public-graph projection (typed nodes + real edges) for the museum."""
        if include_lux:
            return fetch_museum_projection_with_lux(
                store=self.store, node_limit=node_limit, edge_limit=edge_limit
            )
        return fetch_graph_projection(
            store=self.store, node_limit=node_limit, edge_limit=edge_limit
        )

    def query(self, sparql: str) -> list[dict[str, str]]:
        return self.store.select(sparql)

    def _store_replace(
        self,
        *,
        subject_uri: str,
        triples: list[Any],
        managed_predicate_iris: set[str],
        graph_uri: str | None,
        skip_shacl: bool,
    ) -> bool:
        del skip_shacl
        endpoint = str(getattr(settings, "RDF_ENDPOINT_URL", "") or "").strip()
        if endpoint:
            return self.store.replace_managed_triples(
                subject_uri=subject_uri,
                managed_predicate_iris=managed_predicate_iris,
                triples=triples,
                graph_uri=graph_uri,
            )
        return self.store.local_replace_managed_triples(
            subject_uri=subject_uri,
            managed_predicate_iris=managed_predicate_iris,
            triples=triples,
            graph_uri=graph_uri,
        )

    def _validate_shacl(self, triples: list[Any]) -> tuple[bool | None, str]:
        if not getattr(settings, "RDF_SHACL_VALIDATE_ON_WRITE", False):
            return None, ""
        from apps.cidoc_data.shacl_validate import validate_projection_triples

        conforms, report = validate_projection_triples(triples)
        if not conforms:
            logger.warning("SHACL validation failed:\n%s", report[:2000])
        return conforms, report


@lru_cache(maxsize=1)
def get_kg_engine() -> KnowledgeGraphEngine:
    return KnowledgeGraphEngine()


# Convenience aliases used by legacy rdf_publish / signals
def publish_metadata(instance: Any) -> bool:
    return get_kg_engine().publish_metadata_instance(instance).stored


def publish_cultural_entity(entity: Any) -> bool:
    return get_kg_engine().publish_cultural_entity(entity).stored
