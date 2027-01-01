"""Every stewardship change. Each runs in one transaction with its log entry."""

import io
import re
from datetime import date, timedelta

from apps.cidoc_data.list_visibility import published_metadata_q
from apps.cidoc_data.models import Person
from apps.heritage_data.models import Organization
from apps.users.models import ApiToken, AuthEvent, DeviceGrant
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.db import IntegrityError, transaction
from django.db.models import Count, Max, Q
from django.utils import timezone
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError

from . import log, records
from .models import (
    AnonymisationRequest,
    AuthorityRecord,
    CommunityAuthority,
    ConsentCheck,
    RecordHide,
    TakedownReport,
)

User = get_user_model()

#: Tier a hidden record is moved to: readable by staff and its contributor only.
HIDDEN_TIER = "restricted"
#: Beyond this age a person with no death date is not listed as possibly living.
MAX_LIFETIME_YEARS = 120
STALE_AFTER = timedelta(days=365)


def require_reason(reason) -> str:
    reason = (reason or "").strip() if isinstance(reason, str) else ""
    if not reason:
        raise ValidationError(
            {"reason": "Say why. The reason is kept in the action log."}
        )
    return reason[:2000]


def people(ids) -> dict:
    """``{str(id): username}``; names are never copied into stewardship rows."""
    wanted = [i for i in {str(i) for i in ids if i} if _is_uuid(i)]
    return {
        str(pk): name
        for pk, name in User.objects.filter(pk__in=wanted).values_list("pk", "username")
    }


def _is_uuid(value) -> bool:
    return bool(re.fullmatch(r"[0-9a-fA-F-]{32,36}", value))


# ── accounts ─────────────────────────────────────────────────────────────


def _guard_superuser(actor, target):
    if target.is_superuser and not actor.is_superuser:
        raise PermissionDenied("Only a superuser can do this to a superuser.")


def _guard_last_staff(target):
    if not (target.is_staff and target.is_active):
        return
    # Lock the active staff rows so two admins cannot suspend each other at once.
    staff = list(
        User.objects.select_for_update()
        .filter(is_staff=True, is_active=True)
        .values_list("pk", flat=True)
    )
    if len(staff) <= 1:
        raise ValidationError(
            {"detail": "This is the last active staff account. Add another first."}
        )


def _revoke_tokens(user) -> int:
    now = timezone.now()
    DeviceGrant.objects.filter(user=user, status=DeviceGrant.APPROVED).update(
        status=DeviceGrant.DENIED, updated_at=now
    )
    return ApiToken.objects.filter(user=user, revoked_at__isnull=True).update(
        revoked_at=now, updated_at=now
    )


@transaction.atomic
def suspend(actor, target, reason):
    reason = require_reason(reason)
    if target.pk == actor.pk:
        raise ValidationError({"detail": "You cannot suspend your own account."})
    _guard_superuser(actor, target)
    target = User.objects.select_for_update().get(pk=target.pk)
    if not target.is_active:
        raise ValidationError(
            {"detail": "This account is already suspended or closed."}
        )
    _guard_last_staff(target)
    target.is_active = False
    target.save(update_fields=["is_active"])
    revoked = _revoke_tokens(target)
    log.record(
        actor,
        "account_suspended",
        "account",
        "user",
        target.pk,
        reason=reason,
        details={"tokens_revoked": revoked},
    )
    return revoked


@transaction.atomic
def reinstate(actor, target, reason):
    reason = require_reason(reason)
    target = User.objects.select_for_update().get(pk=target.pk)
    if target.is_active:
        raise ValidationError({"detail": "This account is not suspended."})
    target.is_active = True
    target.save(update_fields=["is_active"])
    # Revoked tokens stay revoked.
    log.record(actor, "account_reinstated", "account", "user", target.pk, reason=reason)


@transaction.atomic
def revoke_token(actor, token_id, reason):
    reason = require_reason(reason)
    token = ApiToken.objects.select_for_update().filter(pk=token_id).first()
    if token is None:
        raise NotFound("No such token.")
    if token.revoked_at:
        raise ValidationError({"detail": "This token is already revoked."})
    token.revoked_at = timezone.now()
    token.save(update_fields=["revoked_at", "updated_at"])
    log.record(
        actor,
        "token_revoked",
        "token",
        "user",
        token.user_id,
        reason=reason,
        details={"token_id": str(token.pk), "scopes": token.scopes},
    )
    return token


def sign_in_failures(days: int) -> dict:
    since = timezone.now() - timedelta(days=days)
    failures = AuthEvent.objects.filter(
        event_type=AuthEvent.EVENT_LOGIN_FAILURE, created_at__gte=since
    ).order_by()

    def grouped(field, other):
        rows = (
            failures.values(field)
            .annotate(
                count=Count("pk"),
                last=Max("created_at"),
                others=Count(other, distinct=True),
            )
            .order_by("-count", "-last")[:50]
        )
        return [
            {
                "key": r[field] or "",
                "count": r["count"],
                "last": r["last"],
                "others": r["others"],
            }
            for r in rows
        ]

    return {
        "days": days,
        "total": failures.count(),
        "by_account": grouped("email", "ip_address"),
        "by_ip": grouped("ip_address", "email"),
    }


# ── takedowns ────────────────────────────────────────────────────────────


@transaction.atomic
def file_report(actor, obj, *, concern, explanation, contact):
    signed_in = actor is not None and actor.is_authenticated
    report = TakedownReport.objects.create(
        record_type=obj._meta.model_name,
        record_id=obj.pk,
        record_label=records.label_of(obj),
        concern=concern,
        explanation=explanation,
        contact=contact,
        reporter_id=actor.pk if signed_in else None,
    )
    # No explanation or contact in the log: curators read this, and it is permanent.
    log.record(
        actor,
        "report_filed",
        "record",
        report.record_type,
        report.record_id,
        label=report.record_label,
        details={"concern": concern, "report_id": str(report.pk)},
    )
    return report


@transaction.atomic
def triage(actor, report, status, note):
    if status not in ("open", "reviewing", "actioned", "dismissed"):
        raise ValidationError({"status": "Choose a status."})
    note = (note or "").strip()[:2000]
    if status == "dismissed":
        note = require_reason(note)
    report.status = status
    report.triage_note = note
    report.triaged_by_id = actor.pk
    report.triaged_at = timezone.now()
    report.save(
        update_fields=[
            "status",
            "triage_note",
            "triaged_by_id",
            "triaged_at",
            "updated_at",
        ]
    )
    log.record(
        actor,
        f"report_{status}",
        "record",
        report.record_type,
        report.record_id,
        label=report.record_label,
        reason=note,
        details={"report_id": str(report.pk)},
    )
    return report


def _locked_record(record_type, record_id):
    obj = records.find(record_type, record_id, lock=True)
    if obj is None:
        raise NotFound("No such record.")
    return obj


@transaction.atomic
def hide(actor, record_type, record_id, reason, report=None):
    reason = require_reason(reason)
    obj = _locked_record(record_type, record_id)
    if RecordHide.objects.filter(
        record_type=record_type, record_id=obj.pk, restored_at__isnull=True
    ).exists():
        raise ValidationError({"detail": "This record is already hidden."})
    if obj.access_tier != records.PUBLIC:
        raise ValidationError(
            {"detail": "This record is already kept from the public."}
        )
    try:
        row = RecordHide.objects.create(
            record_type=record_type,
            record_id=obj.pk,
            record_label=records.label_of(obj),
            previous_tier=obj.access_tier,
            reason=reason,
            hidden_by_id=actor.pk,
            report=report,
        )
    except IntegrityError:
        raise ValidationError({"detail": "This record is already hidden."}) from None
    records.apply_access(obj, access_tier=HIDDEN_TIER)
    log.record(
        actor,
        "record_hidden",
        "record",
        record_type,
        obj.pk,
        label=row.record_label,
        reason=reason,
        details={"from": row.previous_tier, "to": HIDDEN_TIER},
    )
    if report is not None and report.status in ("open", "reviewing"):
        triage(actor, report, "actioned", reason)
    return row


@transaction.atomic
def restore(actor, hide_row, reason):
    reason = require_reason(reason)
    row = RecordHide.objects.select_for_update().get(pk=hide_row.pk)
    if row.restored_at:
        raise ValidationError({"detail": "This record has already been restored."})
    obj = _locked_record(row.record_type, row.record_id)
    row.restored_at = timezone.now()
    row.restored_by_id = actor.pk
    row.restore_reason = reason
    row.save(
        update_fields=["restored_at", "restored_by_id", "restore_reason", "updated_at"]
    )
    records.apply_access(obj, access_tier=row.previous_tier)
    log.record(
        actor,
        "record_restored",
        "record",
        row.record_type,
        obj.pk,
        label=row.record_label,
        reason=reason,
        details={"to": row.previous_tier},
    )
    return row


# ── sensitivity ──────────────────────────────────────────────────────────


def _clean_labels(value):
    if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
        raise ValidationError({"care_labels": "Send a list of labels."})
    labels = list(dict.fromkeys(v.strip() for v in value if v.strip()))
    if len(labels) > 20 or any(len(v) > 300 for v in labels):
        raise ValidationError(
            {"care_labels": "Up to 20 labels of 300 characters each."}
        )
    return labels


@transaction.atomic
def change_access(actor, record_type, record_id, *, access_tier, care_labels, reason):
    reason = require_reason(reason)
    obj = _locked_record(record_type, record_id)
    tier = obj.access_tier if access_tier is None else access_tier
    labels = (
        obj.care_labels or [] if care_labels is None else _clean_labels(care_labels)
    )
    if tier not in records.TIERS:
        raise ValidationError({"access_tier": "Unknown access tier."})
    if tier == "sensitive_indigenous" and not labels:
        raise ValidationError({"care_labels": "This tier needs at least one label."})
    before = {"access_tier": obj.access_tier, "care_labels": obj.care_labels or []}
    after = {"access_tier": tier, "care_labels": labels}
    if before == after:
        raise ValidationError({"detail": "Nothing to change."})
    if (
        tier == records.PUBLIC
        and RecordHide.objects.filter(
            record_type=record_type, record_id=obj.pk, restored_at__isnull=True
        ).exists()
    ):
        raise ValidationError(
            {"detail": "This record is hidden. Restore it from the takedown desk."}
        )
    records.apply_access(
        obj,
        access_tier=tier if tier != before["access_tier"] else None,
        care_labels=labels if labels != before["care_labels"] else None,
    )
    log.record(
        actor,
        "access_changed",
        "record",
        record_type,
        obj.pk,
        label=records.label_of(obj),
        reason=reason,
        details={"from": before, "to": after},
    )
    return obj


# ── anonymisation ────────────────────────────────────────────────────────


@transaction.atomic
def request_anonymisation(user, *, close_account, note):
    try:
        with transaction.atomic():
            row = AnonymisationRequest.objects.create(
                user_id=user.pk, close_account=close_account, note=note[:2000]
            )
    except IntegrityError:
        raise ValidationError(
            {"detail": "You already have a request waiting."}
        ) from None
    log.record(
        user,
        "anonymisation_requested",
        "privacy",
        "user",
        user.pk,
        details={"close_account": close_account},
    )
    return row


@transaction.atomic
def cancel_anonymisation(user):
    row = (
        AnonymisationRequest.objects.select_for_update()
        .filter(user_id=user.pk, status="pending")
        .first()
    )
    if row is None:
        raise NotFound("You have no request waiting.")
    row.status, row.note = "cancelled", ""
    row.decided_by_id, row.decided_at = user.pk, timezone.now()
    row.save(
        update_fields=["status", "note", "decided_by_id", "decided_at", "updated_at"]
    )
    log.record(user, "anonymisation_cancelled", "privacy", "user", user.pk)


def _pending_target(actor, row):
    if row.status != "pending":
        raise ValidationError({"detail": "This request is closed."})
    target = User.objects.filter(pk=row.user_id).first()
    if target is None:
        raise ValidationError({"detail": "That account no longer exists."})
    _guard_superuser(actor, target)
    return target


def _run_command(username, **options) -> str:
    out = io.StringIO()
    call_command("pseudonymize_contributor", username, stdout=out, **options)
    return out.getvalue()


@transaction.atomic
def preview_anonymisation(actor, row):
    target = _pending_target(actor, row)
    output = _run_command(target.username, dry_run=True)
    found = re.search(r"-> (\S+): (\d+) records, (\d+) assertions", output)
    row.previewed_at = timezone.now()
    row.save(update_fields=["previewed_at", "updated_at"])
    log.record(actor, "anonymisation_previewed", "privacy", "user", target.pk)
    return {
        "username": target.username,
        "pseudonym": found.group(1),
        "records": int(found.group(2)),
        "assertions": int(found.group(3)),
        "close_account": row.close_account,
        "api_tokens": ApiToken.objects.filter(
            user=target, revoked_at__isnull=True
        ).count(),
    }


@transaction.atomic
def execute_anonymisation(actor, row, confirm_username):
    row = AnonymisationRequest.objects.select_for_update().get(pk=row.pk)
    target = _pending_target(actor, row)
    if row.previewed_at is None:
        raise ValidationError({"detail": "Run the dry run first."})
    if confirm_username != target.username:
        raise ValidationError({"confirm_username": "Type the username exactly."})
    if row.close_account:
        _guard_last_staff(target)
    _run_command(target.username)
    target.refresh_from_db()
    if row.close_account:
        _revoke_tokens(target)
        # Not the command's --deactivate: it blanks the email, which is unique,
        # so it fails for the second account ever closed.
        target.is_active = False
        target.email = f"{target.username}@anonymised.invalid"
        target.save(update_fields=["is_active", "email"])
        profile = getattr(target, "profile", None)
        if profile is not None:
            profile.email = ""
            profile.save(update_fields=["email"])
    TakedownReport.objects.filter(reporter_id=target.pk).update(contact="")
    row.status, row.note = "done", ""
    row.decided_by_id, row.decided_at = actor.pk, timezone.now()
    row.save(
        update_fields=["status", "note", "decided_by_id", "decided_at", "updated_at"]
    )
    log.record(
        actor,
        "account_anonymised",
        "privacy",
        "user",
        target.pk,
        details={"close_account": row.close_account},
    )
    return target.username


# ── organisations ────────────────────────────────────────────────────────


@transaction.atomic
def set_verified(actor, org_id, verified, reason):
    reason = require_reason(reason)
    org = Organization.objects.select_for_update().filter(pk=org_id).first()
    if org is None:
        raise NotFound("No such organisation.")
    if org.is_verified == verified:
        raise ValidationError({"detail": "Nothing to change."})
    org.is_verified = verified
    org.save(update_fields=["is_verified", "updated_at"])
    log.record(
        actor,
        "organisation_verified" if verified else "organisation_unverified",
        "organisation",
        "organisation",
        org.pk,
        label=org.name,
        reason=reason,
    )
    return org


# ── living persons ───────────────────────────────────────────────────────


def _may_be_living(birth: str, this_year: int) -> bool:
    found = re.match(r"\s*(-?\d{4})(?!\d)", birth or "")
    return not found or int(found.group(1)) >= this_year - MAX_LIFETIME_YEARS


def possibly_living():
    """Published persons with no death date and no birth date that rules it out."""
    rows = Person.objects.filter(published_metadata_q()).filter(
        Q(death_date="") | Q(death_date__isnull=True)
    )
    year = date.today().year
    ids = [
        pk
        for pk, birth in rows.values_list("pk", "birth_date")
        if _may_be_living(birth, year)
    ]
    return Person.objects.filter(pk__in=ids).order_by("name", "pk")


@transaction.atomic
def record_consent_check(actor, person_id, *, note, checked_on=None):
    note = require_reason(note)
    person = possibly_living().filter(pk=person_id).first()
    if person is None:
        raise NotFound("That person is not on the watchlist.")
    checked_on = checked_on or timezone.localdate()
    if checked_on > timezone.localdate():
        raise ValidationError({"checked_on": "The date cannot be in the future."})
    row = ConsentCheck.objects.create(
        person_id=person.pk, checked_on=checked_on, note=note, checked_by_id=actor.pk
    )
    # The note stays with the check; the log records that one was made.
    log.record(
        actor,
        "consent_checked",
        "consent",
        "person",
        person.pk,
        label=records.label_of(person),
        details={"checked_on": checked_on.isoformat()},
    )
    return row


# ── community authorities ────────────────────────────────────────────────


@transaction.atomic
def save_authority(actor, authority, data, links, reason=""):
    """Create or change an authority. ``links`` replaces its records when given."""
    creating = authority is None
    authority = authority or CommunityAuthority()
    before = None if creating else authority.stance
    for field, value in data.items():
        setattr(authority, field, value)
    if authority.stance == "not_asked":
        authority.stance_on = None
    else:
        if not authority.stance_note.strip():
            raise ValidationError({"stance_note": "Record who said so and how."})
        authority.stance_on = authority.stance_on or timezone.localdate()
    authority.save()
    if links is not None:
        for record_type, record_id in links:
            if records.find(record_type, record_id) is None:
                raise ValidationError(
                    {"records": f"No such record: {record_type} {record_id}."}
                )
        authority.records.all().delete()
        AuthorityRecord.objects.bulk_create(
            [
                AuthorityRecord(authority=authority, record_type=t, record_id=i)
                for t, i in dict.fromkeys(links)
            ]
        )
    details = {"stance": authority.stance, "records": authority.records.count()}
    if before and before != authority.stance:
        details["previous_stance"] = before
    log.record(
        actor,
        "authority_added" if creating else "authority_changed",
        "community",
        "authority",
        authority.pk,
        label=authority.name,
        reason=(reason or authority.stance_note).strip(),
        details=details,
    )
    return authority


@transaction.atomic
def remove_authority(actor, authority, reason):
    reason = require_reason(reason)
    pk, name = authority.pk, authority.name
    details = {"stance": authority.stance, "stance_note": authority.stance_note}
    authority.delete()
    log.record(
        actor,
        "authority_removed",
        "community",
        "authority",
        pk,
        label=name,
        reason=reason,
        details=details,
    )
