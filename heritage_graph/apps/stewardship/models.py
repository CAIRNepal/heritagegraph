"""Safety and access records. People are referred to by account id, never by a
stored name, so anonymising an account also anonymises what is written here."""

import uuid

from django.db import models


class Base(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True
        ordering = ["-created_at"]


class AppendOnlyError(RuntimeError):
    pass


class AppendOnlyQuerySet(models.QuerySet):
    def update(self, **kwargs):
        raise AppendOnlyError("The action log cannot be changed.")

    def delete(self):
        raise AppendOnlyError("The action log cannot be deleted from.")


class AdminAction(Base):
    CATEGORIES = [
        ("account", "Accounts"),
        ("token", "API tokens"),
        ("auth", "Sign-in"),
        ("privacy", "Privacy"),
        ("record", "Records"),
        ("organisation", "Organisations"),
        ("consent", "Consent"),
        ("community", "Community authority"),
    ]
    #: Entries only account administrators (is_staff) may read.
    STAFF_ONLY = ("account", "token", "auth", "privacy")

    actor_id = models.UUIDField(null=True, blank=True, db_index=True)
    action = models.CharField(max_length=48)
    category = models.CharField(max_length=16, choices=CATEGORIES, db_index=True)
    target_type = models.CharField(max_length=48)
    target_id = models.CharField(max_length=64)
    # Only for things that are not people; people are resolved at read time.
    target_label = models.CharField(max_length=255, blank=True)
    reason = models.TextField(blank=True)
    details = models.JSONField(default=dict, blank=True)

    objects = AppendOnlyQuerySet.as_manager()

    class Meta(Base.Meta):
        db_table = "stewardship_admin_action"

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise AppendOnlyError("The action log cannot be changed.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise AppendOnlyError("The action log cannot be deleted from.")


class TakedownReport(Base):
    CONCERNS = [
        ("privacy", "Personal information"),
        ("cultural", "Culturally sensitive or restricted"),
        ("incorrect", "Wrong or harmful"),
        ("rights", "Rights or permission"),
        ("other", "Something else"),
    ]
    STATUSES = [
        ("open", "Open"),
        ("reviewing", "Being reviewed"),
        ("actioned", "Acted on"),
        ("dismissed", "No action"),
    ]

    record_type = models.CharField(max_length=48)
    record_id = models.PositiveIntegerField()
    record_label = models.CharField(max_length=255, blank=True)
    concern = models.CharField(max_length=16, choices=CONCERNS)
    explanation = models.TextField()
    contact = models.CharField(max_length=255, blank=True)
    reporter_id = models.UUIDField(null=True, blank=True)
    status = models.CharField(max_length=12, choices=STATUSES, default="open")
    triage_note = models.TextField(blank=True)
    triaged_by_id = models.UUIDField(null=True, blank=True)
    triaged_at = models.DateTimeField(null=True, blank=True)

    class Meta(Base.Meta):
        db_table = "stewardship_takedown_report"
        indexes = [models.Index(fields=["status", "-created_at"])]


class RecordHide(Base):
    """A record withheld from the public by moving it off the public tier."""

    record_type = models.CharField(max_length=48)
    record_id = models.PositiveIntegerField()
    record_label = models.CharField(max_length=255, blank=True)
    previous_tier = models.CharField(max_length=32)
    reason = models.TextField()
    hidden_by_id = models.UUIDField()
    report = models.ForeignKey(
        TakedownReport,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="hides",
    )
    restored_at = models.DateTimeField(null=True, blank=True)
    restored_by_id = models.UUIDField(null=True, blank=True)
    restore_reason = models.TextField(blank=True)

    class Meta(Base.Meta):
        db_table = "stewardship_record_hide"
        constraints = [
            models.UniqueConstraint(
                fields=["record_type", "record_id"],
                condition=models.Q(restored_at__isnull=True),
                name="stewardship_one_active_hide",
            )
        ]


class AnonymisationRequest(Base):
    STATUSES = [("pending", "Pending"), ("done", "Done"), ("cancelled", "Cancelled")]

    user_id = models.UUIDField(db_index=True)
    close_account = models.BooleanField(default=False)
    note = models.TextField(blank=True)
    status = models.CharField(max_length=12, choices=STATUSES, default="pending")
    previewed_at = models.DateTimeField(null=True, blank=True)
    decided_by_id = models.UUIDField(null=True, blank=True)
    decided_at = models.DateTimeField(null=True, blank=True)

    class Meta(Base.Meta):
        db_table = "stewardship_anonymisation_request"
        constraints = [
            models.UniqueConstraint(
                fields=["user_id"],
                condition=models.Q(status="pending"),
                name="stewardship_one_pending_anonymisation",
            )
        ]


class ConsentCheck(Base):
    """One dated check of consent for a person record. History is kept."""

    person_id = models.PositiveIntegerField(db_index=True)
    checked_on = models.DateField()
    note = models.TextField()
    checked_by_id = models.UUIDField()

    class Meta(Base.Meta):
        db_table = "stewardship_consent_check"
        ordering = ["-checked_on", "-created_at"]


class CommunityAuthority(Base):
    """Who speaks for a set of records. Information only: it gates nothing."""

    KINDS = [
        ("guthi", "Guthi"),
        ("organisation", "Organisation"),
        ("other", "Other body"),
    ]
    STANCES = [
        ("not_asked", "Not yet asked"),
        ("consented", "Consented"),
        ("objected", "Objected"),
    ]

    name = models.CharField(max_length=255)
    kind = models.CharField(max_length=16, choices=KINDS)
    scope_note = models.TextField(blank=True)
    stance = models.CharField(max_length=12, choices=STANCES, default="not_asked")
    stance_note = models.TextField(blank=True)
    stance_on = models.DateField(null=True, blank=True)

    class Meta(Base.Meta):
        db_table = "stewardship_community_authority"
        ordering = ["name"]


class AuthorityRecord(Base):
    authority = models.ForeignKey(
        CommunityAuthority, on_delete=models.CASCADE, related_name="records"
    )
    record_type = models.CharField(max_length=48)
    record_id = models.PositiveIntegerField()

    class Meta(Base.Meta):
        db_table = "stewardship_authority_record"
        ordering = ["created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["authority", "record_type", "record_id"],
                name="stewardship_authority_record_once",
            )
        ]
