import json
import os
import re

from apps.heritage_data.permissions import IsExpertCurator, IsReviewerOrAdmin
from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from django.db.models import Q
from django.utils.cache import patch_cache_control, patch_vary_headers
from rest_framework import permissions, viewsets
from rest_framework import status as drf_status
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.exceptions import ValidationError as DRFValidationError
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from . import identity_services
from .entity_page import build_entity_page
from .entity_page_config import PAGE_VARY_HEADERS
from .list_visibility import (
    WRITE_ACTIONS,
    apply_assertion_read_visibility,
    apply_cidoc_action_visibility,
    apply_cidoc_retrieve_visibility,
    apply_cluster_visibility,
    apply_datasource_visibility,
    entity_is_visible,
)
from .pagination import HeritageLimitOffsetPagination
from .publication_policy import is_live_record

User = get_user_model()
from .cidoc_registry_keys import registry_class_key_for_model
from .models import *
from .registry_validation import coerce_for_jsonschema, validate_payload_for_class_drf
from .serializers import *

_REGISTRY_VALIDATION_STRIP = frozenset(
    {"assertion", "assertions", "cultural_entity_id"}
)


# =====================================================================
# CONTRIBUTION MIXIN — hooks CIDOC creates into the review workflow
# =====================================================================


def _get_category_for_model(model_class):
    """Map a CIDOC model class to a CulturalEntity category."""
    mapping = {
        "Person": "other",
        "Location": "other",
        "Event": "other",
        "HistoricalPeriod": "other",
        "Tradition": "tradition",
        "Source": "document",
        "Deity": "other",
        "Guthi": "tradition",
        "ArchitecturalStructure": "monument",
        "RitualEvent": "ritual",
        "Festival": "festival",
        "Production": "production",
        "Consecration": "consecration",
        "Enshrinement": "enshrinement",
        "TransferOfCustody": "transfer_of_custody",
        "IconographicObject": "artifact",
        "Monument": "monument",
        "HeritageObject": "artifact",
        "Manuscript": "document",
        "Document": "document",
        "KumariTenure": "ritual",
        "KumariSelection": "ritual",
        "KumariRetirement": "ritual",
        "SyncreticRelationship": "other",
        "CasteGroup": "other",
        "CalendarSystem": "other",
    }
    return mapping.get(model_class.__name__, "other")


def _extras_for_revision(serializer) -> dict:
    """Links and values the serializer could not store, for the revision."""
    from .registry_slots import revision_extras

    return revision_extras(getattr(serializer, "registry_extras", None) or {})


# Workflow/ownership columns on MetaData. Clients never set these: create
# stamps them server-side, and review (accept/reject in heritage_data) is the
# only path that moves ``status``.
_WORKFLOW_ONLY_FIELDS = ("status", "contributor")

# Higher rank = more protective. Unknown tiers rank as most protective so an
# unrecognised stored value is never treated as lowerable.
_ACCESS_TIER_RANK = {
    "public": 0,
    "restricted": 1,
    "org_only": 1,
    "community_only": 2,
    "sensitive_indigenous": 3,
}


def _tier_rank(tier) -> int:
    return _ACCESS_TIER_RANK.get(tier or "public", max(_ACCESS_TIER_RANK.values()))


class ContributionFlowMixin:
    """
    Mixin for CIDOC ViewSets that hooks every create into the
    CulturalEntity → Notification → Review queue workflow.

    On POST (create):
      1. Requires authentication
      2. Sets contributor = username, status = pending_review
      3. Creates a CulturalEntity wrapper in heritage_data
      4. Creates a first Revision with the submitted data as JSON
      5. Fires notifications to the contributor and all active reviewers

    On PATCH/PUT (update) of a published row:
      Resets to pending_review and appends a Revision (re-review), matching create.

    List/retrieve: published catalog by default (see ``list_visibility``).

    Validates create/update payloads against ``registry_jsonschema`` when a
    registry class key exists for the model (see ``cidoc_registry_keys``).
    """

    pagination_class = HeritageLimitOffsetPagination
    ordering_fields = ["created_at", "id", "name"]
    ordering = ["-created_at"]

    def get_queryset(self):
        # Every read action, including custom @actions, goes through the
        # resolver; only mutating actions are left to permission classes.
        return apply_cidoc_action_visibility(
            super().get_queryset(), self.request, self.action
        )

    def _payload_for_registry_validation(self, serializer, *, instance=None):
        """Build a dict of model field values suitable for JSON Schema validation."""
        model = getattr(serializer.Meta, "model", None) or self.queryset.model
        out: dict = {}
        for k, v in serializer.validated_data.items():
            if k in _REGISTRY_VALIDATION_STRIP:
                continue
            out[k] = coerce_for_jsonschema(v)
        if instance is not None:
            for field in model._meta.concrete_fields:
                name = field.name
                if name in out or name == "id":
                    continue
                try:
                    val = getattr(instance, name)
                except Exception:
                    continue
                out[name] = coerce_for_jsonschema(val)
        return out

    def _enforce_workflow_fields(self, serializer, *, instance=None):
        """Drop client-supplied workflow fields; forbid lowering protection.

        Runs after ``is_valid`` and before anything is validated against the
        registry, staged as a revision, or saved. ``status`` and ``contributor``
        are removed for every caller (silently, because edit forms may echo the
        record back). A non-reviewer may not lower ``access_tier`` or remove
        ``care_labels`` on an existing record; that is rejected with a 400.
        Creating a record may set protection, since a new record has nothing to
        lower.
        """
        data = serializer.validated_data
        for name in _WORKFLOW_ONLY_FIELDS:
            data.pop(name, None)
        if "media" in data:
            # Photo references are added by the photos endpoint; an ordinary
            # edit may keep, reorder or drop them but not point at a photo of
            # another record. A new record has no photos of its own yet.
            from apps.heritage_data.record_photos import foreign_refs, ref_media_id

            items = data["media"] or []
            bad = (
                foreign_refs(instance, items)
                if instance is not None
                else [i for i in (ref_media_id(x) for x in items) if i is not None]
            )
            if bad:
                raise DRFValidationError(
                    {"media": f"Photos {bad} do not belong to this record."}
                )
        if instance is None or IsReviewerOrAdmin().has_permission(self.request, self):
            return
        errors = {}
        if "access_tier" in data and _tier_rank(data["access_tier"]) < _tier_rank(
            instance.access_tier
        ):
            errors["access_tier"] = (
                "Access tier can only be lowered by a reviewer."
            )
        if "care_labels" in data:
            dropped = set(instance.care_labels or []) - set(data["care_labels"] or [])
            if dropped:
                errors["care_labels"] = (
                    "CARE labels can only be removed by a reviewer."
                )
        if errors:
            raise DRFValidationError(errors)

    def _validate_registry_payload(self, serializer, *, instance=None):
        from apps.cidoc_data.linkml_loader import get_effective_registry_payload

        model = getattr(serializer.Meta, "model", None) or self.queryset.model
        class_key = registry_class_key_for_model(model)
        if not class_key:
            return
        payload = self._payload_for_registry_validation(serializer, instance=instance)
        registry = get_effective_registry_payload()
        validate_payload_for_class_drf(
            class_key=class_key,
            payload=payload,
            registry_jsonschema=registry.get("registry_jsonschema"),
        )

    @action(detail=True, methods=["get"], url_path="page")
    def page(self, request, pk=None):
        """Public, section-based entity page (header, signals, facts, ...).

        The entity is resolved through ``get_queryset``, so the one visibility
        resolver decides existence: a restricted or unknown-tier entity is a 404
        for anonymous viewers. ``finalize_response`` adds private cache headers.
        """
        entity = self.get_object()
        return Response(build_entity_page(entity, request))

    @action(
        detail=True,
        methods=["post"],
        url_path="photos",
        parser_classes=[MultiPartParser, FormParser],
    )
    def photos(self, request, pk=None):
        """Propose photographs for a published record (multipart, field ``file``).

        Each file needs a licence, credit, consent basis and alt text, sent
        once for all files or once per file. The photos are stored, and a
        change adding them to the record's ``media`` list goes to review; the
        public sees them only after a reviewer accepts, as a new published
        version. See ``apps.heritage_data.record_photos``.
        """
        from django.db import transaction

        from apps.heritage_data.contributor_terms import require_accepted
        from apps.heritage_data.models import Activity
        from apps.heritage_data.record_photos import (
            CHANGE_MARKER,
            MAX_FILES_PER_REQUEST,
            PhotoRejected,
            check_image,
            create_photo,
            parse_meta,
            photo_ref,
            photo_review_entry,
        )

        require_accepted(request.user)
        instance = self.get_object()
        if not is_live_record(instance):
            return Response(
                {
                    "detail": "Photos can be proposed for published records. "
                    "Add them to a draft by editing it before review.",
                    "code": "record_not_published",
                },
                status=drf_status.HTTP_409_CONFLICT,
            )
        files = request.FILES.getlist("file")
        if not files:
            return Response(
                {"file": "Attach at least one photograph."},
                status=drf_status.HTTP_400_BAD_REQUEST,
            )
        if len(files) > MAX_FILES_PER_REQUEST:
            return Response(
                {"file": f"Send at most {MAX_FILES_PER_REQUEST} photographs at a time."},
                status=drf_status.HTTP_400_BAD_REQUEST,
            )
        entity = self._find_cultural_entity_for_instance(instance)
        if entity is not None and entity.status in ("pending_review", "pending_revision"):
            # Staging another change would replace the proposal under review.
            return Response(
                {
                    "detail": "This record already has a change waiting for review. "
                    "Add photos after it is decided.",
                    "code": "change_pending",
                },
                status=drf_status.HTTP_409_CONFLICT,
            )
        try:
            metas = parse_meta(request.data, len(files))
            images = [check_image(f) for f in files]
        except PhotoRejected as exc:
            return Response(exc.errors, status=drf_status.HTTP_400_BAD_REQUEST)

        serializer = self.get_serializer(instance)
        with transaction.atomic():
            proposed = coerce_for_jsonschema(dict(serializer.to_representation(instance)))
            entity, revision = self._append_wrapper_revision(
                instance, proposed, entity=entity
            )
            created = [
                create_photo(record=instance, entity=entity, image=img, meta=meta, user=request.user)
                for img, meta in zip(images, metas)
            ]
            proposed["media"] = list(instance.media or []) + [photo_ref(m) for m in created]
            proposed["_change"] = CHANGE_MARKER
            # What the reviewer must judge, alongside the image itself; not a
            # record field, so accepting never writes it to the record.
            proposed["_photos"] = [photo_review_entry(m) for m in created]
            noun = "photograph" if len(created) == 1 else "photographs"
            proposed["_change_summary"] = f"Added {len(created)} {noun}"
            revision.data = {**revision.data, **proposed}
            revision.save(update_fields=["data"])
            entity.status = "pending_review"
            entity.current_revision = revision
            entity.save(update_fields=["status", "current_revision"])
            entity_name = proposed.get("name") or proposed.get("title") or entity.name
            Activity.objects.create(
                entity=entity,
                user=request.user,
                activity_type="submitted",
                comment=(
                    f'Proposed {len(created)} {noun} for published record "{entity_name}" '
                    f"(revision {revision.revision_number})"
                ),
            )
        try:
            self._notify_review_resubmission(entity, instance, entity_name)
        except Exception:
            import logging

            logging.getLogger(__name__).exception(
                "Failed to notify reviewers of proposed photos for %s pk=%s",
                instance.__class__.__name__,
                instance.pk,
            )
        return Response(
            {
                "status": "pending_review",
                "entity_id": str(entity.entity_id),
                "revision_number": revision.revision_number,
                "photos": [
                    {"media_id": m.pk, "sha256": m.sha256, "width": m.width, "height": m.height}
                    for m in created
                ],
            },
            status=drf_status.HTTP_202_ACCEPTED,
        )

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        if getattr(self, "action", None) == "page":
            # One viewer's page must never be served to another (404s are
            # viewer-dependent too): private, revalidated, keyed on credentials.
            patch_cache_control(response, private=True, max_age=0, must_revalidate=True)
            patch_vary_headers(response, PAGE_VARY_HEADERS)
        return response

    def get_permissions(self):
        if self.action in ("update", "partial_update", "destroy"):
            from .permissions import CidocObjectEditPermission

            return [
                permissions.IsAuthenticated(),
                CidocObjectEditPermission(),
            ]
        if self.action in ("create", "photos"):
            return [permissions.IsAuthenticated()]
        return [permissions.AllowAny()]

    def _find_cultural_entity_for_instance(self, instance):
        from django.db import connection

        from apps.heritage_data.models import CulturalEntity, Revision

        model_name = instance.__class__.__name__
        cidoc_id = instance.pk

        # Real FK first; the revision-JSON back-link is the legacy fallback.
        ct = ContentType.objects.get_for_model(instance.__class__)
        entity = (
            CulturalEntity.objects.filter(
                cidoc_content_type=ct, cidoc_object_id=cidoc_id
            )
            .order_by("-created_at")
            .first()
        )
        if entity is not None:
            return entity

        if connection.vendor == "postgresql":
            rev = (
                Revision.objects.filter(data__contains={"_cidoc_model": model_name})
                .filter(data__contains={"_cidoc_id": cidoc_id})
                .select_related("entity")
                .order_by("-revision_number")
                .first()
            )
            return rev.entity if rev else None

        for rev in (
            Revision.objects.select_related("entity").order_by("-revision_number")
        ):
            data = rev.data if isinstance(rev.data, dict) else {}
            if (
                data.get("_cidoc_model") == model_name
                and data.get("_cidoc_id") == cidoc_id
            ):
                return rev.entity
        return None

    def _notify_review_resubmission(self, entity, instance, entity_name: str):
        from apps.heritage_data.models import Notification

        contributor_link = f"/knowledge/entity/view/{entity.entity_id}"
        if instance.__class__.__name__ == "Source":
            contributor_link = f"/knowledge/source/view/{instance.pk}"

        Notification.objects.create(
            user=self.request.user,
            actor=self.request.user,
            notification_type="submission_update",
            message=f'Your edits to "{entity_name}" were saved and sent back for review.',
            entity=entity,
            link=contributor_link,
        )
        reviewer_users = User.objects.filter(
            reviewer_role__is_active=True,
        ).exclude(id=self.request.user.id)
        for reviewer in reviewer_users:
            Notification.objects.create(
                user=reviewer,
                actor=self.request.user,
                notification_type="submission_update",
                message=f'"{entity_name}" was edited after publication — awaiting re-review.',
                entity=entity,
                link=f"/curation/review/{entity.entity_id}",
            )

    def _proposed_update_payload(self, serializer, instance) -> dict:
        """Full record state the edit proposes, JSON-safe, without writing the row."""
        data = dict(serializer.to_representation(instance))
        for key, value in serializer.validated_data.items():
            data[key] = coerce_for_jsonschema(value)
        data.update(_extras_for_revision(serializer))
        return data

    def _append_wrapper_revision(self, instance, revision_data, *, entity=None):
        """Append a Revision (with the CIDOC back-link) to the wrapper entity,
        creating the wrapper if it does not exist yet. Returns (entity, revision)."""
        from apps.heritage_data.models import CulturalEntity, Revision

        entity_name = (
            revision_data.get("name")
            or revision_data.get("title")
            or getattr(instance, "name", None)
            or getattr(instance, "title", "")
            or str(instance)
        )
        if entity is None:
            entity = self._find_cultural_entity_for_instance(instance)
        if entity is None:
            entity = CulturalEntity.objects.create(
                name=entity_name,
                description=revision_data.get("description") or "",
                category=_get_category_for_model(instance.__class__),
                status="pending_review",
                contributor=self.request.user,
                cidoc_content_type=ContentType.objects.get_for_model(
                    instance.__class__
                ),
                cidoc_object_id=instance.pk,
            )
        elif entity.cidoc_content_type_id is None or entity.cidoc_object_id is None:
            entity.cidoc_content_type = ContentType.objects.get_for_model(
                instance.__class__
            )
            entity.cidoc_object_id = instance.pk
            entity.save(update_fields=["cidoc_content_type", "cidoc_object_id"])

        revision_data = dict(revision_data)
        revision_data["_cidoc_model"] = instance.__class__.__name__
        revision_data["_cidoc_id"] = instance.pk

        # Serialize revision-number allocation per entity: concurrent edits
        # otherwise race to the same number and 500 on the unique constraint.
        CulturalEntity.objects.select_for_update().get(pk=entity.pk)
        latest = entity.get_latest_revision()
        next_number = (latest.revision_number + 1) if latest else 1
        revision = Revision.objects.create(
            entity=entity,
            data=revision_data,
            revision_number=next_number,
            created_by=self.request.user,
        )
        return entity, revision

    def _stage_published_edit(self, instance, serializer) -> dict:
        """Stage an edit to a published record for re-review.

        The CIDOC row is NOT touched: the accepted content stays live in
        browse and in the public graph. The proposal lives in a new Revision;
        the wrapper goes back to pending_review pointing at it.
        """
        from apps.heritage_data.models import Activity

        proposed = self._proposed_update_payload(serializer, instance)
        entity, revision = self._append_wrapper_revision(instance, proposed)
        entity.status = "pending_review"
        entity.current_revision = revision
        entity.save(update_fields=["status", "current_revision"])

        entity_name = proposed.get("name") or proposed.get("title") or entity.name
        Activity.objects.create(
            entity=entity,
            user=self.request.user,
            activity_type="submitted",
            comment=f'Proposed edit to published record "{entity_name}" (revision {revision.revision_number})',
        )
        self._notify_review_resubmission(entity, instance, entity_name)
        return proposed

    def perform_destroy(self, instance):
        # The staged-edit invariant extends to deletion: published knowledge
        # must not vanish on a contributor action. Curators withdraw instead
        # (reject with no pending edit); staff may hard-delete.
        if is_live_record(instance) and not self.request.user.is_staff:
            raise PermissionDenied(
                "Published records cannot be deleted. Propose an edit, or ask "
                "a curator to withdraw the record from publication."
            )
        instance.delete()

    def update(self, request, *args, **kwargs):
        from django.db import transaction

        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        from apps.heritage_data.contributor_terms import require_accepted

        require_accepted(request.user)
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        self._enforce_workflow_fields(serializer, instance=instance)
        self._validate_registry_payload(serializer, instance=instance)

        if is_live_record(instance):
            # Published records are never edited in place — see _stage_published_edit.
            with transaction.atomic():
                proposed = self._stage_published_edit(instance, serializer)
            return Response(proposed)

        serializer.save()
        # Keep the wrapper's revision history in lockstep with direct edits
        # to a not-yet-published row, so accept applies the latest data.
        try:
            with transaction.atomic():
                entity, revision = self._append_wrapper_revision(
                    instance,
                    {
                        **coerce_for_jsonschema(serializer.data),
                        **_extras_for_revision(serializer),
                    },
                )
                entity.current_revision = revision
                entity.save(update_fields=["current_revision"])
        except Exception:
            import logging

            logging.getLogger(__name__).exception(
                "Failed to append wrapper revision for %s pk=%s",
                instance.__class__.__name__,
                instance.pk,
            )
        if getattr(instance, "_prefetched_objects_cache", None):
            instance._prefetched_objects_cache = {}
        return Response(serializer.data)

    def perform_create(self, serializer):
        from django.db import transaction

        from apps.heritage_data.models import (
            Activity,
            CulturalEntity,
            Notification,
            Revision,
        )

        from apps.heritage_data.contributor_terms import require_accepted

        require_accepted(self.request.user)
        self._enforce_workflow_fields(serializer, instance=None)
        self._validate_registry_payload(serializer, instance=None)

        # The CIDOC row, its review-queue wrapper, and the first revision are
        # one logical contribution: an orphaned row (saved but unreviewable)
        # must never exist, so all three commit or none do.
        with transaction.atomic():
            instance = serializer.save(
                contributor=self.request.user.username,
                status="pending_review",
            )

            entity_name = (
                getattr(instance, "name", None)
                or getattr(instance, "title", "")
                or str(instance)
            )
            entity_description = getattr(instance, "description", "") or ""
            category = _get_category_for_model(instance.__class__)

            entity = CulturalEntity.objects.create(
                name=entity_name,
                description=entity_description,
                category=category,
                status="pending_review",
                contributor=self.request.user,
                cidoc_content_type=ContentType.objects.get_for_model(
                    instance.__class__
                ),
                cidoc_object_id=instance.pk,
            )
            # Prefer context over revision/FK lookups so the create response
            # includes cultural_entity_id even when SerializerMethodField runs
            # from a cached serializer.data build.
            serializer.context["cultural_entity_id"] = str(entity.entity_id)

            # Build revision data from the serialized instance. `serializer.data`
            # is render-ready rather than JSON-safe — DRF's renderer handles
            # UUID/Decimal/date, but this goes into a JSONField via
            # `json.dumps`, which does not. Coercing here keeps a serializer
            # that exposes a UUID-pk relation from 500-ing the whole
            # contribution.
            revision_data = coerce_for_jsonschema(serializer.data)
            revision_data.update(_extras_for_revision(serializer))
            revision_data["_cidoc_model"] = instance.__class__.__name__
            revision_data["_cidoc_id"] = coerce_for_jsonschema(instance.pk)

            revision = Revision.objects.create(
                entity=entity,
                data=revision_data,
                revision_number=1,
                created_by=self.request.user,
            )
            entity.current_revision = revision
            entity.save(update_fields=["current_revision"])

            Activity.objects.create(
                entity=entity,
                user=self.request.user,
                activity_type="submitted",
                comment=f'Submitted "{entity_name}" via {instance.__class__.__name__} form',
            )

        # Notifications are best-effort: a notification failure must not roll
        # back an already-reviewed-queue-visible contribution.
        try:
            # The contributor lands on their tracker page for this submission:
            # stage, timeline and any reviewer note, whatever the record type.
            contributor_link = f"/contribute/my-contributions/entity/{entity.entity_id}"

            Notification.objects.create(
                user=self.request.user,
                actor=self.request.user,
                notification_type="submission_update",
                message=f'Your contribution "{entity_name}" has been submitted and is pending review.',
                entity=entity,
                link=contributor_link,
            )

            reviewer_users = User.objects.filter(
                reviewer_role__is_active=True,
            ).exclude(id=self.request.user.id)
            for reviewer in reviewer_users:
                Notification.objects.create(
                    user=reviewer,
                    actor=self.request.user,
                    notification_type="submission_update",
                    message=f'New contribution "{entity_name}" submitted by {self.request.user.username} — awaiting review.',
                    entity=entity,
                    link=f"/curation/review/{entity.entity_id}",
                )
        except Exception:
            import logging

            logging.getLogger(__name__).exception(
                "Failed to send submission notifications for %s pk=%s",
                instance.__class__.__name__,
                instance.pk,
            )

        # Claim-first entity resolution: link exact label duplicates to an existing
        # cluster; queue similar labels for the identity workspace (spec 005).
        try:
            from django.db import transaction

            from .contribution_entity_resolution import resolve_contribution_identity

            actor_label = getattr(self.request.user, "username", None) or "contributor"

            def _resolve_identity() -> None:
                try:
                    resolve_contribution_identity(
                        instance,
                        contributed_by=actor_label,
                    )
                except Exception:
                    import logging

                    logging.getLogger(__name__).exception(
                        "Entity resolution failed for %s pk=%s",
                        instance.__class__.__name__,
                        instance.pk,
                    )

            transaction.on_commit(_resolve_identity)
        except Exception:
            import logging

            logging.getLogger(__name__).exception(
                "Failed to schedule entity resolution for %s",
                instance.pk,
            )


#################################################################
## CIDOC_DATA — all ViewSets now use ContributionFlowMixin
#################################################################
class PersonViewSet(ContributionFlowMixin, viewsets.ModelViewSet):
    queryset = Person.objects.all()
    serializer_class = PersonSerializer
    search_fields = ["name", "aliases", "occupation"]


class LocationViewSet(ContributionFlowMixin, viewsets.ModelViewSet):
    queryset = Location.objects.all()
    serializer_class = LocationSerializer
    search_fields = ["name", "description"]


class EventViewSet(ContributionFlowMixin, viewsets.ModelViewSet):
    queryset = Event.objects.all()
    serializer_class = EventSerializer
    search_fields = ["name", "description"]


class HistoricalPeriodViewSet(ContributionFlowMixin, viewsets.ModelViewSet):
    queryset = HistoricalPeriod.objects.all()
    serializer_class = HistoricalPeriodSerializer
    search_fields = ["name", "description"]


class TraditionViewSet(ContributionFlowMixin, viewsets.ModelViewSet):
    queryset = Tradition.objects.all()
    serializer_class = TraditionSerializer
    search_fields = ["name", "description"]


class SourceViewSet(ContributionFlowMixin, viewsets.ModelViewSet):
    queryset = Source.objects.all()
    serializer_class = SourceSerializer
    search_fields = ["title", "authors"]


# =====================================================================
# NEW ONTOLOGY-DRIVEN VIEWSETS
# =====================================================================


class DeityViewSet(ContributionFlowMixin, viewsets.ModelViewSet):
    queryset = Deity.objects.all()
    serializer_class = DeitySerializer
    search_fields = ["name", "alternate_names", "religious_tradition"]


class GuthiViewSet(ContributionFlowMixin, viewsets.ModelViewSet):
    queryset = Guthi.objects.all()
    serializer_class = GuthiSerializer
    search_fields = ["name", "location"]


class ArchitecturalStructureViewSet(ContributionFlowMixin, viewsets.ModelViewSet):
    queryset = ArchitecturalStructure.objects.all()
    serializer_class = ArchitecturalStructureSerializer
    search_fields = ["name", "location_name"]


class RitualEventViewSet(ContributionFlowMixin, viewsets.ModelViewSet):
    queryset = RitualEvent.objects.all()
    serializer_class = RitualEventSerializer
    search_fields = ["name", "location_name", "performed_by"]


class FestivalViewSet(ContributionFlowMixin, viewsets.ModelViewSet):
    queryset = Festival.objects.all()
    serializer_class = FestivalSerializer
    search_fields = ["name", "location_name"]


class ProductionViewSet(ContributionFlowMixin, viewsets.ModelViewSet):
    queryset = Production.objects.all()
    serializer_class = ProductionSerializer
    search_fields = ["name", "carried_out_by"]


class ConsecrationViewSet(ContributionFlowMixin, viewsets.ModelViewSet):
    queryset = Consecration.objects.all()
    serializer_class = ConsecrationSerializer
    search_fields = ["name", "makes_deity_present"]


class EnshrinementViewSet(ContributionFlowMixin, viewsets.ModelViewSet):
    queryset = Enshrinement.objects.all()
    serializer_class = EnshrinementSerializer
    search_fields = ["name"]


class TransferOfCustodyViewSet(ContributionFlowMixin, viewsets.ModelViewSet):
    queryset = TransferOfCustody.objects.all()
    serializer_class = TransferOfCustodySerializer
    search_fields = ["name", "transferred_from_actor", "transferred_to_actor"]


class IconographicObjectViewSet(ContributionFlowMixin, viewsets.ModelViewSet):
    queryset = IconographicObject.objects.all()
    serializer_class = IconographicObjectSerializer
    search_fields = ["name", "depicts_deity"]


class MonumentViewSet(ContributionFlowMixin, viewsets.ModelViewSet):
    queryset = Monument.objects.all()
    serializer_class = MonumentSerializer
    search_fields = ["name", "location_name"]


class HeritageObjectViewSet(ContributionFlowMixin, viewsets.ModelViewSet):
    queryset = HeritageObject.objects.all()
    serializer_class = HeritageObjectSerializer
    search_fields = ["name", "keeper", "accession_number"]


class ManuscriptViewSet(ContributionFlowMixin, viewsets.ModelViewSet):
    queryset = Manuscript.objects.all()
    serializer_class = ManuscriptSerializer
    search_fields = ["name", "author_text", "accession_number"]


class DocumentViewSet(ContributionFlowMixin, viewsets.ModelViewSet):
    queryset = Document.objects.all()
    serializer_class = DocumentSerializer
    search_fields = ["name", "authors", "identifier"]


class KumariTenureViewSet(ContributionFlowMixin, viewsets.ModelViewSet):
    queryset = KumariTenure.objects.all()
    serializer_class = KumariTenureSerializer
    search_fields = ["name", "had_participant"]


class KumariSelectionViewSet(ContributionFlowMixin, viewsets.ModelViewSet):
    queryset = KumariSelection.objects.all()
    serializer_class = KumariSelectionSerializer
    search_fields = ["name", "selected_person"]


class KumariRetirementViewSet(ContributionFlowMixin, viewsets.ModelViewSet):
    queryset = KumariRetirement.objects.all()
    serializer_class = KumariRetirementSerializer
    search_fields = ["name"]


class SyncreticRelationshipViewSet(ContributionFlowMixin, viewsets.ModelViewSet):
    queryset = SyncreticRelationship.objects.all()
    serializer_class = SyncreticRelationshipSerializer
    search_fields = ["name", "assigned_to_deity"]


class CasteGroupViewSet(ContributionFlowMixin, viewsets.ModelViewSet):
    queryset = CasteGroup.objects.all()
    serializer_class = CasteGroupSerializer
    search_fields = ["name", "traditional_role"]


class CalendarSystemViewSet(ContributionFlowMixin, viewsets.ModelViewSet):
    queryset = CalendarSystem.objects.all()
    serializer_class = CalendarSystemSerializer
    search_fields = ["name"]


class PersonRevisionViewSet(viewsets.ModelViewSet):
    queryset = PersonRevision.objects.all()
    serializer_class = PersonRevisionSerializer

    def get_permissions(self):
        # Inherited the project default (AllowAny), so anyone could rewrite or
        # delete a person's revision history.
        if self.action in ("list", "retrieve"):
            return [permissions.AllowAny()]
        if self.action == "create":
            return [permissions.IsAuthenticated()]
        return [permissions.IsAuthenticated(), IsReviewerOrAdmin()]


# =====================================================================
# PROVENANCE VIEWSETS
# =====================================================================


class DataSourceViewSet(viewsets.ModelViewSet):
    serializer_class = DataSourceSerializer
    search_fields = ["name", "author", "citation"]
    filterset_fields = ["source_type", "access_tier", "ingest_status"]
    ordering_fields = ["created_at", "updated_at", "name"]
    ordering = ["-created_at"]

    def get_parsers(self):
        from rest_framework.parsers import FormParser, JSONParser, MultiPartParser

        return [MultiPartParser(), FormParser(), JSONParser()]

    def get_queryset(self):
        qs = DataSource.objects.select_related("contributed_by").order_by("-created_at")
        source_type = self.request.query_params.get("source_type")
        if source_type:
            qs = qs.filter(source_type=source_type)
        access_tier = self.request.query_params.get("access_tier")
        if access_tier:
            qs = qs.filter(access_tier=access_tier)
        ingest_status = self.request.query_params.get("ingest_status")
        if ingest_status:
            qs = qs.filter(ingest_status=ingest_status)
        # Allowlist on public; owners and curators see more (list_visibility).
        return apply_datasource_visibility(qs, self.request)

    def get_permissions(self):
        from .permissions import (
            CAREAccessPermission,
            DataSourceOwnerOrPrivileged,
            DataSourceUploadPermission,
        )

        if self.action in ("update", "partial_update", "destroy"):
            return [
                permissions.IsAuthenticated(),
                CAREAccessPermission(),
                DataSourceOwnerOrPrivileged(),
            ]
        if self.action == "create":
            return [DataSourceUploadPermission()]
        return [CAREAccessPermission()]

    def perform_create(self, serializer):
        from django.conf import settings

        from apps.graph.kg_engine.uris import resource_base

        instance = serializer.save(
            contributed_by=self.request.user if self.request.user.is_authenticated else None,
            ingest_status="pending",
        )
        # Mint PID
        pid = f"{resource_base()}/source/{instance.pk}"
        type(instance).objects.filter(pk=instance.pk).update(pid=pid)
        instance.pid = pid

        # Dispatch the appropriate Celery ingest task
        from django.db import transaction

        from .tasks import dispatch_ingest_task

        transaction.on_commit(lambda: dispatch_ingest_task(instance))

    @action(detail=True, methods=["get"])
    def manifest(self, request, pk=None):
        """Return the stored IIIF Presentation v3 manifest for an image/archival source."""
        source = self.get_object()
        if not source.iiif_manifest:
            return Response(
                {"detail": "No IIIF manifest available yet."},
                status=drf_status.HTTP_404_NOT_FOUND,
            )
        return Response(source.iiif_manifest)


class RelationshipPredicateViewSet(viewsets.ReadOnlyModelViewSet):
    """Controlled vocabulary for relationship proposals (007)."""

    queryset = RelationshipPredicate.objects.filter(active=True).order_by(
        "sort_order", "label"
    )
    serializer_class = RelationshipPredicateSerializer
    permission_classes = [permissions.AllowAny]


class HeritageAssertionViewSet(viewsets.ModelViewSet):
    queryset = HeritageAssertion.objects.all()
    serializer_class = HeritageAssertionSerializer

    def get_permissions(self):
        if self.action == "create":
            return [permissions.IsAuthenticated()]
        if self.action in ("update", "partial_update", "destroy"):
            return [permissions.IsAuthenticated(), IsReviewerOrAdmin()]
        return [permissions.AllowAny()]

    def _require_reviewer_to_replace(self, serializer):
        """``supersedes`` retires another claim, so it is a reviewer's decision."""
        if serializer.validated_data.get(
            "supersedes"
        ) and not IsReviewerOrAdmin().has_permission(self.request, self):
            raise PermissionDenied("Only reviewers can replace another assertion.")

    def _check_graph_scope(self, serializer):
        """Who may say where in the graph a claim's triples go."""
        user = self.request.user
        if serializer.validated_data.get(
            "named_graph"
        ) and not IsReviewerOrAdmin().has_permission(self.request, self):
            raise PermissionDenied("Only reviewers can set the named graph.")
        project = serializer.validated_data.get("project")
        if not project or user.is_staff or project.owner_id == user.pk:
            return
        # A full update restates the project the claim is already in.
        if serializer.instance and serializer.instance.project_id == project.pk:
            return
        if not project.memberships.filter(user=user).exists():
            raise PermissionDenied("Only members of a project can add to it.")

    def perform_update(self, serializer):
        self._require_reviewer_to_replace(serializer)
        self._check_graph_scope(serializer)
        serializer.save()

    def perform_create(self, serializer):
        self._require_reviewer_to_replace(serializer)
        self._check_graph_scope(serializer)
        extra = {}
        if self.request.user.is_authenticated:
            extra["contributed_by"] = (
                self.request.user.email or self.request.user.username
            )
        # Contributors propose; reviewers decide. An accepted assertion is
        # projected to the public graph on save, so a contributor must not be
        # able to create one already accepted.
        if not IsReviewerOrAdmin().has_permission(self.request, self):
            extra["reconciliation_status"] = "pending"
        serializer.save(**extra)

    def get_queryset(self):
        qs = super().get_queryset().select_related(
            "source",
            "entity_cluster",
            "content_type",
        )
        # Filter by entity type and ID
        entity_type = self.request.query_params.get("entity_type")
        entity_id = self.request.query_params.get("entity_id")
        # ``reconciliation_status`` is the model field name; accept it as an
        # alias so clients filtering by it are not silently unfiltered.
        status = self.request.query_params.get(
            "status"
        ) or self.request.query_params.get("reconciliation_status")
        cultural_entity_id = (
            self.request.query_params.get("cultural_entity_id") or ""
        ).strip()

        if entity_type:
            from django.contrib.contenttypes.models import ContentType

            try:
                ct = ContentType.objects.get(model=entity_type)
                qs = qs.filter(content_type=ct)
            except ContentType.DoesNotExist:
                pass

        if entity_id:
            qs = qs.filter(object_id=entity_id)

        if cultural_entity_id:
            qs = qs.filter(
                assertion_content__icontains=f"cultural_entity_id={cultural_entity_id}"
            )

        if status:
            qs = qs.filter(reconciliation_status=status)

        asserted_property = self.request.query_params.get("asserted_property")
        if asserted_property:
            qs = qs.filter(asserted_property=asserted_property)

        entity_cluster = self.request.query_params.get("entity_cluster")
        if entity_cluster:
            qs = qs.filter(entity_cluster_id=entity_cluster)

        ic = (self.request.query_params.get("identity_conflict") or "").lower()
        if ic in ("true", "1", "yes"):
            ids = identity_services.conflicting_subject_assertion_ids()
            if not ids:
                qs = qs.none()
            else:
                qs = qs.filter(id__in=ids)

        # Both ends must be visible; mutations stay with IsReviewerOrAdmin.
        if self.action not in WRITE_ACTIONS:
            qs = apply_assertion_read_visibility(qs, self.request)
        return qs


def _version_conflict_response(exc: DRFValidationError) -> Response | None:
    if isinstance(exc.detail, dict) and "expected_version" in exc.detail:
        return Response(exc.detail, status=drf_status.HTTP_409_CONFLICT)
    return None


class EntityClusterViewSet(viewsets.ModelViewSet):
    """
    Identity cluster anchors (specs/005-identity-layer).

    - Reads: public (AllowAny), consistent with other discovery-oriented CIDOC lists.
    - Create: reviewers (form or join clusters for same-referent workflow).
    - Update / delete: expert curators / staff (moderation).
    """

    queryset = EntityCluster.objects.all()
    serializer_class = EntityClusterSerializer
    search_fields = ["canonical_label", "type_scope"]

    def get_queryset(self):
        qs = super().get_queryset()
        ts = self.request.query_params.get("type_scope")
        if ts:
            qs = qs.filter(type_scope=ts)
        locked = self.request.query_params.get("locked")
        if locked is not None and locked != "":
            qs = qs.filter(locked=str(locked).lower() in ("1", "true", "yes"))
        if self.action not in WRITE_ACTIONS:
            qs = apply_cluster_visibility(qs, self.request)
        return qs

    def get_permissions(self):
        if self.action in (
            "list",
            "retrieve",
            "members",
            "audit",
        ):
            return [permissions.AllowAny()]
        if self.action == "create":
            return [permissions.IsAuthenticated(), IsReviewerOrAdmin()]
        if self.action in (
            "update",
            "partial_update",
            "destroy",
            "merge",
            "split",
            "lock",
            "unlock",
        ):
            return [permissions.IsAuthenticated(), IsExpertCurator()]
        if self.action in ("suggest_duplicates", "suggest_external"):
            return [permissions.IsAuthenticated()]
        return [permissions.IsAuthenticated()]

    @action(
        detail=True,
        methods=["get"],
        url_path="suggest-external",
        permission_classes=[permissions.IsAuthenticated],
    )
    def suggest_external(self, request, pk=None):
        """Wikidata / GeoNames reconciliation suggestions for this cluster."""
        from apps.graph.reconciliation.service import suggest_for_cluster

        cluster = self.get_object()
        suggestions = suggest_for_cluster(
            canonical_label=cluster.canonical_label,
            type_scope=cluster.type_scope,
        )
        return Response(
            {
                "cluster_id": str(cluster.id),
                "canonical_label": cluster.canonical_label,
                "type_scope": cluster.type_scope,
                "suggestions": suggestions,
            }
        )

    @action(
        detail=False,
        methods=["get"],
        url_path="suggest-duplicates",
        permission_classes=[permissions.IsAuthenticated],
    )
    def suggest_duplicates(self, request):
        """
        Duplicate hints for contributors (blocking + label similarity + member ranking).

        Query: q (label), type_scope or registry_key, include_members (default true).
        """
        from apps.cidoc_data.canonical_record_selection import (
            rank_cluster_members,
            select_canonical_member,
        )
        from apps.cidoc_data.cidoc_registry_keys import type_scope_for_registry_key
        from apps.cidoc_data.identity_validation import label_match_tier

        q = (request.query_params.get("q") or "").strip()
        type_scope = (request.query_params.get("type_scope") or "").strip().lower()
        registry_key = (request.query_params.get("registry_key") or "").strip().lower()
        if not type_scope and registry_key:
            type_scope = type_scope_for_registry_key(registry_key) or ""
        include_members = (
            request.query_params.get("include_members", "true").strip().lower()
            != "false"
        )
        if len(q) < 2:
            return Response({"results": [], "recommendation": "create_new"})

        # A hint names a cluster and its members, so only clusters the reader
        # can see in full are searched.
        base_qs = apply_cluster_visibility(
            EntityCluster.objects.filter(merged_into__isnull=True), request
        )
        if type_scope:
            base_qs = base_qs.filter(type_scope=type_scope)

        scored: list[tuple[int, str, EntityCluster]] = []
        for cluster in base_qs.iterator(chunk_size=300):
            labels = [cluster.canonical_label, *(cluster.curated_aliases or [])]
            best_tier: str | None = None
            for cand in labels:
                tier = label_match_tier(q, cand)
                if tier == "exact":
                    best_tier = "exact"
                    break
                if tier == "similar" and best_tier != "exact":
                    best_tier = "similar"
            if best_tier is None and q.casefold() in (cluster.canonical_label or "").casefold():
                best_tier = "similar"
            if best_tier is None:
                continue
            tier_rank = 0 if best_tier == "exact" else 1
            scored.append((tier_rank, cluster.canonical_label or "", cluster))

        scored.sort(key=lambda row: (row[0], row[1]))
        top = [c for _, _, c in scored[:20]]

        results = []
        for c in top:
            canonical = select_canonical_member(c) if include_members else None
            members = rank_cluster_members(c) if include_members else []
            results.append(
                {
                    "id": str(c.id),
                    "canonical_label": c.canonical_label,
                    "type_scope": c.type_scope,
                    "registry_key": canonical.get("registry_key") if canonical else None,
                    "curated_aliases": c.curated_aliases or [],
                    "external_identifiers": c.external_identifiers or {},
                    "member_count": len(members),
                    "canonical_member": canonical,
                    "members": members[:8],
                    "recommendation": "edit_existing" if members else "review_merge",
                }
            )

        recommendation = "create_new"
        if results:
            recommendation = results[0].get("recommendation") or "edit_existing"

        return Response({"results": results, "recommendation": recommendation})

    def destroy(self, request, *args, **kwargs):
        return Response(
            {"detail": "Clusters are retired via merge, not hard-deleted."},
            status=drf_status.HTTP_405_METHOD_NOT_ALLOWED,
        )

    @action(
        detail=True,
        methods=["post"],
        url_path="merge",
        permission_classes=[permissions.IsAuthenticated, IsExpertCurator],
    )
    def merge(self, request, pk=None):
        target = self.get_object()
        ser = MergeClusterRequestSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        try:
            source = EntityCluster.objects.get(pk=ser.validated_data["source_cluster_id"])
        except EntityCluster.DoesNotExist:
            return Response(
                {"detail": "Source cluster not found."},
                status=drf_status.HTTP_404_NOT_FOUND,
            )
        try:
            identity_services.merge_clusters(
                actor=request.user,
                target=target,
                source=source,
                reason=ser.validated_data.get("reason") or "",
                expected_version=ser.validated_data["expected_version"],
                lock_override=ser.validated_data.get("lock_override") or False,
                is_expert_curator=IsExpertCurator().has_permission(
                    request,
                    self,
                ),
            )
        except DRFValidationError as e:
            r = _version_conflict_response(e)
            if r:
                return r
            raise
        except PermissionDenied as e:
            return Response({"detail": str(e)}, status=drf_status.HTTP_403_FORBIDDEN)
        target.refresh_from_db()
        return Response(EntityClusterSerializer(target).data)

    @action(
        detail=True,
        methods=["post"],
        url_path="split",
        permission_classes=[permissions.IsAuthenticated, IsExpertCurator],
    )
    def split(self, request, pk=None):
        cluster = self.get_object()
        ser = SplitClusterRequestSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        try:
            new_clusters, ev = identity_services.split_cluster_by_groups(
                actor=request.user,
                cluster=cluster,
                reason=ser.validated_data.get("reason") or "",
                expected_version=ser.validated_data["expected_version"],
                groups=ser.validated_data["groups"],
            )
        except DRFValidationError as e:
            r = _version_conflict_response(e)
            if r:
                return r
            raise
        except PermissionDenied as e:
            return Response({"detail": str(e)}, status=drf_status.HTTP_403_FORBIDDEN)
        return Response(
            {
                "new_cluster_ids": [str(c.id) for c in new_clusters],
                "audit_event_id": str(ev.id),
            }
        )

    @action(
        detail=True,
        methods=["post"],
        url_path="lock",
        permission_classes=[permissions.IsAuthenticated, IsExpertCurator],
    )
    def lock(self, request, pk=None):
        cluster = self.get_object()
        ser = LockClusterBodySerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        try:
            identity_services.lock_cluster(
                actor=request.user,
                cluster=cluster,
                reason=ser.validated_data.get("reason") or "",
                expected_version=ser.validated_data["expected_version"],
            )
        except DRFValidationError as e:
            r = _version_conflict_response(e)
            if r:
                return r
            raise
        cluster.refresh_from_db()
        return Response(EntityClusterSerializer(cluster).data)

    @action(
        detail=True,
        methods=["post"],
        url_path="unlock",
        permission_classes=[permissions.IsAuthenticated, IsExpertCurator],
    )
    def unlock(self, request, pk=None):
        cluster = self.get_object()
        ser = LockClusterBodySerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        try:
            identity_services.unlock_cluster(
                actor=request.user,
                cluster=cluster,
                reason=ser.validated_data.get("reason") or "",
                expected_version=ser.validated_data["expected_version"],
            )
        except DRFValidationError as e:
            r = _version_conflict_response(e)
            if r:
                return r
            raise
        cluster.refresh_from_db()
        return Response(EntityClusterSerializer(cluster).data)

    @action(
        detail=True,
        methods=["get"],
        url_path="conflict-check",
        permission_classes=[permissions.IsAuthenticated],
    )
    def conflict_check(self, request, pk=None):
        """
        Pre-flight conflict check before submitting a merge.

        GET /cidoc/entity-clusters/{id}/conflict-check/?source_cluster_id=<uuid>

        Returns:
            {"conflicts": [...], "can_merge": bool}
        """
        source_id = request.query_params.get("source_cluster_id")
        if not source_id:
            return Response(
                {"detail": "source_cluster_id query param is required."},
                status=drf_status.HTTP_400_BAD_REQUEST,
            )
        try:
            source = EntityCluster.objects.get(pk=source_id)
        except EntityCluster.DoesNotExist:
            return Response(
                {"detail": f"Cluster {source_id!r} not found."},
                status=drf_status.HTTP_404_NOT_FOUND,
            )
        target = self.get_object()
        conflicts = identity_services.detect_merge_conflict(target, source)
        return Response({"conflicts": conflicts, "can_merge": len(conflicts) == 0})

    @action(
        detail=True,
        methods=["get"],
        url_path="members",
        permission_classes=[permissions.AllowAny],
    )
    def members(self, request, pk=None):
        cluster = self.get_object()
        return Response(
            {
                "cluster_id": str(cluster.id),
                "members": identity_services.cluster_members_payload(
                    cluster, viewer=request.user
                ),
            }
        )

    @action(
        detail=True,
        methods=["get"],
        url_path="audit",
        permission_classes=[permissions.AllowAny],
    )
    def audit(self, request, pk=None):
        cluster = self.get_object()
        cid = str(cluster.id)
        audit_q = Q(related_cluster_id=cluster.id) | Q(
            affected_cluster_ids__icontains=cid
        )
        qs = ClusterAuditEvent.objects.filter(audit_q).order_by("-created_at")[:200]
        return Response({"results": ClusterAuditEventSerializer(qs, many=True).data})


class EntityIdentitySummaryView(APIView):
    """GET identity summary for a subject entity (knowledge UI)."""

    permission_classes = [permissions.AllowAny]

    def get(self, request, *args, **kwargs):
        entity_type = (request.query_params.get("entity_type") or "").strip()
        entity_id = request.query_params.get("entity_id")
        if not entity_type or entity_id is None:
            return Response(
                {"detail": "entity_type and entity_id are required."},
                status=drf_status.HTTP_400_BAD_REQUEST,
            )
        try:
            oid = int(entity_id)
        except (TypeError, ValueError):
            return Response(
                {"detail": "entity_id must be an integer."},
                status=drf_status.HTTP_400_BAD_REQUEST,
            )
        try:
            ct = ContentType.objects.get(model=entity_type)
        except ContentType.DoesNotExist:
            return Response(
                {"detail": f"Unknown entity_type {entity_type!r}."},
                status=drf_status.HTTP_404_NOT_FOUND,
            )
        model = ct.model_class()
        if model is None or not entity_is_visible(model, oid, request):
            return Response(
                {"detail": "Not found."}, status=drf_status.HTTP_404_NOT_FOUND
            )
        payload = identity_services.build_identity_summary(
            ct, oid, viewer=request.user
        )
        return Response(payload)


class IdentityCandidateViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = IdentityResolutionCandidate.objects.select_related(
        "left_content_type", "right_content_type"
    ).order_by("-created_at")
    serializer_class = IdentityResolutionCandidateSerializer

    def get_permissions(self):
        return [permissions.IsAuthenticated(), IsReviewerOrAdmin()]

    def get_queryset(self):
        qs = super().get_queryset()
        st = self.request.query_params.get("status")
        if st:
            qs = qs.filter(status=st)
        return qs

    @action(detail=True, methods=["post"], url_path="resolve")
    def resolve(self, request, pk=None):
        candidate = self.get_object()
        ser = ResolveCandidateRequestSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        tid = data.get("target_cluster_id")
        cand, created_ids = identity_services.resolve_identity_candidate(
            actor=request.user,
            candidate=candidate,
            resolution=data["resolution"],
            notes=data.get("notes") or "",
            target_cluster_id=tid,
        )
        return Response(
            {
                "candidate": IdentityResolutionCandidateSerializer(cand).data,
                "created_assertion_ids": [str(x) for x in created_ids],
            }
        )


class AssertionAwareStructureViewSet(ContributionFlowMixin, viewsets.ModelViewSet):
    """Structure ViewSet that uses assertion-aware serializer for writes."""

    queryset = ArchitecturalStructure.objects.all()

    def get_serializer_class(self):
        if self.action in ("create", "update", "partial_update"):
            return AssertionAwareStructureSerializer
        # For list/retrieve, also return the assertion-aware serializer
        # so assertions are included in the response
        return AssertionAwareStructureSerializer


class AssertionAwareRitualViewSet(ContributionFlowMixin, viewsets.ModelViewSet):
    """Ritual ViewSet with assertion support."""

    queryset = RitualEvent.objects.all()

    def get_serializer_class(self):
        return AssertionAwareRitualSerializer


class AssertionAwareDeityViewSet(ContributionFlowMixin, viewsets.ModelViewSet):
    """Deity ViewSet with assertion support."""

    queryset = Deity.objects.all()

    def get_serializer_class(self):
        return AssertionAwareDeitySerializer


class AssertionAwareGuthiViewSet(ContributionFlowMixin, viewsets.ModelViewSet):
    """Guthi ViewSet with assertion support."""

    queryset = Guthi.objects.all()

    def get_serializer_class(self):
        return AssertionAwareGuthiSerializer


#################################################################

from apps.cidoc_data.models import (
    ArchitecturalStructure,
    Deity,
    Event,
    Festival,
    Guthi,
    Location,
    Monument,
    Person,
    RitualEvent,
    Tradition,
)
from apps.cidoc_data.serializers import (
    ArchitecturalStructureSerializer,
    DeitySerializer,
    EventSerializer,
    FestivalSerializer,
    GuthiSerializer,
    LocationSerializer,
    MonumentSerializer,
    PersonSerializer,
    RitualEventSerializer,
    TraditionSerializer,
)
from apps.cidoc_data.discovery import (
    DISCOVERY_TYPE_MAP,
    discovery_record_name,
    discovery_row,
    discovery_summary,
    filtered_discovery_queryset,
)
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from . import openapi_public as oapi


@extend_schema(
    summary="Search all categories",
    parameters=oapi.SEARCH_PARAMS,
    responses={
        200: inline_serializer(
            "PublicSearchResponse",
            {
                "persons": PersonSerializer(many=True),
                "locations": LocationSerializer(many=True),
                "events": EventSerializer(many=True),
                "traditions": TraditionSerializer(many=True),
                "deities": DeitySerializer(many=True),
                "guthis": GuthiSerializer(many=True),
                "structures": ArchitecturalStructureSerializer(many=True),
                "rituals": RitualEventSerializer(many=True),
                "festivals": FestivalSerializer(many=True),
                "monuments": MonumentSerializer(many=True),
            },
        ),
        400: oapi.PublicError,
    },
)
@api_view(["GET"])
def universal_search(request):
    """Cross-model search.

    Visibility matches the detail endpoints (published catalog, plus the
    caller's own rows, plus everything for staff). Without this the view is
    anonymous and ungated, so pending and rejected records were searchable.
    """
    from apps.cidoc_data.list_visibility import apply_cidoc_retrieve_visibility

    q = request.GET.get("q", "").strip()

    if not q:
        return Response({"error": "Query parameter 'q' is required."}, status=400)

    search_map = {
        "persons": {
            "model": Person,
            "fields": ["name", "aliases", "occupation"],
            "serializer": PersonSerializer,
        },
        "locations": {
            "model": Location,
            "fields": ["name", "description"],
            "serializer": LocationSerializer,
        },
        "events": {
            "model": Event,
            "fields": ["name", "description"],
            "serializer": EventSerializer,
        },
        "traditions": {
            "model": Tradition,
            "fields": ["name", "description"],
            "serializer": TraditionSerializer,
        },
        "deities": {
            "model": Deity,
            "fields": ["name", "alternate_names", "religious_tradition"],
            "serializer": DeitySerializer,
        },
        "guthis": {
            "model": Guthi,
            "fields": ["name", "description"],
            "serializer": GuthiSerializer,
        },
        "structures": {
            "model": ArchitecturalStructure,
            "fields": ["name", "description", "location_name"],
            "serializer": ArchitecturalStructureSerializer,
        },
        "rituals": {
            "model": RitualEvent,
            "fields": ["name", "description"],
            "serializer": RitualEventSerializer,
        },
        "festivals": {
            "model": Festival,
            "fields": ["name", "description"],
            "serializer": FestivalSerializer,
        },
        "monuments": {
            "model": Monument,
            "fields": ["name", "description"],
            "serializer": MonumentSerializer,
        },
    }

    from apps.cidoc_data.public_catalog import KIND_BY_MODEL as catalog_kinds
    from apps.search import services as search_services

    results = {}

    for key, cfg in search_map.items():
        model = cfg["model"]
        serializer_class = cfg["serializer"]
        fields = cfg["fields"]

        # Build OR query across all fields
        q_filter = Q()
        for field in fields:
            q_filter |= Q(**{f"{field}__icontains": q})
        # Typos and aliases for the catalog kinds, from the search index. The
        # ids are published records only; visibility is still applied below.
        indexed_kind = catalog_kinds.get(model)
        if indexed_kind is not None:
            ids = search_services.matching_ids(indexed_kind.key, q)
            if ids:
                q_filter |= Q(pk__in=ids)

        queryset = apply_cidoc_retrieve_visibility(
            model.objects.filter(q_filter), request
        ).distinct()
        results[key] = serializer_class(queryset, many=True).data

    return Response(results)


DISCOVERY_DEFAULT_PAGE_SIZE = 100
DISCOVERY_MAX_PAGE_SIZE = 100
FEATURED_DEFAULT_LIMIT = 6
FEATURED_MAX_LIMIT = 24


def _page_url(request, page: int):
    params = request.GET.copy()
    params["page"] = str(page)
    return request.build_absolute_uri(f"{request.path}?{params.urlencode()}")


@extend_schema(
    summary="Paginated discovery of published records",
    parameters=oapi.DISCOVERY_PARAMS,
    responses={200: oapi.PublicDiscoveryResponse, 400: oapi.PublicError},
)
@api_view(["GET"])
@permission_classes([AllowAny])
def public_discovery(request):
    """
    Public faceted discovery for the marketing site (published records only).
    Query params:
      - type: monuments | festivals | deities | persons | guthis | rituals (default persons)
      - q: optional search string (empty = recent records)
      - page: 1-based page number (default 1; values below 1 are clamped to 1;
        a page past the end returns empty results, not an error)
      - page_size: rows per page (default 100, max 100)
    """
    type_key = (request.GET.get("type") or "persons").strip()
    q = request.GET.get("q", "")

    if type_key not in DISCOVERY_TYPE_MAP:
        return Response(
            {"error": f"Unknown type '{type_key}'."},
            status=400,
        )

    try:
        page = int(request.GET.get("page") or 1)
        page_size = int(request.GET.get("page_size") or DISCOVERY_DEFAULT_PAGE_SIZE)
    except ValueError:
        return Response(
            {"error": "page and page_size must be integers."},
            status=400,
        )
    page = max(1, page)
    page_size = min(max(1, page_size), DISCOVERY_MAX_PAGE_SIZE)

    counts = {}
    for key, (model, fields) in DISCOVERY_TYPE_MAP.items():
        counts[key] = filtered_discovery_queryset(model, fields, q).count()

    total = counts[type_key]
    total_pages = max(1, -(-total // page_size))
    model, fields = DISCOVERY_TYPE_MAP[type_key]
    offset = (page - 1) * page_size
    if offset >= total:
        # Past the end: never hand an oversized OFFSET to the database.
        results = []
    else:
        qs = filtered_discovery_queryset(model, fields, q)[offset : offset + page_size]
        results = [discovery_row(obj, type_key) for obj in qs]

    return Response(
        {
            "q": q.strip(),
            "type": type_key,
            "counts": counts,
            "results": results,
            "page": page,
            "page_size": page_size,
            "total": total,
            "total_pages": total_pages,
            "next": _page_url(request, page + 1) if page < total_pages else None,
            "previous": (
                _page_url(request, min(page - 1, total_pages))
                if page > 1 and total > 0
                else None
            ),
        }
    )


@extend_schema(
    summary="Most recent published records",
    parameters=oapi.FEATURED_PARAMS,
    responses={200: oapi.PublicFeaturedResponse, 400: oapi.PublicError},
)
@api_view(["GET"])
@permission_classes([AllowAny])
def public_featured(request):
    """
    Most recently added published records across categories, newest first.
    Uses the same publication gate as discovery (filtered_discovery_queryset).
    Query params:
      - type: optional single category (same keys as discovery); default all
      - limit: max rows (default 6, max 24)
    """
    type_key = (request.GET.get("type") or "").strip()
    if type_key and type_key not in DISCOVERY_TYPE_MAP:
        return Response({"error": f"Unknown type '{type_key}'."}, status=400)
    try:
        limit = int(request.GET.get("limit") or FEATURED_DEFAULT_LIMIT)
    except ValueError:
        return Response({"error": "limit must be an integer."}, status=400)
    limit = min(max(1, limit), FEATURED_MAX_LIMIT)

    keys = [type_key] if type_key else list(DISCOVERY_TYPE_MAP)
    candidates = []
    for key in keys:
        model, fields = DISCOVERY_TYPE_MAP[key]
        qs = filtered_discovery_queryset(model, fields, "").order_by(
            "-created_at", "-id"
        )[:limit]
        candidates.extend((obj.created_at, key, obj) for obj in qs)
    candidates.sort(key=lambda c: c[0], reverse=True)

    return Response(
        {
            "type": type_key,
            "limit": limit,
            "results": [discovery_row(obj, key) for _, key, obj in candidates[:limit]],
        }
    )


def _field_reference_q(field_name: str, entity_id_str: str, multivalued: bool) -> Q:
    """Match stored relation value: exact id or comma-separated list of ids."""
    sid = str(entity_id_str).strip()
    if not sid:
        return Q(pk__in=[])
    if not multivalued:
        return Q(**{field_name: sid})
    q = Q(**{field_name: sid})
    q |= Q(**{f"{field_name}__startswith": f"{sid},"})
    q |= Q(**{f"{field_name}__endswith": f",{sid}"})
    q |= Q(**{f"{field_name}__contains": f",{sid},"})
    return q


def _related_entity_row(instance):
    from apps.cidoc_data.relation_backrefs import (
        MODEL_ONTOLOGY_DOMAIN_KEY,
        REFERRED_GROUP_LABELS,
    )

    domain_key = MODEL_ONTOLOGY_DOMAIN_KEY[instance.__class__]
    return {
        "id": str(instance.pk),
        "domain_key": domain_key,
        "name": discovery_record_name(instance),
        "summary": discovery_summary(instance),
        "display_type": REFERRED_GROUP_LABELS.get(
            domain_key,
            instance.__class__.__name__,
        ),
    }


@extend_schema(
    summary="Records referencing a given record",
    parameters=oapi.RELATED_PARAMS,
    responses={200: oapi.PublicRelatedResponse, 400: oapi.PublicError},
)
@api_view(["GET"])
@permission_classes([AllowAny])
def related_entities(request):
    """
    Entities that reference the given entity via ontology relation fields (reverse lookup).

    Query params:
      - domain: ontology key of the entity being viewed (e.g. source, deity, person)
      - id: primary key of that entity (string; matches stored relation values)
      - page: page number (default 1), applied per group
      - page_size: max items per group (default 10, max 50)
      - group: optional ontology key of the *referring* type (e.g. syncretism) to
        return only that bucket (for load-more per section)

    Groups with zero visible records are omitted. If the viewed entity itself is
    not visible to the caller (pending, rejected, non-public tier, unknown), the
    response is empty rather than revealing its referrers.
    """
    from collections import defaultdict

    from apps.cidoc_data.list_visibility import apply_cidoc_retrieve_visibility
    from apps.cidoc_data.relation_backrefs import (
        CIDOC_RELATION_BACKREFS,
        DOMAIN_KEY_TO_TARGET_MODEL,
        MODEL_ONTOLOGY_DOMAIN_KEY,
        REFERRED_GROUP_LABELS,
        entityref_reverse_ids_by_referrer_model,
    )

    domain = (request.query_params.get("domain") or "").strip()
    raw_id = (request.query_params.get("id") or "").strip()
    group_filter = (request.query_params.get("group") or "").strip()

    if not domain or not raw_id:
        return Response(
            {"error": "Query parameters 'domain' and 'id' are required."},
            status=drf_status.HTTP_400_BAD_REQUEST,
        )

    valid_referrer_keys = set(MODEL_ONTOLOGY_DOMAIN_KEY.values())
    if group_filter and group_filter not in valid_referrer_keys:
        return Response(
            {"error": f"Unknown group '{group_filter}'."},
            status=drf_status.HTTP_400_BAD_REQUEST,
        )

    try:
        page = int(request.query_params.get("page") or 1)
        page_size = int(request.query_params.get("page_size") or 10)
    except ValueError:
        return Response(
            {"error": "page and page_size must be integers."},
            status=drf_status.HTTP_400_BAD_REQUEST,
        )
    page = max(1, page)
    page_size = min(max(1, page_size), 50)

    # A target the caller cannot see must not reveal who refers to it.
    target_model = DOMAIN_KEY_TO_TARGET_MODEL.get(domain)
    if target_model is not None:
        try:
            target_visible = apply_cidoc_retrieve_visibility(
                target_model.objects.filter(pk=raw_id), request
            ).exists()
        except (ValueError, TypeError):
            target_visible = False
        if not target_visible:
            return Response(
                {
                    "domain": domain,
                    "entity_id": raw_id,
                    "page": page,
                    "page_size": page_size,
                    "group": group_filter or None,
                    "total_related": 0,
                    "groups": [],
                }
            )

    entries_by_model = defaultdict(list)
    for model_cls, field_name, multivalued, ref_domain in CIDOC_RELATION_BACKREFS:
        if ref_domain != domain:
            continue
        entries_by_model[model_cls].append((field_name, multivalued))

    er_by_model = entityref_reverse_ids_by_referrer_model(domain=domain, raw_id=raw_id)
    combined_models = sorted(
        set(entries_by_model.keys()) | set(er_by_model.keys()),
        key=lambda m: MODEL_ONTOLOGY_DOMAIN_KEY[m],
    )

    groups_out = []
    total_related = 0

    for model_cls in combined_models:
        domain_key = MODEL_ONTOLOGY_DOMAIN_KEY[model_cls]
        if group_filter and domain_key != group_filter:
            continue

        q_parts: list[Q] = []
        for field_name, multivalued in entries_by_model.get(model_cls, []):
            q_parts.append(_field_reference_q(field_name, raw_id, multivalued))
        extra_ids = er_by_model.get(model_cls) or []
        if extra_ids:
            q_parts.append(Q(pk__in=extra_ids))
        if not q_parts:
            continue
        q_total = q_parts[0]
        for q in q_parts[1:]:
            q_total |= q

        qs = apply_cidoc_retrieve_visibility(
            model_cls.objects.filter(q_total), request
        ).order_by("-id")
        total = qs.count()
        if total == 0:
            continue
        total_related += total
        start = (page - 1) * page_size
        if start >= total:
            rows = []
        else:
            rows = [_related_entity_row(obj) for obj in qs[start : start + page_size]]
        groups_out.append(
            {
                "domain_key": domain_key,
                "display_type": REFERRED_GROUP_LABELS.get(
                    domain_key,
                    model_cls.__name__,
                ),
                "count": total,
                "page": page,
                "page_size": page_size,
                "has_more": start + page_size < total,
                "results": rows,
            }
        )

    return Response(
        {
            "domain": domain,
            "entity_id": raw_id,
            "page": page,
            "page_size": page_size,
            "group": group_filter or None,
            "total_related": total_related,
            "groups": groups_out,
        }
    )


###############################################################


# --- User ViewSet ---
# class UserViewSet(viewsets.ModelViewSet):
#     queryset = User.objects.all()
#     serializer_class = UserSerializer

# --- Main models ViewSets ---


# class ArtifactViewSet(viewsets.ModelViewSet):
#     queryset = Artifact.objects.all()
#     serializer_class = ArtifactSerializer


# # --- Revision ViewSets ---
# class HistoricalPeriodRevisionViewSet(viewsets.ModelViewSet):
#     queryset = HistoricalPeriodRevision.objects.all()
#     serializer_class = HistoricalPeriodRevisionSerializer

# class LocationRevisionViewSet(viewsets.ModelViewSet):
#     queryset = LocationRevision.objects.all()
#     serializer_class = LocationRevisionSerializer


# class ArtifactRevisionViewSet(viewsets.ModelViewSet):
#     queryset = ArtifactRevision.objects.all()
#     serializer_class = ArtifactRevisionSerializer

# class EventRevisionViewSet(viewsets.ModelViewSet):
#     queryset = EventRevision.objects.all()
#     serializer_class = EventRevisionSerializer

# class TraditionRevisionViewSet(viewsets.ModelViewSet):
#     queryset = TraditionRevision.objects.all()
#     serializer_class = TraditionRevisionSerializer

# class SourceRevisionViewSet(viewsets.ModelViewSet):
#     queryset = SourceRevision.objects.all()
#     serializer_class = SourceRevisionSerializer

# # --- Activity and Comment ViewSets ---
# class ActivityViewSet(viewsets.ModelViewSet):
#     queryset = Activity.objects.all()
#     serializer_class = ActivitySerializer

# # Generate generic comment viewsets
# def create_comment_viewset(model, serializer):
#     class CommentViewSet(viewsets.ModelViewSet):
#         queryset = model.objects.all()
#         serializer_class = serializer
#     return CommentViewSet

# HistoricalPeriodCommentViewSet = create_comment_viewset(HistoricalPeriodComment, HistoricalPeriodCommentSerializer)
# LocationCommentViewSet = create_comment_viewset(LocationComment, LocationCommentSerializer)
# PersonCommentViewSet = create_comment_viewset(PersonComment, PersonCommentSerializer)
# ArtifactCommentViewSet = create_comment_viewset(ArtifactComment, ArtifactCommentSerializer)
# EventCommentViewSet = create_comment_viewset(EventComment, EventCommentSerializer)
# TraditionCommentViewSet = create_comment_viewset(TraditionComment, TraditionCommentSerializer)
# SourceCommentViewSet = create_comment_viewset(SourceComment, SourceCommentSerializer)

# HistoricalPeriodRevisionCommentViewSet = create_comment_viewset(HistoricalPeriodRevisionComment, HistoricalPeriodRevisionCommentSerializer)
# LocationRevisionCommentViewSet = create_comment_viewset(LocationRevisionComment, LocationRevisionCommentSerializer)
# PersonRevisionCommentViewSet = create_comment_viewset(PersonRevisionComment, PersonRevisionCommentSerializer)
# ArtifactRevisionCommentViewSet = create_comment_viewset(ArtifactRevisionComment, ArtifactRevisionCommentSerializer)
# EventRevisionCommentViewSet = create_comment_viewset(EventRevisionComment, EventRevisionCommentSerializer)
# TraditionRevisionCommentViewSet = create_comment_viewset(TraditionRevisionComment, TraditionRevisionCommentSerializer)
# SourceRevisionCommentViewSet = create_comment_viewset(SourceRevisionComment, SourceRevisionCommentSerializer)

# # --- Notification ViewSet ---
# class NotificationForUserViewSet(viewsets.ModelViewSet):
#     queryset = NotificationForUser.objects.all()
#     serializer_class = NotificationForUserSerializer


class OntologySchemaRegistryView(APIView):
    """
    Effective ontology registry (classes + enums) for schema-driven UI.
    GET /api/v1/cidoc/schema/registry/

    Public read: no authentication required (same payload is shipped in
    registry.generated.*; optional Bearer is accepted but not required).
    """

    permission_classes = [permissions.AllowAny]

    def get(self, request, *args, **kwargs):
        from apps.cidoc_data.linkml_loader import get_effective_registry_payload
        from apps.cidoc_data.models import SchemaRegistry

        prefer_fresh = (
            request.query_params.get("fresh") == "1"
            or getattr(settings, "DEBUG", False)
            or getattr(settings, "HERITAGEGRAPH_SCHEMA_REGISTRY_PREFER_FRESH", False)
            or os.environ.get("HERITAGEGRAPH_SCHEMA_REGISTRY_PREFER_FRESH", "").lower()
            in ("1", "true", "yes")
        )

        payload: dict
        source = "cache"
        if prefer_fresh:
            try:
                payload = dict(get_effective_registry_payload(tenant=None))
                source = "yaml"
            except Exception:
                row = SchemaRegistry.objects.order_by("-created_at").first()
                if row and row.registry_json:
                    payload = dict(row.registry_json)
                    source = "cache"
                else:
                    return Response(
                        {
                            "error": "Schema unavailable and no last-known-good cache exists."
                        },
                        status=drf_status.HTTP_503_SERVICE_UNAVAILABLE,
                    )
        else:
            row = SchemaRegistry.objects.order_by("-created_at").first()
            if row and row.registry_json:
                payload = dict(row.registry_json)
                source = "cache"
            else:
                try:
                    payload = dict(get_effective_registry_payload(tenant=None))
                    source = "yaml"
                except Exception:
                    return Response(
                        {
                            "error": "Schema unavailable and no last-known-good cache exists."
                        },
                        status=drf_status.HTTP_503_SERVICE_UNAVAILABLE,
                    )
        version = payload["schema_version"]
        etag = f'"{version}"'
        inm = request.headers.get("If-None-Match")
        if inm and inm == etag:
            resp = Response(status=304)
            resp["ETag"] = etag
            resp["X-HG-Schema-Source"] = source
            patch_cache_control(
                resp,
                private=True,
                max_age=getattr(settings, "HERITAGEGRAPH_SCHEMA_CACHE_TTL", 60),
            )
            return resp

        resp = Response(payload)
        resp["ETag"] = etag
        resp["X-HG-Schema-Source"] = source
        patch_cache_control(
            resp,
            private=True,
            max_age=getattr(settings, "HERITAGEGRAPH_SCHEMA_CACHE_TTL", 60),
        )
        return resp


class SparqlProxyView(APIView):
    """
    Read-only SPARQL proxy to RDF_ENDPOINT_URL.
    GET …/sparql/?query=SELECT …

    If RDF_ENDPOINT_URL is not configured, fallback to a local on-disk Oxigraph
    store at `oxigraph_db/` using `pyoxigraph`.
    """

    permission_classes = [permissions.AllowAny]

    def get(self, request, *args, **kwargs):
        import requests
        from apps.cidoc_data.rdf_signals import is_readonly_sparql_query
        from apps.graph.optional_services import rdf_not_configured_response

        unavailable = rdf_not_configured_response()
        if unavailable is not None:
            return unavailable

        q = (
            request.query_params.get("query") or request.query_params.get("q") or ""
        ).strip()
        if not q:
            return Response(
                {"error": "Missing query parameter `query` or `q`."},
                status=drf_status.HTTP_400_BAD_REQUEST,
            )
        if not is_readonly_sparql_query(q):
            return Response(
                {
                    "error": "Only read-only SPARQL (SELECT / ASK / CONSTRUCT / DESCRIBE) is allowed."
                },
                status=drf_status.HTTP_400_BAD_REQUEST,
            )
        # Same CARE tier filter as the public /sparql proxy: this route used to
        # forward the raw query, bypassing it.
        from apps.graph.sparql_proxy import (
            _TIER_FILTERS,
            _inject_care_filters,
            _resolve_user_tier,
        )

        q = _inject_care_filters(
            q,
            _TIER_FILTERS.get(
                _resolve_user_tier(request), ("sensitive_indigenous", "community_only")
            ),
        )
        endpoint = (
            getattr(settings, "RDF_QUERY_URL", "").strip()
            or getattr(settings, "RDF_ENDPOINT_URL", "").strip()
        )
        if not endpoint:
            try:
                from pyoxigraph import Store
            except ImportError:
                return Response(
                    {
                        "error": "RDF endpoint not configured (RDF_ENDPOINT_URL) and local Oxigraph is unavailable (pyoxigraph not installed)."
                    },
                    status=drf_status.HTTP_503_SERVICE_UNAVAILABLE,
                )

            try:
                store_path = getattr(settings, "OXIGRAPH_STORE_PATH", "oxigraph_db")
                store = Store(store_path)
                result = store.query(q)
            except Exception as exc:
                return Response(
                    {"error": f"Local Oxigraph query failed: {exc}"},
                    status=drf_status.HTTP_502_BAD_GATEWAY,
                )

            try:
                # pyoxigraph 0.5.x: index each QuerySolution by the result's
                # Variable objects (dict(row) is unsupported); emit SPARQL-JSON.
                variables = list(getattr(result, "variables", []) or [])
                var_names = [getattr(v, "value", str(v).lstrip("?")) for v in variables]
                bindings = []
                for sol in result:
                    binding = {}
                    for var, name in zip(variables, var_names):
                        term = sol[var]
                        if term is None:
                            continue
                        is_uri = type(term).__name__ == "NamedNode"
                        binding[name] = {
                            "type": "uri" if is_uri else "literal",
                            "value": getattr(term, "value", str(term)),
                        }
                    bindings.append(binding)
                response_payload = {
                    "head": {"vars": var_names},
                    "results": {"bindings": bindings},
                }
            except Exception:
                response_payload = {"result": str(result)}

            resp = Response(response_payload)
            resp["X-HG-SPARQL-Source"] = "local-oxigraph"
            return resp
        try:
            r = requests.get(
                endpoint,
                params={"query": q},
                headers={
                    "Accept": "application/sparql-results+json, application/json;q=0.9, */*;q=0.1",
                },
                timeout=60,
            )
            r.raise_for_status()
        except Exception as exc:
            return Response({"error": str(exc)}, status=drf_status.HTTP_502_BAD_GATEWAY)
        ct = (r.headers.get("Content-Type") or "").lower()
        if "json" in ct:
            try:
                resp = Response(r.json())
                resp["X-HG-SPARQL-Source"] = "remote-endpoint"
                return resp
            except Exception:
                return Response({"result": r.text})
        resp = Response({"result": r.text})
        resp["X-HG-SPARQL-Source"] = "remote-endpoint"
        return resp


class AssistSuggestFieldView(APIView):
    """
    POST /cidoc/assist/suggest-field/
    Body: { "ontology_class": "structure", "field_key": "...", "partial_payload": { ... } }
    """

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, *args, **kwargs):
        try:
            from anthropic import Anthropic
        except ImportError:
            return Response(
                {"error": "anthropic package is not installed."},
                status=drf_status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        from apps.cidoc_data.linkml_loader import get_effective_registry_payload

        class_key = (request.data.get("ontology_class") or "").strip()
        field_key = (request.data.get("field_key") or "").strip()
        partial = request.data.get("partial_payload") or {}
        if not class_key or not field_key:
            return Response(
                {"error": "ontology_class and field_key are required."},
                status=drf_status.HTTP_400_BAD_REQUEST,
            )

        api_key = (
            getattr(settings, "ANTHROPIC_API_KEY", None)
            or os.environ.get("ANTHROPIC_API_KEY", "")
            or ""
        ).strip()
        if not api_key:
            return Response(
                {"error": "LLM assist is not configured (ANTHROPIC_API_KEY)."},
                status=drf_status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        registry = get_effective_registry_payload()
        cls = (registry.get("classes") or {}).get(class_key) or {}
        fields = cls.get("fields") or []
        field = next((f for f in fields if f.get("key") == field_key), None)
        if not field:
            return Response(
                {"error": f"Unknown field {field_key!r} for class {class_key!r}."},
                status=drf_status.HTTP_400_BAD_REQUEST,
            )

        partial_json = json.dumps(partial, default=str)[:8000]
        prompt = (
            f"Suggest the single best value for heritage metadata field {field_key!r} "
            f"(label: {field.get('label')!r}, type: {field.get('type')!r}) "
            f"for ontology class {class_key!r}.\n"
            f"Partial form state (JSON):\n{partial_json}\n\n"
            'Respond with JSON only: {"suggestion": "...", "confidence": 0.0-1, "rationale": "..."}'
        )
        client = Anthropic(api_key=api_key)
        model = getattr(settings, "ANTHROPIC_OCR_MODEL", "claude-3-5-sonnet-20241022")
        msg = client.messages.create(
            model=model,
            max_tokens=512,
            messages=[{"role": "user", "content": prompt}],
        )
        raw = "".join(getattr(b, "text", "") for b in msg.content).strip()
        if raw.startswith("```"):
            raw = re.sub(r"^```[a-zA-Z]*\n?", "", raw)
            raw = re.sub(r"\n?```$", "", raw).strip()
        try:
            data = json.loads(raw)
        except json.JSONDecodeError:
            return Response(
                {"error": "Model returned non-JSON.", "raw": raw[:2000]},
                status=drf_status.HTTP_502_BAD_GATEWAY,
            )
        return Response(data)


# --- Map router resource segment → (Django model, serializer) for revert ---
_CIDOC_REVERT_MAP = {
    "historical_periods": (HistoricalPeriod, HistoricalPeriodSerializer),
    "locations": (Location, LocationSerializer),
    "persons": (Person, PersonSerializer),
    "events": (Event, EventSerializer),
    "traditions": (Tradition, TraditionSerializer),
    "sources": (Source, SourceSerializer),
    "deities": (Deity, DeitySerializer),
    "guthis": (Guthi, GuthiSerializer),
    "structures": (ArchitecturalStructure, ArchitecturalStructureSerializer),
    "rituals": (RitualEvent, RitualEventSerializer),
    "festivals": (Festival, FestivalSerializer),
    "iconographic_objects": (IconographicObject, IconographicObjectSerializer),
    "monuments": (Monument, MonumentSerializer),
    "objects": (HeritageObject, HeritageObjectSerializer),
    "manuscripts": (Manuscript, ManuscriptSerializer),
    "documents": (Document, DocumentSerializer),
    "kumari_tenures": (KumariTenure, KumariTenureSerializer),
    "kumari_selections": (KumariSelection, KumariSelectionSerializer),
    "kumari_retirements": (KumariRetirement, KumariRetirementSerializer),
    "syncretic_relationships": (SyncreticRelationship, SyncreticRelationshipSerializer),
    "caste_groups": (CasteGroup, CasteGroupSerializer),
    "calendar_systems": (CalendarSystem, CalendarSystemSerializer),
}


def _parse_cidoc_primary_key(raw: str):
    import uuid as _uuid

    s = (raw or "").strip()
    try:
        return int(s, 10)
    except ValueError:
        pass
    try:
        return _uuid.UUID(s)
    except Exception:
        return None


def _find_revision_snapshot(*, model_cls, cidoc_pk, revision_number: int):
    from apps.heritage_data.models import Revision

    model_name = model_cls.__name__
    cidoc_s = str(cidoc_pk)
    qs = (
        Revision.objects.filter(revision_number=int(revision_number))
        .select_related("entity", "created_by")
        .order_by("-created_at")
    )
    for rev in qs:
        data = rev.data or {}
        if data.get("_cidoc_model") != model_name:
            continue
        rid = data.get("_cidoc_id")
        if rid is None:
            continue
        if str(rid) == cidoc_s:
            return rev
    return None


class CidocRevertView(APIView):
    """
    POST /api/v1/cidoc/<resource>/<pk>/revert/
    Body: { "revision_number": <int> }
    Re-applies a stored Revision JSON snapshot onto the CIDOC row (after registry validation).
    """

    permission_classes = [permissions.IsAuthenticated, IsReviewerOrAdmin]

    def post(self, request, resource, pk, *args, **kwargs):
        from apps.heritage_data.models import Activity, Revision
        from apps.heritage_data.serializers import RevisionSerializer

        pair = _CIDOC_REVERT_MAP.get((resource or "").strip())
        if not pair:
            return Response(
                {"error": f"Unknown CIDOC resource {resource!r}."},
                status=drf_status.HTTP_404_NOT_FOUND,
            )
        model_cls, serializer_cls = pair
        parsed_pk = _parse_cidoc_primary_key(pk)
        if parsed_pk is None:
            return Response(
                {"error": "Invalid primary key."},
                status=drf_status.HTTP_400_BAD_REQUEST,
            )

        rev_num = request.data.get("revision_number")
        try:
            rev_num = int(rev_num)
        except (TypeError, ValueError):
            return Response(
                {"error": "revision_number (int) is required."},
                status=drf_status.HTTP_400_BAD_REQUEST,
            )

        try:
            instance = model_cls.objects.get(pk=parsed_pk)
        except model_cls.DoesNotExist:
            return Response(
                {"error": "Record not found."}, status=drf_status.HTTP_404_NOT_FOUND
            )

        target_rev = _find_revision_snapshot(
            model_cls=model_cls, cidoc_pk=parsed_pk, revision_number=rev_num
        )
        if target_rev is None:
            return Response(
                {"error": "No matching revision snapshot for this record."},
                status=drf_status.HTTP_404_NOT_FOUND,
            )

        raw_data = dict(target_rev.data or {})
        serializer_probe = serializer_cls(
            instance=instance,
            context={"request": request},
        )
        allowed = {
            name
            for name, field in serializer_probe.fields.items()
            if not getattr(field, "read_only", False)
        }
        cleaned = {
            k: v
            for k, v in raw_data.items()
            if not str(k).startswith("_") and k in allowed
        }

        serializer = serializer_cls(
            instance,
            data=cleaned,
            partial=True,
            context={"request": request},
        )
        serializer.is_valid(raise_exception=True)

        mixin = ContributionFlowMixin()
        mixin.request = request
        mixin.queryset = model_cls.objects.all()
        ContributionFlowMixin._validate_registry_payload(
            mixin, serializer, instance=instance
        )
        serializer.save()

        entity = target_rev.entity
        latest = (
            Revision.objects.filter(entity=entity).order_by("-revision_number").first()
        )
        next_num = (latest.revision_number + 1) if latest else 1
        new_data = coerce_for_jsonschema(serializer.data)
        new_data["_cidoc_model"] = model_cls.__name__
        new_data["_cidoc_id"] = coerce_for_jsonschema(instance.pk)
        new_rev = Revision.objects.create(
            entity=entity,
            data=new_data,
            revision_number=next_num,
            created_by=request.user,
        )
        entity.current_revision = new_rev
        entity.save(update_fields=["current_revision"])

        Activity.objects.create(
            entity=entity,
            user=request.user,
            activity_type="revised",
            comment=(
                f"CIDOC revert: reapplied snapshot from revision {rev_num} "
                f"onto {model_cls.__name__} pk={instance.pk}."
            ),
        )

        return Response(
            {
                "ok": True,
                "cultural_entity_id": str(entity.entity_id),
                "new_revision": RevisionSerializer(new_rev).data,
            },
            status=drf_status.HTTP_200_OK,
        )
