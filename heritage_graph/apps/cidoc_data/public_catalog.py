"""Public catalog for the consumer-facing landing site.

Read-only, anonymous, published records only. Two endpoints are built on this
module (see ``public_catalog_views.py``):

* ``GET /api/v1/cidoc/public/records/``        search and browse
* ``GET /api/v1/cidoc/public/records/<ref>/``  one record, with evidence

**Record references.** A record is addressed by its Wikidata QID (``Q380384``),
resolved through ``LodExternalIdentity``. A published record that has no
Wikidata item gets a stable local reference, ``hg-<model>-<pk>`` (for example
``hg-structure-12``), so every published record has a URL. Both forms resolve to
the same record; responses always carry the canonical form in ``id``.

**Publication gate.** Every queryset starts from ``published_metadata_q()``, the
same gate as the discovery feed and the assistant's corpus. Relations are
returned only when the far end passes the same gate.

**Ontology grounding.** Each record names its ontology class (HeritageGraph
class and the CIDOC-CRM class it specialises) and each relation carries its
HeritageGraph predicate code, so the landing site can explain *what kind of
thing* a record is and *why* two records are connected, rather than inventing
presentation categories.
"""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, replace
from typing import Any, Callable, Iterable

import languages
from apps.cidoc_data import translations
from apps.cidoc_data.list_visibility import published_metadata_q
from apps.cidoc_data.names import NormName, norm_name
from apps.cidoc_data.publication_policy import (
    TEST_ASSERTION_CONTRIBUTORS,
    is_curated_assertion,
    is_withheld_property,
    withheld_property_q,
)
from apps.cidoc_data.structure_types import type_label
from apps.graph.reconciliation.dbpedia import RESOURCE_PREFIX, wikipedia_url
from apps.cidoc_data.models import (
    ArchitecturalStructure,
    Consecration,
    Deity,
    Enshrinement,
    Event,
    Festival,
    Guthi,
    HeritageAssertion,
    IconographicObject,
    KumariRetirement,
    KumariSelection,
    KumariTenure,
    Location,
    LodExternalIdentity,
    Monument,
    Person,
    Production,
    RitualEvent,
    SyncreticRelationship,
    Tradition,
    TransferOfCustody,
    Document,
    HeritageObject,
    Manuscript,
)
from apps.cidoc_data.danam_import.constants import IMPORT_CONTRIBUTOR
from django.contrib.contenttypes.models import ContentType
from django.db.models import CharField, Count, Exists, OuterRef, Q, Value
from django.db.models.functions import Cast, Coalesce, Concat, NullIf

WD_ENTITY = "http://www.wikidata.org/entity/"
QID_RE = re.compile(r"^Q[1-9][0-9]{0,12}$")
LOCAL_REF_RE = re.compile(r"^hg-([a-z]+)-([0-9]{1,12})$")

CRM = "http://www.cidoc-crm.org/cidoc-crm/"
HG = "https://cair-nepal.org/heritagegraph/"  # heritageGraph: prefix in ontology/HeritageGraph.yaml


@dataclass(frozen=True)
class Kind:
    """One catalog model: how it is addressed, labelled and described."""

    key: str  # local-reference segment and ontology key
    category: str  # landing category
    model: type
    class_label: str
    class_iri: str
    crm_label: str
    crm_iri: str
    search: tuple[str, ...]
    summary_fields: tuple[str, ...]
    # (model field, label) pairs shown as catalogue facts, in order.
    facts: tuple[tuple[str, str], ...]
    location_field: str = ""
    type_field: str = ""
    #: Extra condition, beyond the publication gate, for a row to be listed.
    listed: Callable[[], Q] | None = None
    #: Columns a bulk importer fills with defaults, not statements, on its rows.
    importer_defaults: tuple[str, ...] = ()

    def states(self, obj: Any, field: str) -> bool:
        """False when ``field`` on this row only holds an importer's default."""
        return not (
            field in self.importer_defaults and obj.contributor == IMPORT_CONTRIBUTOR
        )


def _says_more_than_its_monument() -> Q:
    """Which places are worth a page of their own.

    The DANAM import mints a place for almost every monument and names it after
    the monument, or gives it no name at all. Such a place tells a reader
    nothing the monument's page does not. An importer's place is listed when it
    has a description, or when it has a real name and either two or more
    published structures stand there, or one whose name differs from the
    place's both now and as imported (the importer keeps that in ``title``, so
    a curator renaming either row does not make a mirror into a place). Places
    from anyone else are listed as any other record is.
    """
    # No label in the file: the importer used the last segment of the IRI.
    ids = LodExternalIdentity.objects.annotate(iri=NormName("external_iri")).filter(
        content_type=ContentType.objects.get_for_model(Location),
        object_id=Cast(OuterRef("pk"), CharField()),
        iri__endswith=Concat(
            Value("/"), NormName(OuterRef("name")), output_field=CharField()
        ),
    )
    here = ArchitecturalStructure.objects.filter(
        published_metadata_q(), has_current_location=OuterRef("pk")
    )
    two_here = (
        here.values("has_current_location").annotate(n=Count("pk")).filter(n__gte=2)
    )
    other_name_here = here.annotate(
        now=NormName("name"),
        imported=NormName(Coalesce(NullIf("title", Value("")), "name")),
    ).exclude(
        Q(now=NormName(OuterRef("name")))
        | Q(
            imported=NormName(
                Coalesce(NullIf(OuterRef("title"), Value("")), OuterRef("name"))
            )
        )
    )
    named = Q(Exists(two_here)) | Q(Exists(other_name_here))
    usable = (
        ~Q(listed_name=norm_name(UNNAMED_PLACE))
        & Q(listed_name__regex=r"..")
        & ~Q(Exists(ids))
    )
    worth_listing = Location.objects.alias(listed_name=NormName("name")).filter(
        usable & named, contributor=IMPORT_CONTRIBUTOR
    )
    # White space alone, non-breaking included, describes nothing.
    described = Location.objects.alias(text=NormName("description")).exclude(text="")
    return (
        ~Q(contributor=IMPORT_CONTRIBUTOR)
        | Q(pk__in=described.values("pk"))
        | Q(pk__in=worth_listing.values("pk"))
    )


#: The importer's label for a place with none (``danam_import.place_links``).
UNNAMED_PLACE = "Unnamed place"


KINDS: tuple[Kind, ...] = (
    Kind(
        key="structure",
        category="monuments",
        model=ArchitecturalStructure,
        class_label="Architectural structure",
        class_iri=HG + "ArchitecturalStructure",
        crm_label="E22 Human-Made Object",
        crm_iri=CRM + "E22_Human-Made_Object",
        search=("name", "alternate_names", "description", "note", "location_name"),
        summary_fields=("description", "note"),
        facts=(
            ("alternate_names", "Also known as"),
            ("structure_type", "Type"),
            ("architectural_style", "Architectural style"),
            ("construction_date", "Built"),
            ("location_name", "Location"),
            ("existence_status", "Status"),
            ("condition", "Condition"),
        ),
        location_field="location_name",
        type_field="structure_type",
    ),
    Kind(
        key="monument",
        category="monuments",
        model=Monument,
        class_label="Monument",
        class_iri=HG + "BuddhistMonument",
        crm_label="E22 Human-Made Object",
        crm_iri=CRM + "E22_Human-Made_Object",
        search=("name", "alternate_names", "description", "note", "location_name"),
        summary_fields=("description", "note"),
        facts=(
            ("alternate_names", "Also known as"),
            ("monument_type", "Type"),
            ("construction_date", "Built"),
            ("location_name", "Location"),
            ("existence_status", "Status"),
        ),
        location_field="location_name",
        type_field="monument_type",
    ),
    Kind(
        key="festival",
        category="festivals",
        model=Festival,
        class_label="Festival",
        class_iri=HG + "Festival",
        crm_label="E7 Activity",
        crm_iri=CRM + "E7_Activity",
        search=("name", "description", "note", "location_name"),
        summary_fields=("description", "note", "route_description"),
        facts=(
            ("festival_type", "Type"),
            ("date", "When"),
            ("duration", "Duration"),
            ("location_name", "Location"),
        ),
        location_field="location_name",
        type_field="festival_type",
    ),
    Kind(
        key="deity",
        category="deities",
        model=Deity,
        class_label="Deity",
        class_iri=HG + "Deity",
        crm_label="E28 Conceptual Object",
        crm_iri=CRM + "E28_Conceptual_Object",
        search=("name", "description", "note", "alternate_names"),
        summary_fields=("description", "note"),
        facts=(
            ("religious_tradition", "Tradition"),
            ("alternate_names", "Also known as"),
        ),
    ),
    Kind(
        key="person",
        category="persons",
        model=Person,
        class_label="Person",
        class_iri=CRM + "E21_Person",
        crm_label="E21 Person",
        crm_iri=CRM + "E21_Person",
        search=("name", "description", "aliases", "occupation", "biography"),
        summary_fields=("biography", "description"),
        facts=(
            ("aliases", "Also known as"),
            ("birth_date", "Born"),
            ("death_date", "Died"),
            ("occupation", "Occupation"),
        ),
    ),
    Kind(
        key="guthi",
        category="guthis",
        model=Guthi,
        class_label="Guthi",
        class_iri=HG + "Guthi",
        crm_label="E74 Group",
        crm_iri=CRM + "E74_Group",
        search=("name", "description", "note", "location"),
        summary_fields=("description", "note"),
        facts=(
            ("guthi_type", "Type"),
            ("location", "Location"),
            ("managed_structures", "Manages"),
        ),
        location_field="location",
        type_field="guthi_type",
    ),
    Kind(
        key="ritual",
        category="rituals",
        model=RitualEvent,
        class_label="Ritual",
        class_iri=HG + "RitualEvent",
        crm_label="E7 Activity",
        crm_iri=CRM + "E7_Activity",
        search=("name", "description", "note", "location_name", "performed_by"),
        summary_fields=("description", "note", "route_description"),
        facts=(
            ("ritual_type", "Type"),
            ("date", "When"),
            ("recurrence_pattern", "Recurs"),
            ("lunar_date_tithi", "Lunar date"),
            ("performed_by", "Performed by"),
            ("location_name", "Location"),
        ),
        location_field="location_name",
        type_field="ritual_type",
    ),
    # Class IRIs as tools/ui-classmap.yaml maps each model to the ontology.
    Kind(
        key="location",
        category="places",
        model=Location,
        class_label="Place",
        class_iri=CRM + "E53_Place",
        crm_label="E53 Place",
        crm_iri=CRM + "E53_Place",
        search=("name", "description"),
        summary_fields=("description",),
        facts=(("type", "Type"), ("current_status", "Status")),
        type_field="type",
        listed=_says_more_than_its_monument,
        importer_defaults=("type", "current_status"),
    ),
    Kind(
        key="tradition",
        category="traditions",
        model=Tradition,
        class_label="Tradition",
        class_iri=HG + "ReligiousTradition",
        crm_label="E55 Type",
        crm_iri=CRM + "E55_Type",
        search=("name", "description", "associated_materials"),
        summary_fields=("description",),
        facts=(("type", "Type"), ("associated_materials", "Materials")),
        type_field="type",
    ),
    Kind(
        key="iconography",
        category="iconography",
        model=IconographicObject,
        class_label="Iconographic object",
        class_iri=HG + "IconographicObject",
        crm_label="E22 Human-Made Object",
        crm_iri=CRM + "E22_Human-Made_Object",
        search=("name", "description", "note", "location_name"),
        summary_fields=("description", "note"),
        facts=(
            ("object_type", "Type"),
            ("creation_date", "Created"),
            ("technique", "Technique"),
            ("location_name", "Location"),
        ),
        location_field="location_name",
        type_field="object_type",
    ),
    Kind(
        key="event",
        category="events",
        model=Event,
        class_label="Historical event",
        class_iri=HG + "HistoricalEvent",
        crm_label="E5 Event",
        crm_iri=CRM + "E5_Event",
        search=("name", "description"),
        summary_fields=("description",),
        facts=(
            ("type", "Type"),
            ("start_date", "Began"),
            ("end_date", "Ended"),
            ("recurrence", "Recurs"),
        ),
        type_field="type",
        # ``Event`` also holds festivals and rituals entered as events; only the
        # historical ones are what this kind's class says they are.
        listed=lambda: Q(type="historical"),
    ),
    Kind(
        key="object",
        category="objects",
        model=HeritageObject,
        class_label="Object",
        class_iri=CRM + "E22_Human-Made_Object",
        crm_label="E22 Human-Made Object",
        crm_iri=CRM + "E22_Human-Made_Object",
        search=("name", "alternate_names", "description", "note", "keeper", "accession_number", "location_name"),
        summary_fields=("description", "note"),
        facts=(
            ("alternate_names", "Also known as"),
            ("object_type", "Type"),
            ("date_text", "Date"),
            ("creation_date", "Years"),
            ("material", "Material"),
            ("technique", "Technique"),
            ("dimensions", "Dimensions"),
            ("keeper", "Kept by"),
            ("accession_number", "Accession number"),
            ("location_name", "Place"),
            ("record_url", "Record page"),
        ),
        location_field="location_name",
        type_field="object_type",
    ),
    Kind(
        key="manuscript",
        category="manuscripts",
        model=Manuscript,
        class_label="Manuscript",
        class_iri=CRM + "E22_Human-Made_Object",
        crm_label="E22 Human-Made Object",
        crm_iri=CRM + "E22_Human-Made_Object",
        search=("name", "alternate_names", "description", "note", "author_text", "subject_area", "accession_number"),
        summary_fields=("description", "note"),
        facts=(
            ("alternate_names", "Also known as"),
            ("date_text", "Date"),
            ("creation_date", "Years"),
            ("script", "Script"),
            ("language", "Language"),
            ("material", "Material"),
            ("extent", "Folios"),
            ("dimensions", "Size"),
            ("subject_area", "Subject"),
            ("author_text", "Author of the text"),
            ("completeness", "State"),
            ("keeper", "Kept by"),
            ("accession_number", "Reel number"),
            ("record_url", "Record page"),
        ),
    ),
    Kind(
        key="document",
        category="documents",
        model=Document,
        class_label="Document",
        class_iri=CRM + "E73_Information_Object",
        crm_label="E73 Information Object",
        crm_iri=CRM + "E73_Information_Object",
        search=("name", "alternate_names", "description", "note", "authors", "publisher", "identifier"),
        summary_fields=("description", "note"),
        facts=(
            ("alternate_names", "Also known as"),
            ("document_type", "Type"),
            ("authors", "Authors"),
            ("publication_date", "Date"),
            ("publisher", "Publisher"),
            ("language", "Language"),
            ("identifier_scheme", "Identifier scheme"),
            ("identifier", "Identifier"),
            ("record_url", "Record page"),
            ("access_note", "Licence or limits of the document"),
        ),
        type_field="document_type",
    ),
)

KIND_BY_KEY = {k.key: k for k in KINDS}
KIND_BY_MODEL = {k.model: k for k in KINDS}
CATEGORIES = tuple(dict.fromkeys(k.category for k in KINDS))
#: Categories story mode was written for; the house narrator pre-tells only these.
STORY_CATEGORIES = frozenset(
    {"monuments", "festivals", "deities", "persons", "guthis", "rituals"}
)

# predicate code -> (label when this record is the subject, label when it is the object)
PREDICATE_LABELS: dict[str, tuple[str, str]] = {
    "has_current_location": ("Located at", "Place of"),
    "located_in": ("Located in", "Contains"),
    "took_place_at": ("Takes place at", "Hosts"),
    "dedicated_to": ("Dedicated to", "Temples and shrines dedicated here"),
    "invokes_deity": ("Invokes", "Invoked at"),
    "has_religious_tradition": ("Tradition", "In this tradition"),
    "is_component_of": ("Part of", "Includes"),
    "is_part_of_festival": ("Part of festival", "Includes"),
    "commissioned_by": ("Commissioned by", "Commissioned"),
    # Every other relation slot of the ontology that can touch a public record.
    "acted_on_behalf_of": ("Acts on behalf of", "Represented by"),
    "architectural_structures": ("Structures involved", "Involved in the event"),
    "assertion_author": ("Asserted by", "Asserted"),
    "asserts_about_event": ("Makes a claim about", "Claims about this event"),
    "assesses_candidate": ("Assesses", "Assessed in"),
    "assigned_equivalent": ("Identified as equivalent to", "Identified as an equivalent in"),
    "assigned_to_deity": ("Claim about", "Syncretic claims"),
    "birth_timespan": ("Born during", "Birth of"),
    "bounds_tenure": ("Begins or ends tenure", "Tenure begun or ended by"),
    "carried_out_activity": ("Performed", "Performed by"),
    "carried_out_by": ("Carried out by", "Carried out"),
    "scribe": ("Scribe", "Scribe of"),
    "confers_role": ("Confers the role", "Role conferred by"),
    "consecrated_by_event": ("Consecrated by", "Consecrated"),
    "consecrated_object": ("Consecrates", "Consecrated in"),
    "contains_structure": ("Contains", "Located in"),
    "custody_holder": ("Held by", "Custody periods"),
    "custody_object": ("Custody of", "Custody periods"),
    "datacite_creator": ("Created by", "Creator of"),
    "datacite_publisher": ("Published by", "Publisher of"),
    "death_timespan": ("Died during", "Death of"),
    "depicts_deity": ("Depicts", "Depicted in"),
    "destruction_event": ("Destroyed by", "Destroyed"),
    "documented_in_source": ("Documented in", "Documents"),
    "duty_for": ("Duty for", "Hereditary duties"),
    "embodied_deity": ("Embodies", "Embodied by"),
    "end_place": ("Ends at", "End point of"),
    "ended_tenure_of": ("Ended the tenure", "Tenure ended by"),
    "endowment_donor": ("Donated by", "Endowments given"),
    "endowment_holder": ("Endowment held by", "Holds endowment"),
    "endowment_recipient": ("Received by", "Endowments received"),
    "enshrined_deity": ("Enshrines", "Enshrined through"),
    "enshrined_in_structure": ("Enshrined in", "Enshrinements here"),
    "enshrines_deity_through_event": ("Deity installed by", "Installed a deity in"),
    "enthroned_person": ("Enthrones", "Enthroned in"),
    "enthroned_through": ("Enthroned through", "Enthronement of tenure"),
    "generated": ("Produced", "Produced by"),
    "had_participant": ("Participants", "Took part in"),
    "has_assertion": ("Claims", "Claim about"),
    "has_component": ("Made up of", "Part of"),
    "has_condition_assessment": ("Condition assessments", "Assesses the condition of"),
    "has_criterion": ("Criterion applied", "Applied in"),
    "has_custody_event": ("Custody transfers", "Custody transfer of"),
    "has_membership": ("Members", "Member of"),
    "has_provenance_assertion": ("Sourced statements", "Statement about"),
    "has_retirement_event": ("Retired by", "Retirement of tenure"),
    "has_timespan": ("Dated to", "Date of"),
    "holds_custody_of": ("Custodian of", "In the custody of"),
    "hypothesized_location": ("Possibly located at", "Possible place of"),
    "includes_ritual_event": ("Includes the ritual", "Part of festival"),
    "initiated_tenure": ("Led to the tenure", "Tenure that followed"),
    "is_about_deity": ("Represents", "Represented by"),
    "is_about_entity": ("About", "Described in"),
    "is_about_event": ("About the event", "Described in"),
    "is_depicted_in": ("Depicted in", "Depicts"),
    "is_enshrined_through_event": ("Enshrined through", "Enshrines"),
    "is_invoked_in_ritual": ("Invoked in", "Invokes"),
    "makes_deity_present": ("Makes present", "Made present by"),
    "managed_by_guthi": ("Managed by", "Manages"),
    "mandated_by": ("Mandated by", "Mandates"),
    "member_of_group": ("Member of", "Members"),
    "motivated_by": ("Prompted by", "Prompted"),
    "occurred_in_presence_of": ("In the presence of", "Present at"),
    "occurs_after": ("Follows", "Followed by"),
    "occurs_before": ("Precedes", "Preceded by"),
    "part_of_selection": ("Part of the selection", "Assessments in this selection"),
    "participates_in_ritual": ("Takes part in the ritual", "Involves"),
    "performed_by_group": ("Performed by", "Performs"),
    "performs_ritual": ("Performs", "Performed by"),
    "residence_structure": ("Resides at", "Residence of"),
    "retired_through": ("Retired through", "Retirement of tenure"),
    "ritual_on_structure": ("Performed at", "Rituals performed here"),
    "role_deity": ("Embodies", "Role that embodies this deity"),
    "role_holder": ("Held by", "Hereditary duties held"),
    "route_places": ("Route passes through", "On the route of"),
    "selected_person": ("Selected", "Selected in"),
    "selected_through": ("Selected through", "Selection for tenure"),
    "start_place": ("Starts at", "Starting point of"),
    "structure_type": ("Structure type", "Structures of this type"),
    "supported_by_institution": ("Supported by", "Supports"),
    "sustains": ("Sustains", "Sustained by"),
    "tenure_holder": ("Held by", "Tenures held"),
    "transferred_from_actor": ("Transferred from", "Transferred away in"),
    "transferred_object": ("Transfer of", "Custody transfers"),
    "transferred_title_from": ("Title transferred from", "Gave up title in"),
    "transferred_title_to": ("Title transferred to", "Received title in"),
    "transferred_to_actor": ("Transferred to", "Received in"),
    "transferred_to_guthi": ("Transferred to", "Received in custody transfers"),
    "used": ("Used", "Used in"),
    "used_by": ("Used by", "Uses in ritual"),
    "used_materials": ("Materials used", "Used in"),
    "verified_by_expert": ("Verified by", "Verified"),
    "was_associated_with": ("Associated with", "Associated activities"),
    "was_attributed_to": ("Attributed to", "Has attributed"),
    "was_attributed_to_agent": ("Claim made by", "Made the claim"),
    "was_derived_from": ("Derived from", "Source of"),
    "was_documented_by": ("Documented by", "Documented"),
    "was_generated_by": ("Created by", "Created"),
    "was_influenced_by": ("Influenced by", "Influenced"),
    "was_informed_by": ("Informed by", "Informed"),
    "was_present_at": ("Present at", "Present"),
    "was_produced_by_event": ("Produced by", "Produced"),
    "publication_timespan": ("Published during", "Publication of"),
    "used_technique": ("Technique used", "Used in"),
    "destroyed": ("Destroyed", "Destroyed by"),
    "is_primary_for_tradition": ("Calendar used by", "Calendar used"),
    "is_about": ("About", "Subject of"),
    "produced_object": ("Produced", "Produced by"),
    "supersedes_assertion": ("Replaces the claim", "Replaced by"),
    "was_derived_from_source": ("Derived from the source", "Source of"),
}

MAX_RELATIONS = 60
RELATION_PAGE_SIZE = 24
MAX_RELATION_PAGE_SIZE = 100
MAX_EVENTS = 60
SUMMARY_CHARS = 280

# Wikimedia thumbnail URLs carry the rendered width (".../1920px-File.jpg").
_THUMB_RE = re.compile(r"/(\d{2,4})px-")
# Widths Wikimedia serves without a rate-limit penalty.
THUMB_STEPS = (250, 500, 960, 1280, 1920)


def thumb(url: str, width: int) -> str:
    if "wikimedia.org" in url and _THUMB_RE.search(url):
        return _THUMB_RE.sub(f"/{width}px-", url, count=1)
    return url


def _text(value: Any) -> str:
    return str(value).strip() if value not in (None, "") else ""


def format_edtf(value: str) -> str:
    """Show plain years as years ("0325" -> "325"); leave other EDTF untouched."""
    v = value.strip()
    years = re.fullmatch(r"(\d{4})/(\d{4})", v)
    if years:
        return f"{int(years[1])} to {int(years[2])}"
    if re.fullmatch(r"-?\d{1,4}", v):
        n = int(v)
        return f"{abs(n)} BCE" if n < 0 else str(n)
    return v


# The second name a record is shown with, by its country. Nepali has its own ``name_ne``.
LOCAL_LANGUAGES = {"TR": "tr"}
# "Other" in a type or style list says nothing to a reader, so it is not stated.
UNSPECIFIED = "Other"


def local_name(obj: Any, labels: dict[str, str]) -> tuple[str, str]:
    """``(name, language)`` in the record's own language, when it differs from the title."""
    lang = LOCAL_LANGUAGES.get(_text(getattr(obj, "country", "")), "")
    name = labels.get(lang, "") if lang else ""
    return (name, lang) if name and name != _text(obj.name) else ("", "")


def truncate(text: str, limit: int = SUMMARY_CHARS) -> str:
    text = text.strip()
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def published(kind: Kind):
    qs = kind.model.objects.filter(published_metadata_q())
    return qs.filter(kind.listed()) if kind.listed else qs


def _content_type(model: type) -> ContentType:
    return ContentType.objects.get_for_model(model, for_concrete_model=True)


def qids_for(model: type, pks: Iterable[Any]) -> dict[str, str]:
    """``{pk: "Q123"}`` for the rows that have a Wikidata identity."""
    ids = [str(p) for p in pks]
    if not ids:
        return {}
    rows = LodExternalIdentity.objects.filter(
        content_type=_content_type(model),
        object_id__in=ids,
        external_iri__startswith=WD_ENTITY,
    ).values_list("object_id", "external_iri")
    out: dict[str, str] = {}
    for object_id, iri in rows:
        qid = iri[len(WD_ENTITY) :]
        if QID_RE.match(qid):
            out.setdefault(object_id, qid)
    return out


def dbpedia_resource_for(obj: Any) -> str:
    """The DBpedia resource IRI a record is linked to, or ``""``."""
    return (
        LodExternalIdentity.objects.filter(
            content_type=_content_type(type(obj)),
            object_id=str(obj.pk),
            external_iri__startswith=RESOURCE_PREFIX,
        )
        .values_list("external_iri", flat=True)
        .first()
        or ""
    )


def public_id(kind: Kind, pk: Any, qid: str | None) -> str:
    return qid or f"hg-{kind.key}-{pk}"


def resolve(ref: str) -> tuple[Kind, Any] | None:
    """The published row behind a record reference, or ``None``."""
    ref = (ref or "").strip()
    if QID_RE.match(ref):
        rows = LodExternalIdentity.objects.filter(external_iri=WD_ENTITY + ref)
        for row in rows:
            model = row.content_type.model_class()
            kind = KIND_BY_MODEL.get(model)
            if kind is None:
                continue
            obj = published(kind).filter(pk=row.object_id).first()
            if obj is not None:
                return kind, obj
        return None
    m = LOCAL_REF_RE.match(ref)
    if m and m.group(1) in KIND_BY_KEY:
        kind = KIND_BY_KEY[m.group(1)]
        obj = published(kind).filter(pk=m.group(2)).first()
        if obj is not None:
            return kind, obj
    return None


# ── media ────────────────────────────────────────────────────────────────


GALLERY_PATH = "/api/v1/data/gallery-media/{pk}/derivatives/{name}/"


def _record_photos(obj: Any) -> dict[int, Any]:
    """Uploaded photos referenced by ``obj.media`` that really belong to ``obj``."""
    from apps.heritage_data.models import Media
    from apps.heritage_data.record_photos import ref_media_id

    ids = [i for i in (ref_media_id(m) for m in getattr(obj, "media", None) or []) if i is not None]
    if not ids:
        return {}
    ct = ContentType.objects.get_for_model(type(obj), for_concrete_model=True)
    rows = Media.objects.filter(pk__in=ids, record_content_type=ct, record_object_id=obj.pk)
    return {m.pk: m for m in rows}


def record_photos_for(objs: list[Any]) -> dict[Any, dict[int, Any]]:
    """``{record pk: {media pk: Media}}`` for many records of one model at once."""
    from apps.heritage_data.models import Media
    from apps.heritage_data.record_photos import ref_media_id

    wanted = {
        (obj.pk, media_id)
        for obj in objs
        for m in getattr(obj, "media", None) or []
        if (media_id := ref_media_id(m)) is not None
    }
    if not wanted:
        return {}
    ct = ContentType.objects.get_for_model(type(objs[0]), for_concrete_model=True)
    ids = sorted({media_id for _pk, media_id in wanted})
    out: dict[Any, dict[int, Any]] = {}
    for start in range(0, len(ids), 500):
        rows = Media.objects.filter(
            pk__in=ids[start : start + 500], record_content_type=ct
        )
        for media in rows:
            if (media.record_object_id, media.pk) in wanted:
                out.setdefault(media.record_object_id, {})[media.pk] = media
    return out


def _uploaded_item(media: Any) -> dict[str, Any]:
    from apps.heritage_data.record_photos import LICENSES, rendition_name

    def path(width: int) -> str:
        return GALLERY_PATH.format(pk=media.pk, name=rendition_name(width))

    return {
        # Paths on the API host, not absolute URLs: this API is read both
        # directly and through the landing site's internal address.
        "url": path(1600),
        "thumb_url": path(500),
        "medium_url": path(960),
        "hosted": True,
        "media_id": media.pk,
        "sha256": media.sha256,
        "file": "",
        "description_url": "",
        "license": LICENSES.get(media.license, media.license),
        "license_url": media.license,
        "artist": media.credit,
        "source": "HeritageGraph contributor",
        "caption": media.caption,
        "alt": media.alt_text,
        "width": media.width,
        "height": media.height,
    }


def withdrawn_media(obj: Any) -> list[dict[str, Any]]:
    """Photos this record (or this version of it) showed that were since withdrawn."""
    out = []
    for media in _record_photos(obj).values():
        if media.withdrawn_at is None:
            continue
        out.append(
            {
                "media_id": media.pk,
                "withdrawn_at": media.withdrawn_at.isoformat(),
                "reason": media.withdrawn_reason,
            }
        )
    return sorted(out, key=lambda m: m["media_id"])


def media_items(
    obj: Any, *, photos: dict[int, Any] | None = None
) -> list[dict[str, Any]]:
    """The images a record shows. ``photos`` comes from :func:`record_photos_for`."""
    from apps.heritage_data.record_photos import ref_media_id

    if photos is None:
        photos = _record_photos(obj)
    out = []
    for m in getattr(obj, "media", None) or []:
        if not isinstance(m, dict):
            continue
        media_id = ref_media_id(m)
        if media_id is not None:
            media = photos.get(media_id)
            # Not this record's, withdrawn, or not public: never listed.
            if media is None or media.withdrawn_at is not None or media.access_tier != "public":
                continue
            out.append(_uploaded_item(media))
            continue
        url = _text(m.get("url"))
        if not re.match(r"^https://", url):
            continue  # only TLS images are ever surfaced
        out.append(
            {
                "url": url,
                "thumb_url": thumb(url, 500),
                "medium_url": thumb(url, 960),
                "file": _text(m.get("file")),
                "description_url": _text(m.get("descriptionUrl")),
                "license": _text(m.get("license")),
                "license_url": _text(m.get("licenseUrl")),
                "artist": _text(m.get("artist")),
                "source": _text(m.get("source")),
            }
        )
    return out


# ── cards and records ────────────────────────────────────────────────────


def _summary(kind: Kind, obj: Any) -> str:
    for field in kind.summary_fields:
        value = _text(getattr(obj, field, ""))
        if value:
            return truncate(value)
    return ""


def labels_of(obj: Any) -> dict[str, str]:
    raw = getattr(obj, "labels", None)
    if not isinstance(raw, dict):
        return {}
    return {str(k): _text(v) for k, v in raw.items() if _text(v)}


def content_language_of(obj: Any) -> str:
    """The registered tag of the record's own text, or "" when it states none."""
    tag = _text(getattr(obj, "content_language", ""))
    return languages.canonical(tag) if tag and languages.is_known(tag) else ""


def translations_of(obj: Any) -> dict[str, dict[str, str]]:
    """Published translations, ``{slot: {lang: text}}``, for this model's slots only.

    Re-checked on the way out, so a row edited outside the serializers can
    never put an unregistered tag or a stray slot into the public API.
    """
    raw = getattr(obj, "translations", None)
    if not isinstance(raw, dict):
        return {}
    allowed = translations.translatable_fields(type(obj))
    out: dict[str, dict[str, str]] = {}
    for slot, by_lang in raw.items():
        if slot not in allowed or not isinstance(by_lang, dict):
            continue
        kept = {
            languages.canonical(str(lang)): _text(text)
            for lang, text in by_lang.items()
            if languages.is_known(str(lang)) and _text(text)
        }
        if kept:
            out[slot] = kept
    return out


def type_of(kind: Kind, obj: Any) -> str:
    """The record's type as stated, "" for none or for an importer's default."""
    field = kind.type_field
    if not field or not kind.states(obj, field):
        return ""
    value = _text(getattr(obj, field, ""))
    if field == "guthi_type" and value:
        value = type_label(value)  # "TempleGuthi" reads "Temple Guthi", as in the facts
    return "" if value == UNSPECIFIED else value


def card(
    kind: Kind, obj: Any, qid: str | None, *, photos: dict[int, Any] | None = None
) -> dict[str, Any]:
    media = media_items(obj, photos=photos)
    labels = labels_of(obj)
    other_name, other_lang = local_name(obj, labels)
    return {
        "id": public_id(kind, obj.pk, qid),
        "wikidata_id": qid,
        # Always the local reference (hg-<kind>-<pk>), even when ``id`` is a
        # QID, so a client can address the record's own row.
        "ref": f"hg-{kind.key}-{obj.pk}",
        "category": kind.category,
        "kind": kind.key,
        "class_label": kind.class_label,
        "country": _text(getattr(obj, "country", "")),
        "name": _text(obj.name),
        "name_ne": labels.get("ne", ""),
        "name_local": other_name,
        "name_local_lang": other_lang,
        "labels": labels,
        "content_language": content_language_of(obj),
        "summary": _summary(kind, obj),
        "type": type_of(kind, obj),
        "location": _text(getattr(obj, kind.location_field, ""))
        if kind.location_field
        else "",
        "image": media[0] if media else None,
    }


def cards(kind: Kind, objs: list[Any]) -> list[dict[str, Any]]:
    qids = qids_for(kind.model, [o.pk for o in objs])
    photos = record_photos_for(objs)
    return [
        card(kind, o, qids.get(str(o.pk)), photos=photos.get(o.pk, {})) for o in objs
    ]


def search_q(kind: Kind, q: str) -> Q:
    q = q.strip()
    cond = Q()
    for field in kind.search:
        cond |= Q(**{f"{field}__icontains": q})
    # Labels hold Nepali / Newar names, so a Devanagari query matches them.
    cond |= Q(labels__icontains=q)
    # The search index adds typo tolerance and alias matching. It only ever
    # holds published records, and callers apply ``published`` on top.
    from apps.search import services

    ids = services.matching_ids(kind.key, q)
    if ids:
        cond |= Q(pk__in=ids)
    return cond


# ── search suggestions ───────────────────────────────────────────────────

SUGGEST_MIN_CHARS = 2
SUGGEST_MAX_CHARS = 80
SUGGEST_MAX_LIMIT = 10
SUGGEST_CACHE_SECONDS = 300


def _suggest_rank(q: str):
    """Relevance bucket per row: 0 exact, 1 name starts with q, 2 a word starts
    with q, 3 q appears anywhere (or only in a Nepali/Newar label)."""
    from django.db.models import Case, IntegerField, Value, When

    return Case(
        When(name__iexact=q, then=Value(0)),
        When(name__istartswith=q, then=Value(1)),
        When(name__icontains=" " + q, then=Value(2)),
        default=Value(3),
        output_field=IntegerField(),
    )


def suggest(q: str, category: str = "", limit: int = 6) -> list[dict[str, Any]]:
    """Fast, ranked name suggestions for the search box.

    Matches names, aliases and Nepali/Newar labels (never descriptions), ranks
    exact then prefix then word-start then fuzzy, and caches per query. Uses the
    search index (``apps.search``) once it has been built; until then it falls
    back to a plain substring query on names.
    """
    from apps.search import services, versioning
    from django.core.cache import cache

    q = " ".join((q or "").split())[:SUGGEST_MAX_CHARS]
    if len(q) < SUGGEST_MIN_CHARS:
        return []
    limit = min(max(1, limit), SUGGEST_MAX_LIMIT)
    if not services.index_ready():
        return _suggest_substring(q, category, limit)
    key = "suggest:v2:" + hashlib.md5(
        f"{versioning.current()}|{category}|{limit}|{q.casefold()}".encode()
    ).hexdigest()
    hit = cache.get(key)
    if hit is not None:
        return hit
    results = _cards_for_matches(services.suggest_matches(q, category, limit))
    cache.set(key, results, SUGGEST_CACHE_SECONDS)
    return results


def _cards_for_matches(matches) -> list[dict[str, Any]]:
    """Cards for search matches, in match order, published records only."""
    by_kind: dict[str, list[str]] = {}
    for m in matches:
        by_kind.setdefault(m.kind, []).append(m.object_id)
    rows: dict[tuple[str, str], dict[str, Any]] = {}
    for kind_key, ids in by_kind.items():
        kind = KIND_BY_KEY[kind_key]
        objs = list(published(kind).filter(pk__in=ids))
        for obj, row in zip(objs, cards(kind, objs)):
            row.pop("summary", None)  # not shown in a suggestion
            rows[(kind_key, str(obj.pk))] = row
    out = []
    for m in matches:
        row = rows.get((m.kind, m.object_id))
        if row is None:
            continue
        # Say which alias matched when it is not the record's own name.
        row["matched_label"] = "" if m.label.casefold() == row["name"].casefold() else m.label
        out.append(row)
    return out


def _suggest_substring(q: str, category: str, limit: int) -> list[dict[str, Any]]:
    from apps.search import versioning
    from django.core.cache import cache

    # Versioned like the indexed suggestions: a withdrawal must not leave names behind.
    key = "suggest:v1:" + hashlib.md5(
        f"{versioning.current()}|{category}|{limit}|{q.casefold()}".encode()
    ).hexdigest()
    hit = cache.get(key)
    if hit is not None:
        return hit

    ranked: list[tuple[tuple[int, str, str], dict[str, Any]]] = []
    for kind in KINDS:
        if category and kind.category != category:
            continue
        qs = (
            published(kind)
            .filter(
                Q(name__icontains=q)
                | Q(labels__ne__icontains=q)
                | Q(labels__en__icontains=q)
            )
            .annotate(_rank=_suggest_rank(q))
            .order_by("_rank", "name", "pk")[:limit]
        )
        objs = list(qs)
        if not objs:
            continue
        for obj, row in zip(objs, cards(kind, objs)):
            row.pop("summary", None)  # not shown in a suggestion
            ranked.append(((obj._rank, row["name"].casefold(), row["id"]), row))
    ranked.sort(key=lambda kr: kr[0])
    results = [row for _, row in ranked[:limit]]
    cache.set(key, results, SUGGEST_CACHE_SECONDS)
    return results


# ── relations ────────────────────────────────────────────────────────────


#: Catalogue facts that date a record; the first one present dates a relation
#: end, so a record page can place related people and events on a timeline.
_DATE_FACT_LABELS = ("Built", "When", "Born", "Died", "Created", "Began")


def _date_of(kind: Kind, obj: Any) -> tuple[str, str]:
    """``(label, value)`` of the first dating fact, e.g. ``("Built", "1702")``."""
    for f in facts(kind, obj):
        if f["label"] in _DATE_FACT_LABELS:
            return f["label"], f["value"]
    return "", ""


def _ref_for(
    obj: Any,
    kind: Kind | None,
    qid: str | None,
    photos: dict[int, Any],
    linkable: bool,
) -> dict[str, Any]:
    """Card-like summary for any relation end, catalog or not."""
    name = _text(getattr(obj, "name", "")) or _text(getattr(obj, "title", ""))
    if kind is not None and linkable:
        c = card(kind, obj, qid, photos=photos)
        date_label, date = _date_of(kind, obj)
        return {
            "id": c["id"],
            "wikidata_id": qid,
            "name": c["name"],
            "category": kind.category,
            "class_label": kind.class_label,
            "type": type_label(c["type"]),
            "image": c["image"],
            "linkable": True,
            "date": date,
            "date_label": date_label,
        }
    return {
        "id": qid or "",
        "wikidata_id": qid,
        "name": name,
        "category": None,
        "type": "",
        "class_label": _unlinked_class_label(kind, obj),
        "image": None,
        "linkable": False,
        "date": "",
        "date_label": "",
    }


def _unlinked_class_label(kind: Kind | None, obj: Any) -> str:
    if kind is None:
        return type(obj).__name__
    # An event that is not historical is called what it says it is.
    if kind.model is Event and obj.type and obj.type != "historical":
        return type_label(obj.type)
    return kind.class_label


def refs_for(model: type, objs: list[Any]) -> dict[Any, dict[str, Any]]:
    """``{pk: ref}`` for many rows of one model, in a fixed number of queries."""
    kind = KIND_BY_MODEL.get(model)
    pks = [o.pk for o in objs]
    qids = qids_for(model, pks)
    photos = record_photos_for(objs) if kind else {}
    listed = set(pks)
    if kind is not None and kind.listed:
        listed = set(published(kind).filter(pk__in=pks).values_list("pk", flat=True))
    return {
        o.pk: _ref_for(
            o, kind, qids.get(str(o.pk)), photos.get(o.pk, {}), o.pk in listed
        )
        for o in objs
    }


#: Kumari records can identify living children: no relation ever leads to one.
NEVER_RELATED_MODELS = (KumariTenure, KumariSelection, KumariRetirement)

_INTEGER_PKS = frozenset(
    {"AutoField", "BigAutoField", "SmallAutoField", "IntegerField", "BigIntegerField"}
)


def _live_rows(model: type | None, *, care_free: bool = False):
    """The rows of ``model`` a relation may lead to, or ``None`` for never.

    ``care_free`` also leaves out rows that carry care labels.
    """
    if model is None or model in NEVER_RELATED_MODELS:
        return None
    if not hasattr(model, "access_tier"):
        return None
    if model._meta.pk.get_internal_type() not in _INTEGER_PKS:
        return None
    rows = model.objects.filter(published_metadata_q())
    return rows.filter(care_labels=[]) if care_free else rows


#: CRMinf conclusion codes a curator uses to mark a claim as living tradition
#: or legend, and as attributed rather than documented.
TRADITION_CODES = frozenset({"tradition", "traditional", "legend", "oral_tradition"})
ATTRIBUTION_CODES = frozenset({"attributed", "attribution"})


def _marks_tradition(assertion: Any) -> bool:
    if _text(assertion.crminf_conclusion).lower() in TRADITION_CODES:
        return True
    source = getattr(assertion, "source", None)
    return bool(source is not None and source.source_type == "oral_history")


def _marks_attribution(assertion: Any) -> bool:
    return _text(assertion.crminf_conclusion).lower() in ATTRIBUTION_CODES


#: From this many claims on a record, its reads put the withheld rule to each
#: property name in use instead of to each row. Below it, the rows are cheaper.
MANY_CLAIMS = 500


def _accepted_relationships():
    return HeritageAssertion.objects.filter(
        reconciliation_status="accepted",
        asserted_property__startswith="relationship.",
        object_content_type__isnull=False,
    )


def properties_in_use():
    """Every relationship property an accepted claim uses."""
    return list(
        _accepted_relationships()
        .order_by()
        .values_list("asserted_property", flat=True)
        .distinct()
    )


def properties_if_many(model: type, pks: Iterable[int]) -> list[str] | None:
    """``properties_in_use`` when the records have many claims, else ``None``."""
    ct = _content_type(model)
    claims = HeritageAssertion.objects.filter(
        Q(content_type=ct, object_id__in=pks)
        | Q(object_content_type=ct, object_object_id__in=pks)
    )
    many = claims.order_by()[:MANY_CLAIMS].count() == MANY_CLAIMS
    return properties_in_use() if many else None


def relation_assertions(among: Iterable[str] | None = None):
    """Assertions that may show as a relation, before the ends are checked.

    ``among`` is the property names the caller reads, for reads of many rows.
    The withheld rule is then put to each name, not to each row, and the query
    takes only the names that passed: one not in ``among``, such as a property
    first used after the names were read, is left out.
    """
    # An uncorrelated subquery: ``exclude(superseded_by__...)`` is planned as one
    # lookup per row, which is quadratic for a record with thousands of links.
    superseded = HeritageAssertion.objects.filter(
        reconciliation_status="accepted", supersedes__isnull=False
    ).values("supersedes_id")
    shown = _accepted_relationships().exclude(pk__in=superseded)
    if among is None:
        return shown.exclude(withheld_property_q())
    return shown.filter(
        asserted_property__in=[p for p in among if not is_withheld_property(p)]
    )


@dataclass(frozen=True)
class _Link:
    """One relation before it is described: who is at the other end, and why."""

    predicate: str
    direction: str
    model: type
    pk: int
    assertion_pk: Any = None
    citation: str = ""
    #: ``syncretic_type`` as the identification states it, "" when it does not.
    syncretic: str = ""
    #: The other record's type, filled for the records that stand at a place.
    subtype: str = ""
    #: The claim's stated confidence, "" for a link with no claim or none stated.
    confidence: str = ""


#: A deity identified with another, from either end of the identification.
EQUIVALENT = "assigned_equivalent"
EQUIVALENT_LABEL = "Identified with"
#: (label on the deity identified, label on the deity it is identified with) for
#: the other ``SyncreticType`` values. Blank and Equivalence are identity. The
#: ontology does not say which side took a deity over, so Appropriation reads the
#: same from both.
SYNCRETIC_LABELS = {
    "Appropriation": ("Claimed adoption between traditions",) * 2,
    "Fusion": ("Combines features of", "Features combined in"),
    "Historical": ("Developed from", "Developed into"),
}
DIRECTIONAL_SYNCRETIC = frozenset({"Fusion", "Historical"})


def _syncretic_group(link: "_Link") -> str:
    """Which kind of identification a link is filed under, "" for other links."""
    if link.predicate != EQUIVALENT or link.model is not Deity:
        return ""
    return link.syncretic or "Equivalence"


def _group_key(link: "_Link") -> tuple[str, str, str, str]:
    return (link.predicate, link.direction, _syncretic_group(link), link.subtype)


def _exact_ids(text: str, model: type, kind_key: str) -> set[int]:
    """Rows named by identifier in a form-written relation column.

    A row id, ``hg-<kind>-<pk>``, a Wikidata item or a bound external IRI.
    Anything else is a name, and names are never matched.
    """
    ids: set[int] = set()
    iris: list[str] = []
    for part in re.split(r"[;,]", text or ""):
        value = part.strip()
        if value.isascii() and value.isdigit():
            ids.add(int(value))
        elif m := LOCAL_REF_RE.match(value):
            if m[1] == kind_key:
                ids.add(int(m[2]))
        elif QID_RE.match(value):
            iris.append(WD_ENTITY + value)
        elif value.startswith(("http://", "https://")):
            iris.append(value)
    if iris:
        bound = LodExternalIdentity.objects.filter(
            content_type=_content_type(model), external_iri__in=iris
        ).values_list("object_id", flat=True)
        ids |= {int(i) for i in bound if i.isdigit()}
    return ids


def _identified_deities(deity: Any, base) -> tuple[list[_Link], set[int]]:
    """Deities a published syncretic identification pairs with ``deity``, and the
    identifications that did so.
    """
    rows = list(
        _live_rows(SyncreticRelationship, care_free=True).values_list(
            "pk",
            "assigned_to_deity",
            "assigned_equivalent",
            "syncretic_type",
            "source_citation",
            "source__citation",
            "source__access_tier",
        )
    )
    if not rows:
        return [], set()
    stated: dict[tuple[int, str], set[int]] = {}
    for row_pk, predicate, deity_pk in base.filter(
        content_type=_content_type(SyncreticRelationship),
        object_content_type=_content_type(Deity),
        asserted_property__in=(
            "relationship.assigned_to_deity",
            "relationship.assigned_equivalent",
        ),
    ).values_list("object_id", "asserted_property", "object_object_id"):
        stated.setdefault((row_pk, predicate.split(".", 1)[1]), set()).add(deity_pk)
    found: list[tuple[int, _Link]] = []
    for pk, subject, equivalent, kind, citation, source_citation, tier in rows:
        if tier != "public":
            source_citation = ""
        first = _exact_ids(subject, Deity, "deity") | stated.get(
            (pk, "assigned_to_deity"), set()
        )
        second = _exact_ids(equivalent, Deity, "deity") | stated.get(
            (pk, EQUIVALENT), set()
        )
        if deity.pk in first:
            others, side = second, "out"
        elif deity.pk in second:
            others, side = first, "in"
        else:
            continue
        kind = _text(kind)
        for other in sorted(others - {deity.pk}):
            link = _Link(
                EQUIVALENT,
                side if kind in DIRECTIONAL_SYNCRETIC else "out",
                Deity,
                other,
                citation=_text(citation) or _text(source_citation),
                syncretic=kind,
            )
            found.append((pk, link))
    live = set(
        _live_rows(Deity, care_free=True)
        .filter(pk__in=[link.pk for _pk, link in found])
        .values_list("pk", flat=True)
    )
    return (
        [link for _pk, link in found if link.pk in live],
        {pk for pk, link in found if link.pk in live},
    )


def _with_subtypes(links: list[_Link]) -> list[_Link]:
    """``links`` with the type of each record that stands at a place.

    A record with no stated type goes by its class, as its card does.
    """
    wanted: dict[type, set[int]] = {}
    for link in links:
        if link.direction == "in" and link.model in KIND_BY_MODEL:
            wanted.setdefault(link.model, set()).add(link.pk)
    types: dict[tuple[type, int], str] = {}
    for model, pks in wanted.items():
        kind = KIND_BY_MODEL[model]
        types.update({(model, pk): kind.class_label for pk in pks})
        if not kind.type_field:
            continue
        for pk, value, contributor in model.objects.filter(pk__in=pks).values_list(
            "pk", kind.type_field, "contributor"
        ):
            default = (
                kind.type_field in kind.importer_defaults
                and contributor == IMPORT_CONTRIBUTOR
            )
            value = _text(value)
            if not default and value and value != UNSPECIFIED:
                types[(model, pk)] = type_label(value)
    return [
        replace(link, subtype=types[(link.model, link.pk)])
        if link.direction == "in" and (link.model, link.pk) in types
        else link
        for link in links
    ]


def relation_links(kind: Kind, obj: Any, *, care_free: bool = False) -> list[_Link]:
    """Every published relation of a record, outgoing first, newest claim first.

    Nothing is described yet, so a place with thousands of links costs a few
    queries. ``care_free`` leaves out related records that carry care labels.
    """
    ct = _content_type(kind.model)
    base = relation_assertions(properties_if_many(kind.model, [obj.pk])).exclude(
        contributed_by__in=TEST_ASSERTION_CONTRIBUTORS
    )
    links: list[_Link] = []
    seen: set[tuple[str, str, str, type, int]] = set()
    identified, used = (
        _identified_deities(obj, base) if kind.model is Deity else ([], set())
    )

    def push(link: _Link) -> None:
        # An identification already shown as a link to a deity is not also a claim.
        if link.model is SyncreticRelationship and link.pk in used:
            return
        key = (
            link.predicate,
            link.direction,
            _syncretic_group(link),
            link.model,
            link.pk,
        )
        if key not in seen:
            seen.add(key)
            links.append(link)

    sides = (
        ("out", {"content_type": ct, "object_id": obj.pk},
         "object_content_type", "object_object_id"),
        ("in", {"object_content_type": ct, "object_object_id": obj.pk},
         "content_type", "object_id"),
    )  # fmt: skip
    for direction, mine, other_ct, other_pk in sides:
        rows = base.filter(**mine)
        found = []
        type_ids = rows.order_by().values_list(other_ct, flat=True).distinct()
        for type_id in list(type_ids):
            if type_id is None:
                continue
            model = ContentType.objects.get_for_id(type_id).model_class()
            live = _live_rows(model, care_free=care_free)
            if live is None:
                continue
            for pk, prop, target, created, tag, confidence in rows.filter(
                **{other_ct: type_id, f"{other_pk}__in": live.values("pk")}
            ).values_list(
                "pk",
                "asserted_property",
                other_pk,
                "created_at",
                "contributed_by",
                "confidence",
            ):
                if (tag or "").strip() in TEST_ASSERTION_CONTRIBUTORS:
                    continue
                code = prop.split(".", 1)[1]
                found.append((created, pk, code, model, target, confidence))
        found.sort(key=lambda r: (r[0], str(r[1])), reverse=True)
        for _created, assertion_pk, code, model, target, confidence in found:
            # Deity to deity identifications are one group whichever way stated.
            side = "out" if code == EQUIVALENT and model is kind.model else direction
            push(_Link(code, side, model, target, assertion_pk, confidence=confidence))
    for link in identified:
        push(link)
    return _with_subtypes(links) if kind.model is Location else links


def _label(kind: Kind, link: _Link) -> str:
    if link.predicate == EQUIVALENT and kind.model is Deity and link.model is Deity:
        forward, backward = SYNCRETIC_LABELS.get(
            link.syncretic, (EQUIVALENT_LABEL,) * 2
        )
        return forward if link.direction == "out" else backward
    forward, backward = PREDICATE_LABELS.get(
        link.predicate, (link.predicate.replace("_", " ").capitalize(),) * 2
    )
    return forward if link.direction == "out" else backward


def public_source(row: Any) -> Any | None:
    """``row``'s registered source, only when anyone may see it."""
    src = getattr(row, "source", None)
    return src if src is not None and src.access_tier == "public" else None


def web_url(value: Any) -> str:
    """``value`` when it is a web address, else "": nothing else is ever linked."""
    url = _text(value)
    return url if url.lower().startswith(("http://", "https://")) else ""


def _evidence(claim: Any) -> dict[str, Any] | None:
    """What a claim holds in support of a relation: never who made or reviewed it."""
    if claim is None:
        return None
    src = public_source(claim)
    source = None
    if src is not None:
        removed = bool(src.removed_at)
        source = {
            "name": _text(src.name),
            "citation": _text(src.citation),
            "url": "" if removed else web_url(src.url),
            "removed": removed,
        }
    if not (claim.confidence or source):
        return None
    return {"confidence": claim.confidence, "source": source}


#: Relations a reader ranks by how particular their target is.
RANKED_PREDICATES = ("dedicated_to", "has_religious_tradition", "invokes_deity")


def _linked_counts(links: list[_Link]) -> dict[tuple[str, type, int], int]:
    """How many public records hold the same relation to each target."""
    wanted: dict[tuple[str, type], set[int]] = {}
    for link in links:
        if link.direction == "out" and link.predicate in RANKED_PREDICATES:
            wanted.setdefault((link.predicate, link.model), set()).add(link.pk)
    base = relation_assertions(
        [f"relationship.{predicate}" for predicate, _model in wanted]
    ).exclude(contributed_by__in=TEST_ASSERTION_CONTRIBUTORS)
    counts: dict[tuple[str, type, int], int] = {}
    for (predicate, model), pks in wanted.items():
        rows = base.filter(
            asserted_property=f"relationship.{predicate}",
            object_content_type=_content_type(model),
            object_object_id__in=pks,
        )
        for type_id in list(
            rows.order_by().values_list("content_type", flat=True).distinct()
        ):
            live = _live_rows(ContentType.objects.get_for_id(type_id).model_class())
            if live is None:
                continue
            found = (
                rows.filter(content_type=type_id, object_id__in=live.values("pk"))
                .order_by()
                .values("object_object_id")
                .annotate(n=Count("object_id", distinct=True))
            )
            for row in found:
                key = (predicate, model, row["object_object_id"])
                counts[key] = counts.get(key, 0) + row["n"]
    return counts


def describe_links(
    kind: Kind, links: list[_Link], *, detail: bool = False
) -> list[dict[str, Any]]:
    """The public entries for ``links``, in a fixed number of queries."""
    wanted: dict[type, set[int]] = {}
    for link in links:
        wanted.setdefault(link.model, set()).add(link.pk)
    refs: dict[type, dict[Any, dict[str, Any]]] = {
        model: refs_for(model, list(_live_rows(model).filter(pk__in=pks)))
        for model, pks in wanted.items()
    }
    claims = {
        a.pk: a
        for a in HeritageAssertion.objects.filter(
            pk__in=[link.assertion_pk for link in links if link.assertion_pk]
        ).select_related("source")
    }
    linked = {} if detail else _linked_counts(links)
    out: list[dict[str, Any]] = []
    seen: set[tuple[str, str, str, str]] = set()
    for link in links:
        ref = refs[link.model].get(link.pk)
        if ref is None:
            continue
        key = (
            link.predicate,
            link.direction,
            _syncretic_group(link),
            ref["id"] or ref["name"],
        )
        if key in seen:
            continue
        seen.add(key)
        claim = claims.get(link.assertion_pk)
        if claim is not None and not is_curated_assertion(claim):
            continue
        entry = {
            "predicate": link.predicate,
            "label": _label(kind, link),
            "direction": link.direction,
            "syncretic_type": link.syncretic,
            "target": ref,
            "source_citation": _text(claim.source_citation) if claim else link.citation,
        }
        evidence = _evidence(claim)
        if evidence:
            entry["evidence"] = evidence
        count = linked.get((link.predicate, link.model, link.pk))
        if count and link.direction == "out":
            entry["target_linked"] = count
        if detail:
            entry["confidence"] = (claim.confidence if claim else "") or "certain"
            entry["tradition"] = bool(claim) and _marks_tradition(claim)
            entry["attributed"] = bool(claim) and _marks_attribution(claim)
        out.append(entry)
    return out


#: Stated confidence from the strongest; none stated counts as certain.
_WEAKNESS = ("", "certain", "likely", "uncertain", "speculative")


def _weaker(a: str, b: str) -> str:
    def rank(value: str) -> int:
        return _WEAKNESS.index(value) if value in _WEAKNESS else 0

    return b if rank(b) > rank(a) else a


def relation_groups(kind: Kind, links: list[_Link]) -> list[dict[str, Any]]:
    """How many relations there are of each sort, so nothing is cut off unsaid.

    At a place the records standing there are counted by their type too.
    """
    totals: dict[tuple[str, str, str, str], dict[str, Any]] = {}
    order: dict[tuple[str, str, str], int] = {}
    for link in links:
        key = _group_key(link)
        order.setdefault(key[:3], len(order))
        group = totals.get(key)
        if group is None:
            group = totals[key] = {
                "predicate": link.predicate,
                "direction": link.direction,
                "label": _label(kind, link),
                "type": link.subtype,
                "syncretic_type": key[2],
                "total": 0,
                "monuments": 0,
                "confidence": "",
                "monument_confidence": "",
            }
        group["total"] += 1
        theirs = KIND_BY_MODEL.get(link.model)
        group["confidence"] = _weaker(group["confidence"], link.confidence)
        if theirs and theirs.category == "monuments":
            group["monuments"] += 1
            group["monument_confidence"] = _weaker(
                group["monument_confidence"], link.confidence
            )
    return [
        group
        for key, group in sorted(
            totals.items(),
            key=lambda item: (order[item[0][:3]], -item[1]["total"], item[0][3]),
        )
    ]


def _sample(links: list[_Link], limit: int) -> list[_Link]:
    """At most ``limit`` links, taking turns across groups so none is crowded out."""
    if len(links) <= limit:
        return links
    groups: dict[tuple[str, str, str, str], list[int]] = {}
    for i, link in enumerate(links):
        groups.setdefault(_group_key(link), []).append(i)
    picked: list[int] = []
    turn = 0
    while len(picked) < limit:
        for members in groups.values():
            if turn < len(members) and len(picked) < limit:
                picked.append(members[turn])
        turn += 1
    return [links[i] for i in sorted(picked)]


def relations_for(
    kind: Kind, obj: Any, *, detail: bool = False
) -> list[dict[str, Any]]:
    """Published relations of a record, at most ``MAX_RELATIONS`` of them.

    ``detail=True`` is for story mode: each relation also states its
    ``confidence`` and whether its source marks it as ``tradition`` or as
    ``attributed``, and a related record that carries care labels is left out.
    """
    links = relation_links(kind, obj, care_free=detail)
    return describe_links(kind, _sample(links, MAX_RELATIONS), detail=detail)


def relation_page(
    kind: Kind,
    obj: Any,
    *,
    predicate: str = "",
    direction: str = "",
    type_: str = "",
    syncretic_type: str = "",
    page: int = 1,
    page_size: int = RELATION_PAGE_SIZE,
) -> dict[str, Any]:
    """All of a record's relations, or one group of them, a page at a time."""
    links = relation_links(kind, obj)
    chosen = [
        link
        for link in links
        if (not predicate or link.predicate == predicate)
        and (not direction or link.direction == direction)
        and (not type_ or link.subtype == type_)
        and (not syncretic_type or _syncretic_group(link) == syncretic_type)
    ]
    start = (page - 1) * page_size
    return {
        "predicate": predicate,
        "direction": direction,
        "type": type_,
        "syncretic_type": syncretic_type,
        "total": len(chosen),
        "page": page,
        "page_size": page_size,
        "total_pages": max(1, -(-len(chosen) // page_size)),
        "groups": relation_groups(kind, links),
        "results": describe_links(kind, chosen[start : start + page_size]),
    }


# ── dated events ─────────────────────────────────────────────────────────


@dataclass(frozen=True)
class _EventType:
    key: str
    model: type
    label: str
    #: (column, role shown to readers, end model)
    links: tuple[tuple[str, str, type], ...]
    #: (column, role) for columns that hold text or form-written ids.
    text: tuple[tuple[str, str], ...]


EVENT_TYPES: tuple[_EventType, ...] = (
    _EventType(
        "production",
        Production,
        "Production",
        (("produced_object", "Made", ArchitecturalStructure),
         ("took_place_at", "Place", Location)),
        (("carried_out_by", "Carried out by"),),
    ),  # fmt: skip
    _EventType(
        "consecration",
        Consecration,
        "Consecration",
        (("consecrated_object", "Consecrated", IconographicObject),
         ("took_place_at", "Place", Location)),
        (("makes_deity_present", "Deity made present"),
         ("carried_out_by", "Carried out by")),
    ),  # fmt: skip
    _EventType(
        "enshrinement",
        Enshrinement,
        "Enshrinement",
        (("enshrined_deity", "Deity", Deity),
         ("enshrined_in_structure", "Enshrined in", ArchitecturalStructure)),
        (("carried_out_by", "Carried out by"),),
    ),  # fmt: skip
    _EventType(
        "transfer_of_custody",
        TransferOfCustody,
        "Transfer of custody",
        (("transferred_object", "Object", ArchitecturalStructure),
         ("transferred_to_guthi", "To", Guthi),
         ("took_place_at", "Place", Location)),
        (("transferred_from_actor", "From"), ("transferred_to_actor", "To")),
    ),  # fmt: skip
)


def _event_ids(event: _EventType, kind: Kind, obj: Any, asserted: set[int]) -> set[int]:
    """Published events of one type that concern ``obj``."""
    about = Q(pk__in=asserted)
    for column, _role, model in event.links:
        if model is kind.model:
            about |= Q(**{column: obj.pk})
    return set(
        _live_rows(event.model, care_free=True)
        .filter(about)
        .values_list("pk", flat=True)
    )


def _readable(value: str) -> str:
    """A text column as written; "" when it only holds row ids."""
    return "" if re.fullmatch(r"[0-9 ,;]*", value) else value


def events_for(kind: Kind, obj: Any) -> tuple[list[dict[str, Any]], int]:
    """Dated events that concern a record, oldest first, and how many there are.

    An event is tied to a record by its own foreign keys or by an accepted
    assertion. The event, and every record it names, pass the publication gate
    and carry no care labels.
    """
    ct = _content_type(kind.model)
    base = relation_assertions(properties_if_many(kind.model, [obj.pk])).exclude(
        contributed_by__in=TEST_ASSERTION_CONTRIBUTORS
    )
    types = {_content_type(e.model).pk: e for e in EVENT_TYPES}
    asserted: dict[str, set[int]] = {}
    for type_id, pk in base.filter(
        content_type__in=list(types), object_content_type=ct, object_object_id=obj.pk
    ).values_list("content_type", "object_id"):
        asserted.setdefault(types[type_id].key, set()).add(pk)
    for type_id, pk in base.filter(
        content_type=ct, object_id=obj.pk, object_content_type__in=list(types)
    ).values_list("object_content_type", "object_object_id"):
        asserted.setdefault(types[type_id].key, set()).add(pk)

    found: list[tuple[str, str, _EventType, Any]] = []
    for event in EVENT_TYPES:
        columns = any(model is kind.model for _c, _r, model in event.links)
        if not columns and event.key not in asserted:
            continue
        ids = _event_ids(event, kind, obj, asserted.get(event.key, set()))
        for pk, earliest, latest in event.model.objects.filter(pk__in=ids).values_list(
            "pk", "date_earliest", "date_latest"
        ):
            found.append((_text(earliest) or _text(latest), pk, event, None))
    total = len(found)
    if not total:
        return [], 0
    # Dated events first, in year order; the rest keep a stable order.
    found.sort(key=lambda f: (_year(f[0]) is None, _year(f[0]) or 0, f[2].key, f[1]))
    found = found[:MAX_EVENTS]

    rows: dict[tuple[str, int], Any] = {}
    ends: dict[type, set[int]] = {}
    for event in EVENT_TYPES:
        pks = [f[1] for f in found if f[2] is event]
        if not pks:
            continue
        for row in event.model.objects.filter(pk__in=pks).select_related("source"):
            rows[(event.key, row.pk)] = row
            for column, _role, model in event.links:
                if target := getattr(row, f"{column}_id"):
                    ends.setdefault(model, set()).add(target)
            made = _exact_ids(getattr(row, "makes_deity_present", ""), Deity, "deity")
            if made:
                ends.setdefault(Deity, set()).update(made)
    refs = {
        model: refs_for(
            model, list(_live_rows(model, care_free=True).filter(pk__in=pks))
        )
        for model, pks in ends.items()
    }

    def part(role: str, ref: dict[str, Any] | None = None, name: str = "") -> dict:
        return {
            "role": role,
            "name": ref["name"] if ref else name,
            "id": ref["id"] if ref and ref["linkable"] else "",
            "category": ref["category"] if ref else None,
        }

    out = []
    for _date, pk, event, _ in found:
        row = rows[(event.key, pk)]
        parts = []
        for column, role, model in event.links:
            target = getattr(row, f"{column}_id")
            # The record being read is not repeated inside its own entry.
            if not target or (model is kind.model and target == obj.pk):
                continue
            if ref := refs[model].get(target):
                parts.append(part(role, ref))
        for column, role in event.text:
            value = _text(getattr(row, column))
            if not value:
                continue
            if column == "makes_deity_present":
                named = [
                    refs[Deity][i]
                    for i in sorted(_exact_ids(value, Deity, "deity"))
                    if i in refs.get(Deity, {})
                    and not (kind.model is Deity and i == obj.pk)
                ]
                if named:
                    parts += [part(role, ref) for ref in named]
                    continue
            if _readable(value):
                parts.append(part(role, name=value))
        earliest = format_edtf(_text(row.date_earliest))
        latest = format_edtf(_text(row.date_latest))
        source = public_source(row)
        out.append(
            {
                "type": event.key,
                "label": event.label,
                "name": _text(row.name),
                "date": _event_date(earliest, latest),
                "date_earliest": earliest,
                "date_latest": latest,
                "parts": parts,
                "source_citation": _text(row.source_citation)
                or (_text(source.citation) if source else ""),
            }
        )
    return out, total


def _event_date(earliest: str, latest: str) -> str:
    """One line for a date range; a date known at one end only says which end."""
    if earliest and latest:
        return earliest if earliest == latest else f"{earliest} to {latest}"
    if latest:
        return f"by {latest}"
    return f"{earliest} or later" if earliest else ""


def _year(date: str) -> int | None:
    """The year to sort by. Unknown digits count as zero: "17XX" is 1700."""
    m = re.match(r"\s*(-?)(\d{1,4})([Xx]{0,3})", date)
    if not m:
        return None
    return (-1 if m[1] else 1) * int(m[2]) * 10 ** len(m[3])


# ── sources ──────────────────────────────────────────────────────────────


def source_entry(src: Any) -> dict[str, Any]:
    """One registered DataSource as the public API states it.

    A removed source is still listed, with ``status: "removed"``, when and why,
    and the citation it had: the trail of what this record once rested on is
    kept. Its live link is withheld (the thing it pointed at was taken down).
    """
    removed = getattr(src, "removed_at", None)
    iri = _text(getattr(src, "license_iri", ""))
    return {
        "kind": "registered",
        "id": str(src.pk),
        "name": _text(src.name),
        "citation": _text(src.citation),
        "url": "" if removed else web_url(getattr(src, "url", "")),
        "author": _text(getattr(src, "author", "")),
        "year": _text(getattr(src, "publication_year", "")),
        "source_type": _text(src.get_source_type_display()) if src.source_type else "",
        "language": _text(getattr(src, "language", "")),
        "licence": licence_label(iri) if iri else "",
        "status": "removed" if removed else "active",
        "removed_at": removed.isoformat() if removed else None,
        "removal_reason": _text(getattr(src, "removal_reason", "")) if removed else "",
    }


def inline_source_entry(citation: str) -> dict[str, Any]:
    """A citation written on the record itself, with no registered source behind it."""
    link = re.search(r"https?://[^\s<>\"]+", citation)
    return {
        "kind": "inline",
        "id": "",
        "name": "",
        "citation": citation,
        "url": link.group(0).rstrip(".,;:)") if link else "",
        "author": "",
        "year": "",
        "source_type": "",
        "language": "",
        "licence": "",
        "status": "active",
        "removed_at": None,
        "removal_reason": "",
    }


def sources_for(obj: Any) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    src = public_source(obj)
    if src is not None:
        out.append(source_entry(src))
    citation = _text(getattr(obj, "source_citation", ""))
    if citation and not any(s["citation"] == citation for s in out):
        out.append(inline_source_entry(citation))
    return out


def field_provenance(obj: Any) -> dict[str, str]:
    fs = getattr(obj, "field_sources", None)
    return {str(k): _text(v) for k, v in fs.items()} if isinstance(fs, dict) else {}


# ── full record ──────────────────────────────────────────────────────────


def stored_point(point: Any) -> tuple[float | None, float | None]:
    """``(lat, lng)`` of a ``point`` column, ``(None, None)`` when it holds none."""
    from apps.cidoc_data.serializers import _stored_point_to_latlng

    return _stored_point_to_latlng(point)


def coordinates(obj: Any) -> dict[str, float] | None:
    lat, lng = stored_point(getattr(obj, "point", None))
    if lat is None or lng is None:
        return None
    return {"lat": lat, "lng": lng}


def facts(kind: Kind, obj: Any) -> list[dict[str, str]]:
    out = []
    for field, label in kind.facts:
        value = _text(getattr(obj, field, ""))
        if not value or value == UNSPECIFIED or not kind.states(obj, field):
            continue
        if "date" in field or field == "construction_date":
            value = format_edtf(value)
        elif field.endswith("_type") or field in (
            "type",
            "current_status",
            "recurrence",
            "existence_status",
            "condition",
        ):
            value = type_label(value)
        out.append({"label": label, "value": value})
    return out


def long_text(kind: Kind, obj: Any) -> list[str]:
    """Narrative paragraphs, de-duplicated, in the order of ``summary_fields``."""
    seen: list[str] = []
    for field in kind.summary_fields:
        value = _text(getattr(obj, field, ""))
        if value and value not in seen:
            seen.append(value)
    return seen


def paragraphs_by_language(kind: Kind, obj: Any) -> dict[str, list[dict[str, str]]]:
    """The narrative in each language that has a published translation of it.

    ``{lang: [{"text", "lang"}]}``. A field with no translation in ``lang`` keeps
    its own text, tagged with the record's language, so a reader gets a whole
    narrative and each paragraph says what language it is in.
    """
    own = content_language_of(obj)
    translated = translations_of(obj)
    langs = sorted({lang for by_lang in translated.values() for lang in by_lang})
    out: dict[str, list[dict[str, str]]] = {}
    for lang in langs:
        seen: list[str] = []
        paragraphs: list[dict[str, str]] = []
        for field in kind.summary_fields:
            original = _text(getattr(obj, field, ""))
            text, tag = translated.get(field, {}).get(lang, ""), lang
            if not text:
                text, tag = original, own
            if text and text not in seen:
                seen.append(text)
                paragraphs.append({"text": text, "lang": tag})
        if any(p["lang"] == lang for p in paragraphs):
            out[lang] = paragraphs
    return out


DEFAULT_LICENCE = "Record data: CC BY 4.0 (CAIR-Nepal). Images carry their own licences."
LICENCE_LABELS = {
    "https://creativecommons.org/publicdomain/zero/1.0/": "CC0 1.0",
    "https://creativecommons.org/licenses/by/4.0/": "CC BY 4.0",
    "https://creativecommons.org/licenses/by-sa/4.0/": "CC BY-SA 4.0",
    "https://creativecommons.org/licenses/by-sa/3.0/igo/": "CC BY-SA 3.0 IGO",
    "https://opendatacommons.org/licenses/odbl/1-0/": "ODbL 1.0",
    "https://www.etalab.gouv.fr/licence-ouverte-open-licence": "Licence Ouverte 2.0",
}
CC_BY_4 = "https://creativecommons.org/licenses/by/4.0/"


def licence_label(iri: str) -> str:
    """Readable name for a licence IRI; the IRI itself when it is not a known one."""
    return LICENCE_LABELS.get(iri.strip(), iri.strip())


def licence_text(obj: Any) -> str:
    """The licence line for a record: its data source's licence, else the catalog default."""
    src = getattr(obj, "source", None)
    iri = _text(getattr(src, "license_iri", "")) if src is not None else ""
    if not iri:
        return DEFAULT_LICENCE
    named = src.access_tier == "public" and _text(src.name)
    holder = _text(src.datacite_publisher) or named
    credit = f" ({holder})" if holder else ""
    return f"Record data: {licence_label(iri)}{credit}. Images carry their own licences."


def licence_of(obj: Any) -> dict[str, str]:
    """``{name, url}`` of the licence on the record's data.

    The licence of the dataset that supplied the record, held on its data
    source. A record with none is under the catalog's own CC BY 4.0.
    """
    src = getattr(obj, "source", None)
    iri = _text(getattr(src, "license_iri", "")) if src is not None else ""
    iri = iri or CC_BY_4
    return {"name": licence_label(iri), "url": web_url(iri)}


def _version_entry(version: Any) -> dict[str, Any]:
    from apps.heritage_data.record_photos import ref_media_id

    return {
        "number": version.number,
        "published_at": version.published_at.isoformat(),
        "summary": version.change_summary,
        "photo_count": sum(
            1 for m in version.media or [] if ref_media_id(m) is not None or (isinstance(m, dict) and m.get("url"))
        ),
    }


def version_info(obj: Any) -> dict[str, Any] | None:
    """The version a record payload shows, and how many versions exist.

    ``obj`` is either the live row (its latest version) or a copy made by
    ``record_versions.instance_at_version``. ``None`` when no version has been
    recorded yet (a published record awaiting the backfill).
    """
    from apps.heritage_data.record_versions import latest_version

    latest = latest_version(obj)
    if latest is None:
        return None
    shown = getattr(obj, "_published_version", None) or latest
    return {
        **_version_entry(shown),
        "latest": latest.number,
        "is_latest": shown.number == latest.number,
    }


def versions(obj: Any) -> list[dict[str, Any]]:
    from apps.heritage_data.record_versions import versions_of

    return [_version_entry(v) for v in versions_of(obj)]


def record(kind: Kind, obj: Any) -> dict[str, Any]:
    qid = qids_for(kind.model, [obj.pk]).get(str(obj.pk))
    base = card(kind, obj, qid)
    updated = getattr(obj, "updated_at", None) or getattr(obj, "created_at", None)
    external = {}
    if qid:
        external["wikidata"] = f"https://www.wikidata.org/wiki/{qid}"
    dbpedia = dbpedia_resource_for(obj)
    if dbpedia:
        external["dbpedia"] = dbpedia
        external["wikipedia"] = wikipedia_url(dbpedia)
    links = relation_links(kind, obj)
    events, events_total = events_for(kind, obj)
    from apps.dataset_submissions.row_support import stated_apart

    other_sources, also_stated = stated_apart(obj)
    sources = sources_for(obj)
    sources += [s for s in other_sources if all(s["id"] != o["id"] for o in sources)]
    return {
        **base,
        "translations": translations_of(obj),
        "paragraphs": long_text(kind, obj),
        "paragraphs_by_language": paragraphs_by_language(kind, obj),
        "facts": facts(kind, obj),
        "coordinates": coordinates(obj),
        "media": media_items(obj),
        "relations": describe_links(kind, _sample(links, MAX_RELATIONS)),
        # Totals per sort of relation; the rest are under ``…/relations/``.
        "relation_groups": relation_groups(kind, links),
        # Productions, consecrations, enshrinements and custody transfers.
        "events": events,
        "events_total": events_total,
        "sources": sources,
        # What other datasets say of this record, each under its own licence.
        "also_stated": also_stated,
        "field_provenance": field_provenance(obj),
        "ontology": {
            "class_label": kind.class_label,
            "class_iri": kind.class_iri,
            "crm_label": kind.crm_label,
            "crm_iri": kind.crm_iri,
        },
        "external_ids": external,
        "license": licence_text(obj),
        "licence": licence_of(obj),
        "access_tier": _text(getattr(obj, "access_tier", "")),
        "updated_at": updated.isoformat() if updated else None,
        "withdrawn_media": withdrawn_media(obj),
        "version": version_info(obj),
    }
