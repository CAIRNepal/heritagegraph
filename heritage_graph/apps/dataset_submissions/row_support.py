"""Which datasets state each catalog row, and what the row shows because of it.

A row's columns are composed from the datasets that currently support it, so the
result does not depend on the order they arrived in (only a newer version of one
dataset overlays its older one):

* One dataset is primary: the one that states the most fields, then the freest
  licence, then institution and title. It fills name, fields, credit and licence.
* Another dataset under the same licence, or CC0, fills only columns the primary
  leaves empty.
* Everything else another dataset says is kept apart, as ``also_stated``, with
  its own source and licence. No text moves under a licence it was not given.

A column a curator changed since the last import is left as it is.
"""

from __future__ import annotations

import re
from typing import Any

from apps.cidoc_data import public_catalog as cat
from apps.cidoc_data.models import DataSource, LodExternalIdentity
from apps.cidoc_data.publication_policy import PUBLISHED_STATUSES
from django.conf import settings
from django.contrib.contenttypes.models import ContentType
from django.utils import timezone
from rdflib import Graph

from . import storage
from .models import DatasetRowState, DatasetRowSupport, DatasetSubmission

CC0 = "https://creativecommons.org/publicdomain/zero/1.0/"
ALWAYS = ("name", "labels", "source_citation", "country")
PART_SUFFIX = re.compile(r" \(part \d+ of \d+\)$")
WITHDRAWN_ROW_STATUS = "draft"  # withheld by publication_policy; curators can re-publish


def dataset_title(submission: DatasetSubmission) -> str:
    """The name readers see: the parts of one split upload share it."""
    return PART_SUFFIX.sub("", submission.title)


# ── composing ────────────────────────────────────────────────────────────


def lineage(submission: DatasetSubmission) -> list[DatasetSubmission]:
    """``submission`` and the ones it corrects, newest first."""
    chain = [submission]
    while chain[-1].resubmission_of_id and len(chain) < 100:
        chain.append(chain[-1].resubmission_of)
    return chain


def _dataset_key(submission: DatasetSubmission) -> tuple:
    """The parts and versions of one dataset share this."""
    root = lineage(submission)[-1]
    return (root.contributor_id, root.institution, root.licence, dataset_title(root))


def _licence_rank(iri: str) -> int:
    if iri == CC0:
        return 0
    if "licenses/by/" in iri or "licence-ouverte" in iri:
        return 1
    if "by-sa" in iri:
        return 2
    return 3


def _empty(value: Any) -> bool:
    return value in (None, "", {}, "Other")


def _datasets(supports: list[tuple[DatasetSubmission, dict]]) -> list[dict]:
    """One merged statement per dataset, the primary first."""
    groups: dict[tuple, dict] = {}
    for submission, facts in sorted(supports, key=lambda s: (s[0].created_at, str(s[0].pk))):
        found = groups.setdefault(
            _dataset_key(submission),
            {"name": "", "fields": {}, "labels": {}, "citation": "", "country": ""},
        )
        for name in ("name", "citation", "country"):
            found[name] = facts.get(name) or found[name]
        found["fields"].update(facts.get("fields") or {})
        found["labels"].update(facts.get("labels") or {})
        found["submission"] = submission
    return sorted(
        groups.values(),
        key=lambda d: (
            -sum(not _empty(v) for v in d["fields"].values()),
            _licence_rank(d["submission"].licence),
            d["submission"].institution,
            d["submission"].title,
            d["submission"].sha256,
        ),
    )


def compose(supports: list[tuple[DatasetSubmission, dict]]) -> dict:
    """``{primary, columns, borrowed, also}`` for one row's live supports."""
    primary, *others = _datasets(supports)
    licence = primary["submission"].licence
    columns = {
        **primary["fields"],
        "name": primary["name"],
        "labels": dict(primary["labels"]),
        "source_citation": primary["citation"],
        "country": primary["country"],
    }
    borrowed: dict[str, str] = {}
    also = []
    for other in others:
        submission = other["submission"]
        same_terms = submission.licence in (licence, CC0)
        apart: dict[str, Any] = {}
        for name, value in other["fields"].items():
            if _empty(value):
                continue
            if same_terms and _empty(columns.get(name)):
                columns[name] = value
                borrowed[name] = f"{dataset_title(submission)}. {submission.institution}."
            elif str(columns.get(name)) != str(value):
                apart[name] = value
        if other["name"] and other["name"] != columns["name"]:
            apart["name"] = other["name"]
        if same_terms:
            for language, text in other["labels"].items():
                columns["labels"].setdefault(language, text)
        columns["country"] = columns["country"] or other["country"]  # a code, not text
        also.append({"submission": submission, "facts": apart, "citation": other["citation"]})
    return {"primary": primary["submission"], "columns": columns, "borrowed": borrowed, "also": also}


# ── stored facts ─────────────────────────────────────────────────────────


# An address of ours inside a citation: a node of the source graph, not a page.
INTERNAL = re.compile(r"https?://(?:cair-nepal\.org|w3id\.org)/heritagegraph/\S+")


def _title_of(address: str) -> str:
    """The name of the imported record a source graph's address stands for, else ""."""
    token = address.rstrip("/").rsplit("/", 1)[-1]
    identity = LodExternalIdentity.objects.filter(
        external_iri__in=[address, f"{settings.HERITAGE_RESOURCE_NS}document/{token}"]
    ).first()
    if identity is None:
        return ""
    model = identity.content_type.model_class()
    row = model.objects.filter(pk=identity.object_id).first()
    return row.name if row is not None and is_public_row(row) else ""


def public_citations(lines: list[str]) -> list[str]:
    """``lines`` fit to show: an address of ours gives way to the title, or goes."""
    out = []
    for line in lines:
        found = INTERNAL.search(line)
        if found:
            address = found.group(0).rstrip(".,;)")
            title = _title_of(address) if found.group(0) == line.strip() else ""
            line = title or INTERNAL.sub("", line).strip(" .,;:")
        if line:
            out.append(line)
    return list(dict.fromkeys(out))


def facts_of(plan, submission) -> dict:
    """What one file says about one subject."""
    from .catalog_sync import citation_for

    return {
        "key": plan.key,
        "name": plan.name,
        "fields": dict(plan.fields),
        "labels": dict(plan.labels),
        "citation": "\n".join(public_citations(plan.sources)) or citation_for(submission),
        "country": submission.country,
    }


class StoredFacts:
    """Facts of supports that predate this table, read again from the stored file."""

    def __init__(self):
        self.plans: dict = {}

    def of(self, support: DatasetRowSupport, row: Any) -> dict:
        if support.facts is not None:
            return support.facts
        from .catalog_sync import find_row, plan_catalog

        submission = support.submission
        if submission.pk not in self.plans:
            found: dict = {}
            try:
                graph = Graph().parse(
                    data=storage.read_original(submission.storage_key), format="turtle"
                )
                for plan in plan_catalog(graph).subjects:
                    target = find_row(plan.key, plan.iri, plan.token, plan.labels)
                    if target is not None:
                        found[(type(target), target.pk)] = plan
            except Exception:  # noqa: BLE001 - a missing file leaves the row as it is
                found = {}
            self.plans[submission.pk] = found
        plan = self.plans[submission.pk].get((type(row), row.pk))
        if plan is None:
            return {
                "name": row.name,
                "fields": {},
                "labels": dict(row.labels or {}),
                "citation": row.source_citation,
                "country": row.country or "",
            }
        support.facts = facts_of(plan, submission)
        support.save(update_fields=["facts", "updated_at"])
        return support.facts


def content_type_of(row: Any) -> ContentType:
    return ContentType.objects.get_for_model(type(row), for_concrete_model=True)


def live_supports(row: Any):
    return (
        DatasetRowSupport.objects.filter(
            content_type=content_type_of(row), object_id=str(row.pk), withdrawn_at__isnull=True
        )
        .select_related("submission")
        .order_by("created_at")
    )


def state_of(row: Any) -> DatasetRowState:
    state, _ = DatasetRowState.objects.get_or_create(
        content_type=content_type_of(row), object_id=str(row.pk)
    )
    return state


def is_public_row(row: Any) -> bool:
    return row.status in PUBLISHED_STATUSES and getattr(row, "access_tier", "public") == "public"


def snapshot(row: Any, names) -> dict:
    values = {name: getattr(row, name) for name in names}
    values["source_id"] = str(row.source_id) if row.source_id else None
    return values


def managed_columns(key: str) -> tuple[str, ...]:
    """Every column an import can write for a kind."""
    from .catalog_sync import ALIAS_COLUMNS, FIELD_MAP, NOTE_COLUMNS, NOTE_FIELD

    names = [*ALWAYS, NOTE_FIELD.get(key, "note"), *ALIAS_COLUMNS]
    names += [name for _p, name, _m in FIELD_MAP.get(key, ())]
    names += [name for _opening, name in NOTE_COLUMNS.get(key, ())]
    have = {f.name for f in cat.KIND_BY_KEY[key].model._meta.concrete_fields}
    return tuple(dict.fromkeys(n for n in names if n in have))


def written_before(row: Any, state: DatasetRowState, reader: StoredFacts) -> dict:
    """What the last import left in the row; rebuilt for rows older than that record."""
    if state.written is not None:
        return state.written
    # Rows were then written by one import after another, the row's source last.
    from .importer import graph_iri_for

    holder = row.source.pid if row.source_id else ""
    supports = sorted(
        live_supports(row), key=lambda s: graph_iri_for(s.submission) == holder
    )
    written: dict = {}
    for support in supports:
        facts = reader.of(support, row)
        columns = {
            **(facts.get("fields") or {}),
            "name": facts.get("name"),
            "labels": facts.get("labels"),
            "source_citation": facts.get("citation"),
            "country": facts.get("country"),
        }
        written.update({k: v for k, v in columns.items() if not _empty(v)})
    return written


# ── writing a row ────────────────────────────────────────────────────────


def apply(row: Any, state: DatasetRowState, composed: dict, is_new: bool = False) -> list[str]:
    """Set the composed columns on ``row``; returns those left to a curator's value.

    The caller saves the row and then calls :func:`remember`.
    """
    from .catalog_sync import ensure_data_source

    base = {} if state.dataset_created else (state.original or {})
    written = dict(state.written or {})
    columns = {k: v for k, v in composed["columns"].items() if not _empty(v)}
    borrowed_before = written.pop("_field_sources", [])
    fields = {f.name: f for f in row._meta.concrete_fields}
    kept = []
    for name in dict.fromkeys([*written, *columns]):
        if name not in fields:
            continue
        current = getattr(row, name)
        default = fields[name].get_default()
        baseline = written.get(name, base.get(name, default))
        if not is_new and current != baseline and current != default and not _empty(current):
            if current != columns.get(name):
                kept.append(name)
            continue
        setattr(row, name, columns.get(name, base.get(name, default)))
        if name in columns:
            written[name] = columns[name]
        else:
            written.pop(name, None)
    sources = dict(row.field_sources or {})
    for name in borrowed_before:
        sources.pop(name, None)
    borrowed = {k: v for k, v in composed["borrowed"].items() if k in written}
    sources.update(borrowed)
    row.field_sources = sources
    written["_field_sources"] = sorted(borrowed)
    row.source = ensure_data_source(composed["primary"])
    state.written = written
    return kept


def remember(row: Any, state: DatasetRowState) -> None:
    """Keep what the row holds after saving, to tell a later curator edit apart."""
    state.written = {
        name: value if name == "_field_sources" else getattr(row, name)
        for name, value in (state.written or {}).items()
    }
    state.save()


# ── withdrawing ──────────────────────────────────────────────────────────


def rows_of(submission) -> list[tuple[Any, list, DatasetRowState]]:
    """``(row, other live supports, state)`` for each row ``submission`` supports."""
    found = []
    supports = DatasetRowSupport.objects.filter(
        submission=submission, withdrawn_at__isnull=True
    ).select_related("content_type")
    for support in supports:
        model = support.content_type.model_class()
        row = model.objects.filter(pk=support.object_id).select_related("source").first()
        if row is None:
            continue
        others = [s for s in live_supports(row) if s.submission_id != submission.pk]
        found.append((row, others, state_of(row)))
    return found


def withdraw(submission) -> None:
    """Take ``submission``'s statements off every row it supports."""
    reader = StoredFacts()
    for row, others, state in rows_of(submission):
        state.written = written_before(row, state, reader)
        if others:
            apply(row, state, compose([(s.submission, reader.of(s, row)) for s in others]))
            row.save()
            remember(row, state)
        elif state.dataset_created:
            if is_public_row(row):
                row.status = WITHDRAWN_ROW_STATUS
                row.save()  # post_save removes the entity from graph/public
                state.withdrawn_by = submission
            state.save()
        elif state.original is not None:
            _restore(row, state)
    DatasetRowSupport.objects.filter(submission=submission, withdrawn_at__isnull=True).update(
        withdrawn_at=timezone.now()
    )


def _restore(row: Any, state: DatasetRowState) -> None:
    """Give a curator's row back what it held before any dataset touched it."""
    original = state.original
    written = state.written or {}
    sources = dict(row.field_sources or {})
    for name in written.get("_field_sources", []):
        sources.pop(name, None)
    for name, value in written.items():
        if name != "_field_sources" and name in original and getattr(row, name) == value:
            setattr(row, name, original[name])
    row.field_sources = sources
    row.source_id = original.get("source_id")
    row.save()
    state.written = None
    state.original = None
    state.save()


# ── reading for the public record ────────────────────────────────────────


def stated_apart(row: Any) -> tuple[list[dict], list[dict]]:
    """``(sources, also_stated)`` from the datasets that are not the row's primary."""
    supports = list(live_supports(row))
    if len(supports) < 2:
        return [], []
    from .importer import graph_iri_for

    reader = StoredFacts()
    composed = compose([(s.submission, reader.of(s, row)) for s in supports])
    kind = next((k for k in cat.KINDS if k.model is type(row)), None)
    labels = dict(kind.facts) if kind else {}
    labels.update(
        {"name": "Name", "note": "Note", "description": "Description", "biography": "Biography"}
    )
    sources, also = [], []
    for other in composed["also"]:
        submission = other["submission"]
        source = DataSource.objects.filter(pid=graph_iri_for(submission)).first()
        if source is None or source.access_tier != "public":
            continue
        sources.append(cat.source_entry(source))
        if not other["facts"]:
            continue
        also.append(
            {
                "source": dataset_title(submission),
                "institution": submission.institution,
                "licence": cat.licence_label(submission.licence),
                "licence_url": submission.licence,
                "citation": other["citation"],
                "facts": [
                    {
                        "label": labels.get(name, name.replace("_", " ").capitalize()),
                        "value": str(value),
                    }
                    for name, value in other["facts"].items()
                ],
            }
        )
    return sources, also
