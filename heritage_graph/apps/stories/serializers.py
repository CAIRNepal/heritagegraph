from __future__ import annotations

import math
import re

from apps.stories import grammar
from apps.stories.models import Story, StoryChapter
from rest_framework import serializers

REF_RE = re.compile(r"^(?:Q[1-9][0-9]{0,11}|hg-[a-z]+-[0-9]{1,12})\Z")
PREDICATE_RE = re.compile(r"^[A-Za-z0-9_]{1,80}\Z")
SLUG_RE = re.compile(r"^[a-z0-9-]{1,160}\Z")
WORDS_PER_MINUTE = 150


class RefField(serializers.CharField):
    def to_internal_value(self, data):
        value = super().to_internal_value(data)
        if not REF_RE.match(value):
            raise serializers.ValidationError("Not a record reference.")
        return value


class StoryQuerySerializer(serializers.Serializer):
    """Shared by ``GET /plan/`` and ``POST /tell/``."""

    subject_ref = RefField(max_length=80)
    lens = serializers.CharField(max_length=40, default="default")
    length = serializers.ChoiceField(
        choices=sorted(grammar.LENGTHS), default=grammar.DEFAULT_LENGTH
    )

    def validate_lens(self, value):
        if not re.fullmatch(r"[a-z_]{1,40}", value):
            raise serializers.ValidationError("Unknown lens.")
        return value


class NarratorChoiceSerializer(serializers.Serializer):
    # "template" asks for the plain telling and no model call.
    provider = serializers.CharField(max_length=40)
    model = serializers.CharField(max_length=100, required=False, allow_blank=True)


def _finite(value: float) -> float:
    if not math.isfinite(value):
        raise serializers.ValidationError("Not a number.")
    return value


class SpendMixin(serializers.Serializer):
    """The visitor's ceiling and what this listening session has spent (USD).

    Both optional; the server enforces the ceiling only when it is given.
    """

    ceiling_usd = serializers.FloatField(
        required=False, min_value=0, max_value=100, validators=[_finite]
    )
    spent_usd = serializers.FloatField(
        required=False, min_value=0, max_value=1000, validators=[_finite]
    )


class ChapterRequestSerializer(SpendMixin):
    narrator = NarratorChoiceSerializer(required=False)


class TellSerializer(SpendMixin, StoryQuerySerializer):
    narrator = NarratorChoiceSerializer(required=False)
    parent = serializers.CharField(max_length=160, required=False, allow_blank=True)
    via_predicate = serializers.CharField(
        max_length=80, required=False, allow_blank=True
    )

    def validate_parent(self, value):
        if value and not SLUG_RE.match(value):
            raise serializers.ValidationError("Not a story id.")
        return value

    def validate_via_predicate(self, value):
        if value and (not PREDICATE_RE.match(value) or grammar.relation(value) is None):
            raise serializers.ValidationError("Unknown predicate.")
        return value


def minutes_for(story: Story, chapters=None) -> int:
    chapters = chapters if chapters is not None else story.chapters.all()
    words = sum(len(c.spoken_text.split()) for c in chapters)
    return max(1, round(words / WORDS_PER_MINUTE))


def narrator_label(story: Story) -> str:
    if story.narrator == Story.Narrator.TEMPLATE:
        return "Told from the records by template"
    if story.model:
        return f"Worded by {story.model} from {len(story.fact_ids)} published facts"
    return "Worded by a model from published facts"


class StorySummarySerializer(serializers.ModelSerializer):
    title = serializers.CharField(source="subject_label")
    category = serializers.CharField(source="subject_category")
    chapter_count = serializers.SerializerMethodField()
    source_count = serializers.SerializerMethodField()
    minutes = serializers.SerializerMethodField()
    narrator_label = serializers.SerializerMethodField()

    class Meta:
        model = Story
        fields = [
            "slug",
            "title",
            "subject_ref",
            "category",
            "cover",
            "lens",
            "length",
            "narrator",
            "narrator_label",
            "status",
            "chapter_count",
            "source_count",
            "minutes",
            "play_count",
            "created_at",
        ]

    def get_chapter_count(self, obj):
        # Chapters are worded on demand, so the plan says how many there will be.
        return len(obj.plan.get("beats", [])) or len(obj.chapters.all())

    def get_source_count(self, obj):
        return len(obj.packet.get("sources", []))

    def get_minutes(self, obj):
        return minutes_for(obj)

    def get_narrator_label(self, obj):
        return narrator_label(obj)


class ChapterSerializer(serializers.ModelSerializer):
    class Meta:
        model = StoryChapter
        fields = [
            "order",
            "title",
            "beat",
            "question",
            "segments",
            "spoken_text",
            "narrator",
            "model",
        ]


class StoryDetailSerializer(StorySummarySerializer):
    chapters = ChapterSerializer(many=True)
    parent = serializers.SlugRelatedField(slug_field="slug", read_only=True)
    sources = serializers.SerializerMethodField()
    facts = serializers.SerializerMethodField()
    plan = serializers.JSONField(read_only=True)
    stale = serializers.SerializerMethodField()

    class Meta(StorySummarySerializer.Meta):
        fields = [
            *StorySummarySerializer.Meta.fields,
            "parent",
            "via_predicate",
            "prompt_version",
            "plan",
            "facts",
            "sources",
            "chapters",
            "stale",
        ]

    def get_sources(self, obj):
        return obj.packet.get("sources", [])

    def get_facts(self, obj):
        return [
            {k: v for k, v in f.items() if k != "s"}
            for f in obj.packet.get("facts", [])
        ]

    def get_stale(self, obj):
        return obj.status == Story.Status.STALE
