from __future__ import annotations

from django.utils import timezone
from rest_framework import serializers

from . import privacy
from .models import FieldNote, Inscription, OralAccount, Sighting


class VisibilityChangeSerializer(serializers.Serializer):
    visibility = serializers.ChoiceField(choices=sorted(privacy.VISIBILITY))
    reason = serializers.CharField(max_length=300, allow_blank=True, default="")

    def validate(self, attrs):
        if attrs["visibility"] != "public" and not attrs["reason"].strip():
            raise serializers.ValidationError(
                {"reason": "Say briefly why this should not be public."}
            )
        return attrs


class OralAccountSerializer(serializers.ModelSerializer):
    class Meta:
        model = OralAccount
        fields = [
            "id",
            "speaker_name",
            "how_known",
            "place",
            "told_when",
            "agreed_to",
            "naming",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "created_at", "updated_at"]


def public_oral_account(account) -> dict:
    """The only shape of an account that leaves the contributor and reviewers."""
    out = {
        "id": str(account.id),
        "how_known": account.how_known,
        "place": account.place,
        "told_when": account.told_when,
    }
    if account.naming == "named" and account.speaker_name:
        out["speaker_name"] = account.speaker_name
    return out


class LineListField(serializers.ListField):
    child = serializers.CharField(
        max_length=500, allow_blank=True, trim_whitespace=False
    )


class InscriptionSerializer(serializers.ModelSerializer):
    lines = LineListField(allow_empty=False, max_length=200)
    created_by = serializers.CharField(source="created_by.username", read_only=True)
    photo_id = serializers.UUIDField(read_only=True, allow_null=True)
    alt_text = serializers.CharField(
        source="photo.alt_text", read_only=True, default=""
    )
    credit = serializers.CharField(source="photo.credit", read_only=True, default="")

    class Meta:
        model = Inscription
        fields = [
            "id",
            "position",
            "script",
            "lines",
            "reading",
            "status",
            "created_by",
            "photo_id",
            "alt_text",
            "credit",
            "created_at",
        ]
        read_only_fields = ["id", "status", "created_at"]

    def validate_lines(self, lines):
        if not any(line.strip() for line in lines):
            raise serializers.ValidationError("Copy at least one line from the stone.")
        return lines


class FieldNoteSerializer(serializers.ModelSerializer):
    latitude = serializers.FloatField(
        required=False, allow_null=True, min_value=-90, max_value=90
    )
    longitude = serializers.FloatField(
        required=False, allow_null=True, min_value=-180, max_value=180
    )
    owner = serializers.CharField(source="owner.username", read_only=True)
    photo_id = serializers.UUIDField(read_only=True, allow_null=True)
    entity_id = serializers.UUIDField(read_only=True, allow_null=True)

    class Meta:
        model = FieldNote
        fields = [
            "id",
            "text",
            "place_text",
            "latitude",
            "longitude",
            "location_exact",
            "owner",
            "photo_id",
            "entity_id",
            "created_at",
        ]
        read_only_fields = ["id", "created_at"]


class SightingSerializer(serializers.ModelSerializer):
    observer = serializers.CharField(source="observer.username", read_only=True)
    photo_id = serializers.UUIDField(read_only=True, allow_null=True)
    alt_text = serializers.CharField(
        source="photo.alt_text", read_only=True, default=""
    )
    credit = serializers.CharField(source="photo.credit", read_only=True, default="")

    class Meta:
        model = Sighting
        fields = [
            "id",
            "observed_on",
            "place_text",
            "note",
            "status",
            "observer",
            "photo_id",
            "alt_text",
            "credit",
            "created_at",
        ]
        read_only_fields = ["id", "status", "created_at"]

    def validate_observed_on(self, value):
        # A day of grace for time zones ahead of the server.
        if (value - timezone.now().date()).days > 1:
            raise serializers.ValidationError("A sighting cannot be in the future.")
        return value
