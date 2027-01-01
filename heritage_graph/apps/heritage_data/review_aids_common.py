"""Shared context for the review aids: the record, its revision and its names.

The aids are read-only. Nothing here decides, prefills or changes anything.
Rows of other records are always read through ``cidoc_data.list_visibility``
or ``scope_entities_for_user``.
"""

from __future__ import annotations

from dataclasses import dataclass
from functools import cached_property

from apps.cidoc_data.list_visibility import visible_rows_q
from apps.cidoc_data.models import MetaData

# Columns the contribute API echoes into a revision; they are not claims.
INTERNAL_KEYS = frozenset(
    {"id", "cultural_entity_id", "contributor", "status", "created_at", "updated_at"}
)


def is_empty(value) -> bool:
    return value is None or value == "" or value == [] or value == {}


def data_of(revision) -> dict:
    data = revision.data if revision is not None else None
    return data if isinstance(data, dict) else {}


def visible_objects(model, ids, user) -> dict:
    """``{pk: row}`` for the rows of ``model`` this viewer may read."""
    qs = model.objects.filter(pk__in=list(ids))
    if issubclass(model, MetaData):
        qs = qs.filter(visible_rows_q(user, model))
    return {row.pk: row for row in qs}


def label_of(obj) -> str:
    return getattr(obj, "name", None) or getattr(obj, "title", None) or str(obj)


def claim_value(value) -> str:
    """One display string for a stored value (a nested key renders as its name)."""
    if isinstance(value, dict):
        named = value.get("name") or value.get("title") or value.get("id")
        if named:
            return str(named)
        return "; ".join(f"{k}: {claim_value(v)}" for k, v in value.items())
    if isinstance(value, (list, tuple)):
        return ", ".join(claim_value(v) for v in value)
    return str(value)


@dataclass
class AidContext:
    entity: object
    user: object

    @cached_property
    def revision(self):
        return self.entity.current_revision or self.entity.get_latest_revision()

    @cached_property
    def data(self) -> dict:
        return data_of(self.revision)

    @cached_property
    def record(self):
        from .models import _resolve_linked_cidoc_instance

        return _resolve_linked_cidoc_instance(self.entity)

    @cached_property
    def slots(self) -> dict:
        """Field definitions from the registry, for human labels."""
        if self.record is None:
            return {}
        from apps.cidoc_data.registry_slots import registry_fields_for_model

        return registry_fields_for_model(type(self.record))

    def field_label(self, key: str) -> str:
        label = (self.slots.get(key) or {}).get("label")
        if label:
            return label
        return key.strip("_").replace("_", " ").replace(".", " ").capitalize()

    @cached_property
    def record_type(self) -> str | None:
        from .serializers import record_type_label

        return record_type_label(self.entity)
