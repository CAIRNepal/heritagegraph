"""Turn a run's graph into the profile the platform accepts.

Only records of the supported classes can be published, under
``<resource_ns><kind>/<token>``. Everything left out is reported, never dropped
silently. The rules come from the server; these are the fallback.
"""

from __future__ import annotations

import hashlib
import re
from collections import Counter

from ..core.errors import CHECKS_FAILED, USAGE, HgError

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
    # Given apart by the server too: only a newer server takes these.
    "place_classes": {CRM + "E53_Place": "location"},
    "record_kinds": {
        "object": CRM + "E22_Human-Made_Object",
        "manuscript": CRM + "E22_Human-Made_Object",
        "document": CRM + "E73_Information_Object",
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
# Taken up later than the two above. Their subjects get addresses after every
# subject that converted before, so no address that is already bound can move.
LATER_SUBCLASSES = {
    **{
        PLATFORM_HG + name: PLATFORM_HG + "ArchitecturalStructure"
        for name in ("Temple", "Stupa", "Chaitya", "Pati", "Sattal", "Dharmashala", "RestHouse",
                     "DhungeDhara", "Pokhari", "KumariHouse")
    },  # fmt: skip
    PLATFORM_HG + "Paubha": PLATFORM_HG + "IconographicObject",
    PLATFORM_HG + "Murti": PLATFORM_HG + "IconographicObject",
}
# The values of the platform's structure type; any other narrower class is left as stated.
STRUCTURE_TYPES = ("Temple", "Stupa", "Chaitya", "Pati", "Sattal", "Dharmashala", "DhungeDhara", "Pokhari")
# Records that can identify living children: never converted, nor the people they name.
PRIVATE_CLASSES = tuple(
    PLATFORM_HG + name
    for name in ("KumariTenure", "KumariSelection", "KumariRetirement", "KumariEnthronementEvent",
                 "KumariLifecycleEvent", "KumariRetirementEvent", "KumariSelectionEvent")
)  # fmt: skip
PRIVATE_REASON = (
    "This file has Kumari records or properties, which can identify living children. "
    "Nothing in it is converted or uploaded."
)
# The server's list (publication_policy.WITHHELD_SLOTS): the Kumari properties.
WITHHELD_SLOTS = (
    "assumes_role bounds_tenure confers_role embodied_deity ended_tenure_of enthroned_person "
    "enthroned_through has_criterion has_provenance_assertion has_retirement_event initiated_tenure "
    "is_critical_for_festival part_of_selection residence_structure retired_through role_deity "
    "selected_person selected_through selection_criteria_met supported_by_institution"
).split()
WITHHELD = re.compile(
    r"[/#](" + "|".join("[_-]?".join(s.split("_")) for s in WITHHELD_SLOTS) + r")$", re.IGNORECASE
)
# A person named by a manuscript of this year or later may be living.
LIVING_FROM = 1945
SIDDHAM = re.compile(r"IN\d{5}")
PERSON_NOTES = ("Colophon, as transcribed", "Donor, as catalogued:", "Commentator, as catalogued:")
ALT_LABEL = "http://www.w3.org/2004/02/skos/core#altLabel"
RDFS_SEEALSO = "http://www.w3.org/2000/01/rdf-schema#seeAlso"
SCHEMA_LANGUAGE = "http://schema.org/inLanguage"
DATASET_NS = PLATFORM_HG + "dataset/"
ARCHIVE_CLASSES = (
    PLATFORM_HG + "ArchivalRecord",
    PLATFORM_HG + "InformationObject",
    "http://www.cidoc-crm.org/extensions/crmdig/D1_Digital_Object",
)
DCMITYPE = "http://purl.org/dc/dcmitype/"
# Predicates read into the facts below instead of being carried as links.
FLATTENED = (
    PLATFORM_HG + "mentionedInSource",
    PLATFORM_HG + "structureType",
    OWL_SAMEAS,
    RDFS_SEEALSO,
    CRM + "P108i_was_produced_by",
    CRM + "P1_is_identified_by",
)
# Links a collection or document record keeps when the other end is a record too.
RECORD_LINKS = (
    CRM + "P129_is_about",
    CRM + "P46i_forms_part_of",
    PLATFORM_HG + "hasDigitalRepresentation",
    PLATFORM_HG + "commissionedBy",
)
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
    named = set(graph.objects(subject, hg.mentionedInSource))
    # Where a claim about the record was taken from is a source of the record too.
    for claim in graph.subjects(hg.assertsAbout, subject):
        named |= set(graph.objects(claim, rdflib.URIRef("http://www.w3.org/ns/prov#wasDerivedFrom")))
    for node in sorted(named, key=str):
        parts = [_first_text(graph, node, label)]
        publisher = next(graph.objects(node, hg.sourcePublisher), None)
        if publisher is not None:
            parts.append(_first_text(graph, publisher, label))
        retrieved = _first_text(graph, node, rdflib.URIRef("http://www.w3.org/ns/prov#generatedAtTime")) or (
            _first_text(graph, node, hg.generatedAtTime)
        )
        if retrieved:
            parts.append(f"retrieved {retrieved[:10]}")
        citation = _first_text(graph, node, hg.sourceCitation)
        if citation and citation != parts[0] and node not in set(graph.objects(subject, hg.mentionedInSource)):
            parts.insert(1, citation)
        parts.append(_first_text(graph, node, hg.sourceUrl))
        line = ". ".join(p for p in parts if p)
        if not line and isinstance(node, rdflib.URIRef):
            line = str(node)
        if line:
            lines.append(line)
    return lines


def _identifiers(graph, subject) -> list[tuple[str, str, str]]:
    """``(kind of identifier IRI, its name, value)`` for each identifier of a record."""
    rdflib = rdflib_module()
    label = rdflib.RDFS.label
    found = []
    for node in sorted(graph.objects(subject, rdflib.URIRef(CRM + "P1_is_identified_by")), key=str):
        if isinstance(node, rdflib.Literal):
            found.append(("", "Identifier", str(node)))
            continue
        kind = next(iter(sorted(graph.objects(node, rdflib.URIRef(CRM + "P2_has_type")), key=str)), None)
        name = _first_text(graph, kind, label) if kind is not None else ""
        value = _first_text(graph, node, label)
        if value:
            found.append((str(kind or ""), name or "Identifier", value))
    return found


def _links_elsewhere(graph, subject) -> list[str]:
    """The same item elsewhere: addresses that match it exactly or describe it."""
    rdflib = rdflib_module()
    return sorted(
        {str(o) for p in (OWL_SAMEAS, RDFS_SEEALSO) for o in graph.objects(subject, rdflib.URIRef(p))}
    )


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
    # "Position of X" names a point of X, not a place a reader would know.
    labels = [
        o for o in graph.objects(node, rdflib.RDFS.label)
        if isinstance(o, rdflib.Literal) and not str(o).startswith("Position of ")
    ]  # fmt: skip
    rank = {"en": 0, None: 1, "tr": 2, "ne": 3}
    labels.sort(key=lambda o: (rank.get(o.language, 4), str(o)))
    return str(labels[0]) if labels else ""


def refuse_private(graph) -> None:
    """Raise when a graph holds any Kumari class or property. No names are given."""
    rdflib = rdflib_module()
    classes = any(str(o) in PRIVATE_CLASSES for o in graph.objects(None, rdflib.RDF.type))
    if classes or any(WITHHELD.search(str(p)) for p in set(graph.predicates())):
        raise HgError(PRIVATE_REASON, code="private_content", exit_code=CHECKS_FAILED)


def _made_object_kind(graph, subject) -> str:
    """Which catalog kind an E22 object is, from what the graph says about it."""
    rdflib = rdflib_module()
    hg = rdflib.Namespace(PLATFORM_HG)
    types = {str(o) for o in graph.objects(subject, rdflib.URIRef(CRM + "P2_has_type"))}
    if any(t.endswith("/type/object/manuscript") for t in types):
        return "manuscript"
    scanned = rdflib.URIRef(DCMITYPE + "Text")
    if any((copy, rdflib.RDF.type, scanned) in graph for copy in graph.objects(subject, hg.hasDigitalRepresentation)):
        return "manuscript"  # its copy is a scanned text, not a photograph
    # A monument list places a structure; a collection says who keeps an object.
    placed = (subject, rdflib.URIRef(CRM + "P55_has_current_location"), None) in graph
    kept = (subject, rdflib.URIRef(CRM + "P50_has_current_keeper"), None) in graph
    return "structure" if placed and not kept else "object"


def _classify(graph, subject, found: set, classes: dict, record_kinds: dict, subclasses: dict):
    """``({kind: class IRI}, narrower class IRIs)`` for a subject."""
    kinds = {classes[t]: t for t in found if t in classes}
    narrower = sorted(t for t in found if subclasses.get(t) in classes)
    if not kinds and narrower:
        kinds = {classes[subclasses[t]]: subclasses[t] for t in narrower}
        return kinds, narrower
    if kinds or not record_kinds:
        return kinds, []
    if CRM + "E22_Human-Made_Object" in found:
        kind = _made_object_kind(graph, subject)
        if kind == "structure":
            return {kind: PLATFORM_HG + "ArchitecturalStructure"}, []
        return ({kind: record_kinds[kind]}, []) if kind in record_kinds else ({}, [])
    rdflib = rdflib_module()
    # A data source that says where it was read about is a work; one that does
    # not is only the citation of another record.
    work = PLATFORM_HG + "DataSource" in found and (
        (subject, rdflib.URIRef(PLATFORM_HG + "mentionedInSource"), None) in graph
    )
    if "document" in record_kinds and (work or found & set(ARCHIVE_CLASSES)):
        return {"document": record_kinds["document"]}, []
    return {}, []


def _is_own_place(graph, subject) -> bool:
    """A place the graph describes from a source, not only as where something else is."""
    rdflib = rdflib_module()
    if (subject, rdflib.URIRef(PLATFORM_HG + "mentionedInSource"), None) not in graph:
        return False
    located = (CRM + "P55_has_current_location", CRM + "P7_took_place_at", CRM + "P89_falls_within")
    return not any((None, rdflib.URIRef(p), subject) in graph for p in located)


def _time_spans(graph, nodes) -> tuple[str, list[str], list[str]]:
    """``(EDTF years, the source's own wording, alternatives)`` of the time-spans of ``nodes``.

    Two spans that give different years are alternatives: no one normalised date
    is stated, and ``alternatives`` lists what each gives.
    """
    rdflib = rdflib_module()
    years, wording, stated = [], [], set()
    for span in nodes:
        own = []
        for name in ("P82a_begin_of_the_begin", "P82b_end_of_the_end"):
            for value in graph.objects(span, rdflib.URIRef(CRM + name)):
                year = re.match(r"(\d{4})-", str(value))
                if year:
                    own.append(year.group(1))
        if own:
            years += own
            stated.add("/".join(sorted({min(own), max(own)})))
        wording += [str(o).strip() for o in graph.objects(span, rdflib.URIRef(PLATFORM_HG + "recordedDate"))]
    years = sorted(set(years))
    edtf = "" if not years else years[0] if len(years) == 1 else f"{years[0]}/{years[-1]}"
    alternatives = sorted(stated) if len(stated) > 1 else []
    return "" if alternatives else edtf, list(dict.fromkeys(sorted(w for w in wording if w))), alternatives


def _span_nodes(graph, subject) -> list:
    rdflib = rdflib_module()
    objects = lambda node, name: sorted(graph.objects(node, rdflib.URIRef(name)), key=str)  # noqa: E731
    spans = objects(subject, PLATFORM_HG + "publicationTimespan") + objects(subject, CRM + "P4_has_time-span")
    for made in objects(subject, "http://www.w3.org/ns/prov#wasGeneratedBy") + objects(
        subject, CRM + "P108i_was_produced_by"
    ):
        spans += objects(made, CRM + "P4_has_time-span")
    return spans


def _is_late_manuscript(graph, subject) -> bool:
    """Dated 1945 or later, by any year the graph gives for it."""
    rdflib = rdflib_module()
    values = [
        o
        for span in _span_nodes(graph, subject)
        for name in ("P82a_begin_of_the_begin", "P82b_end_of_the_end")
        for o in graph.objects(span, rdflib.URIRef(CRM + name))
    ]
    values += [o for p, o in graph.predicate_objects(subject) if _local(str(p)) == "dateCreated"]
    years = [int(m.group(1)) for v in values if (m := re.match(r"(\d{4})", str(v)))]
    return bool(years) and max(years) >= LIVING_FROM


def _person_links(graph, subject):
    """``(node, predicate, person)`` for every link from a record, or its making, to a person."""
    rdflib = rdflib_module()
    people = (CRM + "E21_Person", CRM + "E39_Actor")
    nodes = [subject, *graph.objects(subject, rdflib.URIRef(CRM + "P108i_was_produced_by"))]
    for node in nodes:
        for predicate, value in graph.predicate_objects(node):
            if any(str(t) in people for t in graph.objects(value, rdflib.RDF.type)):
                yield node, predicate, value


def _inscription_number(graph, subject) -> str:
    """The Siddham inscription number the graph gives an object, else ""."""
    rdflib = rdflib_module()
    for type_iri, _name, value in _identifiers(graph, subject):
        if type_iri.endswith("/siddham-inscription-number") and SIDDHAM.fullmatch(value):
            return value.lower()
    for record in sorted(graph.subjects(rdflib.URIRef(CRM + "P129_is_about"), subject), key=str):
        number = _first_text(graph, record, rdflib.URIRef(PLATFORM_HG + "persistentIdentifier"))
        page = f"siddham.network/inscription/{number.lower()}"
        urls = graph.objects(record, rdflib.URIRef(PLATFORM_HG + "sourceUrl"))
        if SIDDHAM.fullmatch(number) and any(page in str(u) for u in urls):
            return number.lower()
    return ""


def _already_converted(graph, subject, found: set, kinds: dict, resource_ns: str) -> str:
    """The kind of a subject that is already in the upload profile, else "".

    Its address names its kind, its class agrees, and nothing it links to still
    has to be folded into it.
    """
    rdflib = rdflib_module()
    m = re.fullmatch(re.escape(resource_ns) + r"([a-z]+)/" + TOKEN.pattern, str(subject))
    if not m or kinds.get(m.group(1)) not in found:
        return ""
    for predicate, value in graph.predicate_objects(subject):
        if predicate == rdflib.RDF.type or isinstance(value, rdflib.Literal):
            continue
        text = str(value)
        vocabulary = text.startswith(PLATFORM_HG) and "#" in text
        if not (isinstance(value, rdflib.URIRef) and (text.startswith(resource_ns) or vocabulary)):
            return ""
    return m.group(1)


def _record_triples(graph, subject, kind: str, mapping: dict, lost: Counter, late: bool = False):
    """``(predicate IRI, value)`` for an object, manuscript or document.

    The catalogue's columns are written as literals on the record itself, since
    the profile takes no helper nodes. Links stay links only between records.
    """
    rdflib = rdflib_module()
    URIRef, Literal, label = rdflib.URIRef, rdflib.Literal, rdflib.RDFS.label
    objects = lambda name, node=subject: sorted(graph.objects(node, URIRef(name)), key=str)  # noqa: E731
    words = lambda node: str(node) if isinstance(node, Literal) else _first_text(graph, node, label)  # noqa: E731
    out: list[tuple[str, object]] = []

    def add(predicate: str, value) -> None:
        if str(value).strip():
            out.append((predicate, value if isinstance(value, URIRef | Literal) else Literal(value)))

    def note(text: str) -> None:
        add(CRM + "P3_has_note", Literal(text, lang="en"))

    for value in graph.objects(subject, label):
        add(str(label), value)
    for name in (ALT_LABEL, CRM + "P3_has_note"):
        for value in objects(name):
            if not (late and str(value).startswith(PERSON_NOTES)):
                add(name, value)
    people = {person for _node, _p, person in _person_links(graph, subject)} if late else set()
    for value in objects(SCHEMA_LANGUAGE):
        add(SCHEMA_LANGUAGE, str(value))

    for type_iri in objects(CRM + "P2_has_type"):
        scheme = str(type_iri).rsplit("/type/", 1)[-1].split("/")[0]
        text = words(type_iri)
        if kind == "manuscript":
            if str(type_iri).endswith("/type/object/manuscript"):
                continue
            column = {"script": "script", "ngmcp-subject": "subjectArea"}.get(scheme)
            if column:
                add(DATASET_NS + column, text)
            else:
                note(f"{'Format' if scheme == 'format' else 'Type'}: {text}")
        elif kind == "object" and scheme in ("script", "ngmcp-subject", "format"):
            note(f"{ {'script': 'Script', 'ngmcp-subject': 'Subject', 'format': 'Format'}[scheme]}: {text}")
        else:
            add(CRM + "P2_has_type", text)
    for name in (CRM + "P45_consists_of", CRM + "P50_has_current_keeper"):
        for value in objects(name):
            add(name, words(value))

    identifier_of = {"object": "accession", "manuscript": "reel"}.get(kind)
    for type_iri, name, value in _identifiers(graph, subject):
        if identifier_of and identifier_of in _local(type_iri or name).lower():
            add(CRM + "P1_is_identified_by", value)
        else:
            add(DCTERMS + "source", f"{name}: {value}")

    spans = _span_nodes(graph, subject)
    for production in objects(CRM + "P108i_was_produced_by"):
        for place in objects(CRM + "P7_took_place_at", production):
            name = _place_name(graph, place)
            if not name:
                continue
            if kind == "object":
                add(DCTERMS + "spatial", name)
            else:
                note(f"Place of production: {name}")
        for name in (CRM + "P14_carried_out_by", PLATFORM_HG + "commissionedBy"):
            for actor in objects(name, production):
                if late:
                    continue
                # Said to be the scribe only where the graph says so.
                said = [str(o) for o in graph.objects(actor, URIRef(CRM + "P3_has_note"))]
                scribe = name.startswith(CRM) and any(t.startswith("Scribe as named") for t in said)
                if actor in mapping:
                    add(DATASET_NS + "scribe" if scribe else name, mapping[actor])
                elif words(actor):
                    opening = "Carried out by" if name.startswith(CRM) else "Commissioned by"
                    opening = "Scribe" if scribe else opening
                    note(f"{opening}: {words(actor)}")
    edtf, wording, alternatives = _time_spans(graph, spans)
    created = [
        str(o) for p, o in graph.predicate_objects(subject) if _local(str(p)) == "dateCreated"
    ]
    if alternatives and not wording:
        note(f"Dates given: {'; '.join(alternatives)}")
    if not edtf and not alternatives and created and re.fullmatch(r"\d{4}", created[0][:4]):
        edtf = created[0][:4]
    add(DCTERMS + "created", edtf)
    for text in wording:
        if kind != "document":
            add(PLATFORM_HG + "recordedDate", text)
        elif text != edtf:
            note(f"Date as written: {text}")
    for place in objects(CRM + "P55_has_current_location"):
        add(DCTERMS + "spatial", _place_name(graph, place))

    pages = [str(o) for o in objects(PLATFORM_HG + "sourceUrl")] or [str(o) for o in objects(RDFS_SEEALSO)]
    if not pages and kind != "document":
        # The catalogue's own page for the item, not the data file it came from.
        pages = [
            str(url)
            for cited in objects(PLATFORM_HG + "mentionedInSource")
            if _first_text(graph, cited, URIRef(PLATFORM_HG + "resourceType")) != "Dataset"
            for url in objects(PLATFORM_HG + "sourceUrl", cited)
        ]
    if pages:
        add(PLATFORM_HG + "sourceUrl", pages[0])
    for line in _source_citations(graph, subject):
        add(DCTERMS + "source", line)
    for line in _links_elsewhere(graph, subject):
        add(DCTERMS + "source", line)

    if kind == "document":
        for line in objects(PLATFORM_HG + "sourceCitation"):
            add(DCTERMS + "source", line)
        for name in ("persistentIdentifier", "identifierScheme"):
            for value in objects(PLATFORM_HG + name):
                add(PLATFORM_HG + name, str(value))
        for value in objects(PLATFORM_HG + "sourcePublisher"):
            add(DCTERMS + "publisher", words(value))
        for value in objects(PLATFORM_HG + "sourceCreator"):
            add(PLATFORM_HG + "sourceCreator", words(value))
        for value in objects(DCTERMS + "rights") or objects(DCTERMS + "license"):
            add(DCTERMS + "rights", str(value))
        if not objects(CRM + "P2_has_type"):
            copies = [o for o in objects(str(rdflib.RDF.type)) if str(o).startswith(DCMITYPE)]
            kinds_of = [re.sub(r"(?<=[a-z])(?=[A-Z])", " ", _local(str(o))).capitalize() for o in copies]
            for text in kinds_of or [str(o) for o in objects(PLATFORM_HG + "resourceType")]:
                add(CRM + "P2_has_type", text)
        for value in objects("http://purl.org/dc/elements/1.1/format"):
            note(f"File format: {value}")

    for name in RECORD_LINKS:
        for value in objects(name):
            if value in people:
                continue
            if value in mapping:
                add(name, mapping[value])
            elif name.endswith("P129_is_about") and words(value):
                note(f"About: {words(value)}")
            else:
                lost[_local(name)] += 1
    return out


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
    refuse_private(graph)
    class_of = {kind: iri for iri, kind in classes.items()}
    class_of.update(rules.get("record_kinds") or {})
    described = set(graph.subjects())

    late = {
        s for s in graph.subjects(RDF.type, URIRef(CRM + "E22_Human-Made_Object"))
        if _is_late_manuscript(graph, s) and _made_object_kind(graph, s) == "manuscript"
    }  # fmt: skip
    late_links = [(s, node, p, person) for s in late for node, p, person in _person_links(graph, s)]
    named_late = {person for *_, person in late_links}
    late_nodes = {node for _s, node, *_ in late_links} | late
    # People no other record names are not listed at all.
    late_people = {
        person for person in named_late
        if all(s in late_nodes or s not in described for s in graph.subjects(None, person))
    }  # fmt: skip
    for _s, node, predicate, person in late_links:
        graph.remove((node, predicate, person))
    for person in late_people:
        for triple in list(graph.triples((person, None, None))):
            graph.remove(triple)

    dropped: list[dict] = []
    restricted = {
        s for s, p, o in graph
        if str(p).endswith("/accessRights") and str(o).lower() not in ("public", "open")
    }  # fmt: skip
    record_kinds = rules.get("record_kinds") or {}
    mapping: dict = {}
    taken: set = set()  # the targets, for a collision check that stays linear
    types: dict = {}
    narrower: dict = {}
    kind_of: dict = {}
    accepted: list = []
    kept: dict = {}  # already converted: passed through unchanged
    for subject in sorted(set(graph.subjects()), key=str):
        if not isinstance(subject, URIRef):
            continue
        found = {str(t) for t in graph.objects(subject, RDF.type)}
        done = _already_converted(graph, subject, found, class_of, resource_ns)
        label = next(graph.objects(subject, RDFS.label), None)
        if done and label is not None and len(str(label).strip()) >= 2:
            if subject in restricted and not include_restricted:
                dropped.append({"subject": str(subject), "label": str(label), "reason": "restricted source material"})
                continue
            kept[subject] = done
            continue
        kinds, generalised = _classify(graph, subject, found, classes, {}, SUBCLASSES)
        later = not kinds
        if later:
            kinds, generalised = _classify(
                graph, subject, found, classes, record_kinds, {**SUBCLASSES, **LATER_SUBCLASSES}
            )
        if generalised:
            narrower[subject] = generalised
        # A monument is also a structure; the platform wants the narrower one.
        if "monument" in kinds:
            kinds.pop("structure", None)
        label = next(graph.objects(subject, RDFS.label), None)
        # A place node usually only locates another record, and is folded into
        # it below. It is a record of its own under a platform address, or when
        # the graph describes it from a source.
        own_place = set(kinds) == {"location"} and _is_own_place(graph, subject)
        helper = set(kinds) == {"location"} and not own_place and not (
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
        accepted.append((later or own_place, str(subject), subject, kind, type_iri))
    for subject, kind in kept.items():
        mapping[subject] = subject
        taken.add(subject)
        kind_of[subject] = kind
    numbered: dict = {}  # inscription number -> the object it addresses
    for _later, _name, subject, kind, type_iri in sorted(accepted, key=lambda a: a[:2]):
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
        number = _inscription_number(graph, subject) if kind == "object" and not (live or existing) else ""
        target = URIRef(f"{resource_ns}{kind}/{number or token}")
        if number and numbered.get(number) == target:
            pass  # the same inscription stated twice: one object
        elif target in taken:
            target = URIRef(f"{target}-{hashlib.sha256(str(subject).encode()).hexdigest()[:8]}")
        if number:
            numbered.setdefault(number, target)
        mapping[subject] = target
        taken.add(target)
        types[subject] = URIRef(type_iri)
        kind_of[subject] = kind

    out = rdflib.Graph()
    out.bind("hg", PLATFORM_HG)
    out.bind("crm", CRM)
    out.bind("dcterms", DCTERMS)
    lost: Counter = Counter()
    enum_predicates = {URIRef(PLATFORM_HG + p) for p in ENUM_PREDICATES}
    tradition = URIRef(PLATFORM_HG + "hasReligiousTradition")
    geometry = (URIRef(P168), URIRef(GEO_WKT))
    for subject, target in mapping.items():
        if subject in kept:
            for predicate, value in graph.predicate_objects(subject):
                out.add((target, predicate, value))
            continue
        out.add((target, RDF.type, types[subject]))
        if kind_of[subject] in record_kinds:
            for predicate, value in _record_triples(
                graph, subject, kind_of[subject], mapping, lost, subject in late
            ):
                out.add((target, URIRef(predicate), value))
            continue
        for subclass in narrower.get(subject, ()):
            out.add((target, RDF.type, URIRef(subclass)))
        if kind_of[subject] == "structure":
            named = [*narrower.get(subject, ()), *graph.objects(subject, URIRef(PLATFORM_HG + "structureType"))]
            stated = sorted({_local(str(n)) for n in named} & set(STRUCTURE_TYPES))
            if len(stated) == 1:
                structure_type = URIRef(f"{PLATFORM_HG}StructureType#{stated[0]}")
                out.add((target, URIRef(PLATFORM_HG + "structureType"), structure_type))
        lines = _source_citations(graph, subject) + _links_elsewhere(graph, subject)
        lines += [f"{name}: {value}" for _iri, name, value in _identifiers(graph, subject)]
        for line in lines:
            out.add((target, URIRef(DCTERMS + "source"), Literal(line)))
        made = _span_nodes(graph, subject)
        built, _wording, alternatives = _time_spans(graph, made)
        if alternatives:
            dates = f"Dates given: {'; '.join(alternatives)}"
            out.add((target, URIRef(CRM + "P3_has_note"), Literal(dates, lang="en")))
        if built:
            out.add((target, URIRef(DCTERMS + "created"), Literal(built)))
        for predicate, value in graph.predicate_objects(subject):
            if predicate == RDF.type:
                continue
            if str(predicate) in FLATTENED:
                if str(predicate) == CRM + "P108i_was_produced_by" and not (built or alternatives):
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
             "kind": kind_of[s], "updates_existing": t.rsplit("/", 1)[-1].isdigit()}
            for s, t in mapping.items()
        ],
        "left_out": dropped,
        "links_left_out": dict(sorted(lost.items())),
        "published_as_parent_class": dict(sorted(Counter(
            _local(t) for s in mapping for t in narrower.get(s, ())).items())),
        "restricted_left_out": 0 if include_restricted else len(restricted),
        # Counts only: the people may be living.
        "late_person_links_left_out": len(late_links),
        "late_people_left_out": len(late_people),
        "triples": len(out),
    }  # fmt: skip
    return out, report


def _components(order: list, links: dict):
    """Strongly connected groups of ``order``, each after every group it links to."""
    index: dict = {}
    low: dict = {}
    stack: list = []
    stacked: set = set()
    for start in order:
        if start in index:
            continue
        work = [(start, iter(links.get(start, ())))]
        index[start] = low[start] = len(index)
        stack.append(start)
        stacked.add(start)
        while work:
            node, rest = work[-1]
            for other in rest:
                if other not in index:
                    index[other] = low[other] = len(index)
                    stack.append(other)
                    stacked.add(other)
                    work.append((other, iter(links.get(other, ()))))
                    break
                if other in stacked:
                    low[node] = min(low[node], index[other])
            else:
                work.pop()
                if work:
                    low[work[-1][0]] = min(low[work[-1][0]], low[node])
                if low[node] == index[node]:
                    group = []
                    while True:
                        member = stack.pop()
                        stacked.discard(member)
                        group.append(member)
                        if member == node:
                            break
                    yield sorted(group, key=str)


def split(graph, report: dict, size: int) -> list:
    """The converted graph in parts of at most ``size`` records each.

    A record keeps all its statements, sources included. A record comes in the
    same part as what it links to, or a later one, so approving the parts in
    order finds every link's other end.
    """
    rdflib = rdflib_module()
    order = sorted((rdflib.URIRef(r["to"]) for r in report["records"]), key=str)
    records = set(order)
    links: dict = {}
    for s, _p, o in graph:
        if o in records and s != o:
            links.setdefault(s, set()).add(o)
    links = {s: sorted(targets, key=str) for s, targets in links.items()}
    groups: list[list] = [[]]
    for group in _components(order, links):
        if groups[-1] and len(groups[-1]) + len(group) > size:
            groups.append([])
        for member in group:  # a group larger than a part has to be cut
            if len(groups[-1]) >= size:
                groups.append([])
            groups[-1].append(member)
    parts = []
    for members in groups:
        part = rdflib.Graph()
        for prefix, namespace in (("hg", PLATFORM_HG), ("crm", CRM), ("dcterms", DCTERMS)):
            part.bind(prefix, namespace)
        for member in members:
            for triple in graph.triples((member, None, None)):
                part.add(triple)
        parts.append((members, part))
    return parts
