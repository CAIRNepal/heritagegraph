"""Turn a run's graph into the profile the platform accepts.

Only records of the supported classes can be published, under
``<resource_ns><kind>/<token>``. Everything left out is reported, never dropped
silently. The rules come from the server; these are the fallback.
"""

from __future__ import annotations

import hashlib
import re
from collections import Counter

from ..core.errors import USAGE, HgError

PLATFORM_HG = "https://cair-nepal.org/heritagegraph/"
CRM = "http://www.cidoc-crm.org/cidoc-crm/"
GEO_WKT = "http://www.opengis.net/ont/geosparql#asWKT"
P168 = CRM + "P168_place_is_defined_by"
OTHER_NAMESPACES = ("https://w3id.org/heritagegraph/",)
LIVE_IRI = re.compile(r"https://api\.heritagegraph\.(?:cair-nepal\.org|xyz)/([a-z_]+)/(\d+)")
TOKEN = re.compile(r"[A-Za-z0-9._-]{1,64}")
DEFAULT_RULES = {
    "resource_ns": PLATFORM_HG + "resource/",
    "classes": {
        PLATFORM_HG + "ArchitecturalStructure": "structure",
        PLATFORM_HG + "BuddhistMonument": "monument",
        PLATFORM_HG + "Festival": "festival",
        PLATFORM_HG + "Deity": "deity",
        CRM + "E21_Person": "person",
        PLATFORM_HG + "Guthi": "guthi",
        PLATFORM_HG + "RitualEvent": "ritual",
    },
    "licences": [],
    "max_bytes": 20 * 1024 * 1024,
}
ENUM_PREDICATES = ("existenceStatus", "hasArchitecturalStyle", "guthiType", "ritualType")


def rdflib_module():
    try:
        import rdflib
    except ImportError as exc:
        raise HgError(
            "Preparing a dataset needs the RDF library.",
            code="runs_extra_missing",
            exit_code=USAGE,
            command='uv tool install "heritagegraph-cli[runs]"',
        ) from exc
    return rdflib


def _local(iri: str) -> str:
    return re.split(r"[#/]", iri.rstrip("#/"))[-1]


def load(data: bytes, format: str):
    rdflib = rdflib_module()
    try:
        if format == "nquads":
            dataset = rdflib.Dataset()
            dataset.parse(data=data, format="nquads")
            graph = rdflib.Graph()
            for s, p, o, _ in dataset.quads():
                graph.add((s, p, o))
            return graph
        graph = rdflib.Graph()
        graph.parse(data=data, format=format)
        return graph
    except Exception as exc:  # noqa: BLE001 - rdflib raises many types
        raise HgError(f"The graph cannot be read: {exc}", code="invalid_rdf", exit_code=USAGE) from exc


def convert(source, rules: dict | None = None, *, include_restricted: bool = False):
    """``(graph, report)``. The source graph is not changed."""
    rdflib = rdflib_module()
    URIRef, Literal, RDF, RDFS = rdflib.URIRef, rdflib.Literal, rdflib.RDF, rdflib.RDFS
    rules = {**DEFAULT_RULES, **(rules or {})}
    resource_ns, classes = rules["resource_ns"], rules["classes"]

    def platform(term):
        if isinstance(term, URIRef):
            for other in OTHER_NAMESPACES:
                if str(term).startswith(other):
                    return URIRef(PLATFORM_HG + str(term)[len(other) :])
        return term

    graph = rdflib.Graph()
    for triple in source:
        graph.add(tuple(platform(t) for t in triple))

    dropped: list[dict] = []
    restricted = {
        s for s, p, o in graph
        if str(p).endswith("/accessRights") and str(o).lower() not in ("public", "open")
    }  # fmt: skip
    mapping: dict = {}
    types: dict = {}
    for subject in sorted(set(graph.subjects()), key=str):
        if not isinstance(subject, URIRef):
            continue
        found = {str(t) for t in graph.objects(subject, RDF.type)}
        kinds = {classes[t]: t for t in found if t in classes}
        # A monument is also a structure; the platform wants the narrower one.
        if "monument" in kinds:
            kinds.pop("structure", None)
        label = next(graph.objects(subject, RDFS.label), None)
        reason = ""
        if not kinds:
            reason = "class the catalog does not show: " + (", ".join(sorted(map(_local, found))) or "untyped")
        elif len(kinds) > 1:
            reason = "more than one catalog class"
        elif label is None or len(str(label).strip()) < 2:
            reason = "no usable rdfs:label"
        elif subject in restricted and not include_restricted:
            reason = "restricted source material"
        if reason:
            dropped.append({"subject": str(subject), "label": str(label or ""), "reason": reason})
            continue
        ((kind, type_iri),) = kinds.items()
        live = LIVE_IRI.fullmatch(str(subject))
        existing = str(subject).startswith(resource_ns)
        if live:
            token = live.group(2)  # an existing record: this updates it
        else:
            token = _local(str(subject))
            digest = hashlib.sha256(str(subject).encode()).hexdigest()[:8]
            if not TOKEN.fullmatch(token):
                token = (re.sub(r"[^A-Za-z0-9._-]", "-", token)[:50] or "x") + "-" + digest
            elif token.isdigit() and not existing:
                token = f"new-{token}"  # a bare number would claim an existing record
        target = URIRef(f"{resource_ns}{kind}/{token}")
        if target in mapping.values():
            target = URIRef(f"{target}-{hashlib.sha256(str(subject).encode()).hexdigest()[:8]}")
        mapping[subject] = target
        types[subject] = URIRef(type_iri)

    out = rdflib.Graph()
    out.bind("hg", PLATFORM_HG)
    out.bind("crm", CRM)
    lost: Counter = Counter()
    enum_predicates = {URIRef(PLATFORM_HG + p) for p in ENUM_PREDICATES}
    tradition = URIRef(PLATFORM_HG + "hasReligiousTradition")
    geometry = (URIRef(P168), URIRef(GEO_WKT))
    for subject, target in mapping.items():
        out.add((target, RDF.type, types[subject]))
        for predicate, value in graph.predicate_objects(subject):
            if predicate == RDF.type:
                continue
            if predicate in geometry and isinstance(value, Literal):
                out.add((target, URIRef(GEO_WKT), Literal(str(value))))
            elif isinstance(value, Literal):
                out.add((target, predicate, value))
            elif value in mapping:
                out.add((target, predicate, mapping[value]))
            elif predicate in enum_predicates:
                out.add((target, predicate, Literal(_local(str(value)))))
            elif predicate == tradition:
                out.add((target, predicate, URIRef(f"{PLATFORM_HG}ReligiousTradition#{_local(str(value))}")))
            else:
                # A location node is not published, but its point and name are.
                points = [o for g in geometry for o in graph.objects(value, g) if isinstance(o, Literal)]
                name = next(graph.objects(value, RDFS.label), None)
                if points:
                    out.add((target, URIRef(GEO_WKT), Literal(str(points[0]))))
                if name is not None and _local(str(predicate)) in (
                    "P55_has_current_location", "P7_took_place_at",
                ):  # fmt: skip
                    out.add((target, predicate, Literal(str(name))))
                elif not points:
                    lost[_local(str(predicate))] += 1
    report = {
        "records": [
            {"from": str(s), "to": str(t), "label": str(next(graph.objects(s, RDFS.label), "")),
             "updates_existing": t.rsplit("/", 1)[-1].isdigit()}
            for s, t in mapping.items()
        ],
        "left_out": dropped,
        "links_left_out": dict(sorted(lost.items())),
        "restricted_left_out": 0 if include_restricted else len(restricted),
        "triples": len(out),
    }  # fmt: skip
    return out, report
