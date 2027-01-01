"""Drop-in ``list_serializer_class`` values for the review serializers.

They filter what a blind second reviewer may not see wherever the rows are
nested, and add what this app stores beside a decision.
"""

from django.db.models import Manager
from rest_framework import serializers

from .models import DecisionReason, InterestDeclaration
from .services.blind import visible_activities, visible_decisions


def _viewer(serializer):
    return getattr(serializer.context.get("request"), "user", None)


def _rows(data):
    return list(data.all() if isinstance(data, Manager) else data)


class BlindActivityListSerializer(serializers.ListSerializer):
    def to_representation(self, data):
        return super().to_representation(visible_activities(_rows(data), _viewer(self)))


def annotate_decisions(rows, output) -> list:
    """Add ``reason_code`` and ``made_before_declaration`` to each decision."""
    reasons = dict(
        DecisionReason.objects.filter(decision__in=rows).values_list(
            "decision_id", "code"
        )
    )
    declared = {}
    for entity_id, reviewer_id, at in InterestDeclaration.objects.filter(
        entity_id__in={r.entity_id for r in rows}
    ).values_list("entity_id", "reviewer_id", "created_at"):
        key = (entity_id, reviewer_id)
        declared[key] = max(at, declared.get(key, at))
    for row, item in zip(rows, output):
        item["reason_code"] = reasons.get(row.pk)
        at = declared.get((row.entity_id, row.reviewer_id))
        item["made_before_declaration"] = bool(at and row.created_at < at)
    return output


class BlindDecisionListSerializer(serializers.ListSerializer):
    def to_representation(self, data):
        rows = visible_decisions(_rows(data), _viewer(self))
        return annotate_decisions(rows, super().to_representation(rows))
