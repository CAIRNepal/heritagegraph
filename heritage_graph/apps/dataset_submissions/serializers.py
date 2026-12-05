from django.conf import settings
from rest_framework import serializers

from .models import DatasetSubmission, DatasetSubmissionEvent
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
            "id", "title", "institution", "licence", "status", "contributor",
            "triple_count", "subject_count", "created_at", "updated_at",
        ]  # fmt: skip
        read_only_fields = fields


class SubmissionDetailSerializer(SubmissionListSerializer):
    events = EventSerializer(many=True, read_only=True)

    class Meta(SubmissionListSerializer.Meta):
        fields = SubmissionListSerializer.Meta.fields + [
            "description", "rights_statement", "contains_sensitive",
            "original_filename", "sha256", "size_bytes", "validation_report",
            "graph_iri", "rejection_reason", "resubmission_of", "events",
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
    resubmission_of = serializers.UUIDField(required=False, allow_null=True, default=None)

    def validate_licence(self, value):
        allowed = settings.DATASET_ALLOWED_LICENCES
        if value not in allowed:
            raise serializers.ValidationError("Choose one of: " + ", ".join(allowed))
        return value
