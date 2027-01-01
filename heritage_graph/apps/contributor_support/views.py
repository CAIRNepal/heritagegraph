from __future__ import annotations

from apps.cidoc_data.models import Festival, RitualEvent
from apps.cidoc_data.publication_policy import is_published_for_rdf
from apps.heritage_data import contributor_terms
from apps.heritage_data.models import CulturalEntity
from apps.heritage_data.permissions import scope_entities_for_user
from apps.heritage_data.record_photos import PhotoRejected, parse_meta
from django.contrib.contenttypes.models import ContentType
from django.db.models import Q
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils.cache import patch_cache_control, patch_vary_headers
from rest_framework import permissions, status
from rest_framework.exceptions import ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from . import privacy, services
from .models import FieldNote, Inscription, OralAccount, Sighting, SupportPhoto
from .permissions import (
    CanChangeVisibility,
    CanReadRecord,
    CanSeePhoto,
    IsAccountKeeper,
    IsNoteOwnerOrReviewer,
    IsNotOwnSubmission,
    IsRecordOwnerOrReviewer,
    IsReviewer,
    observance_is_public,
)
from .serializers import (
    FieldNoteSerializer,
    InscriptionSerializer,
    OralAccountSerializer,
    SightingSerializer,
    VisibilityChangeSerializer,
    public_oral_account,
)

OBSERVANCES = {"festival": Festival, "ritual": RitualEvent}
MAX_ROWS = 100


class SupportView(APIView):
    """Responses depend on who asks, so no shared cache may keep them."""

    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def handle_exception(self, exc):
        if isinstance(exc, PhotoRejected):
            return Response(exc.errors, status=status.HTTP_400_BAD_REQUEST)
        return super().handle_exception(exc)

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        patch_cache_control(response, private=True, max_age=0, must_revalidate=True)
        patch_vary_headers(response, ["Authorization", "Cookie"])
        return response

    def entity(self, entity_id):
        entity = get_object_or_404(CulturalEntity, pk=entity_id)
        # A record the viewer may not open does not exist for them.
        if not CanReadRecord().has_object_permission(self.request, self, entity):
            if not self.request.user.is_authenticated:
                self.permission_denied(self.request)
            from django.http import Http404

            raise Http404
        return entity


class ByMethod(SupportView):
    """Reading is open (and filtered); writing uses ``write_permissions``."""

    write_permissions = [permissions.IsAuthenticated]

    def get_permissions(self):
        if self.request.method in permissions.SAFE_METHODS:
            return [permissions.AllowAny()]
        return [cls() for cls in self.write_permissions]


# ── visibility (feature 15) ──────────────────────────────────────────────


class VisibilityView(SupportView):
    permission_classes = [CanChangeVisibility]

    def _state(self, request, entity):
        tier = privacy.effective_tier(entity)
        row = entity.visibility_choices.order_by("-created_at").first()
        name = next(
            (k for k, t in privacy.VISIBILITY.items() if t == tier), "restricted"
        )
        return {
            "visibility": name,
            "access_tier": tier,
            "reason": row.reason if row else "",
            "can_loosen": privacy.is_reviewer(request.user),
            "record_name": entity.name,
        }

    def get(self, request, entity_id):
        entity = get_object_or_404(CulturalEntity, pk=entity_id)
        self.check_object_permissions(request, entity)
        return Response(self._state(request, entity))

    def post(self, request, entity_id):
        entity = get_object_or_404(CulturalEntity, pk=entity_id)
        self.check_object_permissions(request, entity)
        body = VisibilityChangeSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        services.set_visibility(
            entity,
            body.validated_data["visibility"],
            body.validated_data["reason"].strip(),
            request.user,
        )
        return Response(self._state(request, entity))


# ── oral accounts (features 8 and 10R) ───────────────────────────────────


class OralAccountsView(ByMethod):
    write_permissions = [IsRecordOwnerOrReviewer]

    def get(self, request, entity_id):
        entity = self.entity(entity_id)
        rows = entity.oral_accounts.all()
        if IsRecordOwnerOrReviewer().has_permission(request, self) and (
            IsRecordOwnerOrReviewer().has_object_permission(request, self, entity)
        ):
            data = OralAccountSerializer(rows, many=True).data
            return Response({"full": True, "results": data})
        # Public: only what was agreed for publication, on a public record, and
        # only as it stood when a reviewer accepted it.
        accepted = services.accepted_at(entity)
        public = (
            [
                public_oral_account(a)
                for a in rows.filter(agreed_to="publish", updated_at__lte=accepted)
            ]
            if accepted and privacy.record_is_public(entity)
            else []
        )
        return Response({"full": False, "results": public})

    def post(self, request, entity_id):
        entity = get_object_or_404(CulturalEntity, pk=entity_id)
        self.check_object_permissions(request, entity)
        contributor_terms.require_accepted(request.user)
        serializer = OralAccountSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save(entity=entity, created_by=request.user)
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class OralAccountDetailView(SupportView):
    permission_classes = [IsAccountKeeper]

    def _account(self, pk):
        account = get_object_or_404(OralAccount, pk=pk)
        self.check_object_permissions(self.request, account)
        return account

    def patch(self, request, pk):
        serializer = OralAccountSerializer(
            self._account(pk), data=request.data, partial=True
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    def delete(self, request, pk):
        self._account(pk).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


# ── photos with a new record (feature 2) ─────────────────────────────────


class RecordPhotosView(SupportView):
    permission_classes = [IsRecordOwnerOrReviewer]

    def _entity(self, entity_id):
        entity = get_object_or_404(CulturalEntity, pk=entity_id)
        self.check_object_permissions(self.request, entity)
        return entity

    def get(self, request, entity_id):
        from apps.heritage_data.record_photos import photo_review_entry

        entity = self._entity(entity_id)
        return Response(
            {
                "record_name": entity.name,
                "accepting": not entity.accepted_revision_id
                and entity.status in ("draft", "pending_review", "pending_revision")
                and privacy.record_of(entity) is not None,
                "results": [
                    photo_review_entry(a.media)
                    for a in entity.photo_attachments.select_related("media")
                ],
            }
        )

    def post(self, request, entity_id):
        entity = self._entity(entity_id)
        created = services.attach_record_photos(
            entity, request.FILES.getlist("file"), request.data, request.user
        )
        return Response(
            {"photos": [m.pk for m in created]}, status=status.HTTP_201_CREATED
        )


# ── inscriptions (feature 13) ────────────────────────────────────────────


class InscriptionsView(ByMethod):
    def get(self, request, entity_id):
        entity = self.entity(entity_id)
        rows = entity.inscriptions.select_related("created_by", "photo")
        keeper = request.user.is_authenticated and (
            IsRecordOwnerOrReviewer().has_object_permission(request, self, entity)
        )
        if not keeper:
            mine = (
                Q(created_by=request.user)
                if request.user.is_authenticated
                else Q(pk__in=[])
            )
            approved = (
                Q(status="approved")
                if privacy.record_is_public(entity)
                else Q(pk__in=[])
            )
            rows = rows.filter(mine | approved)
        return Response(
            {
                "record_name": entity.name,
                "can_review": privacy.is_reviewer(request.user),
                "results": InscriptionSerializer(rows, many=True).data,
            }
        )

    def post(self, request, entity_id):
        entity = self.entity(entity_id)
        contributor_terms.require_accepted(request.user)
        data = {k: request.data.get(k, "") for k in ("position", "script", "reading")}
        data["lines"] = (
            request.data.getlist("lines")
            if hasattr(request.data, "getlist")
            else request.data.get("lines", [])
        )
        serializer = InscriptionSerializer(data=data)
        serializer.is_valid(raise_exception=True)
        upload = request.FILES.get("file")
        if upload is None:
            raise ValidationError({"file": "Add a photo of the inscription."})
        meta = parse_meta(request.data, 1)[0]
        photo = services.save_support_photo(upload, request.user, meta)
        serializer.save(entity=entity, created_by=request.user, photo=photo)
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class ReviewMixin(SupportView):
    permission_classes = [IsReviewer, IsNotOwnSubmission]
    model = None
    serializer = None

    def post(self, request, pk):
        row = get_object_or_404(self.model, pk=pk)
        self.check_object_permissions(request, row)
        decision = request.data.get("decision")
        if decision not in ("approved", "rejected"):
            raise ValidationError({"decision": "Choose approved or rejected."})
        row.status = decision
        row.reviewed_by = request.user
        row.save(update_fields=["status", "reviewed_by", "updated_at"])
        return Response(self.serializer(row).data)


class InscriptionReviewView(ReviewMixin):
    model = Inscription
    serializer = InscriptionSerializer


# ── field notes (feature 10) ─────────────────────────────────────────────


class FieldNotesView(SupportView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        """The caller's own notes. Reviewers pass ``?all=1`` for open ones."""
        rows = FieldNote.objects.select_related("owner")
        if request.query_params.get("all") == "1" and IsReviewer().has_permission(
            request, self
        ):
            rows = rows.filter(entity__isnull=True)
        else:
            rows = rows.filter(owner=request.user)
        return Response(
            {
                "results": FieldNoteSerializer(rows[:MAX_ROWS], many=True).data,
                "can_review": privacy.is_reviewer(request.user),
            }
        )

    def post(self, request):
        serializer = FieldNoteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        values = serializer.validated_data
        exact = values.get("location_exact", False)
        latitude, longitude = services.blur(
            values.get("latitude"), values.get("longitude"), exact
        )
        upload = request.FILES.get("file")
        photo = services.save_support_photo(upload, request.user) if upload else None
        serializer.save(
            owner=request.user,
            latitude=latitude,
            longitude=longitude,
            location_exact=exact and latitude is not None,
            photo=photo,
        )
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class FieldNoteDetailView(SupportView):
    permission_classes = [IsNoteOwnerOrReviewer]

    def _note(self, pk):
        note = get_object_or_404(FieldNote, pk=pk)
        self.check_object_permissions(self.request, note)
        return note

    def delete(self, request, pk):
        note = self._note(pk)
        photo = note.photo
        note.delete()
        if photo is not None:
            photo.file.delete(save=False)
            photo.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    def post(self, request, pk):
        """Turn the note into a record for review."""
        note = self._note(pk)
        name = str(request.data.get("name", "")).strip()
        category = request.data.get("category")
        if len(name) < 2:
            raise ValidationError({"name": "Give the record a name."})
        if category not in services.CATEGORIES:
            raise ValidationError({"category": "Choose what kind of thing it is."})
        entity = services.convert_field_note(
            note,
            name=name[:255],
            category=category,
            include_location=str(request.data.get("include_location")).lower()
            in ("1", "true"),
            user=request.user,
        )
        return Response({"entity_id": str(entity.pk)}, status=status.HTTP_201_CREATED)


# ── sightings (feature 19) ───────────────────────────────────────────────


def _observance(kind, pk):
    model = OBSERVANCES.get(kind)
    if model is None or not str(pk).isdigit():
        raise ValidationError({"kind": "Choose a festival or a ritual."})
    row = model.objects.filter(pk=pk).first()
    if row is None or not is_published_for_rdf(row):
        from django.http import Http404

        raise Http404
    return row


class ObservancesView(SupportView):
    """Published festivals and rituals, for the picker."""

    permission_classes = [permissions.AllowAny]

    def get(self, request):
        from apps.cidoc_data.list_visibility import published_metadata_q

        q = request.query_params.get("q", "").strip()
        out = []
        for kind, model in OBSERVANCES.items():
            rows = model.objects.filter(published_metadata_q())
            if q:
                rows = rows.filter(name__icontains=q)
            out += [
                {"kind": kind, "id": r.pk, "name": r.name}
                for r in rows.order_by("name")[:20]
                if is_published_for_rdf(r)
            ]
        return Response({"results": sorted(out, key=lambda r: r["name"])[:30]})


class SightingsView(ByMethod):
    def get(self, request):
        """``?kind=&id=`` approved; ``?mine=1``; ``?pending=1`` (reviewers)."""
        params = request.query_params
        rows = Sighting.objects.select_related("observer", "photo", "content_type")
        if params.get("mine") == "1":
            if not request.user.is_authenticated:
                self.permission_denied(request)
            rows = rows.filter(observer=request.user)
        elif params.get("pending") == "1":
            if not IsReviewer().has_permission(request, self):
                self.permission_denied(request)
            rows = rows.filter(status="pending")
        else:
            record = _observance(params.get("kind"), params.get("id"))
            rows = rows.filter(
                content_type=ContentType.objects.get_for_model(type(record)),
                object_id=record.pk,
                status="approved",
            )
        results = []
        private = params.get("mine") == "1" or params.get("pending") == "1"
        for row in rows[:MAX_ROWS]:
            model = row.content_type.model_class()
            record = model.objects.filter(pk=row.object_id).first()
            data = SightingSerializer(row).data
            # A record restricted since is not named to people outside review.
            visible = private and privacy.is_reviewer(request.user)
            if visible or observance_is_public(row.content_type, row.object_id):
                data["record_name"] = record.name if record else ""
            results.append(data)
        return Response(
            {"results": results, "can_review": privacy.is_reviewer(request.user)}
        )

    def post(self, request):
        contributor_terms.require_accepted(request.user)
        record = _observance(request.data.get("kind"), request.data.get("id"))
        serializer = SightingSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        upload = request.FILES.get("file")
        photo = None
        if upload is not None:
            meta = parse_meta(request.data, 1)[0]
            photo = services.save_support_photo(upload, request.user, meta)
        serializer.save(
            observer=request.user,
            content_type=ContentType.objects.get_for_model(type(record)),
            object_id=record.pk,
            photo=photo,
        )
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class SightingReviewView(ReviewMixin):
    model = Sighting
    serializer = SightingSerializer


# ── shared ───────────────────────────────────────────────────────────────


class RecordChoicesView(SupportView):
    """Records the caller can attach something to: their own, newest first."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        q = request.query_params.get("q", "").strip()
        rows = CulturalEntity.objects.filter(contributor=request.user)
        if q:
            # Main's scope first (private projects and private record classes),
            # then the visibility the contributor chose.
            rows = scope_entities_for_user(
                CulturalEntity.objects.filter(name__icontains=q), request.user
            ).filter(Q(contributor=request.user) | Q(status="accepted"))
            rows = privacy.exclude_restricted_wrappers(rows, request.user)
        return Response(
            {
                "results": [
                    {"id": str(e.pk), "name": e.name, "status": e.status}
                    for e in rows.order_by("-created_at")[:20]
                ]
            }
        )


class PhotoView(SupportView):
    permission_classes = [CanSeePhoto]

    def get(self, request, pk):
        photo = get_object_or_404(SupportPhoto, pk=pk)
        self.check_object_permissions(request, photo)
        with photo.file.open("rb") as handle:
            return HttpResponse(handle.read(), content_type="image/jpeg")
