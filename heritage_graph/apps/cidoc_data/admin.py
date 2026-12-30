from django.contrib import admin
from django.utils.html import format_html

from .models import (
    ArchitecturalStructure,
    CalendarSystem,
    CasteGroup,
    ClusterAuditEvent,
    Consecration,
    DataSource,
    Deity,
    Document,
    Enshrinement,
    EntityCluster,
    Event,
    Festival,
    Guthi,
    HeritageAssertion,
    HeritageObject,
    HistoricalPeriod,
    IconographicObject,
    IdentityResolutionCandidate,
    KumariRetirement,
    KumariSelection,
    KumariTenure,
    Location,
    Manuscript,
    Monument,
    Person,
    PersonRevision,
    Production,
    RelationshipPredicate,
    RitualEvent,
    Source,
    SyncreticRelationship,
    Tradition,
    TransferOfCustody,
)

# =====================================================================
# SHARED METADATA MIXIN for all CIDOC domain admin classes
# =====================================================================


class MetaDataMixin:
    """Common config for models inheriting MetaData."""

    readonly_fields = ("created_at",)

    def status_colored(self, obj):
        color_map = {
            "pending_review": "#FFA500",
            "accepted": "#008000",
            "rejected": "#FF0000",
        }
        color = color_map.get(obj.status or "", "#808080")
        return format_html('<b style="color:{};">{}</b>', color, obj.status or "—")

    status_colored.short_description = "Status"

    def contributor_short(self, obj):
        return obj.contributor or "—"

    contributor_short.short_description = "Contributor"


# =====================================================================
# CORE DOMAIN MODELS
# =====================================================================


class PersonRevisionInline(admin.TabularInline):
    model = PersonRevision
    extra = 0
    readonly_fields = ("revision_id", "user", "action", "timestamp")
    fields = ("action", "user", "snapshot", "timestamp")


@admin.register(Person)
class PersonAdmin(MetaDataMixin, admin.ModelAdmin):
    list_display = (
        "name",
        "occupation",
        "birth_date",
        "death_date",
        "status_colored",
        "contributor_short",
        "created_at",
    )
    list_filter = ("status", "occupation", "created_at")
    search_fields = ("name", "aliases", "occupation", "biography")
    ordering = ("-created_at",)
    list_per_page = 25
    inlines = [PersonRevisionInline]


@admin.register(Location)
class LocationAdmin(MetaDataMixin, admin.ModelAdmin):
    list_display = (
        "name",
        "type",
        "current_status",
        "coordinates_legacy",
        "status_colored",
        "contributor_short",
        "created_at",
    )
    list_filter = ("type", "current_status", "status", "created_at")
    search_fields = ("name", "description", "coordinates_legacy")
    ordering = ("-created_at",)
    list_per_page = 25


@admin.register(Event)
class EventAdmin(MetaDataMixin, admin.ModelAdmin):
    list_display = (
        "name",
        "type",
        "recurrence",
        "start_date",
        "status_colored",
        "contributor_short",
        "created_at",
    )
    list_filter = ("type", "recurrence", "status", "created_at")
    search_fields = ("name", "description")
    ordering = ("-created_at",)
    list_per_page = 25


@admin.register(HistoricalPeriod)
class HistoricalPeriodAdmin(MetaDataMixin, admin.ModelAdmin):
    list_display = (
        "name",
        "start_year",
        "end_year",
        "status_colored",
        "contributor_short",
        "created_at",
    )
    list_filter = ("status", "created_at")
    search_fields = ("name", "description")
    ordering = ("name",)
    list_per_page = 25


@admin.register(Tradition)
class TraditionAdmin(MetaDataMixin, admin.ModelAdmin):
    list_display = ("name", "type", "status_colored", "contributor_short", "created_at")
    list_filter = ("type", "status", "created_at")
    search_fields = ("name", "description", "associated_materials")
    ordering = ("-created_at",)
    list_per_page = 25


@admin.register(Source)
class SourceAdmin(MetaDataMixin, admin.ModelAdmin):
    list_display = (
        "title",
        "authors_short",
        "type",
        "publication_year",
        "status_colored",
        "contributor_short",
        "created_at",
    )
    list_filter = ("type", "status", "created_at")
    search_fields = ("title", "authors")
    ordering = ("-created_at",)
    list_per_page = 25

    def authors_short(self, obj):
        if not obj.authors:
            return "—"
        return (obj.authors[:40] + "...") if len(obj.authors) > 40 else obj.authors

    authors_short.short_description = "Authors"


# =====================================================================
# ONTOLOGY-DRIVEN MODELS
# =====================================================================


@admin.register(Deity)
class DeityAdmin(MetaDataMixin, admin.ModelAdmin):
    list_display = (
        "name",
        "religious_tradition",
        "status_colored",
        "contributor_short",
        "created_at",
    )
    list_filter = ("religious_tradition", "status", "created_at")
    search_fields = ("name", "alternate_names", "note")
    ordering = ("name",)
    list_per_page = 25


@admin.register(Guthi)
class GuthiAdmin(MetaDataMixin, admin.ModelAdmin):
    list_display = (
        "name",
        "guthi_type",
        "location",
        "status_colored",
        "contributor_short",
        "created_at",
    )
    list_filter = ("guthi_type", "status", "created_at")
    search_fields = ("name", "location", "managed_structures", "note")
    ordering = ("name",)
    list_per_page = 25


@admin.register(ArchitecturalStructure)
class ArchitecturalStructureAdmin(MetaDataMixin, admin.ModelAdmin):
    list_display = (
        "name",
        "structure_type",
        "architectural_style",
        "existence_status",
        "condition",
        "status_colored",
        "created_at",
    )
    list_filter = (
        "structure_type",
        "architectural_style",
        "existence_status",
        "condition",
        "status",
        "created_at",
    )
    search_fields = ("name", "location_name", "note")
    ordering = ("-created_at",)
    list_per_page = 25


@admin.register(RitualEvent)
class RitualEventAdmin(MetaDataMixin, admin.ModelAdmin):
    list_display = (
        "name",
        "ritual_type",
        "date",
        "location_name",
        "status_colored",
        "contributor_short",
        "created_at",
    )
    list_filter = ("ritual_type", "status", "created_at")
    search_fields = ("name", "performed_by", "location_name", "note")
    ordering = ("-created_at",)
    list_per_page = 25


@admin.register(Production)
class ProductionAdmin(MetaDataMixin, admin.ModelAdmin):
    list_display = ("name", "status_colored", "created_at")


@admin.register(Consecration)
class ConsecrationAdmin(MetaDataMixin, admin.ModelAdmin):
    list_display = ("name", "status_colored", "created_at")


@admin.register(Enshrinement)
class EnshrinementAdmin(MetaDataMixin, admin.ModelAdmin):
    list_display = ("name", "status_colored", "created_at")


@admin.register(TransferOfCustody)
class TransferOfCustodyAdmin(MetaDataMixin, admin.ModelAdmin):
    list_display = ("name", "status_colored", "created_at")


@admin.register(Festival)
class FestivalAdmin(MetaDataMixin, admin.ModelAdmin):
    list_display = (
        "name",
        "festival_type",
        "date",
        "duration",
        "location_name",
        "status_colored",
        "created_at",
    )
    list_filter = ("festival_type", "status", "created_at")
    search_fields = ("name", "location_name", "note")
    ordering = ("name",)
    list_per_page = 25


@admin.register(IconographicObject)
class IconographicObjectAdmin(MetaDataMixin, admin.ModelAdmin):
    list_display = (
        "name",
        "object_type",
        "depicts_deity",
        "technique",
        "status_colored",
        "contributor_short",
        "created_at",
    )
    list_filter = ("object_type", "status", "created_at")
    search_fields = ("name", "depicts_deity", "technique", "note")
    ordering = ("-created_at",)
    list_per_page = 25


@admin.register(Monument)
class MonumentAdmin(MetaDataMixin, admin.ModelAdmin):
    list_display = (
        "name",
        "monument_type",
        "existence_status",
        "location_name",
        "status_colored",
        "contributor_short",
        "created_at",
    )
    list_filter = ("monument_type", "existence_status", "status", "created_at")
    search_fields = ("name", "location_name", "note")
    ordering = ("-created_at",)
    list_per_page = 25


@admin.register(HeritageObject, Manuscript, Document)
class CollectionRecordAdmin(MetaDataMixin, admin.ModelAdmin):
    list_display = ("name", "status_colored", "contributor_short", "created_at")
    list_filter = ("status", "created_at")
    search_fields = ("name", "note")
    ordering = ("-created_at",)
    list_per_page = 25


# =====================================================================
# ADDITIONAL ONTOLOGY MODELS
# =====================================================================


@admin.register(KumariTenure)
class KumariTenureAdmin(MetaDataMixin, admin.ModelAdmin):
    list_display = (
        "name",
        "had_participant",
        "date_earliest",
        "date_latest",
        "status_colored",
        "created_at",
    )
    search_fields = ("name", "had_participant", "note")
    ordering = ("-created_at",)
    list_per_page = 25


@admin.register(KumariSelection)
class KumariSelectionAdmin(MetaDataMixin, admin.ModelAdmin):
    list_display = (
        "name",
        "selected_person",
        "date_earliest",
        "status_colored",
        "created_at",
    )
    search_fields = ("name", "selected_person", "note")
    ordering = ("-created_at",)
    list_per_page = 25


@admin.register(KumariRetirement)
class KumariRetirementAdmin(MetaDataMixin, admin.ModelAdmin):
    list_display = (
        "name",
        "ended_tenure_of",
        "date_earliest",
        "status_colored",
        "created_at",
    )
    search_fields = ("name", "ended_tenure_of", "note")
    ordering = ("-created_at",)
    list_per_page = 25


@admin.register(SyncreticRelationship)
class SyncreticRelationshipAdmin(MetaDataMixin, admin.ModelAdmin):
    list_display = ("name", "syncretic_type", "status_colored", "created_at")
    list_filter = ("syncretic_type", "status", "created_at")
    search_fields = ("name", "assigned_to_deity", "assigned_equivalent", "note")
    ordering = ("-created_at",)
    list_per_page = 25


@admin.register(CasteGroup)
class CasteGroupAdmin(MetaDataMixin, admin.ModelAdmin):
    list_display = ("name", "traditional_role", "status_colored", "created_at")
    search_fields = ("name", "traditional_role", "note")
    ordering = ("name",)
    list_per_page = 25


@admin.register(CalendarSystem)
class CalendarSystemAdmin(MetaDataMixin, admin.ModelAdmin):
    list_display = (
        "name",
        "year_offset_from_gregorian",
        "is_primary_for_tradition",
        "status_colored",
        "created_at",
    )
    search_fields = ("name", "note")
    ordering = ("name",)
    list_per_page = 25


# =====================================================================
# PROVENANCE MODELS
# =====================================================================


@admin.register(DataSource)
class DataSourceAdmin(admin.ModelAdmin):
    list_display = (
        "name",
        "source_type",
        "author",
        "publication_year",
        "is_removed",
        "created_at",
    )
    list_filter = ("source_type", "removed_at", "created_at")
    search_fields = ("name", "author", "citation")
    readonly_fields = ("id", "created_at")
    ordering = ("-created_at",)
    list_per_page = 25
    actions = ["mark_removed"]

    @admin.display(boolean=True, description="Removed")
    def is_removed(self, obj):
        return obj.is_removed

    @admin.action(
        description="Mark selected sources as removed (kept as provenance; do not delete)"
    )
    def mark_removed(self, request, queryset):
        # Removal is recorded, not erased: deleting a source silently drops it from
        # every record that cited it. Edit "Removal reason" afterwards to say why.
        done = 0
        for src in queryset.filter(removed_at__isnull=True):
            src.mark_removed("Removed by an administrator.")
            done += 1
        self.message_user(request, f"{done} source(s) marked as removed.")


@admin.register(HeritageAssertion)
class HeritageAssertionAdmin(admin.ModelAdmin):
    list_display = (
        "id_short",
        "content_type",
        "asserted_property",
        "confidence",
        "reconciliation_colored",
        "contributed_by",
        "created_at",
    )
    list_filter = ("confidence", "reconciliation_status", "content_type", "created_at")
    search_fields = (
        "asserted_property",
        "asserted_value",
        "assertion_content",
        "contributed_by",
    )
    readonly_fields = ("id", "created_at")
    ordering = ("-created_at",)
    list_per_page = 25

    fieldsets = (
        (
            "Assertion Target",
            {
                "fields": ("id", "content_type", "object_id", "entity_cluster"),
            },
        ),
        (
            "Claim",
            {
                "fields": ("asserted_property", "asserted_value", "assertion_content"),
            },
        ),
        (
            "Provenance",
            {
                "fields": (
                    "source",
                    "source_citation",
                    "contributed_by",
                    "confidence",
                    "data_quality_note",
                ),
            },
        ),
        (
            "Moderation",
            {
                "fields": ("reconciliation_status", "supersedes"),
            },
        ),
        (
            "Timestamps",
            {
                "fields": ("created_at",),
            },
        ),
    )

    def id_short(self, obj):
        return str(obj.id)[:8] + "..."

    id_short.short_description = "ID"

    def reconciliation_colored(self, obj):
        color_map = {
            "pending": "#FFA500",
            "accepted": "#008000",
            "disputed": "#FF0000",
            "superseded": "#808080",
        }
        color = color_map.get(obj.reconciliation_status, "#000000")
        return format_html(
            '<b style="color:{};">{}</b>',
            color,
            obj.get_reconciliation_status_display(),
        )

    reconciliation_colored.short_description = "Status"


@admin.register(RelationshipPredicate)
class RelationshipPredicateAdmin(admin.ModelAdmin):
    list_display = ("code", "label", "active", "sort_order")
    list_filter = ("active",)
    search_fields = ("code", "label")
    ordering = ("sort_order", "label")


@admin.register(EntityCluster)
class EntityClusterAdmin(admin.ModelAdmin):
    list_display = ("canonical_label", "type_scope", "locked", "version", "created_at")
    list_filter = ("type_scope", "locked", "created_at")
    search_fields = ("canonical_label", "note")
    readonly_fields = ("id", "created_at", "updated_at", "merged_into", "version")


@admin.register(ClusterAuditEvent)
class ClusterAuditEventAdmin(admin.ModelAdmin):
    list_display = ("action", "actor", "created_at")
    list_filter = ("action", "created_at")
    readonly_fields = (
        "id",
        "action",
        "actor",
        "reason",
        "before_state",
        "after_state",
        "affected_cluster_ids",
        "affected_assertion_ids",
        "related_cluster",
        "created_at",
    )

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(IdentityResolutionCandidate)
class IdentityResolutionCandidateAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "left_content_type",
        "left_object_id",
        "right_content_type",
        "right_object_id",
        "status",
        "created_at",
    )
    list_filter = ("status", "created_at")
    search_fields = ("notes",)


@admin.register(PersonRevision)
class PersonRevisionAdmin(admin.ModelAdmin):
    list_display = ("revision_id", "person", "user", "action", "timestamp")
    list_filter = ("action", "timestamp")
    search_fields = ("person__name", "user")
    ordering = ("-timestamp",)
