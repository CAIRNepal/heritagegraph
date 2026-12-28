from apps.cidoc_data import public_catalog
from rest_framework import serializers

from .models import TranslationSuggestion


class SuggestionInputSerializer(serializers.Serializer):
    """What a client may send. The source text is read from the record, never from the client."""

    ref = serializers.CharField(max_length=64)
    slot = serializers.CharField(max_length=64)
    language = serializers.CharField(max_length=16)


class HumanSuggestionInputSerializer(SuggestionInputSerializer):
    text = serializers.CharField(max_length=20_000, trim_whitespace=True)


class DecisionInputSerializer(serializers.Serializer):
    note = serializers.CharField(max_length=2000, required=False, allow_blank=True, default="")


class SuggestionSerializer(serializers.ModelSerializer):
    ref = serializers.SerializerMethodField()
    record_name = serializers.SerializerMethodField()
    created_by = serializers.SlugRelatedField(slug_field="username", read_only=True)
    reviewed_by = serializers.SlugRelatedField(slug_field="username", read_only=True)

    class Meta:
        model = TranslationSuggestion
        fields = [
            "id",
            "ref",
            "record_name",
            "slot",
            "language",
            "text",
            "source_language",
            "source_text",
            "origin",
            "engine",
            "status",
            "created_by",
            "reviewed_by",
            "reviewed_at",
            "review_note",
            "created_at",
        ]
        read_only_fields = fields

    def get_ref(self, obj):
        kind = public_catalog.KIND_BY_MODEL.get(obj.content_type.model_class())
        return f"hg-{kind.key}-{obj.object_id}" if kind else ""

    def get_record_name(self, obj):
        target = obj.target
        return str(getattr(target, "name", "") or "")
