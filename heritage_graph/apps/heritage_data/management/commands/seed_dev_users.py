"""Seed development users for DEBUG-gated email-only dev login."""

from apps.heritage_data.dev_auth_utils import dev_auth_enabled
from apps.heritage_data.dev_identities import (
    DEV_IDENTITIES,
    LEGACY_DEV_EMAILS,
    apply_dev_identity,
)
from apps.heritage_data.models import UserProfile
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError

User = get_user_model()

# Kept for backwards compatibility with existing imports.
DEV_USERS = list(LEGACY_DEV_EMAILS)


class Command(BaseCommand):
    help = (
        "Create fixed mock users (admin/curator/researcher) for "
        "HERITAGEGRAPH_DEV_AUTH login. Idempotent. Refuses to run unless dev auth is on."
    )

    def handle(self, *args, **options):
        if not dev_auth_enabled():
            raise CommandError(
                "Refusing to seed dev users: requires DEBUG=True, "
                "HERITAGEGRAPH_DEV_AUTH=true and DJANGO_ENV != production."
            )

        for email in LEGACY_DEV_EMAILS:
            user, created = User.objects.get_or_create(email=email)
            UserProfile.objects.get_or_create(user=user)
            verb = "Created" if created else "Exists"
            self.stdout.write(f"{verb}: {email} (username={user.username})")

        for identity in DEV_IDENTITIES:
            user, created = apply_dev_identity(identity)
            verb = "Created" if created else "Updated"
            self.stdout.write(f"{verb}: {identity.email} [{identity.label}]")

        self.stdout.write(
            self.style.SUCCESS(
                "Dev users ready. Sign in at /auth/login (Development sign-in) when "
                "HERITAGEGRAPH_DEV_AUTH=true and DEBUG=True."
            )
        )
