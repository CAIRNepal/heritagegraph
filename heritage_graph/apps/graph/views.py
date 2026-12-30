"""Knowledge graph HTTP API (SPARQL-backed)."""

from __future__ import annotations

import re

from apps.cidoc_data.rdf_signals import is_readonly_sparql_query
from apps.graph.kg_engine.engine import get_kg_engine
from apps.graph.kg_engine.lux_museum import (
    is_lux_stub_uri,
    lux_imported_graph_uri,
    museum_include_lux_default,
)
from apps.graph.kg_engine.museum_graph_enrichment import (
    collapse_cluster_duplicates,
    enrich_museum_graph_nodes,
)
from apps.graph.kg_engine.partitions import GraphPartition
from apps.graph.optional_services import rdf_not_configured_response
from rest_framework import permissions, status
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.response import Response
from rest_framework.views import APIView

_POINT_RE = re.compile(r"POINT\s*\(\s*([-\d.]+)\s+([-\d.]+)\s*\)", re.IGNORECASE)


def _local_name(iri: str) -> str:
    """Local name of an IRI (after the last # or /)."""
    if not iri:
        return ""
    for sep in ("#", "/"):
        if sep in iri:
            iri = iri.rsplit(sep, 1)[-1]
    return iri


def _resource_uri_from_ct(content_type_id, pk) -> str | None:
    """Canonical resource IRI from a (ContentType id, pk) — mirrors
    resource_uri_for_instance without fetching the row. Takes the id, not the
    FK object: ``get_for_id`` is served from ContentType's cache, whereas
    touching ``assertion.content_type`` is a query per assertion."""
    from apps.cidoc_data.cidoc_registry_keys import registry_class_key_for_model
    from apps.graph.kg_engine.uris import resource_base
    from django.contrib.contenttypes.models import ContentType

    if content_type_id is None or pk is None:
        return None
    try:
        model = ContentType.objects.get_for_id(content_type_id).model_class()
    except ContentType.DoesNotExist:
        return None
    if model is None:
        return None
    seg = registry_class_key_for_model(model) or model.__name__.lower()
    return f"{resource_base().rstrip('/')}/{str(seg).strip().lower()}/{pk}"


def _assertion_provenance_map() -> dict[tuple[str, str, str], dict]:
    """(subjectIRI, predicateIRI, objectIRI) → provenance, from accepted relationship.*
    assertions (the system of record). Lets every KG edge cite who/why/confidence/when.

    Keyed on the published predicate IRI, not the code: an ontology-slot code
    publishes under its slot_uri (`has_current_location` →
    `crm:P55_has_current_location`), so a code key never matched those edges."""
    from apps.cidoc_data.models import HeritageAssertion
    from apps.cidoc_data.publication_policy import withheld_property_q
    from apps.graph.kg_engine.uris import relationship_predicate_uri

    out: dict[tuple[str, str, str], dict] = {}
    qs = HeritageAssertion.objects.filter(
        asserted_property__startswith="relationship.",
        reconciliation_status="accepted",
    ).exclude(withheld_property_q()).select_related("source")
    for a in qs.iterator():
        s = _resource_uri_from_ct(a.content_type_id, a.object_id)
        o = _resource_uri_from_ct(a.object_content_type_id, a.object_object_id)
        if not s or not o:
            continue
        pred = relationship_predicate_uri(a.asserted_property)
        out[(s, pred, o)] = {
            "source": (a.source.name if a.source_id else None) or (a.source_citation or None),
            "citation": a.source_citation or None,
            "confidence": a.confidence or None,
            "confidenceScore": float(a.confidence_score)
            if a.confidence_score is not None
            else None,
            "assertedBy": a.attributed_to_agent or a.contributed_by or None,
            "temporalScope": a.temporal_scope_edtf or None,
            "assertedAt": a.created_at.isoformat() if a.created_at else None,
        }
    return out


from apps.cidoc_data.list_visibility import is_staff_viewer
from apps.cidoc_data.publication_policy import unpublished_resource_iris
from apps.graph.kg_engine.uris import is_safe_iri


class KnowledgeGraphStatsView(APIView):
    """GET /cidoc/kg/stats/ — triple counts and store health."""

    permission_classes = [permissions.AllowAny]

    def get(self, request, *args, **kwargs):
        unavailable = rdf_not_configured_response()
        if unavailable is not None:
            return unavailable
        engine = get_kg_engine()
        stats = engine.stats()
        return Response(
            {
                "rdf_sync_enabled": engine.enabled(),
                "store_healthy": engine.store.health(),
                "total_triples": stats.total_triples,
                "public_graph_triples": stats.public_triples,
                "schema_graph_triples": stats.schema_triples,
                "source": stats.source,
                "type_histogram": engine.type_histogram(),
            }
        )


class KnowledgeGraphNeighborhoodView(APIView):
    """GET /cidoc/kg/neighborhood/?uri=<resource-iri> — inbound/outbound edges in public graph."""

    permission_classes = [permissions.AllowAny]

    def get(self, request, *args, **kwargs):
        unavailable = rdf_not_configured_response()
        if unavailable is not None:
            return unavailable
        uri = (request.query_params.get("uri") or "").strip()
        if not uri:
            return Response(
                {"error": "Missing query parameter `uri`."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        # Interpolated into `<{subject_uri}>` and executed directly against the
        # store, so it has to be validated: this endpoint is AllowAny and does
        # not go through the CARE-filtering proxy.
        if not is_safe_iri(uri):
            return Response(
                {"error": "`uri` is not a valid resource IRI."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        limit = min(int(request.query_params.get("limit") or 50), 200)
        include_lux = _parse_include_lux(request.query_params.get("include_lux"))
        rows = get_kg_engine().neighborhood(uri, limit=limit, include_lux=include_lux)
        return Response({"uri": uri, "edges": rows, "count": len(rows), "includeLux": include_lux})


class KnowledgeGraphQueryView(APIView):
    """POST /cidoc/kg/query/ — read-only SPARQL SELECT (same guard as SparqlProxyView)."""

    permission_classes = [permissions.AllowAny]
    # Arbitrary SPARQL against the store: same cost profile as the proxy, so it
    # takes the tighter scope rather than the default anon rate.
    throttle_scope = "sparql"
    throttle_classes = [ScopedRateThrottle]

    def post(self, request, *args, **kwargs):
        unavailable = rdf_not_configured_response()
        if unavailable is not None:
            return unavailable
        sparql = (request.data.get("query") or request.data.get("sparql") or "").strip()
        if not sparql:
            return Response(
                {"error": "Missing `query` in JSON body."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not is_readonly_sparql_query(sparql):
            return Response(
                {"error": "Only read-only SPARQL is allowed."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        rows = get_kg_engine().query(sparql)
        return Response({"results": rows, "count": len(rows)})


def _parse_include_lux(raw: str | None) -> bool:
    """True when the museum should attach linked LUX stubs (never the full Yale dump)."""
    text = (raw or "").strip().lower()
    if text in {"none", "false", "0", "off", "no"}:
        return False
    if text in {"linked", "true", "1", "yes", "on"}:
        return True
    return museum_include_lux_default()


def build_graph_payload(
    *, scope: str, node_limit: int, edge_limit: int, include_lux: bool
) -> dict:
    """The render-ready public graph (nodes, edges, provenance, counts).

    Pure function of the store + Postgres; :class:`KnowledgeGraphGraphView`
    caches it for the reviewed scope (``graph_cache``).
    """
    excluded = unpublished_resource_iris() if scope == "reviewed" else set()
    projection = get_kg_engine().graph(
        node_limit=node_limit,
        edge_limit=edge_limit,
        include_lux=include_lux,
    )
    lux_links = projection.pop("lux_links", []) if include_lux else []
    lux_sampled: set[str] = set(projection.pop("lux_sampled", []) or [])
    external_by_lux: dict[str, str | None] = {}
    for link in lux_links:
        external_by_lux[getattr(link, "lux", "")] = getattr(link, "external", None)

    # Aggregate node rows (one row per type/wkt combination) into one entry per IRI.
    nodes: dict[str, dict] = {}
    for row in projection["nodes"]:
        iri = row.get("s")
        if not iri or iri in excluded:
            continue
        node = nodes.setdefault(
            iri,
            {
                "id": iri,
                "types": [],
                "label": None,
                "labels": {},
                "comment": None,
                "lat": None,
                "long": None,
                "inceptionYear": None,
                "imageUrl": None,
                "images": [],
                "imageCredits": {},
                "narrativeSource": None,
                "imageSource": None,
                "sourceLayer": "lux" if is_lux_stub_uri(iri) else "curated",
                "externalUri": external_by_lux.get(iri),
            },
        )
        type_iri = row.get("type")
        if type_iri and type_iri not in node["types"]:
            node["types"].append(type_iri)
        if row.get("label"):
            node["labels"].setdefault((row.get("labelLang") or "").lower(), row["label"])
        if not node["comment"] and row.get("comment"):
            node["comment"] = row["comment"]
        if not node["comment"] and row.get("crmNote"):
            node["comment"] = row["crmNote"]
            node["narrativeSource"] = node.get("narrativeSource") or "rdf_p3_note"
        image = row.get("image")
        if image:
            imgs: list[str] = node["images"]
            if image not in imgs:
                imgs.append(image)
            if not node["imageUrl"]:
                node["imageUrl"] = image
            if not node.get("imageSource"):
                node["imageSource"] = "rdf_schema_image"
        wkt = row.get("wkt")
        if wkt and node["lat"] is None:
            m = _POINT_RE.search(str(wkt))
            if m:
                # WKT is POINT(longitude latitude).
                node["long"], node["lat"] = m.group(1), m.group(2)
        if not node.get("externalUri") and row.get("external"):
            node["externalUri"] = row.get("external")

    # Display label: English, then the romanised corpus default, then any;
    # the IRI local name only when a resource carries no rdfs:label.
    for node in nodes.values():
        labels = node["labels"]
        node["label"] = next(
            (labels[k] for k in ("en", "ne-latn", "") if labels.get(k)),
            next(iter(labels.values()), None),
        ) or _local_name(node["id"])

    if include_lux and excluded:
        curated_ids = {
            iri for iri, node in nodes.items() if node.get("sourceLayer") == "curated"
        }
        linked_lux: set[str] = set()
        for row in projection["edges"]:
            s, o = row.get("s"), row.get("o")
            if s in curated_ids and is_lux_stub_uri(o):
                linked_lux.add(o)
            if o in curated_ids and is_lux_stub_uri(s):
                linked_lux.add(s)
        for iri in list(nodes):
            if (
                nodes[iri].get("sourceLayer") == "lux"
                and iri not in linked_lux
                and iri not in lux_sampled
            ):
                del nodes[iri]

    node_ids = set(nodes)
    edges_raw = []
    for row in projection["edges"]:
        s, p, o = row.get("s"), row.get("p"), row.get("o")
        if not (s and p and o) or s == o:
            continue
        if s not in node_ids or o not in node_ids:
            continue
        edges_raw.append(
            {
                "source": s,
                "target": o,
                "predicate": p,
                "predicateLocal": _local_name(p),
            }
        )
    enrich_museum_graph_nodes(nodes, edges_raw)

    # Provenance per edge (source/confidence/asserter/temporal) from accepted
    # assertions — makes every relationship citable, a research-grade requirement.
    provenance = _assertion_provenance_map()

    edges = []
    edges_with_prov = 0
    for row in projection["edges"]:
        s, p, o = row.get("s"), row.get("p"), row.get("o")
        if not (s and p and o) or s == o:
            continue
        if s not in node_ids or o not in node_ids:
            continue
        p_local = _local_name(p)
        prov = provenance.get((s, p, o))
        if prov:
            edges_with_prov += 1
        edges.append(
            {
                "source": s,
                "target": o,
                "predicate": p,
                "predicateLocal": p_local,
                "predicateLabel": row.get("plabel") or p_local,
                # null for FK-relation/structural edges (provenance = the entity's own record)
                "provenance": prov,
            }
        )

    # Identity clusters collapse to one node here, not in each client.
    nodes, edges = collapse_cluster_duplicates(nodes, edges)
    edges_with_prov = sum(1 for e in edges if e.get("provenance"))

    graph_label = GraphPartition.PUBLIC.uri()
    if include_lux and lux_imported_graph_uri():
        graph_label = f"{graph_label}+lux-linked"

    return {
            "graph": graph_label,
            "layers": [
                layer
                for layer in (
                    GraphPartition.PUBLIC.uri(),
                    lux_imported_graph_uri() if include_lux else None,
                )
                if layer
            ],
            "scope": scope,
            "includeLux": include_lux,
            "luxLinkCount": len(lux_links),
            "nodes": list(nodes.values()),
            "edges": edges,
            "counts": {
                "nodes": len(nodes),
                "edges": len(edges),
                "edgesWithProvenance": edges_with_prov,
                "luxNodes": sum(1 for n in nodes.values() if n.get("sourceLayer") == "lux"),
            },
        }


class KnowledgeGraphGraphView(APIView):
    """GET /cidoc/kg/graph/ — whole public-graph projection as render-ready JSON.

    Returns ontology-typed nodes (`rdf:type` IRIs) and the real edges between
    them, so the heritage museum and the graph view display the actual
    knowledge graph instead of a client-side heuristic reconstruction. The
    frontend maps each type IRI to a NodeType via the generated
    RDF_CLASS_URI_TO_NODE_TYPE table.

    The reviewed scope is identical for every visitor, so it is served from
    the shared cache (``kg_engine.graph_cache``): ``X-KG-Cache`` says whether
    this response was a ``hit``, a ``stale`` copy served during a rebuild, or
    ``built`` now. ``scope=all`` (staff only) is never cached.
    """

    permission_classes = [permissions.AllowAny]

    def get(self, request, *args, **kwargs):
        unavailable = rdf_not_configured_response()
        if unavailable is not None:
            return unavailable
        try:
            node_limit = min(int(request.query_params.get("node_limit") or 2000), 5000)
            edge_limit = min(int(request.query_params.get("edge_limit") or 3000), 10000)
        except ValueError:
            return Response(
                {"error": "`node_limit` and `edge_limit` must be integers."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        node_limit, edge_limit = max(node_limit, 1), max(edge_limit, 0)
        # Default to the curated graph: a public/unauthenticated request only ever
        # sees reviewed data. scope=all (every typed entity, incl. draft/pending/
        # rejected) is a staff affordance and requires staff, so
        # unreviewed or rejected contributions are never world-readable.
        scope = (request.query_params.get("scope") or "reviewed").strip().lower()
        if scope != "all" or not is_staff_viewer(request):
            scope = "reviewed"
        include_lux = _parse_include_lux(request.query_params.get("include_lux"))
        params = {
            "scope": scope,
            "node_limit": node_limit,
            "edge_limit": edge_limit,
            "include_lux": include_lux,
        }
        if scope == "all":
            response = Response(build_graph_payload(**params))
            response["X-KG-Cache"] = "bypass"
            return response

        from apps.graph.kg_engine import graph_cache

        def schedule() -> bool:
            from apps.graph.tasks import rebuild_kg_graph_cache
            from task_dispatch import async_tasks_enabled, safe_delay

            if not async_tasks_enabled():
                return False
            return safe_delay(rebuild_kg_graph_cache, **params) is not None

        payload, state = graph_cache.get_or_build(
            graph_cache.params_key(**params),
            lambda: build_graph_payload(**params),
            schedule_rebuild=schedule,
        )
        response = Response(payload)
        response["X-KG-Cache"] = state
        return response
