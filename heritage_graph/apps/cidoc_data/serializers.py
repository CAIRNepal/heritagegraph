from django.contrib.auth import get_user_model
from rest_framework import serializers

from .edtf_field import EDTFSerializerField
from .models import *

User = get_user_model()


def _stored_point_to_latlng(point_value):
    """
    Read coordinates from Location/ArchitecturalStructure/Monument `point`.

    Matches migration ``0010_postgis_point_fields`` CharField format ``"<lat>, <lng>"``.
    Returns ``(latitude, longitude)`` or ``(None, None)``. If GIS PointField is
    enabled later, supports objects with ``.x`` / ``.y``.
    """
    if point_value is None:
        return None, None
    if hasattr(point_value, "x") and hasattr(point_value, "y"):
        try:
            return float(point_value.y), float(point_value.x)
        except (AttributeError, TypeError, ValueError):
            return None, None
    raw = point_value.strip() if isinstance(point_value, str) else ""
    if not raw:
        return None, None
    s = raw.replace(",", " ")
    parts = s.split()
    if len(parts) != 2:
        return None, None
    try:
        lat, lng = float(parts[0]), float(parts[1])
    except (TypeError, ValueError):
        return None, None
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        return None, None
    return lat, lng


def _latlng_to_point_charfield(latitude, longitude):
    """Serialize lat/lng to the CharField convention used when GIS is disabled."""
    return f"{latitude}, {longitude}"


def _coerce_latlng_for_point(lat, lng):
    """Validate inbound latitude/longitude for the optional `point` CharField."""
    try:
        lat_f = float(lat)
        lng_f = float(lng)
    except (TypeError, ValueError):
        raise serializers.ValidationError(
            {
                "latitude": "Must be valid numbers.",
                "longitude": "Must be valid numbers.",
            }
        )
    if not (-90 <= lat_f <= 90 and -180 <= lng_f <= 180):
        raise serializers.ValidationError(
            {
                "latitude": "Latitude must be between -90 and 90.",
                "longitude": "Longitude must be between -180 and 180.",
            }
        )
    return lat_f, lng_f


##########################################
#           CIDOC_DATA CLASSES
##########################################


def _get_cultural_entity_id(instance):
    """
    Look up the CulturalEntity UUID for a CIDOC record.

    Prefer the real FK (cidoc_content_type / cidoc_object_id) written by
    ContributionFlowMixin.perform_create. Fall back to revision JSON back-links
    for older rows that predate the FK.
    """
    from django.contrib.contenttypes.models import ContentType
    from django.db import connection

    from apps.heritage_data.models import CulturalEntity, Revision

    try:
        ct = ContentType.objects.get_for_model(instance.__class__)
        linked = (
            CulturalEntity.objects.filter(
                cidoc_content_type=ct,
                cidoc_object_id=instance.pk,
            )
            .only("entity_id")
            .first()
        )
        if linked is not None:
            return str(linked.entity_id)
    except Exception:
        pass

    model_name = instance.__class__.__name__
    cidoc_id = instance.pk

    try:
        # Try PostgreSQL-compatible JSON contains lookup first
        if connection.vendor == "postgresql":
            rev = (
                Revision.objects.filter(
                    data__contains={"_cidoc_model": model_name, "_cidoc_id": cidoc_id},
                )
                .select_related("entity")
                .first()
            )
            if rev:
                return str(rev.entity.entity_id)
        else:
            # SQLite fallback: query limited set and filter in Python
            # Newer revisions are more likely to match, so order by creation
            revs = Revision.objects.select_related("entity").order_by("-created_at")[
                :500
            ]
            for rev in revs:
                if isinstance(rev.data, dict):
                    if (
                        rev.data.get("_cidoc_model") == model_name
                        and rev.data.get("_cidoc_id") == cidoc_id
                    ):
                        return str(rev.entity.entity_id)
    except Exception:
        pass
    return None


class MultilingualContentMixin:
    """Validates the language fields every CIDOC record carries (ADR 0003).

    ``labels`` and each slot in ``translations`` are ``{lang: text}`` maps in
    registered content languages; ``translations`` may only name slots the
    ontology marks translatable; ``content_language`` is a registered tag.
    """

    def validate_content_language(self, value):
        from .translations import validate_language_tag

        try:
            return validate_language_tag(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc))

    def validate_labels(self, value):
        from .translations import clean_label_map

        cleaned, errors = clean_label_map(value)
        if errors:
            raise serializers.ValidationError(errors)
        return cleaned

    def validate_translations(self, value):
        from .translations import clean_translations

        cleaned, errors = clean_translations(self.Meta.model, value)
        if errors:
            raise serializers.ValidationError(errors)
        return cleaned


class CulturalEntityLinkMixin(MultilingualContentMixin, serializers.Serializer):
    """Mixin to add cultural_entity_id to CIDOC serializers."""

    cultural_entity_id = serializers.SerializerMethodField()

    def to_internal_value(self, data):
        # Registry slots with no column (links, some values) would otherwise be
        # dropped silently; keep them for the revision. See registry_slots.
        from .registry_slots import split_registry_extras

        payload, extras, errors = split_registry_extras(self, data)
        if errors:
            raise serializers.ValidationError(errors)
        self.registry_extras = extras
        return super().to_internal_value(payload)

    def get_cultural_entity_id(self, obj):
        cached = self.context.get("cultural_entity_id")
        if cached:
            return cached
        return _get_cultural_entity_id(obj)


class BaseRegistrySerializer(MultilingualContentMixin, serializers.ModelSerializer):
    """
    Base serializer that validates inbound payloads against the LinkML-derived
    JSON Schema at .validate() time.

    Resolves the registry class key via DJANGO_MODEL_TO_REGISTRY_CLASS_KEY.
    Validation is silently skipped when the key is absent, the registry is
    unavailable, or no JSON Schema entry exists for the class — so this is
    safe to use as a drop-in base for all CIDOC serializers.
    """

    def validate(self, attrs):
        attrs = super().validate(attrs)
        try:
            from .cidoc_registry_keys import registry_class_key_for_model
            from .linkml_loader import get_effective_registry_payload
            from .registry_validation import validate_payload_for_class_drf

            key = registry_class_key_for_model(self.Meta.model)
            if key:
                payload = get_effective_registry_payload()
                validate_payload_for_class_drf(
                    class_key=key,
                    payload=attrs,
                    registry_jsonschema=payload.get("registry_jsonschema"),
                )
        except Exception:
            pass
        return attrs


class PersonSerializer(CulturalEntityLinkMixin, serializers.ModelSerializer):
    birth_date = EDTFSerializerField(required=False, allow_blank=True)
    death_date = EDTFSerializerField(required=False, allow_blank=True)

    class Meta:
        model = Person
        fields = "__all__"

    def validate(self, attrs):
        allowed = set(self.fields)
        unknown = set(attrs) - allowed
        if unknown:
            raise serializers.ValidationError(
                {k: "Unknown or read-only field for this resource." for k in unknown}
            )
        return attrs


class LocationSerializer(CulturalEntityLinkMixin, serializers.ModelSerializer):
    latitude = serializers.SerializerMethodField()
    longitude = serializers.SerializerMethodField()

    class Meta:
        model = Location
        fields = "__all__"

    def get_latitude(self, obj):
        lat, _ = _stored_point_to_latlng(obj.point)
        return lat

    def get_longitude(self, obj):
        _, lng = _stored_point_to_latlng(obj.point)
        return lng

    def to_internal_value(self, data):
        mutable = (
            {k: v for k, v in data.items()}
            if hasattr(data, "items")
            else dict(data)
        )
        if mutable.get("place_type") not in (None, "") and not mutable.get("type"):
            mutable["type"] = mutable.pop("place_type", None)
        else:
            mutable.pop("place_type", None)
        pc = mutable.pop("place_coordinates", None)
        if pc not in (None, "") and not mutable.get("coordinates_legacy"):
            mutable["coordinates_legacy"] = str(pc).strip()
        lat = mutable.pop("latitude", None)
        lng = mutable.pop("longitude", None)
        # Apply server-side defaults for required CIDOC fields the contribute
        # form does not collect *before* field validation. DRF raises
        # "This field is required" inside super().to_internal_value(), so
        # defaulting afterwards never runs (see LocationSerializer history).
        if not mutable.get("type"):
            mutable["type"] = "temple"
        if not mutable.get("current_status"):
            mutable["current_status"] = "preserved"
        ret = super().to_internal_value(mutable)
        if lat is not None and lng is not None:
            lat_f, lng_f = _coerce_latlng_for_point(lat, lng)
            ret["point"] = _latlng_to_point_charfield(lat_f, lng_f)
        return ret


class NoteAsDescriptionMixin:
    """Accept the contribute form's `note` slot as the record's `description`.

    `Event` and `Tradition` have a required `description` column and no `note`
    column, while the registry form collects `note` ("published with the record
    as its description"). The form never sent `description`, so every
    submission failed with "description: This field is required", and a note
    that did arrive was silently dropped. `note` is a write alias that lands in
    `description`; `description` stays accepted for existing clients.
    """

    def get_fields(self):
        fields = super().get_fields()
        fields["note"] = serializers.CharField(
            required=False, allow_blank=True, write_only=True
        )
        fields["description"].required = False
        fields["description"].allow_blank = True
        return fields

    def validate(self, attrs):
        attrs = super().validate(attrs)
        description = (
            attrs.get("description")
            or attrs.get("note")
            or getattr(self.instance, "description", "")
            or ""
        )
        attrs["description"] = description
        attrs["note"] = description
        return attrs

    def create(self, validated_data):
        validated_data.pop("note", None)
        return super().create(validated_data)

    def update(self, instance, validated_data):
        validated_data.pop("note", None)
        return super().update(instance, validated_data)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data["note"] = instance.description
        return data


class EventSerializer(
    NoteAsDescriptionMixin, CulturalEntityLinkMixin, serializers.ModelSerializer
):
    start_date = EDTFSerializerField(required=False, allow_blank=True)
    end_date = EDTFSerializerField(required=False, allow_blank=True)

    class Meta:
        model = Event
        fields = "__all__"

    def to_internal_value(self, data):
        # The contribute form ("Add Historical event") does not collect the
        # required `type` and `recurrence` columns. Default them before field
        # validation, as StructureSerializer does; reviewers can correct them.
        mutable = data.copy() if hasattr(data, "copy") else dict(data)
        if self.instance is None:
            if not mutable.get("type"):
                mutable["type"] = "historical"
            if not mutable.get("recurrence"):
                mutable["recurrence"] = "one_time"
        return super().to_internal_value(mutable)


class HistoricalPeriodSerializer(CulturalEntityLinkMixin, serializers.ModelSerializer):
    class Meta:
        model = HistoricalPeriod
        fields = "__all__"


class TraditionSerializer(
    NoteAsDescriptionMixin, CulturalEntityLinkMixin, serializers.ModelSerializer
):
    class Meta:
        model = Tradition
        fields = "__all__"


class SourceSerializer(CulturalEntityLinkMixin, serializers.ModelSerializer):
    """`Source` is the registry's `InformationObject`, whose label slot is
    `name`; the column has always been `title`.

    The mismatch made every source contribution fail: the serializer dropped
    the incoming `name`, and the JSON Schema gate — which reads
    `validated_data` — then rejected the payload for omitting a required slot.
    Accepting `name` as a write alias keeps it in `validated_data` while the
    value still lands in `title`. `title` remains accepted for existing
    clients.
    """

    name = serializers.CharField(max_length=300, required=False, write_only=True)

    class Meta:
        model = Source
        fields = "__all__"
        extra_kwargs = {"title": {"required": False}}

    def validate(self, attrs):
        attrs = super().validate(attrs)
        title = (
            attrs.get("title")
            or attrs.get("name")
            or getattr(self.instance, "title", "")
        )
        if not title:
            raise serializers.ValidationError(
                {"name": "This field is required."}
            )
        attrs["title"] = title
        attrs["name"] = title
        return attrs

    def create(self, validated_data):
        validated_data.pop("name", None)
        return super().create(validated_data)

    def update(self, instance, validated_data):
        validated_data.pop("name", None)
        return super().update(instance, validated_data)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data["name"] = instance.title
        return data


# =====================================================================
# NEW ONTOLOGY-DRIVEN SERIALIZERS
# =====================================================================


class DeitySerializer(CulturalEntityLinkMixin, serializers.ModelSerializer):
    class Meta:
        model = Deity
        fields = "__all__"


class GuthiSerializer(CulturalEntityLinkMixin, serializers.ModelSerializer):
    class Meta:
        model = Guthi
        fields = "__all__"


class ArchitecturalStructureSerializer(
    CulturalEntityLinkMixin, serializers.ModelSerializer
):
    construction_date = EDTFSerializerField(required=False, allow_blank=True)
    latitude = serializers.SerializerMethodField()
    longitude = serializers.SerializerMethodField()

    class Meta:
        model = ArchitecturalStructure
        fields = "__all__"

    def to_representation(self, instance):
        data = super().to_representation(instance)
        raw_loc = data.get("has_current_location")
        if raw_loc is None:
            data["has_current_location"] = None
        elif isinstance(raw_loc, dict):
            pass
        else:
            try:
                loc = Location.objects.only("id", "name").get(pk=raw_loc)
                data["has_current_location"] = {"id": loc.id, "name": loc.name}
            except Location.DoesNotExist:
                data["has_current_location"] = {"id": raw_loc, "name": str(raw_loc)}
        return data

    def get_latitude(self, obj):
        lat, _ = _stored_point_to_latlng(obj.point)
        return lat

    def get_longitude(self, obj):
        _, lng = _stored_point_to_latlng(obj.point)
        return lng

    def to_internal_value(self, data):
        mutable = (
            {k: v for k, v in data.items()}
            if hasattr(data, "items")
            else dict(data)
        )
        lat = mutable.pop("latitude", None)
        lng = mutable.pop("longitude", None)
        # The ontology models structure type via subclasses (Temple, Stupa, …)
        # rather than a structure_type slot, so the contribute form does not
        # collect it. Default it before field validation — DRF raises required
        # errors inside super().to_internal_value().
        if not mutable.get("structure_type"):
            mutable["structure_type"] = "Other"
        ret = super().to_internal_value(mutable)
        if lat is not None and lng is not None:
            lat_f, lng_f = _coerce_latlng_for_point(lat, lng)
            ret["point"] = _latlng_to_point_charfield(lat_f, lng_f)
        return ret


class RitualEventSerializer(CulturalEntityLinkMixin, serializers.ModelSerializer):
    class Meta:
        model = RitualEvent
        fields = "__all__"


class FestivalSerializer(CulturalEntityLinkMixin, serializers.ModelSerializer):
    class Meta:
        model = Festival
        fields = "__all__"


class ProductionSerializer(CulturalEntityLinkMixin, serializers.ModelSerializer):
    date_earliest = EDTFSerializerField(required=False, allow_blank=True)
    date_latest = EDTFSerializerField(required=False, allow_blank=True)

    class Meta:
        model = Production
        fields = "__all__"


class ConsecrationSerializer(CulturalEntityLinkMixin, serializers.ModelSerializer):
    date_earliest = EDTFSerializerField(required=False, allow_blank=True)
    date_latest = EDTFSerializerField(required=False, allow_blank=True)

    class Meta:
        model = Consecration
        fields = "__all__"


class EnshrinementSerializer(CulturalEntityLinkMixin, serializers.ModelSerializer):
    date_earliest = EDTFSerializerField(required=False, allow_blank=True)
    date_latest = EDTFSerializerField(required=False, allow_blank=True)

    class Meta:
        model = Enshrinement
        fields = "__all__"


class TransferOfCustodySerializer(CulturalEntityLinkMixin, serializers.ModelSerializer):
    date_earliest = EDTFSerializerField(required=False, allow_blank=True)
    date_latest = EDTFSerializerField(required=False, allow_blank=True)

    class Meta:
        model = TransferOfCustody
        fields = "__all__"


class IconographicObjectSerializer(
    CulturalEntityLinkMixin, serializers.ModelSerializer
):
    class Meta:
        model = IconographicObject
        fields = "__all__"


class MonumentSerializer(CulturalEntityLinkMixin, serializers.ModelSerializer):
    latitude = serializers.SerializerMethodField()
    longitude = serializers.SerializerMethodField()

    class Meta:
        model = Monument
        fields = "__all__"

    def get_latitude(self, obj):
        lat, _ = _stored_point_to_latlng(obj.point)
        return lat

    def get_longitude(self, obj):
        _, lng = _stored_point_to_latlng(obj.point)
        return lng

    def to_internal_value(self, data):
        lat = data.pop("latitude", None)
        lng = data.pop("longitude", None)
        ret = super().to_internal_value(data)
        if lat is not None and lng is not None:
            lat_f, lng_f = _coerce_latlng_for_point(lat, lng)
            ret["point"] = _latlng_to_point_charfield(lat_f, lng_f)
        return ret


class HeritageObjectSerializer(CulturalEntityLinkMixin, serializers.ModelSerializer):
    class Meta:
        model = HeritageObject
        fields = "__all__"


class ManuscriptSerializer(CulturalEntityLinkMixin, serializers.ModelSerializer):
    class Meta:
        model = Manuscript
        fields = "__all__"


class DocumentSerializer(CulturalEntityLinkMixin, serializers.ModelSerializer):
    class Meta:
        model = Document
        fields = "__all__"


class KumariTenureSerializer(CulturalEntityLinkMixin, serializers.ModelSerializer):
    date_earliest = EDTFSerializerField(required=False, allow_blank=True)
    date_latest = EDTFSerializerField(required=False, allow_blank=True)

    class Meta:
        model = KumariTenure
        fields = "__all__"


class KumariSelectionSerializer(CulturalEntityLinkMixin, serializers.ModelSerializer):
    date_earliest = EDTFSerializerField(required=False, allow_blank=True)

    class Meta:
        model = KumariSelection
        fields = "__all__"


class KumariRetirementSerializer(CulturalEntityLinkMixin, serializers.ModelSerializer):
    date_earliest = EDTFSerializerField(required=False, allow_blank=True)

    class Meta:
        model = KumariRetirement
        fields = "__all__"


class SyncreticRelationshipSerializer(
    CulturalEntityLinkMixin, serializers.ModelSerializer
):
    class Meta:
        model = SyncreticRelationship
        fields = "__all__"


class CasteGroupSerializer(CulturalEntityLinkMixin, serializers.ModelSerializer):
    class Meta:
        model = CasteGroup
        fields = "__all__"


class CalendarSystemSerializer(CulturalEntityLinkMixin, serializers.ModelSerializer):
    class Meta:
        model = CalendarSystem
        fields = "__all__"


class PersonRevisionSerializer(serializers.ModelSerializer):
    class Meta:
        model = PersonRevision
        fields = "__all__"


# =====================================================================
# PROVENANCE SERIALIZERS
# =====================================================================


class DataSourceSerializer(serializers.ModelSerializer):
    ingest_status_display = serializers.CharField(
        source="get_ingest_status_display", read_only=True
    )
    access_tier_display = serializers.CharField(
        source="get_access_tier_display", read_only=True
    )
    hg_class = serializers.CharField(read_only=True)

    class Meta:
        model = DataSource
        fields = [
            "id",
            "name",
            "author",
            "citation",
            "url",
            "note",
            "source_type",
            "uploaded_file",
            "ingest_status",
            "ingest_status_display",
            # DataCite
            "datacite_identifier",
            "datacite_creator",
            "datacite_publisher",
            "datacite_publication_year",
            "datacite_resource_type",
            # CARE / TK labels
            "access_tier",
            "access_tier_display",
            "care_labels",
            # IIIF
            "iiif_manifest",
            "iiif_manifest_url",
            # PID & provenance
            "pid",
            # Relations
            "contributed_by",
            # Timestamps
            "created_at",
            "updated_at",
            # Computed
            "hg_class",
        ]
        read_only_fields = [
            "id",
            "pid",
            "ingest_status",
            "iiif_manifest",
            "hg_class",
            "contributed_by",
            "created_at",
            "updated_at",
        ]

    def validate_care_labels(self, value):
        from .care_validation import validate_care_labels

        errors = validate_care_labels(value)
        if errors:
            raise serializers.ValidationError(errors)
        return value

    def validate(self, attrs):
        access_tier = attrs.get("access_tier") or (
            self.instance.access_tier if self.instance else "public"
        )
        care_labels = attrs.get("care_labels") or []
        if access_tier == "sensitive_indigenous" and not care_labels:
            raise serializers.ValidationError(
                {
                    "care_labels": (
                        "At least one TK Label URI is required when access_tier "
                        "is 'sensitive_indigenous'."
                    )
                }
            )
        return attrs


class RelationshipPredicateSerializer(serializers.ModelSerializer):
    class Meta:
        model = RelationshipPredicate
        fields = "__all__"
        read_only_fields = ["id"]


def _stated_confidence(assertion_data: dict) -> str:
    """The confidence the contributor stated; there is no default to fall back on."""
    value = (assertion_data or {}).get("confidence")
    if value not in dict(CONFIDENCE_CHOICES):
        raise serializers.ValidationError(
            {"assertion": {"confidence": "Say how sure you are: certain, likely, uncertain or speculative."}}
        )
    return value


# Assertion-form slots whose meaning has no column yet. Refused, not dropped.
ASSERTION_SLOTS_NOT_STORED = (
    "asserts_about_entity",
    "asserts_about_event",
    "was_attributed_to_agent",
    "supersedes_assertion",
)


class HeritageAssertionSerializer(serializers.ModelSerializer):
    content_type_name = serializers.SerializerMethodField()
    source_type = serializers.SerializerMethodField()
    source_name = serializers.SerializerMethodField()
    source_rank = serializers.SerializerMethodField()
    object_entity_type = serializers.SerializerMethodField()
    object_entity_id = serializers.SerializerMethodField()

    class Meta:
        model = HeritageAssertion
        fields = "__all__"
        read_only_fields = ["id", "created_at", "updated_at"]

    def validate(self, attrs):
        attrs = super().validate(attrs)
        status = attrs.get(
            "reconciliation_status", getattr(self.instance, "reconciliation_status", None)
        )
        confidence = attrs.get("confidence", getattr(self.instance, "confidence", ""))
        if status == "accepted" and confidence not in dict(CONFIDENCE_CHOICES):
            raise serializers.ValidationError(
                {"confidence": "State how sure this claim is before accepting it."}
            )
        return attrs

    def to_internal_value(self, data):
        if hasattr(data, "items"):
            data = dict(data.items())
            # The registry calls the evidence slot `was_derived_from_source`.
            derived = data.pop("was_derived_from_source", None)
            if derived and not data.get("source"):
                data["source"] = str(derived).split(",")[0].strip()
            refused = {
                key: "Not stored on assertions yet; use Connect two records."
                for key in ASSERTION_SLOTS_NOT_STORED
                if data.get(key) not in (None, "", [], {})
            }
            if refused:
                raise serializers.ValidationError(refused)
            for key in ASSERTION_SLOTS_NOT_STORED:
                data.pop(key, None)
        return super().to_internal_value(data)

    def get_content_type_name(self, obj):
        return obj.content_type.model if obj.content_type else None

    def get_source_type(self, obj):
        if obj.source_id and obj.source:
            return obj.source.source_type
        return None

    def get_source_name(self, obj):
        if obj.source_id and obj.source:
            return obj.source.name
        return None

    def get_source_rank(self, obj):
        from .identity_services import source_type_rank

        source_type = self.get_source_type(obj)
        return source_type_rank(source_type)

    def get_object_entity_type(self, obj):
        return obj.object_content_type.model if obj.object_content_type_id else None

    def get_object_entity_id(self, obj):
        return obj.object_object_id

    def create(self, validated_data):
        instance = HeritageAssertion(**validated_data)
        instance.full_clean()
        instance.save()
        return instance

    def update(self, instance, validated_data):
        for attr, value in validated_data.items():
            setattr(instance, attr, value)
        instance.full_clean()
        instance.save()
        return instance


class EntityClusterSerializer(serializers.ModelSerializer):
    expected_version = serializers.IntegerField(write_only=True, required=False)

    class Meta:
        model = EntityCluster
        fields = "__all__"
        read_only_fields = ["id", "created_at", "updated_at", "merged_into", "version"]

    def validate(self, attrs):
        if self.instance is not None and "type_scope" in attrs:
            if attrs["type_scope"] != self.instance.type_scope:
                raise serializers.ValidationError(
                    {"type_scope": "type_scope cannot be changed after create."}
                )
        ev = attrs.get("expected_version")
        if self.instance is not None and ev is not None and ev != self.instance.version:
            raise serializers.ValidationError(
                {"expected_version": "Cluster was modified; refresh and retry."}
            )
        return attrs

    def create(self, validated_data):
        validated_data.pop("expected_version", None)
        return super().create(validated_data)

    def update(self, instance, validated_data):
        validated_data.pop("expected_version", None)
        return super().update(instance, validated_data)


class ClusterAuditEventSerializer(serializers.ModelSerializer):
    class Meta:
        model = ClusterAuditEvent
        fields = [
            "id",
            "action",
            "actor_id",
            "reason",
            "before_state",
            "after_state",
            "affected_cluster_ids",
            "affected_assertion_ids",
            "related_cluster_id",
            "created_at",
        ]
        read_only_fields = fields


class IdentityResolutionCandidateSerializer(serializers.ModelSerializer):
    left = serializers.SerializerMethodField()
    right = serializers.SerializerMethodField()

    class Meta:
        model = IdentityResolutionCandidate
        fields = [
            "id",
            "left",
            "right",
            "signal_scores",
            "status",
            "notes",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields

    def _entity_ref(self, ct, oid):
        from .identity_services import entity_display_title

        title = ""
        model = ct.model_class() if ct else None
        if model:
            try:
                title = entity_display_title(model.objects.get(pk=oid))
            except model.DoesNotExist:
                title = "missing"
        return {
            "entity_type": ct.model if ct else "",
            "entity_id": oid,
            "title": title,
        }

    def get_left(self, obj):
        return self._entity_ref(obj.left_content_type, obj.left_object_id)

    def get_right(self, obj):
        return self._entity_ref(obj.right_content_type, obj.right_object_id)


class MergeClusterRequestSerializer(serializers.Serializer):
    source_cluster_id = serializers.UUIDField()
    reason = serializers.CharField(allow_blank=True, default="")
    expected_version = serializers.IntegerField()
    lock_override = serializers.BooleanField(default=False)


class SplitClusterRequestSerializer(serializers.Serializer):
    reason = serializers.CharField(allow_blank=True, default="")
    expected_version = serializers.IntegerField()
    groups = serializers.ListField(
        child=serializers.ListField(child=serializers.IntegerField(min_value=1)),
        allow_empty=False,
    )


class LockClusterBodySerializer(serializers.Serializer):
    reason = serializers.CharField(allow_blank=True, default="")
    expected_version = serializers.IntegerField()


class ResolveCandidateRequestSerializer(serializers.Serializer):
    resolution = serializers.ChoiceField(choices=["accept", "reject", "defer"])
    notes = serializers.CharField(allow_blank=True, required=False, default="")
    target_cluster_id = serializers.UUIDField(required=False, allow_null=True)


class InlineAssertionSerializer(serializers.Serializer):
    """
    Lightweight serializer for assertion data submitted inline
    with an entity creation form. Used in the contribution wizard.
    """

    source_type = serializers.ChoiceField(
        choices=[
            ("archival", "Archival Record"),
            ("field_survey", "Field Survey"),
            ("oral_history", "Oral History"),
            ("published", "Published Source"),
            ("inscription", "Inscription"),
            ("web", "Web Resource"),
        ],
        required=False,
    )
    source_citation = serializers.CharField(required=False, allow_blank=True)
    source_url = serializers.URLField(required=False, allow_blank=True)
    confidence = serializers.ChoiceField(
        choices=[
            ("certain", "Certain"),
            ("likely", "Likely"),
            ("uncertain", "Uncertain"),
            ("speculative", "Speculative"),
        ],
        default="likely",
    )
    data_quality_note = serializers.CharField(required=False, allow_blank=True)


class VisibleAssertionsMixin:
    """Nested ``assertions`` limited to what the requesting viewer may see.

    Both ends of every embedded assertion must be visible (see
    ``list_visibility.apply_assertion_read_visibility``), and pending or
    rejected claims only reach reviewers and their owners; without a request the
    viewer is anonymous.
    """

    def get_assertions(self, obj):
        from .list_visibility import apply_assertion_read_visibility

        request = self.context.get("request")
        visible = apply_assertion_read_visibility(obj.assertions.all(), request)
        return HeritageAssertionSerializer(
            visible, many=True, context=self.context
        ).data


class AssertionAwareStructureSerializer(
    VisibleAssertionsMixin, serializers.ModelSerializer
):
    """
    Structure serializer that accepts inline assertion data on create
    and returns linked assertions on read.
    """

    assertion = InlineAssertionSerializer(write_only=True, required=False)
    assertions = serializers.SerializerMethodField()

    class Meta:
        model = ArchitecturalStructure
        fields = "__all__"

    def create(self, validated_data):
        assertion_data = validated_data.pop("assertion", None)
        structure = super().create(validated_data)

        if assertion_data:
            from django.contrib.contenttypes.models import ContentType

            ct = ContentType.objects.get_for_model(structure)

            # Create a DataSource if citation is provided
            source = None
            if assertion_data.get("source_citation") or assertion_data.get(
                "source_url"
            ):
                source = DataSource.objects.create(
                    name=assertion_data.get("source_citation", "Untitled source")[:300],
                    source_type=assertion_data.get("source_type", "published"),
                    citation=assertion_data.get("source_citation", ""),
                    url=assertion_data.get("source_url", ""),
                )

            # Get contributor from request context
            request = self.context.get("request")
            contributed_by = ""
            if request and hasattr(request, "user") and request.user.is_authenticated:
                contributed_by = request.user.email or request.user.username

            HeritageAssertion.objects.create(
                content_type=ct,
                object_id=structure.id,
                assertion_content=f"Created record for {structure.name}",
                source=source,
                source_citation=assertion_data.get("source_citation", ""),
                contributed_by=contributed_by,
                confidence=_stated_confidence(assertion_data),
                data_quality_note=assertion_data.get("data_quality_note", ""),
            )

        return structure


class AssertionAwareRitualSerializer(
    VisibleAssertionsMixin, serializers.ModelSerializer
):
    """Ritual serializer with inline assertion support."""

    assertion = InlineAssertionSerializer(write_only=True, required=False)
    assertions = serializers.SerializerMethodField()

    class Meta:
        model = RitualEvent
        fields = "__all__"

    def create(self, validated_data):
        assertion_data = validated_data.pop("assertion", None)
        ritual = super().create(validated_data)

        if assertion_data:
            from django.contrib.contenttypes.models import ContentType

            ct = ContentType.objects.get_for_model(ritual)

            source = None
            if assertion_data.get("source_citation") or assertion_data.get(
                "source_url"
            ):
                source = DataSource.objects.create(
                    name=assertion_data.get("source_citation", "Untitled source")[:300],
                    source_type=assertion_data.get("source_type", "published"),
                    citation=assertion_data.get("source_citation", ""),
                    url=assertion_data.get("source_url", ""),
                )

            request = self.context.get("request")
            contributed_by = ""
            if request and hasattr(request, "user") and request.user.is_authenticated:
                contributed_by = request.user.email or request.user.username

            HeritageAssertion.objects.create(
                content_type=ct,
                object_id=ritual.id,
                assertion_content=f"Created record for {ritual.name}",
                source=source,
                source_citation=assertion_data.get("source_citation", ""),
                contributed_by=contributed_by,
                confidence=_stated_confidence(assertion_data),
                data_quality_note=assertion_data.get("data_quality_note", ""),
            )

        return ritual


class AssertionAwareDeitySerializer(
    VisibleAssertionsMixin, serializers.ModelSerializer
):
    """Deity serializer with inline assertion support."""

    assertion = InlineAssertionSerializer(write_only=True, required=False)
    assertions = serializers.SerializerMethodField()

    class Meta:
        model = Deity
        fields = "__all__"

    def create(self, validated_data):
        assertion_data = validated_data.pop("assertion", None)
        deity = super().create(validated_data)

        if assertion_data:
            from django.contrib.contenttypes.models import ContentType

            ct = ContentType.objects.get_for_model(deity)

            source = None
            if assertion_data.get("source_citation") or assertion_data.get(
                "source_url"
            ):
                source = DataSource.objects.create(
                    name=assertion_data.get("source_citation", "Untitled source")[:300],
                    source_type=assertion_data.get("source_type", "published"),
                    citation=assertion_data.get("source_citation", ""),
                    url=assertion_data.get("source_url", ""),
                )

            request = self.context.get("request")
            contributed_by = ""
            if request and hasattr(request, "user") and request.user.is_authenticated:
                contributed_by = request.user.email or request.user.username

            HeritageAssertion.objects.create(
                content_type=ct,
                object_id=deity.id,
                assertion_content=f"Created record for {deity.name}",
                source=source,
                source_citation=assertion_data.get("source_citation", ""),
                contributed_by=contributed_by,
                confidence=_stated_confidence(assertion_data),
                data_quality_note=assertion_data.get("data_quality_note", ""),
            )

        return deity


class AssertionAwareGuthiSerializer(
    VisibleAssertionsMixin, serializers.ModelSerializer
):
    """Guthi serializer with inline assertion support."""

    assertion = InlineAssertionSerializer(write_only=True, required=False)
    assertions = serializers.SerializerMethodField()

    class Meta:
        model = Guthi
        fields = "__all__"

    def create(self, validated_data):
        assertion_data = validated_data.pop("assertion", None)
        guthi = super().create(validated_data)

        if assertion_data:
            from django.contrib.contenttypes.models import ContentType

            ct = ContentType.objects.get_for_model(guthi)

            source = None
            if assertion_data.get("source_citation") or assertion_data.get(
                "source_url"
            ):
                source = DataSource.objects.create(
                    name=assertion_data.get("source_citation", "Untitled source")[:300],
                    source_type=assertion_data.get("source_type", "published"),
                    citation=assertion_data.get("source_citation", ""),
                    url=assertion_data.get("source_url", ""),
                )

            request = self.context.get("request")
            contributed_by = ""
            if request and hasattr(request, "user") and request.user.is_authenticated:
                contributed_by = request.user.email or request.user.username

            HeritageAssertion.objects.create(
                content_type=ct,
                object_id=guthi.id,
                assertion_content=f"Created record for {guthi.name}",
                source=source,
                source_citation=assertion_data.get("source_citation", ""),
                contributed_by=contributed_by,
                confidence=_stated_confidence(assertion_data),
                data_quality_note=assertion_data.get("data_quality_note", ""),
            )

        return guthi


#########################################


# # --- User Serializer ---
# class UserSerializer(serializers.ModelSerializer):
#     class Meta:
#         model = User
#         fields = ['id', 'username', 'email']


# class ArtifactSerializer(serializers.ModelSerializer):
#     class Meta:
#         model = Artifact
#         fields = '__all__'


# # --- Revision serializers ---
# class HistoricalPeriodRevisionSerializer(serializers.ModelSerializer):
#     class Meta:
#         model = HistoricalPeriodRevision
#         fields = '__all__'

# class LocationRevisionSerializer(serializers.ModelSerializer):
#     class Meta:
#         model = LocationRevision
#         fields = '__all__'

# class ArtifactRevisionSerializer(serializers.ModelSerializer):
#     class Meta:
#         model = ArtifactRevision
#         fields = '__all__'

# class EventRevisionSerializer(serializers.ModelSerializer):
#     class Meta:
#         model = EventRevision
#         fields = '__all__'

# class TraditionRevisionSerializer(serializers.ModelSerializer):
#     class Meta:
#         model = TraditionRevision
#         fields = '__all__'

# class SourceRevisionSerializer(serializers.ModelSerializer):
#     class Meta:
#         model = SourceRevision
#         fields = '__all__'

# # --- Comment serializers ---
# class ActivitySerializer(serializers.ModelSerializer):
#     class Meta:
#         model = Activity
#         fields = '__all__'

# # Generic comment serializer generator
# def create_comment_serializer(model_name):
#     class CommentSerializer(serializers.ModelSerializer):
#         class Meta:
#             model = model_name
#             fields = '__all__'
#     return CommentSerializer

# HistoricalPeriodCommentSerializer = create_comment_serializer(HistoricalPeriodComment)
# LocationCommentSerializer = create_comment_serializer(LocationComment)
# PersonCommentSerializer = create_comment_serializer(PersonComment)
# ArtifactCommentSerializer = create_comment_serializer(ArtifactComment)
# EventCommentSerializer = create_comment_serializer(EventComment)
# TraditionCommentSerializer = create_comment_serializer(TraditionComment)
# SourceCommentSerializer = create_comment_serializer(SourceComment)

# HistoricalPeriodRevisionCommentSerializer = create_comment_serializer(HistoricalPeriodRevisionComment)
# LocationRevisionCommentSerializer = create_comment_serializer(LocationRevisionComment)
# PersonRevisionCommentSerializer = create_comment_serializer(PersonRevisionComment)
# ArtifactRevisionCommentSerializer = create_comment_serializer(ArtifactRevisionComment)
# EventRevisionCommentSerializer = create_comment_serializer(EventRevisionComment)
# TraditionRevisionCommentSerializer = create_comment_serializer(TraditionRevisionComment)
# SourceRevisionCommentSerializer = create_comment_serializer(SourceRevisionComment)

# class NotificationForUserSerializer(serializers.ModelSerializer):
#     class Meta:
#         model = NotificationForUser
#         fields = '__all__'
