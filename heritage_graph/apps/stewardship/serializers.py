from apps.cidoc_data import public_catalog
from rest_framework import serializers

from .models import AnonymisationRequest, CommunityAuthority, TakedownReport


class ReasonSerializer(serializers.Serializer):
    reason = serializers.CharField(
        required=False, allow_blank=True, default="", max_length=2000
    )


class ReportCreateSerializer(serializers.Serializer):
    #: A public record reference, as in the catalog: ``Q123`` or ``hg-person-4``.
    record = serializers.CharField(max_length=80)
    concern = serializers.ChoiceField(choices=TakedownReport.CONCERNS)
    explanation = serializers.CharField(min_length=10, max_length=4000)
    contact = serializers.CharField(
        required=False, allow_blank=True, default="", max_length=255
    )

    def validate_record(self, value):
        found = public_catalog.resolve(value)
        if found is None:
            raise serializers.ValidationError("No published record has that reference.")
        return found[1]


class TriageSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=TakedownReport.STATUSES)
    note = serializers.CharField(
        required=False, allow_blank=True, default="", max_length=2000
    )


class HideSerializer(ReasonSerializer):
    record_type = serializers.CharField(max_length=48)
    record_id = serializers.IntegerField(min_value=1)


class AccessSerializer(ReasonSerializer):
    access_tier = serializers.CharField(required=False, default=None)
    care_labels = serializers.ListField(
        child=serializers.CharField(max_length=300), required=False, default=None
    )


class AnonymisationCreateSerializer(serializers.Serializer):
    close_account = serializers.BooleanField(default=False)
    note = serializers.CharField(
        required=False, allow_blank=True, default="", max_length=2000
    )


class AnonymisationSerializer(serializers.ModelSerializer):
    class Meta:
        model = AnonymisationRequest
        fields = [
            "id",
            "user_id",
            "close_account",
            "note",
            "status",
            "previewed_at",
            "decided_at",
            "created_at",
        ]


class VerificationSerializer(ReasonSerializer):
    verified = serializers.BooleanField()


class ConsentCheckSerializer(serializers.Serializer):
    note = serializers.CharField(max_length=2000)
    checked_on = serializers.DateField(required=False, default=None)


class RecordLinkSerializer(serializers.Serializer):
    record_type = serializers.CharField(max_length=48)
    record_id = serializers.IntegerField(min_value=1)


class AuthoritySerializer(serializers.ModelSerializer):
    records = RecordLinkSerializer(many=True, required=False, write_only=True)
    reason = serializers.CharField(
        required=False, allow_blank=True, write_only=True, max_length=2000
    )

    class Meta:
        model = CommunityAuthority
        fields = [
            "name",
            "kind",
            "scope_note",
            "stance",
            "stance_note",
            "stance_on",
            "records",
            "reason",
        ]
