"""Fixed mock identities for development-only sign-in.

Elevated privileges come ONLY from ``seed_dev_users`` applying this table to
these exact emails. ``DevLoginView`` never grants roles; any other email gets a
plain authenticated user.
"""

from __future__ import annotations

from dataclasses import dataclass

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group

from .models import ReviewerRole, UserProfile


@dataclass(frozen=True)
class DevIdentity:
    email: str
    label: str
    is_staff: bool = False
    is_superuser: bool = False
    groups: tuple[str, ...] = ("Contributors",)
    reviewer_role: str | None = None


DEV_IDENTITIES: tuple[DevIdentity, ...] = (
    DevIdentity(
        email="developer@localhost",
        label="Admin",
        is_staff=True,
        is_superuser=True,
        groups=("Contributors", "Reviewers", "Moderators"),
        reviewer_role="expert_curator",
    ),
    DevIdentity(
        email="curator@localhost",
        label="Curator",
        groups=("Contributors", "Reviewers"),
        reviewer_role="expert_curator",
    ),
    DevIdentity(email="researcher@localhost", label="Researcher"),
)

# Pre-existing plain dev users (no elevated access).
LEGACY_DEV_EMAILS: tuple[str, ...] = (
    "dev@heritagegraph.local",
    "reviewer@heritagegraph.local",
    "moderator@heritagegraph.local",
)


def apply_dev_identity(identity: DevIdentity):
    """Create/update the user for ``identity`` idempotently; returns (user, created)."""
    User = get_user_model()
    user, created = User.objects.get_or_create(email=identity.email)
    user.is_staff = identity.is_staff
    user.is_superuser = identity.is_superuser
    user.save(update_fields=["is_staff", "is_superuser"])
    UserProfile.objects.get_or_create(user=user)

    wanted = [Group.objects.get_or_create(name=n)[0] for n in identity.groups]
    user.groups.set(wanted)

    if identity.reviewer_role:
        ReviewerRole.objects.update_or_create(
            user=user,
            defaults={
                "role": identity.reviewer_role,
                "is_active": True,
                "expertise_areas": [],
                "assigned_by": user,
            },
        )
    else:
        ReviewerRole.objects.filter(user=user).delete()
    return user, created
