import re

from django.conf import settings
from rest_framework import serializers

from .models import DatasetSubmission, DatasetSubmissionEvent, DatasetWithdrawalRequest
from .permissions import is_moderator


class EventSerializer(serializers.ModelSerializer):
    actor = serializers.SerializerMethodField()

    class Meta:
        model = DatasetSubmissionEvent
        fields = ["id", "from_status", "to_status", "actor", "note", "created_at"]

    def get_actor(self, obj):
        """Moderators see who acted; everyone else sees a generic label (no identity leak)."""
        request = self.context.get("request")
        if request is not None and is_moderator(request.user):
            return obj.actor.username if obj.actor_id else None
        return "Moderator" if obj.actor_id else "System"


class SubmissionListSerializer(serializers.ModelSerializer):
    contributor = serializers.CharField(source="contributor.username", read_only=True)

    class Meta:
        model = DatasetSubmission
        fields = [
            "id", "title", "institution", "licence", "country", "status", "contributor",
            "triple_count", "subject_count", "created_at", "updated_at",
        ]  # fmt: skip
        read_only_fields = fields


class QueueSerializer(SubmissionListSerializer):
    """A queue row with what decides whether it can be approved, so a client does
    not fetch each submission's full validation report to find out."""

    is_own = serializers.SerializerMethodField()
    existing_count = serializers.SerializerMethodField()
    needs_acknowledgement = serializers.SerializerMethodField()

    class Meta(SubmissionListSerializer.Meta):
        fields = [
            *SubmissionListSerializer.Meta.fields,
            "contains_sensitive", "is_own", "existing_count", "needs_acknowledgement",
        ]  # fmt: skip
        read_only_fields = fields

    def get_is_own(self, obj):
        return obj.contributor_id == self.context["request"].user.id

    def get_existing_count(self, obj):
        return len(obj.existing_subjects or [])

    def get_needs_acknowledgement(self, obj):
        """Same rule as ``_existing_acknowledgement_note`` on approve."""
        return bool(obj.existing_subjects) or not (obj.existing_check or {}).get("ok", True)


class DatasetActivitySerializer(serializers.Serializer):
    """One status change of a dataset submission, shaped like an Activity row.

    The curator Activity page merges these with entity activities, so the keys
    mirror ``ActivityItem`` (user, activity_type, comment, created_at, entity_*)
    and add ``kind`` / ``submission_id`` so the page can link to the dataset.
    ``user`` is null for system steps (validation, import).
    """

    def to_representation(self, event):
        actor = event.actor
        sub = event.submission
        to = event.to_status
        kind = {
            "SUBMITTED": "submitted",
            "VALIDATION_FAILED": "flagged",
            "PENDING_REVIEW": "submitted",
            "CHANGES_REQUESTED": "flagged",
            "REJECTED": "rejected",
            "APPROVED": "accepted",
            "IMPORTED": "accepted",
            "IMPORT_FAILED": "flagged",
        }.get(to, "submitted")
        return {
            "activity_id": str(event.id),
            "kind": "dataset",
            "submission_id": str(sub.id),
            "activity_type": kind,
            "dataset_status": to,
            "dataset_status_label": event.get_to_status_display(),
            "from_status": event.from_status,
            "comment": event.note or None,
            "created_at": event.created_at,
            "entity_name": sub.title,
            "entity_category": "dataset",
            "entity_status": sub.status,
            "contributor": sub.contributor.username,
            "user": (
                {
                    "id": actor.id,
                    "username": actor.username,
                    "email": "",
                    "first_name": actor.first_name,
                    "last_name": actor.last_name,
                }
                if actor
                else None
            ),
        }


class SubmissionDetailSerializer(SubmissionListSerializer):
    events = EventSerializer(many=True, read_only=True)
    attachments = serializers.SerializerMethodField()

    def get_attachments(self, obj):
        """Names and sizes only; the file is fetched from ``attachments/<name>/``."""
        return [
            {"name": name, "filename": info.get("filename", ""), "size": info.get("size", 0)}
            for name, info in (obj.attachments or {}).items()
        ]

    class Meta(SubmissionListSerializer.Meta):
        fields = SubmissionListSerializer.Meta.fields + [
            "description", "rights_statement", "contains_sensitive",
            "original_filename", "sha256", "size_bytes", "validation_report",
            "graph_iri", "rejection_reason", "resubmission_of", "events", "review_comments", "attachments",
        ]  # fmt: skip
        read_only_fields = fields


class SubmissionCreateSerializer(serializers.Serializer):
    """Upload metadata (the file itself is read from ``request.FILES``)."""

    title = serializers.CharField(max_length=300)
    description = serializers.CharField(required=False, allow_blank=True, default="")
    institution = serializers.CharField(max_length=300)
    licence = serializers.CharField()
    rights_statement = serializers.CharField(required=False, allow_blank=True, default="")
    contains_sensitive = serializers.BooleanField(required=False, default=False)
    country = serializers.CharField(required=False, allow_blank=True, default="", max_length=2)
    resubmission_of = serializers.UUIDField(required=False, allow_null=True, default=None)

    def validate_licence(self, value):
        allowed = settings.DATASET_ALLOWED_LICENCES
        if value not in allowed:
            raise serializers.ValidationError("Choose one of: " + ", ".join(allowed))
        return value

    def validate_country(self, value):
        value = value.upper()
        if value and not re.fullmatch(r"[A-Z]{2}", value):
            raise serializers.ValidationError("Use a two-letter ISO 3166-1 code, such as NP or TR.")
        return value


class ReviewCommentSerializer(serializers.Serializer):
    """One thing to fix, tied to a subject and optionally a property of it."""

    subject = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")
    property = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")
    comment = serializers.CharField(max_length=2000)


class WithdrawalSerializer(serializers.ModelSerializer):
    submission_title = serializers.CharField(source="submission.title", read_only=True)

    class Meta:
        model = DatasetWithdrawalRequest
        fields = [
            "id", "submission", "submission_title", "reason", "status",
            "decision_note", "decided_at", "created_at", "updated_at",
        ]  # fmt: skip
        read_only_fields = fields

