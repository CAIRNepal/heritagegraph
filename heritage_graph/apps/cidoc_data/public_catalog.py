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
from dataclasses import dataclass
from typing import Any, Iterable

import languages
from apps.cidoc_data import translations
from apps.cidoc_data.list_visibility import published_metadata_q
from apps.cidoc_data.publication_policy import (
    TEST_ASSERTION_CONTRIBUTORS,
    is_curated_assertion,
)
from apps.graph.reconciliation.dbpedia import RESOURCE_PREFIX, wikipedia_url
from apps.cidoc_data.models import (
    ArchitecturalStructure,
    Deity,
    Festival,
    Guthi,
    HeritageAssertion,
    KumariRetirement,
    KumariSelection,
    KumariTenure,
    LodExternalIdentity,
    Monument,
    Person,
    RitualEvent,
)
from django.contrib.contenttypes.models import ContentType
from django.db.models import Q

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


KINDS: tuple[Kind, ...] = (
    Kind(
        key="structure",
        category="monuments",
        model=ArchitecturalStructure,
        class_label="Architectural structure",
        class_iri=HG + "ArchitecturalStructure",
        crm_label="E22 Human-Made Object",
        crm_iri=CRM + "E22_Human-Made_Object",
        search=("name", "description", "note", "location_name"),
        summary_fields=("description", "note"),
        facts=(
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
        search=("name", "description", "note", "location_name"),
        summary_fields=("description", "note"),
        facts=(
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
)

KIND_BY_KEY = {k.key: k for k in KINDS}
KIND_BY_MODEL = {k.model: k for k in KINDS}
CATEGORIES = tuple(dict.fromkeys(k.category for k in KINDS))

# predicate code -> (label when this record is the subject, label when it is the object)
PREDICATE_LABELS: dict[str, tuple[str, str]] = {
    "has_current_location": ("Located at", "Place of"),
    "located_in": ("Located in", "Contains"),
    "took_place_at": ("Takes place at", "Hosts"),
    "dedicated_to": ("Dedicated to", "Temples and shrines dedicated here"),
    "invokes_deity": ("Invokes", "Invoked at"),
    "has_religious_tradition": ("Tradition", "Followed here"),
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
    "is_about": ("About", "Subject of"),
    "produced_object": ("Produced", "Produced by"),
    "supersedes_assertion": ("Replaces the claim", "Replaced by"),
    "was_derived_from_source": ("Derived from the source", "Source of"),
}

MAX_RELATIONS = 60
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
    return kind.model.objects.filter(published_metadata_q())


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


def card(kind: Kind, obj: Any, qid: str | None) -> dict[str, Any]:
    media = media_items(obj)
    labels = labels_of(obj)
    other_name, other_lang = local_name(obj, labels)
    type_value = _text(getattr(obj, kind.type_field, "")) if kind.type_field else ""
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
        "type": "" if type_value == UNSPECIFIED else type_value,
        "location": _text(getattr(obj, kind.location_field, ""))
        if kind.location_field
        else "",
        "image": media[0] if media else None,
    }


def cards(kind: Kind, objs: list[Any]) -> list[dict[str, Any]]:
    qids = qids_for(kind.model, [o.pk for o in objs])
    return [card(kind, o, qids.get(str(o.pk))) for o in objs]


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
    from django.core.cache import cache

    key = "suggest:v1:" + hashlib.md5(
        f"{category}|{limit}|{q.casefold()}".encode()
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
_DATE_FACT_LABELS = ("Built", "When", "Born", "Died")


def _date_of(kind: Kind, obj: Any) -> tuple[str, str]:
    """``(label, value)`` of the first dating fact, e.g. ``("Built", "1702")``."""
    for f in facts(kind, obj):
        if f["label"] in _DATE_FACT_LABELS:
            return f["label"], f["value"]
    return "", ""


def _ref_for(obj: Any) -> dict[str, Any]:
    """Card-like summary for any relation end, catalog or not."""
    kind = KIND_BY_MODEL.get(type(obj))
    name = _text(getattr(obj, "name", "")) or _text(getattr(obj, "title", ""))
    qid = qids_for(type(obj), [obj.pk]).get(str(obj.pk))
    if kind is not None:
        c = card(kind, obj, qid)
        date_label, date = _date_of(kind, obj)
        return {
            "id": c["id"],
            "wikidata_id": qid,
            "name": c["name"],
            "category": kind.category,
            "class_label": kind.class_label,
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
        "class_label": type(obj).__name__,
        "image": None,
        "linkable": False,
        "date": "",
        "date_label": "",
    }


#: Kumari records can identify living children: no relation ever leads to one.
NEVER_RELATED_MODELS = (KumariTenure, KumariSelection, KumariRetirement)


def _published_obj(ct: ContentType, pk: Any):
    model = ct.model_class()
    if model in NEVER_RELATED_MODELS:
        return None
    if model is None or not hasattr(model, "access_tier"):
        return None
    return model.objects.filter(published_metadata_q(), pk=pk).first()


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


def relation_assertions():
    """Assertions that may show as a relation, before the ends are checked."""
    return HeritageAssertion.objects.filter(
        reconciliation_status="accepted",
        asserted_property__startswith="relationship.",
        object_content_type__isnull=False,
    ).exclude(superseded_by__reconciliation_status="accepted")


def relations_for(
    kind: Kind, obj: Any, *, detail: bool = False
) -> list[dict[str, Any]]:
    """Published relations of a record.

    ``detail=True`` is for story mode: each relation also states its
    ``confidence`` and whether its source marks it as ``tradition`` or as
    ``attributed``, and a related record that carries care labels is left out.
    The default output is the public record API and does not change.
    """
    ct = _content_type(kind.model)
    base = relation_assertions().exclude(
        contributed_by__in=TEST_ASSERTION_CONTRIBUTORS
    )
    outgoing = base.filter(content_type=ct, object_id=obj.pk)
    incoming = base.filter(object_content_type=ct, object_object_id=obj.pk)
    out: list[dict[str, Any]] = []
    seen: set[tuple[str, str, str]] = set()

    def add(assertion, direction: str, other_ct, other_pk):
        if not is_curated_assertion(assertion):
            return
        other = _published_obj(other_ct, other_pk)
        if other is None:
            return
        if detail and getattr(other, "care_labels", None):
            return
        code = assertion.asserted_property.split(".", 1)[1]
        ref = _ref_for(other)
        key = (code, direction, ref["id"] or ref["name"])
        if key in seen:
            return
        seen.add(key)
        forward, backward = PREDICATE_LABELS.get(
            code, (code.replace("_", " ").capitalize(),) * 2
        )
        entry = {
            "predicate": code,
            "label": forward if direction == "out" else backward,
            "direction": direction,
            "target": ref,
            "source_citation": _text(assertion.source_citation),
        }
        if detail:
            entry["confidence"] = assertion.confidence or "certain"
            entry["tradition"] = _marks_tradition(assertion)
            entry["attributed"] = _marks_attribution(assertion)
        out.append(entry)

    for a in outgoing.select_related("object_content_type", "source")[:MAX_RELATIONS]:
        add(a, "out", a.object_content_type, a.object_object_id)
    for a in incoming.select_related("content_type", "source")[:MAX_RELATIONS]:
        add(a, "in", a.content_type, a.object_id)
    return out[:MAX_RELATIONS]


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
        "url": "" if removed else _text(getattr(src, "url", "")),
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
    src = getattr(obj, "source", None)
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


def coordinates(obj: Any) -> dict[str, float] | None:
    from apps.cidoc_data.serializers import _stored_point_to_latlng

    point = getattr(obj, "point", None)
    lat, lng = _stored_point_to_latlng(point) if point is not None else (None, None)
    if lat is None or lng is None:
        return None
    return {"lat": lat, "lng": lng}


def facts(kind: Kind, obj: Any) -> list[dict[str, str]]:
    out = []
    for field, label in kind.facts:
        value = _text(getattr(obj, field, ""))
        if not value or value == UNSPECIFIED:
            continue
        if "date" in field or field == "construction_date":
            value = format_edtf(value)
        elif field.endswith("_type") or field in ("existence_status", "condition"):
            value = value.replace("_", " ").replace("-", " ").capitalize()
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
}


def licence_label(iri: str) -> str:
    """Readable name for a licence IRI; the IRI itself when it is not a known one."""
    return LICENCE_LABELS.get(iri.strip(), iri.strip())


def licence_text(obj: Any) -> str:
    """The licence line for a record: its data source's licence, else the catalog default."""
    src = getattr(obj, "source", None)
    iri = _text(getattr(src, "license_iri", "")) if src is not None else ""
    if not iri:
        return DEFAULT_LICENCE
    return f"Record data: {licence_label(iri)} ({_text(src.datacite_publisher) or _text(src.name)}). Images carry their own licences."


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
    return {
        **base,
        "translations": translations_of(obj),
        "paragraphs": long_text(kind, obj),
        "paragraphs_by_language": paragraphs_by_language(kind, obj),
        "facts": facts(kind, obj),
        "coordinates": coordinates(obj),
        "media": media_items(obj),
        "relations": relations_for(kind, obj),
        "sources": sources_for(obj),
        "field_provenance": field_provenance(obj),
        "ontology": {
            "class_label": kind.class_label,
            "class_iri": kind.class_iri,
            "crm_label": kind.crm_label,
            "crm_iri": kind.crm_iri,
        },
        "external_ids": external,
        "license": licence_text(obj),
        "access_tier": _text(getattr(obj, "access_tier", "")),
        "updated_at": updated.isoformat() if updated else None,
        "withdrawn_media": withdrawn_media(obj),
        "version": version_info(obj),
    }
