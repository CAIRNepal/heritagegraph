"""Catalog sync step of the import (ticket #161).

On approval, every subject of the dataset whose class is one the public
catalog shows becomes (or updates) a published catalog row, and
object-valued predicates between such subjects become accepted
``HeritageAssertion`` edges. The mapping rules are fixed in
``documentation/contribution/DATASET_SUBMISSION_MAPPING.md``.

``plan_catalog`` is pure (graph in, plan out); ``find_row`` is its one database
read and is shared with the validation-time ``catalog_preview``;
``sync_catalog`` writes. The importer calls ``sync_catalog`` inside the same
transaction as the APPROVED -> IMPORTED transition, so any exception rolls
the rows back and yields IMPORT_FAILED.
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import unquote

from apps.cidoc_data import public_catalog as cat
from apps.cidoc_data.linkml_loader import get_effective_registry_payload
from apps.cidoc_data.list_visibility import published_metadata_q
from apps.cidoc_data.models import (
    DataSource,
    HeritageAssertion,
    Location,
    LodExternalIdentity,
)
from apps.cidoc_data.publication_policy import (
    private_file_subjects,
    without_living_people,
)
from apps.search.signals import batched_reindex
from django.conf import settings
from django.contrib.contenttypes.models import ContentType
from django.utils import timezone
from rdflib import Graph, Literal, URIRef
from rdflib.namespace import RDF, RDFS

from . import row_support, storage
from .models import (
    DatasetAssertionSupport,
    DatasetCreatedRow,
    DatasetRowState,
    DatasetSubmission,
)

logger = logging.getLogger(__name__)

HG = cat.HG
CRM = cat.CRM
GEO_WKT = "http://www.opengis.net/ont/geosparql#asWKT"
P3_NOTE = URIRef(CRM + "P3_has_note")
IMPORT_PASS = "dataset_submission"
CHUNK_SIZE = 500  # records looked up and written together
DCTERMS_SPATIAL = "http://purl.org/dc/terms/spatial"
DCTERMS_CREATED = "http://purl.org/dc/terms/created"
DCTERMS_SOURCE = URIRef("http://purl.org/dc/terms/source")
ALT_LABEL = URIRef("http://www.w3.org/2004/02/skos/core#altLabel")
# Where a record's other names go: the first of these columns its model has.
ALIAS_COLUMNS = ("aliases", "alternate_names")
REPORTED = 200  # entries of each list kept in the import report
# The language a country's records are usually named in, tried when there is no English or
# Nepali label, so a title is not picked alphabetically across many languages.
FALLBACK_LANGUAGES = ("tr",)
# A year or a range of years, the only date form a file supplies.
YEARS_RE = re.compile(r"\d{4}(/\d{4})?")

CLASS_KEY = {
    HG + "ArchitecturalStructure": "structure",
    HG + "BuddhistMonument": "monument",
    HG + "Festival": "festival",
    HG + "Deity": "deity",
    CRM + "E21_Person": "person",
    HG + "Guthi": "guthi",
    HG + "RitualEvent": "ritual",
    CRM + "E53_Place": "location",
    HG + "ReligiousTradition": "tradition",
    HG + "IconographicObject": "iconography",
    HG + "HistoricalEvent": "event",
    CRM + "E73_Information_Object": "document",
}
# A manuscript and any other made object share one CRM class, so the key in the
# resource IRI says which of the two a subject is.
E22 = CRM + "E22_Human-Made_Object"
E22_KEYS = ("object", "manuscript")
# Upload-profile terms for catalogue columns the ontology has no predicate for.
DATASET_NS = HG + "dataset/"
DCTERMS = "http://purl.org/dc/terms/"
SCHEMA_IN_LANGUAGE = "http://schema.org/inLanguage"
TOKEN_RE = r"[A-Za-z0-9._-]{1,64}"
PREFIXES = {"heritageGraph:": HG, "hg:": HG, "crm:": CRM}

# (predicate, row field, mode). Modes: text, enum, wkt, iri_label (label of the
# target node when it is in the file, or a plain literal), literal (literals only).
FIELD_MAP: dict[str, tuple[tuple[str, str, str], ...]] = {
    "structure": (
        (HG + "structureType", "structure_type", "enum"),
        (HG + "hasArchitecturalStyle", "architectural_style", "enum"),
        (HG + "existenceStatus", "existence_status", "enum"),
        (GEO_WKT, "point", "wkt"),
        (DCTERMS_CREATED, "construction_date", "years"),
        (DCTERMS_SPATIAL, "location_name", "text"),
        (CRM + "P55_has_current_location", "location_name", "iri_label"),
    ),
    "monument": (
        (HG + "existenceStatus", "existence_status", "enum"),
        (GEO_WKT, "point", "wkt"),
        (DCTERMS_CREATED, "construction_date", "years"),
        (DCTERMS_SPATIAL, "location_name", "text"),
        (CRM + "P55_has_current_location", "location_name", "iri_label"),
    ),
    "festival": (
        (HG + "ritualType", "festival_type", "text"),
        (HG + "routeDescription", "route_description", "text"),
        (DCTERMS_SPATIAL, "location_name", "text"),
        (CRM + "P7_took_place_at", "location_name", "iri_label"),
    ),
    "ritual": (
        (HG + "ritualType", "ritual_type", "enum"),
        (HG + "lunarDateTithi", "lunar_date_tithi", "text"),
        (HG + "recurrencePattern", "recurrence_pattern", "text"),
        (HG + "routeDescription", "route_description", "text"),
        (DCTERMS_SPATIAL, "location_name", "text"),
        (CRM + "P7_took_place_at", "location_name", "iri_label"),
        (CRM + "P14_carried_out_by", "performed_by", "literal"),
    ),
    "deity": ((HG + "hasReligiousTradition", "religious_tradition", "iri_label"),),
    "person": ((HG + "expertiseArea", "occupation", "text"),),
    "guthi": ((HG + "guthiType", "guthi_type", "enum"),),
    "location": (
        (GEO_WKT, "point", "wkt"),
        (HG + "placeType", "type", "enum"),
    ),
    "tradition": (),
    "iconography": (
        (DCTERMS_CREATED, "creation_date", "years"),
        (DCTERMS_SPATIAL, "location_name", "text"),
        (CRM + "P55_has_current_location", "location_name", "iri_label"),
    ),
    "event": (
        (DCTERMS_CREATED, "start_date", "years"),
    ),
    "object": (
        (CRM + "P2_has_type", "object_type", "join"),
        (DCTERMS_CREATED, "creation_date", "years"),
        (HG + "recordedDate", "date_text", "join"),
        (CRM + "P45_consists_of", "material", "join"),
        (CRM + "P50_has_current_keeper", "keeper", "join"),
        (CRM + "P1_is_identified_by", "accession_number", "join"),
        (DCTERMS_SPATIAL, "location_name", "join"),
        (HG + "sourceUrl", "record_url", "text"),
    ),
    "manuscript": (
        (DATASET_NS + "script", "script", "join"),
        (DATASET_NS + "subjectArea", "subject_area", "join"),
        (SCHEMA_IN_LANGUAGE, "language", "languages"),
        (DCTERMS_CREATED, "creation_date", "years"),
        (HG + "recordedDate", "date_text", "join"),
        (CRM + "P45_consists_of", "material", "join"),
        (CRM + "P50_has_current_keeper", "keeper", "join"),
        (CRM + "P1_is_identified_by", "accession_number", "join"),
        (HG + "sourceUrl", "record_url", "text"),
    ),
    "document": (
        (CRM + "P2_has_type", "document_type", "join"),
        (HG + "sourceCreator", "authors", "join"),
        (DCTERMS_CREATED, "publication_date", "years"),
        (DCTERMS + "publisher", "publisher", "join"),
        (SCHEMA_IN_LANGUAGE, "language", "languages"),
        (HG + "identifierScheme", "identifier_scheme", "text"),
        (HG + "persistentIdentifier", "identifier", "text"),
        (HG + "sourceUrl", "record_url", "text"),
        (DCTERMS + "rights", "access_note", "join"),
    ),
}
#: ``crm:P3_has_note`` openings that fill a column instead of the note.
NOTE_COLUMNS: dict[str, tuple[tuple[str, str], ...]] = {
    "guthi": (("Place: ", "location"),),
    "festival": (("Places: ", "location_name"),),
    "object": (
        ("Medium: ", "material"),
        ("Material, as catalogued: ", "material"),
        ("Material: ", "material"),
        ("Technique: ", "technique"),
        ("Size: ", "dimensions"),
    ),
    "manuscript": (
        ("Folios: ", "extent"),
        ("Size: ", "dimensions"),
        ("Material, as catalogued: ", "material"),
        ("Author of the text, as catalogued: ", "author_text"),
        ("State: ", "completeness"),
        ("Date, as catalogued: ", "date_text"),
    ),
    "document": (
        ("Rights: ", "access_note"),
        ("Licence as stated: ", "access_note"),
        ("Licence: ", "access_note"),
        ("Images of the original: ", "access_note"),
    ),
}
LANGUAGE_NAMES = {
    "ca": "Catalan",
    "ce": "Chechen",
    "da": "Danish",
    "eo": "Esperanto",
    "gl": "Galician",
    "gu": "Gujarati",
    "hr": "Croatian",
    "hu": "Hungarian",
    "id": "Indonesian",
    "ko": "Korean",
    "lv": "Latvian",
    "mr": "Marathi",
    "no": "Norwegian",
    "pl": "Polish",
    "pt": "Portuguese",
    "sv": "Swedish",
    "th": "Thai",
    "uz": "Uzbek",
    "ar": "Arabic",
    "awa": "Awadhi",
    "bn": "Bengali",
    "bo": "Tibetan",
    "de": "German",
    "en": "English",
    "es": "Spanish",
    "fa": "Persian",
    "fr": "French",
    "hi": "Hindi",
    "it": "Italian",
    "ja": "Japanese",
    "la": "Latin",
    "mai": "Maithili",
    "ne": "Nepali",
    "new": "Newar (Nepal Bhasa)",
    "nl": "Dutch",
    "pi": "Pali",
    "pra": "Prakrit",
    "ru": "Russian",
    "sa": "Sanskrit",
    "ur": "Urdu",
    "zh": "Chinese",
}
#: Links of the collection and document kinds, which the registry has no slot for.
RECORD_LINKS = {
    CRM + "P14_carried_out_by": "carried_out_by",
    DATASET_NS + "scribe": "scribe",
    HG + "commissionedBy": "commissioned_by",
    CRM + "P129_is_about": "is_about",
    CRM + "P46i_forms_part_of": "is_component_of",
    HG + "hasDigitalRepresentation": "documented_in_source",
}
#: Where a ``crm:P3_has_note`` goes when the model has no ``note`` column.
NOTE_FIELD = {
    "person": "biography",
    "location": "description",
    "tradition": "description",
    "event": "description",
}
# Required choice fields: a new row gets "Other" when the file omits or garbles them.
# Not guthi_type: sources often list a guthi without saying what kind it is.
REQUIRED_CHOICE_FIELDS = ("structure_type", "ritual_type")


@dataclass
class PlannedSubject:
    iri: str
    key: str
    token: str
    name: str
    labels: dict[str, str]
    fields: dict[str, Any]
    warnings: list[str] = field(default_factory=list)
    sources: list[str] = field(default_factory=list)  # where the file says this record came from
    cut: list[str] = field(default_factory=list)  # columns too short for what the file says
    whole_note: str = ""  # every note, before any fills a column
    from_notes: set = field(default_factory=set)  # columns a note filled


@dataclass
class CatalogPlan:
    subjects: list[PlannedSubject] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)


# ── reading the graph ────────────────────────────────────────────────────


def _lang_rank(lit: Literal) -> tuple[int, str]:
    lang = (lit.language or "").lower()
    return (0 if lang == "en" else 1 if not lang else 2, str(lit))


def _literals(graph: Graph, subject, predicate) -> list[Literal]:
    return sorted(
        (o for o in graph.objects(subject, predicate) if isinstance(o, Literal)), key=_lang_rank
    )


def _labels(graph: Graph, subject) -> dict[str, str]:
    """Label per language; an untagged label counts as English."""
    out: dict[str, str] = {}
    for lit in _literals(graph, subject, RDFS.label):
        text = str(lit).strip()
        lang = lit.language.lower().split("-")[0] if lit.language else "en"
        if text:
            out.setdefault(lang, text)
    return out


def _wkt_to_point(text: str) -> str | None:
    """``POINT(lon lat)`` to the catalog's ``"lat, lng"`` string."""
    m = re.fullmatch(
        r"\s*(?:<[^>]*>\s*)?POINT\s*\(\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*\)\s*", text, re.I
    )
    if not m:
        return None
    lng, lat = float(m.group(1)), float(m.group(2))
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        return None
    return f"{lat}, {lng}"


def _model_field(key: str, name: str):
    return cat.KIND_BY_KEY[key].model._meta.get_field(name)


def _fit(key: str, name: str, value: str, plan: PlannedSubject | None = None) -> str:
    limit = getattr(_model_field(key, name), "max_length", None)
    if not limit or len(value) <= limit:
        return value
    if plan is not None:
        plan.cut.append(name)
        plan.warnings.append(f"{plan.iri}: {name} cut to {limit} characters")
    return value[:limit]


def parse_iri(iri: str) -> tuple[str, str] | None:
    """``(key, token)`` for a resource IRI of a catalog key, else ``None``."""
    ns = settings.HERITAGE_RESOURCE_NS
    m = re.fullmatch(re.escape(ns) + r"([a-z]+)/(" + TOKEN_RE + ")", iri)
    if not m or m.group(1) not in cat.KIND_BY_KEY:
        return None
    return m.group(1), m.group(2)


def _plan_subject(graph: Graph, subject: URIRef, warnings: list[str]) -> PlannedSubject | None:
    iri = str(subject)
    types = {str(o) for o in graph.objects(subject, RDF.type)}
    keys = {CLASS_KEY[t] for t in types if t in CLASS_KEY}
    if not keys and E22 in types:
        parsed = parse_iri(iri)
        if parsed is None or parsed[0] not in E22_KEYS:
            warnings.append(
                f"{iri}: an E22 object needs an IRI under object or manuscript; not published"
            )
            return None
        keys = {parsed[0]}
    if not keys:
        return None  # unsupported class (or untyped): stays in the named graph only
    if len(keys) > 1:
        warnings.append(f"{iri}: has more than one catalog class; not published")
        return None
    key = keys.pop()
    parsed = parse_iri(iri)
    if parsed is None:
        warnings.append(f"{iri}: not a <resource>/<key>/<token> IRI of a catalog class; not published")
        return None
    if parsed[0] != key:
        warnings.append(f"{iri}: IRI key '{parsed[0]}' does not match its class ({key}); not published")
        return None
    labels = _labels(graph, subject)
    preferred = ("en", "ne", *FALLBACK_LANGUAGES)
    name = next((labels[lang] for lang in preferred if lang in labels), "") or next(
        iter(labels.values()), ""
    )
    if len(name) < 2:
        warnings.append(f"{iri}: no usable label; not published")
        return None
    plan = PlannedSubject(iri, key, parsed[1], "", labels, {})
    plan.name = _fit(key, "name", name, plan)
    _plan_aliases(graph, subject, plan, name)
    # A bare address names the item itself, so it goes first and becomes the record's link.
    plan.sources = sorted(
        {str(o).strip() for o in graph.objects(subject, DCTERMS_SOURCE) if str(o).strip()},
        key=lambda line: (not line.startswith("http"), line),
    )
    notes = _literals(graph, subject, P3_NOTE)
    if notes and key not in ("object", "manuscript", "document"):
        # Every note in the best language present, not the same text in several.
        best = _lang_rank(notes[0])[0]
        notes = [n for n in notes if _lang_rank(n)[0] == best]
        plan.whole_note = "\n\n".join(str(n).strip() for n in notes)
    if key in NOTE_COLUMNS:
        for predicate, fname, mode in FIELD_MAP[key]:
            value = _field_value(graph, subject, URIRef(predicate), fname, mode, key, plan)
            if value:
                plan.fields[fname] = value
        _plan_notes(plan, notes)
        return plan
    if notes:
        # A file often splits address and description over several notes.
        plan.fields[NOTE_FIELD.get(key, "note")] = "\n\n".join(str(n).strip() for n in notes)
    for predicate, fname, mode in FIELD_MAP.get(key, ()):
        value = _field_value(graph, subject, URIRef(predicate), fname, mode, key, plan)
        if value:
            plan.fields[fname] = value
    return plan


def _plan_aliases(graph, subject, plan: PlannedSubject, name: str) -> None:
    """``skos:altLabel``: the other names the record is known by."""
    names = [str(o).strip() for o in _literals(graph, subject, ALT_LABEL)]
    names = [n for n in dict.fromkeys(names) if n and n.casefold() != name.casefold()]
    if not names:
        return
    have = {f.name for f in cat.KIND_BY_KEY[plan.key].model._meta.concrete_fields}
    column = next((c for c in ALIAS_COLUMNS if c in have), None)
    if column is None:
        plan.warnings.append(f"{plan.iri}: other names are not kept for this kind of record")
        return
    plan.fields[column] = _fit(plan.key, column, "; ".join(names), plan)


def _plan_notes(plan: PlannedSubject, notes: list[Literal]) -> None:
    """Fill columns from notes with a fixed opening; every other note stays in ``note``.

    A column a typed link already filled keeps that value, and a note that words
    it differently stays in ``note``.
    """
    typed = set(plan.fields)
    columns: dict[str, list[str]] = {}
    kept: list[str] = []
    for text in dict.fromkeys(str(n).strip() for n in notes):
        for opening, fname in NOTE_COLUMNS[plan.key]:
            value = text.removeprefix(opening).strip()
            if value == text or not value:
                continue
            if fname in typed:
                if value.casefold() != str(plan.fields[fname]).casefold():
                    kept.append(text)
            elif _fit(plan.key, fname, value) != value:
                kept.append(text)  # too long for the column: nothing is cut
            else:
                columns.setdefault(fname, []).append(value)
            break
        else:
            kept.append(text)
    plan.from_notes = set(columns)
    for fname, values in columns.items():
        plan.fields[fname] = _fit(plan.key, fname, "; ".join(values), plan)
    if kept:
        plan.fields["note"] = "\n\n".join(kept)


def _field_value(graph, subject, predicate, fname, mode, key, plan) -> str | None:
    objects = sorted(graph.objects(subject, predicate), key=str)
    if not objects:
        return None
    if mode in ("join", "languages"):
        values = [
            str(o).strip()
            if isinstance(o, Literal)
            else _labels(graph, o).get("en") or next(iter(_labels(graph, o).values()), "")
            for o in objects
        ]
        if mode == "languages":
            values = [LANGUAGE_NAMES.get(v.lower(), v) for v in values]
        text = "; ".join(dict.fromkeys(v for v in values if v))
        return _fit(key, fname, text, plan) if text else None
    first = objects[0]
    if mode == "iri_label" and isinstance(first, URIRef):
        labels = _labels(graph, first)
        text = labels.get("en") or next(iter(labels.values()), "")
        if not text and "#" in str(first):
            # A vocabulary term (``hg:ReligiousTradition#Buddhist``) that the file does
            # not describe: its fragment is the value.
            text = unquote(str(first).rsplit("#", 1)[1]).strip()
    elif isinstance(first, Literal):
        text = str(first).strip()
    elif mode == "enum":
        # A vocabulary term as the shapes want it (``hg:StructureType#Temple``).
        text = unquote(re.split(r"[#/]", str(first))[-1]).strip()
    elif mode == "literal":
        text = next((str(o).strip() for o in objects if isinstance(o, Literal)), "")
    else:
        text = ""
    if not text:
        return None
    if mode == "wkt":
        point = _wkt_to_point(text)
        if point is None:
            plan.warnings.append(f"{plan.iri}: unreadable coordinates '{text}'; skipped")
        return point
    if mode == "years" and not YEARS_RE.fullmatch(text):
        plan.warnings.append(f"{plan.iri}: '{text}' is not a year or year range; skipped")
        return None
    if mode == "enum":
        allowed = {str(c[0]) for c in _model_field(key, fname).choices}
        if text not in allowed:
            plan.warnings.append(f"{plan.iri}: '{text}' is not a valid {fname}; skipped")
            return None
    return _fit(key, fname, text, plan)


def plan_catalog(graph: Graph) -> CatalogPlan:
    """Which subjects of ``graph`` become catalog rows, and with what field values."""
    plan = CatalogPlan()
    graph = without_living_people(graph)
    private = private_file_subjects(graph)
    subjects = {s for s in graph.subjects() if isinstance(s, URIRef)} - private
    for subject in sorted(subjects, key=str):
        planned = _plan_subject(graph, subject, plan.warnings)
        if planned is not None:
            plan.subjects.append(planned)
            plan.warnings.extend(planned.warnings)
    return plan


# ── resolving rows ───────────────────────────────────────────────────────


#: Columns the importer before ``DatasetRowSupport`` did not take from a predicate.
_ADDED_SINCE = frozenset({("structure", "structure_type")})


def legacy_columns(plan: PlannedSubject, submission) -> dict:
    """The columns the importer before ``DatasetRowSupport`` wrote for ``plan``.

    Rows it wrote are compared with these, so that its wording is not taken for a
    curator's. It kept every note in one column, cited internal addresses as they
    stand, and ended its own citation with the submission id.
    """
    old = {
        "name": plan.name,
        "labels": dict(plan.labels),
        "country": submission.country,
        "source_citation": "\n".join(plan.sources)
        or (
            f"{submission.title}. {submission.institution}. "
            f"Licence: {cat.licence_label(submission.licence)} ({submission.licence}). "
            f"HeritageGraph dataset submission {submission.id}."
        ),
        NOTE_FIELD.get(plan.key, "note"): plan.whole_note,
    }
    for _predicate, fname, _mode in FIELD_MAP.get(plan.key, ()):
        if fname not in plan.from_notes and (plan.key, fname) not in _ADDED_SINCE:
            old[fname] = plan.fields.get(fname)
    if plan.key == "guthi":
        old["guthi_type"] = old.get("guthi_type") or "Other"
    return old


def _ct(model: type) -> ContentType:
    return ContentType.objects.get_for_model(model, for_concrete_model=True)


def _same_name(row: Any, labels: dict[str, str]) -> bool:
    """Whether a file's labels can name this row; True when the file gives none."""
    given = {text.casefold() for text in labels.values()}
    known = {row.name.casefold(), *(v.casefold() for v in cat.labels_of(row).values())}
    return not given or bool(given & known)


def _pk_match(key: str, row: Any, labels: dict[str, str]) -> Any:
    """A row found by its number alone. A place must also carry the name: places
    are numbered by imports, so a number in a file says little on its own."""
    return row if row is None or key != "location" or _same_name(row, labels) else None


def find_row(key: str, iri: str, token: str, labels: dict[str, str] | None = None):
    """The existing row for a subject IRI (mapping note, section 2), or ``None``.

    Order: a ``LodExternalIdentity`` bound to the IRI, then an all-digit token
    naming an existing pk. Never creates anything.
    """
    model = cat.KIND_BY_KEY[key].model
    identity = LodExternalIdentity.objects.filter(external_iri=iri).first()
    if identity is not None and identity.content_type_id == _ct(model).id:
        row = model.objects.filter(pk=identity.object_id).first()
        if row is not None:
            return row
    if token.isdigit():
        return _pk_match(key, model.objects.filter(pk=int(token)).first(), labels or {})
    return None


def catalog_preview(graph: Graph) -> list[dict[str, str]]:
    """What approval would create or update: ``[{iri, key, label, action}]``."""
    return [
        {
            "iri": p.iri,
            "key": p.key,
            "label": p.name,
            "action": "update"
            if find_row(p.key, p.iri, p.token, p.labels) is not None
            else "create",
        }
        for p in plan_catalog(graph).subjects
    ]


#: Slots whose target is a place. A target the file does not describe itself is
#: looked up among published places; the file's own places are rows like any other.
PLACE_SLOTS = frozenset(
    {
        "has_current_location",
        "hypothesized_location",
        "took_place_at",
        "start_place",
        "end_place",
        "route_places",
    }
)


def find_location(graph: Graph, iri: str):
    """The published Location ``iri`` names, or ``None``. Never creates one.

    Order: a ``LodExternalIdentity`` bound to the IRI, then
    ``<resource>/location/<pk>``. A pk match is refused when the file labels
    the node with a name the row does not carry.
    """
    ct = _ct(Location)
    rows = Location.objects.filter(published_metadata_q())
    identity = LodExternalIdentity.objects.filter(external_iri=iri).first()
    if identity is not None:
        if identity.content_type_id != ct.id:
            return None
        return rows.filter(pk=identity.object_id).first()
    m = re.fullmatch(
        re.escape(settings.HERITAGE_RESOURCE_NS) + r"location/([0-9]+)", iri
    )
    row = rows.filter(pk=m.group(1)).first() if m else None
    if row is None:
        return None
    return row if _same_name(row, _labels(graph, URIRef(iri))) else None


# ── writing ──────────────────────────────────────────────────────────────


def citation_for(submission: DatasetSubmission) -> str:
    return (
        f"{row_support.dataset_title(submission)}. {submission.institution}. "
        f"Licence: {cat.licence_label(submission.licence)} ({submission.licence})."
    )


def ensure_data_source(submission: DatasetSubmission) -> DataSource:
    """One DataSource per submission, found by its graph IRI as ``pid``."""
    from .importer import graph_iri_for

    pid = graph_iri_for(submission)
    contributor = submission.contributor
    values = {
        # Readers see one name for every part of a split upload. The submission id
        # is in ``pid`` and the file's checksum on the submission.
        "name": row_support.dataset_title(submission)[:300],
        "source_type": "web",
        "citation": citation_for(submission),
        "license_iri": submission.licence,
        "datacite_publisher": submission.institution[:200],
        # Credit is the institution; a contributor's personal name is never published.
        "datacite_creator": submission.institution[:300],
        "datacite_publication_year": timezone.now().year,
        "datacite_resource_type": "Dataset",
        "access_tier": "public",
        "ingest_status": "ready",
        "contributed_by": contributor,
        "note": submission.rights_statement,
    }
    source = DataSource.objects.filter(pid=pid).first()
    if source is None:
        return DataSource.objects.create(pid=pid, **values)
    for name, value in values.items():
        setattr(source, name, value)
    source.save()
    return source


def _existing_rows(subjects: list[PlannedSubject]) -> tuple[dict, dict]:
    """``find_row`` for many subjects with one query per table.

    Returns ``({iri: row or None}, {model: {pk: row}})``; a new row is added to the
    second so a later all-digit token naming its pk finds it.
    """
    iris = [p.iri for p in subjects]
    identities = {
        i.external_iri: i
        for i in LodExternalIdentity.objects.filter(external_iri__in=iris)
    }
    wanted: dict[type, set] = {}
    bound: dict[str, Any] = {}  # iri -> pk named by its identity
    for p in subjects:
        model = cat.KIND_BY_KEY[p.key].model
        pks = wanted.setdefault(model, set())
        identity = identities.get(p.iri)
        if identity is not None and identity.content_type_id == _ct(model).id:
            bound[p.iri] = model._meta.pk.to_python(identity.object_id)
            pks.add(bound[p.iri])
        if p.token.isdigit():
            pks.add(int(p.token))
    by_pk = {
        model: model.objects.in_bulk(pks) if pks else {}
        for model, pks in wanted.items()
    }
    rows = {}
    for p in subjects:
        cache = by_pk[cat.KIND_BY_KEY[p.key].model]
        row = cache.get(bound.get(p.iri))
        if row is None and p.token.isdigit():
            row = _pk_match(p.key, cache.get(int(p.token)), p.labels)
        rows[p.iri] = row
    return rows, by_pk


def _upsert_rows(
    subjects: list[PlannedSubject], submission, report: dict
) -> tuple[dict[str, Any], int]:
    """Create or update the rows of ``subjects``; returns ``{iri: row}`` and how
    many were written.

    A new row is published. An existing row that is not public is left exactly as
    it is, unless withdrawing an earlier version of this dataset unpublished it;
    the dataset is still recorded as stating it, and its links are kept for when
    the row returns. Each row is saved on its own (``save()`` and its signals).
    """
    existing, by_pk = _existing_rows(subjects)
    book = row_support.RowBook(existing.values())
    rows: dict[str, Any] = {}
    written = 0
    created: list[DatasetCreatedRow] = []
    identities: list[LodExternalIdentity] = []
    contributor = submission.contributor.get_username()
    earlier = {s.pk for s in row_support.lineage(submission)[1:]}
    for plan in subjects:
        model = cat.KIND_BY_KEY[plan.key].model
        row = existing[plan.iri]
        if row is None and plan.token.isdigit():
            # created earlier in this chunk
            row = _pk_match(plan.key, by_pk[model].get(int(plan.token)), plan.labels)
        is_new = row is None
        facts = row_support.facts_of(plan, submission)
        others: list = []
        if is_new:
            values = {f: "Other" for f in REQUIRED_CHOICE_FIELDS if hasattr(model, f)}
            if plan.key == "event":
                values["type"] = "historical"  # its class says so
            row = model(
                name=plan.name,
                contributor=contributor,
                status="accepted",
                access_tier="public",
                **values,
            )
            state = DatasetRowState(content_type=_ct(model), dataset_created=True, written={})
        else:
            state = book.state(row)
            if state.written is None and not book.all_supports(row):
                state.written = {}  # no dataset has written this row
            state.written = row_support.written_before(row, state, book)
            if row_support.is_public_row(row):
                state.withdrawn_by = None
            elif (
                row.status == row_support.WITHDRAWN_ROW_STATUS
                and row.access_tier == "public"
                and state.withdrawn_by_id in earlier
            ):
                row.status = "accepted"
                state.withdrawn_by = None
                report["restored"].append(plan.iri)
            else:
                report["left_alone"].append(plan.iri)
                logger.warning(
                    "Dataset submission %s: %s matches a record that is not public; left as it is",
                    submission.id,
                    plan.iri,
                )
                book.keep_state(row, state)
                book.support(row, submission, facts)
                rows[plan.iri] = row
                continue
            # Only while the row holds no dataset text.
            if not state.dataset_created and state.original is None and not state.written:
                state.original = row_support.snapshot(row, row_support.managed_columns(plan.key))
            others = [
                (s.submission, book.reader.of(s, row))
                for s in book.live(row, without=submission.pk)
            ]
        composed = row_support.compose([*others, (submission, facts)])
        kept = row_support.apply(row, state, composed, book, is_new=is_new)
        if kept:
            report["curator_kept"].append({"iri": plan.iri, "fields": kept})
        if plan.cut:
            report["cut"].append({"iri": plan.iri, "fields": plan.cut})
        row.save()
        written += 1
        if is_new:
            state.object_id = str(row.pk)
        row_support.remember(row, state, kept)
        book.keep_state(row, state)
        book.support(row, submission, facts)
        rows[plan.iri] = row
        if is_new:
            by_pk[model][row.pk] = row
            created.append(
                DatasetCreatedRow(
                    submission=submission, content_type=_ct(model), object_id=str(row.pk)
                )
            )
            identities.append(
                LodExternalIdentity(
                    external_iri=plan.iri,
                    content_type=_ct(model),
                    object_id=str(row.pk),
                    source_batch_sha256=submission.sha256,
                    import_pass=IMPORT_PASS,
                )
            )
    book.flush()
    DatasetCreatedRow.objects.bulk_create(created, ignore_conflicts=True)
    # A stale identity (its row is gone) is re-pointed at the new row.
    LodExternalIdentity.objects.bulk_create(
        identities,
        update_conflicts=True,
        unique_fields=["external_iri"],
        update_fields=[
            "content_type",
            "object_id",
            "source_batch_sha256",
            "import_pass",
            "updated_at",
        ],
    )
    return rows, written


def _predicate_slots() -> dict[tuple[str, str], str]:
    """``(class key, predicate IRI) -> registry slot key``, from the effective registry."""
    out: dict[tuple[str, str], str] = {}
    classes = get_effective_registry_payload()["classes"]
    for key in cat.KIND_BY_KEY:
        for f in (classes.get(key) or {}).get("fields", []):
            slot = f.get("slot_uri") or ""
            if f.get("type") != "relation" or not slot:
                continue
            for prefix, base in PREFIXES.items():
                if slot.startswith(prefix):
                    slot = base + slot[len(prefix) :]
                    break
            out[(key, slot)] = f["key"]
    for key in ("object", "manuscript", "document"):
        out.update({(key, predicate): code for predicate, code in RECORD_LINKS.items()})
    return out


DATASET_MARKER = "dataset:"
def attribute_edge(
    edge: HeritageAssertion, marker: str, submission, source: DataSource
) -> None:
    edge.source = source
    edge.source_citation = citation_for(submission)
    edge.contributed_by = marker
    edge.attributed_to_agent = marker


def state_support(edge: HeritageAssertion, submission) -> None:
    """Record that ``submission`` states this link."""
    DatasetAssertionSupport.objects.update_or_create(
        submission=submission,
        assertion=edge,
        defaults={"withdrawn_at": None, "retired_assertion": False},
    )


def _state_edge(lookup: dict, marker: str, submission, source: DataSource) -> int:
    """Record that this dataset states a link. Returns 1 if the link stands.

    A claim someone rejected, or that a curator or an import holds, is left
    alone, as is one a curator retired. One link has one row; every dataset that
    states it is recorded against that row.
    """
    claims = list(HeritageAssertion.objects.filter(**lookup).order_by("created_at"))
    if any(c.reconciliation_status in ("rejected", "disputed") for c in claims):
        return 0
    accepted = [c for c in claims if c.reconciliation_status == "accepted"]
    edge = next(
        (c for c in accepted if c.contributed_by.startswith(DATASET_MARKER)), None
    )
    if edge is None and accepted:
        return 0
    if edge is not None and edge.contributed_by != marker:
        # The holder may predate the support table.
        holder = DatasetSubmission.objects.filter(
            pk=edge.contributed_by.removeprefix(DATASET_MARKER)
        ).first()
        if holder is not None:
            state_support(edge, holder)
        state_support(edge, submission)
        return 1
    if edge is None:
        superseded = [c for c in claims if c.reconciliation_status == "superseded"]
        edge = next(
            (
                c
                for c in superseded
                if c.dataset_supports.filter(retired_assertion=True).exists()
                # Replaced by a newer claim: that was a decision too.
                and not c.superseded_by.filter(
                    reconciliation_status="accepted"
                ).exists()
            ),
            None,
        )
        if edge is None and superseded:
            return 0
    if edge is None:
        edge = HeritageAssertion(**lookup, asserted_value="", confidence="likely")
    edge.reconciliation_status = "accepted"
    attribute_edge(edge, marker, submission, source)
    edge.save()
    state_support(edge, submission)
    return 1


def _sync_relations(
    graph: Graph, plan: CatalogPlan, rows: dict[str, Any], submission, source
) -> int:
    """Create the accepted edges between catalog subjects (idempotent). Returns edges seen."""
    slots = _predicate_slots()
    marker = f"dataset:{submission.id}"
    skipped = {str(s) for s in graph.subjects() if isinstance(s, URIRef)} - set(rows)
    seen = 0
    for p in plan.subjects:
        subject_row = rows.get(p.iri)
        if subject_row is None:
            continue
        for _s, predicate, obj in graph.triples((URIRef(p.iri), None, None)):
            slot = slots.get((p.key, str(predicate)))
            if slot is None or not isinstance(obj, URIRef):
                continue
            target = rows.get(str(obj))
            if target is None and str(obj) not in skipped:
                parsed = parse_iri(str(obj))
                # An existing row outside the file; places are checked by name below.
                if parsed is not None and parsed[0] != "location":
                    target = find_row(parsed[0], str(obj), parsed[1])
            if target is None and slot in PLACE_SLOTS:
                target = find_location(graph, str(obj))
            if target is None:
                continue  # outside the catalog classes, or itself not published
            lookup = {
                "content_type": _ct(type(subject_row)),
                "object_id": subject_row.pk,
                "object_content_type": _ct(type(target)),
                "object_object_id": target.pk,
                "asserted_property": f"relationship.{slot}",
            }
            seen += _state_edge(lookup, marker, submission, source)
    return seen


def sync_catalog(submission: DatasetSubmission) -> dict[str, int]:
    """Create or update published catalog rows for ``submission``'s records.

    Called by ``importer.import_submission`` inside the same database
    transaction as the APPROVED -> IMPORTED transition, after the named graph
    and provenance are written. Returns counts; warnings (skipped subjects,
    unknown enum values) are logged. Idempotent: re-running changes nothing.
    """
    graph = Graph().parse(data=storage.read_original(submission.storage_key), format="turtle")
    graph = without_living_people(graph)
    plan = plan_catalog(graph)
    for warning in plan.warnings:
        logger.warning("Dataset submission %s: %s", submission.id, warning)
    if not plan.subjects:
        return {"rows": 0, "edges": 0}
    source = ensure_data_source(submission)
    report: dict[str, list] = {"curator_kept": [], "left_alone": [], "restored": [], "cut": []}
    rows: dict[str, Any] = {}
    written = 0
    with batched_reindex():
        for start in range(0, len(plan.subjects), CHUNK_SIZE):
            chunk = plan.subjects[start : start + CHUNK_SIZE]
            found, count = _upsert_rows(chunk, submission, report)
            rows.update(found)
            written += count
        edges = _sync_relations(graph, plan, rows, submission, source)
    _record_import(submission, report)
    return {"rows": written, "edges": edges}


def _record_import(submission: DatasetSubmission, report: dict[str, list]) -> None:
    """Say on the submission what the import did not write as the file has it."""
    submission.validation_report = {
        **(submission.validation_report or {}),
        "import_report": {
            name: {"count": len(found), "items": found[:REPORTED]}
            for name, found in report.items()
        },
    }
    # Not save(): the status on this object may be older than the row's.
    DatasetSubmission.objects.filter(pk=submission.pk).update(
        validation_report=submission.validation_report
    )
