from __future__ import annotations

import re

from apps.assistant.stories import get_story
from rest_framework import serializers

MAX_MESSAGE_CHARS = 1_000
MAX_BODY_BYTES = 8 * 1024

_CONTROL_CHARS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_PATH_RE = re.compile(r"^/[-_a-zA-Z0-9/%.~]{0,198}$")


class _StrictSerializer(serializers.Serializer):
    """Rejects fields it does not declare instead of ignoring them."""

    def to_internal_value(self, data):
        if isinstance(data, dict):
            unknown = sorted(set(data) - set(self.fields))
            if unknown:
                raise serializers.ValidationError(
                    {name: "Unknown field." for name in unknown}
                )
        return super().to_internal_value(data)


class ChatContextSerializer(_StrictSerializer):
    path = serializers.RegexField(_PATH_RE, max_length=200, required=False)
    surface = serializers.ChoiceField(choices=["public", "dashboard"], required=False)


class StoryPositionSerializer(_StrictSerializer):
    """Where the visitor is in a guided story. Both fields are checked server-side."""

    id = serializers.CharField(max_length=60)
    step = serializers.IntegerField(min_value=1, max_value=99)

    def validate(self, attrs):
        story = get_story(attrs["id"])
        if story is None:
            raise serializers.ValidationError({"id": "Unknown story."})
        if story.step(attrs["step"]) is None:
            raise serializers.ValidationError({"step": "No such step."})
        return {"id": story.story_id, "step": attrs["step"]}


class ChatRequestSerializer(_StrictSerializer):
    """One new user message. History lives on the server, keyed by session."""

    message = serializers.CharField(
        max_length=MAX_MESSAGE_CHARS, allow_blank=False, trim_whitespace=True
    )
    context = ChatContextSerializer(required=False)
    story = StoryPositionSerializer(required=False)

    def validate_message(self, value: str) -> str:
        if _CONTROL_CHARS.search(value):
            raise serializers.ValidationError("Control characters are not allowed.")
        return value


class VerifyRequestSerializer(_StrictSerializer):
    token = serializers.CharField(max_length=4096, allow_blank=False)
