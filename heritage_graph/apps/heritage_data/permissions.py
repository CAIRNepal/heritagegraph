# heritage_data/permissions.py
from rest_framework import permissions
from rest_framework.exceptions import PermissionDenied


class IsContributorOrReadOnly(permissions.BasePermission):
    """
    Object-level permission to only allow contributors of an object to edit it.
    """
    def has_object_permission(self, request, view, obj):
        if request.method in permissions.SAFE_METHODS:
            return True
        return obj.contributor == request.user


class IsAuthorOrStaff(permissions.BasePermission):
    """Only the author (``obj.user``) or staff may change or delete an object."""

    def has_object_permission(self, request, view, obj):
        if request.method in permissions.SAFE_METHODS:
            return True
        return request.user.is_staff or getattr(obj, "user_id", None) == request.user.id


class IsReviewerOrAdmin(permissions.BasePermission):
    """
    Any reviewer role (community, domain expert, or expert curator) or staff.
    """
    def has_permission(self, request, view):
        if request.user.is_staff:
            return True
        return hasattr(request.user, 'reviewer_role') and request.user.reviewer_role.is_active


class IsEditor(permissions.BasePermission):
    """
    Permission to only allow editors (staff users) to access.
    """
    def has_permission(self, request, view):
        return request.user and request.user.is_staff

    def has_object_permission(self, request, view, obj):
        return request.user and request.user.is_staff


class IsCommunityReviewer(permissions.BasePermission):
    """
    Community reviewer — can approve clear cases, flag for expert, request changes.
    Cannot override confidence scores or resolve theological conflicts.
    """
    def has_permission(self, request, view):
        if request.user.is_staff:
            return True
        if not hasattr(request.user, 'reviewer_role'):
            return False
        return (
            request.user.reviewer_role.is_active
            and request.user.reviewer_role.role in (
                'community_reviewer', 'domain_expert', 'expert_curator'
            )
        )


class IsDomainExpert(permissions.BasePermission):
    """
    Domain expert — can verify claims, adjust confidence, reconcile conflicts.
    """
    def has_permission(self, request, view):
        if request.user.is_staff:
            return True
        if not hasattr(request.user, 'reviewer_role'):
            return False
        return (
            request.user.reviewer_role.is_active
            and request.user.reviewer_role.role in ('domain_expert', 'expert_curator')
        )


class IsExpertCurator(permissions.BasePermission):
    """
    Expert curator — full access including reconciliation, supersession,
    data export, manages Verification records, assigns reviewer roles.
    """
    def has_permission(self, request, view):
        if request.user.is_staff:
            return True
        if not hasattr(request.user, 'reviewer_role'):
            return False
        return (
            request.user.reviewer_role.is_active
            and request.user.reviewer_role.role == 'expert_curator'
        )


class IsStaffOrExpertCurator(permissions.BasePermission):
    """
    Staff or active expert curator — can enumerate reviewer roles (admin UI).
    """

    def has_permission(self, request, view):
        if request.user.is_staff:
            return True
        if not hasattr(request.user, 'reviewer_role'):
            return False
        rr = request.user.reviewer_role
        return rr.is_active and rr.role == 'expert_curator'


class CannotApproveOwnMergeRequest(permissions.BasePermission):
    """
    Hard rule: the user who opened a MergeRequest cannot be its approver.

    Applied as an object-level permission on the approve/ action.
    """

    message = "You cannot approve your own merge request."

    def has_object_permission(self, request, view, obj):
        if request.user == obj.opened_by:
            raise PermissionDenied(self.message)
        return True


class IsSchemaExtensionModerator(permissions.BasePermission):
    """
    Moderators Django group or staff — approve/reject/publish schema extension proposals.
    Staff is included for operational parity with other moderator gates in the codebase.
    """

    def has_permission(self, request, view):
        if not request.user or not request.user.is_authenticated:
            return False
        if request.user.is_staff:
            return True
        return request.user.groups.filter(name="Moderators").exists()

# ---------------------------------------------------------------------------
# Phase 0A helpers: reviewer check, authorship, and record visibility scoping.
# Imports of models are local to avoid a circular import (models -> permissions
# is not a dependency, but views/serializers import both).
# ---------------------------------------------------------------------------


def is_reviewer_or_staff(user) -> bool:
    """Staff or an active reviewer role (any persona)."""
    if not user or not user.is_authenticated:
        return False
    if user.is_staff:
        return True
    role = getattr(user, "reviewer_role", None)
    return bool(role is not None and role.is_active)


def user_authored_entity(user, entity) -> bool:
    """True when ``user`` contributed the record or wrote the revision under review.

    A merged fork stages a revision on someone else's record, so the author of
    the staged revision counts as an author too.
    """
    if not user or not user.is_authenticated:
        return False
    if entity.contributor_id == user.id:
        return True
    revision = entity.current_revision or entity.get_latest_revision()
    return bool(revision is not None and revision.created_by_id == user.id)


def forbid_self_review(user, entity, verb="review") -> None:
    """Raise 403 when a reviewer acts on a contribution they authored."""
    if user_authored_entity(user, entity):
        raise PermissionDenied(f"You cannot {verb} a contribution you authored.")


def forbid_own_proposal(user, proposal) -> None:
    """Raise 403 when a moderator decides their own proposal."""
    if proposal.author_id == user.id:
        raise PermissionDenied("You cannot approve or reject your own proposal.")


def _owner_or_member_q(user):
    from django.db.models import Q

    return Q(owner=user) | Q(memberships__user=user)


def may_see_user_email(viewer, target_user) -> bool:
    """The one rule for showing a user's email address.

    Only platform staff and the person the address belongs to. Anonymous callers,
    ordinary users, project owners and organization owners never see someone
    else's address (they see usernames). ``viewer`` may be a user or a request;
    a missing viewer is treated as anonymous.
    """
    user = getattr(viewer, "user", viewer)
    return bool(
        user is not None
        and getattr(user, "is_authenticated", False)
        and (
            getattr(user, "is_staff", False)
            or user.pk == getattr(target_user, "pk", None)
        )
    )


def redact_user_email(data, viewer, target_user, key="email"):
    """Drop ``key`` from serialized ``data`` unless ``viewer`` may see the address."""
    if not may_see_user_email(viewer, target_user):
        data.pop(key, None)
    return data


def scope_entities_for_user(qs, user, entity_path=""):
    """Limit a queryset of (or related to) CulturalEntity to what ``user`` may read.

    ``entity_path`` is the lookup path from ``qs.model`` to the entity ("" when
    ``qs`` is already CulturalEntity, "entity" for Revision/Activity, ...).

    * staff: everything;
    * anyone: their own contributions. Project membership grants nothing by
      itself: a private or restricted record stays hidden from project members
      and owners who are not its contributor (decision A, #95);
    * reviewers: additionally every non-draft record;
    * everyone else: published (``accepted``) records only, **and only if the typed
      record the entity wraps is itself publicly visible** (a wrapper, its revisions
      and its history carry the whole record JSON, so they cannot be more public
      than the record; see ``cidoc_data.public_scope``);
    * records linked to a non-public project stay hidden from people who are
      not members of that project (own contributions excepted).
    """
    from django.db.models import Q

    from .models import Project, ProjectEntity

    if user is not None and user.is_authenticated and user.is_staff:
        return qs

    p = f"{entity_path}__" if entity_path else ""
    authed = user is not None and user.is_authenticated

    member_projects = (
        Project.objects.filter(_owner_or_member_q(user)).values("pk")
        if authed
        else Project.objects.none().values("pk")
    )
    hidden_projects = Project.objects.exclude(
        visibility=Project.VISIBILITY_PUBLIC
    ).exclude(pk__in=member_projects)
    in_hidden_project = ProjectEntity.objects.filter(
        project__in=hidden_projects.values("pk")
    ).values("entity_id")

    if is_reviewer_or_staff(user):
        status_ok = ~Q(**{f"{p}status": "draft"})
    else:
        from apps.cidoc_data.public_scope import wrapper_record_public_q

        status_ok = Q(**{f"{p}status": "accepted"}) & wrapper_record_public_q(p)

    allowed = status_ok & ~Q(**{f"{p}pk__in": in_hidden_project})
    if authed:
        allowed |= Q(**{f"{p}contributor": user})
    return qs.filter(allowed)


def can_manage_project_members(user, project) -> bool:
    """Only the project owner (or platform staff) manages membership."""
    if not user or not user.is_authenticated:
        return False
    return bool(user.is_staff or project.owner_id == user.id)
