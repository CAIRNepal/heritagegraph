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
        PLATFORM_HG + "ReligiousTradition": "tradition",
        PLATFORM_HG + "IconographicObject": "iconography",
        PLATFORM_HG + "HistoricalEvent": "event",
    },
    "licences": [],
    "max_bytes": 20 * 1024 * 1024,
}
DCTERMS = "http://purl.org/dc/terms/"
OWL_SAMEAS = "http://www.w3.org/2002/07/owl#sameAs"
# Narrower classes the catalog lists as their parent. The file keeps the narrower type too.
SUBCLASSES = {
    PLATFORM_HG + "ReligiousStructure": PLATFORM_HG + "ArchitecturalStructure",
    PLATFORM_HG + "WaterStructure": PLATFORM_HG + "ArchitecturalStructure",
}
# Predicates read into the facts below instead of being carried as links.
FLATTENED = (PLATFORM_HG + "mentionedInSource", OWL_SAMEAS, CRM + "P108i_was_produced_by")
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


def _first_text(graph, subject, predicate) -> str:
    """One value of a property, the same on every run; literals before IRIs."""
    values = sorted(graph.objects(subject, predicate), key=lambda o: (not hasattr(o, "language"), str(o)))
    return str(values[0]).strip() if values else ""


def _source_citations(graph, subject) -> list[str]:
    """One line per source the record names: title, publisher, retrieval date, address."""
    rdflib = rdflib_module()
    hg, label = rdflib.Namespace(PLATFORM_HG), rdflib.RDFS.label
    lines = []
    for node in sorted(graph.objects(subject, hg.mentionedInSource), key=str):
        parts = [_first_text(graph, node, label)]
        publisher = next(graph.objects(node, hg.sourcePublisher), None)
        if publisher is not None:
            parts.append(_first_text(graph, publisher, label))
        retrieved = _first_text(graph, node, rdflib.URIRef("http://www.w3.org/ns/prov#generatedAtTime")) or (
            _first_text(graph, node, hg.generatedAtTime)
        )
        if retrieved:
            parts.append(f"retrieved {retrieved[:10]}")
        parts.append(_first_text(graph, node, hg.sourceUrl))
        line = ". ".join(p for p in parts if p)
        if not line and isinstance(node, rdflib.URIRef):
            line = str(node)
        if line:
            lines.append(line)
    # The item in another database that the record was taken from or matches exactly.
    lines += sorted(str(o) for o in graph.objects(subject, rdflib.URIRef(OWL_SAMEAS)))
    return lines


def _production_dates(graph, subject) -> str:
    """Gregorian year or year range of the record's production, as EDTF."""
    rdflib = rdflib_module()
    crm = rdflib.Namespace(CRM)
    starts, ends = [], []
    for production in graph.objects(subject, crm.P108i_was_produced_by):
        for span in graph.objects(production, crm["P4_has_time-span"]):
            for found, name in ((starts, "P82a_begin_of_the_begin"), (ends, "P82b_end_of_the_end")):
                for value in graph.objects(span, crm[name]):
                    year = re.match(r"(\d{4})-", str(value))
                    if year:
                        found.append(year.group(1))
    years = sorted(set(starts + ends))
    if not years:
        return ""
    return years[0] if len(years) == 1 else f"{years[0]}/{years[-1]}"


def _place_name(graph, node) -> str:
    """The node's own label, else the labels of the places it falls within (district, province)."""
    rdflib = rdflib_module()
    within = rdflib.URIRef(CRM + "P89_falls_within")
    own = _place_label(graph, node)
    if own:
        return own
    names, seen = [], {node}
    node = next(graph.objects(node, within), None)
    while node is not None and node not in seen:
        seen.add(node)
        name = _place_label(graph, node)
        if name and name not in names:
            names.append(name)
        node = next(graph.objects(node, within), None)
    return ", ".join(names)


def _place_label(graph, node) -> str:
    rdflib = rdflib_module()
    labels = [o for o in graph.objects(node, rdflib.RDFS.label) if isinstance(o, rdflib.Literal)]
    rank = {"en": 0, None: 1, "tr": 2, "ne": 3}
    labels.sort(key=lambda o: (rank.get(o.language, 4), str(o)))
    return str(labels[0]) if labels else ""


def convert(source, rules: dict | None = None, *, include_restricted: bool = False):
    """``(graph, report)``. The source graph is not changed."""
    rdflib = rdflib_module()
    URIRef, Literal, RDF, RDFS = rdflib.URIRef, rdflib.Literal, rdflib.RDF, rdflib.RDFS
    rules = {**DEFAULT_RULES, **(rules or {})}
    resource_ns = rules["resource_ns"]
    # Places are listed apart: only a server that takes them as records sends them.
    classes = {**rules["classes"], **rules.get("place_classes", {})}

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
    taken: set = set()  # the targets, for a collision check that stays linear
    types: dict = {}
    narrower: dict = {}
    for subject in sorted(set(graph.subjects()), key=str):
        if not isinstance(subject, URIRef):
            continue
        found = {str(t) for t in graph.objects(subject, RDF.type)}
        kinds = {classes[t]: t for t in found if t in classes}
        generalised = sorted(t for t in found if SUBCLASSES.get(t) in classes)
        if not kinds and generalised:
            kinds = {classes[SUBCLASSES[t]]: SUBCLASSES[t] for t in generalised}
            narrower[subject] = generalised
        # A monument is also a structure; the platform wants the narrower one.
        if "monument" in kinds:
            kinds.pop("structure", None)
        label = next(graph.objects(subject, RDFS.label), None)
        # A place node usually only locates another record, and is folded into
        # it below. It is a record of its own only under a platform address.
        helper = set(kinds) == {"location"} and not (
            str(subject).startswith(resource_ns) or LIVE_IRI.fullmatch(str(subject))
        )
        reason = ""
        if helper:
            reason = "a place that only locates another record"
        elif not kinds:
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
        if target in taken:
            target = URIRef(f"{target}-{hashlib.sha256(str(subject).encode()).hexdigest()[:8]}")
        mapping[subject] = target
        taken.add(target)
        types[subject] = URIRef(type_iri)

    out = rdflib.Graph()
    out.bind("hg", PLATFORM_HG)
    out.bind("crm", CRM)
    out.bind("dcterms", DCTERMS)
    lost: Counter = Counter()
    enum_predicates = {URIRef(PLATFORM_HG + p) for p in ENUM_PREDICATES}
    tradition = URIRef(PLATFORM_HG + "hasReligiousTradition")
    geometry = (URIRef(P168), URIRef(GEO_WKT))
    for subject, target in mapping.items():
        out.add((target, RDF.type, types[subject]))
        for subclass in narrower.get(subject, ()):
            out.add((target, RDF.type, URIRef(subclass)))
        for line in _source_citations(graph, subject):
            out.add((target, URIRef(DCTERMS + "source"), Literal(line)))
        built = _production_dates(graph, subject)
        if built:
            out.add((target, URIRef(DCTERMS + "created"), Literal(built)))
        for predicate, value in graph.predicate_objects(subject):
            if predicate == RDF.type:
                continue
            if str(predicate) in FLATTENED:
                if str(predicate) == CRM + "P108i_was_produced_by" and not built:
                    lost[_local(str(predicate))] += 1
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
                located = _local(str(predicate)) in ("P55_has_current_location", "P7_took_place_at")
                name = _place_name(graph, value) if located else ""
                if points:
                    out.add((target, URIRef(GEO_WKT), Literal(str(points[0]))))
                if name:
                    # The platform's shapes want an IRI for P55/P7, so a name goes here.
                    out.add((target, URIRef(DCTERMS + "spatial"), Literal(name)))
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
        "published_as_parent_class": dict(sorted(Counter(
            _local(t) for s in mapping for t in narrower.get(s, ())).items())),
        "restricted_left_out": 0 if include_restricted else len(restricted),
        "triples": len(out),
    }  # fmt: skip
    return out, report
