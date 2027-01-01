"""Who may do what. Views pick a class; none of them test ``request.user``."""

from __future__ import annotations

from rest_framework import permissions

from . import privacy


class IsReviewer(permissions.BasePermission):
    message = "Only reviewers and curators can do this."

    def has_permission(self, request, view):
        return privacy.is_reviewer(request.user)


class IsRecordOwnerOrReviewer(permissions.BasePermission):
    """Object is a CulturalEntity."""

    message = "Only the person who contributed this record, or a reviewer, can do this."

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated)

    def has_object_permission(self, request, view, entity):
        return privacy.owns(request.user, entity) or privacy.is_reviewer(request.user)


class CanChangeVisibility(IsRecordOwnerOrReviewer):
    """The contributor may only tighten; loosening needs a reviewer."""

    def has_object_permission(self, request, view, entity):
        if not super().has_object_permission(request, view, entity):
            return False
        if request.method in permissions.SAFE_METHODS:
            return True
        if privacy.is_reviewer(request.user):
            return True
        tier = privacy.VISIBILITY.get(str(request.data.get("visibility")))
        if tier is None:
            return True  # the serializer rejects it
        if privacy.tier_rank(tier) >= privacy.tier_rank(privacy.effective_tier(entity)):
            return True
        self.message = "Only a reviewer or curator can make a record more open."
        return False


class CanReadRecord(permissions.BasePermission):
    """Object is a CulturalEntity the viewer may open."""

    def has_object_permission(self, request, view, entity):
        return privacy.can_read_record(request.user, entity)


class IsAccountKeeper(permissions.BasePermission):
    """Object is an OralAccount: its author, the record's contributor, or a reviewer."""

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated)

    def has_object_permission(self, request, view, account):
        return (
            account.created_by_id == request.user.pk
            or privacy.owns(request.user, account.entity)
            or privacy.is_reviewer(request.user)
        )


class IsNoteOwnerOrReviewer(permissions.BasePermission):
    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated)

    def has_object_permission(self, request, view, note):
        return note.owner_id == request.user.pk or privacy.is_reviewer(request.user)


class IsNotOwnSubmission(permissions.BasePermission):
    """A reviewer may not decide on what they sent in."""

    message = "You cannot review your own submission."

    def has_object_permission(self, request, view, obj):
        author = getattr(obj, "created_by_id", None) or getattr(
            obj, "observer_id", None
        )
        return author != request.user.pk


class CanSeePhoto(permissions.BasePermission):
    """The uploader and reviewers; everyone once it is approved on a public record."""

    def has_object_permission(self, request, view, photo):
        from .models import Inscription, Sighting

        if photo.owner_id == getattr(request.user, "pk", None):
            return True
        if privacy.is_reviewer(request.user):
            return True
        for row in Inscription.objects.filter(photo=photo, status="approved"):
            if privacy.record_is_public(row.entity):
                return True
        for row in Sighting.objects.filter(photo=photo, status="approved"):
            if observance_is_public(row.content_type, row.object_id):
                return True
        return False


def observance_is_public(content_type, object_id) -> bool:
    from apps.cidoc_data.publication_policy import is_published_for_rdf

    model = content_type.model_class()
    row = model.objects.filter(pk=object_id).first() if model else None
    return row is not None and is_published_for_rdf(row)
