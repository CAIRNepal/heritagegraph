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

import logging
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

logger = logging.getLogger(__name__)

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
    """Facts of supports that predate this table, read again from the stored file.

    Used only while writing: a public read never opens a file. ``save`` keeps
    what was read, so each support is read once.
    """

    def __init__(self):
        self.plans: dict = {}
        self.read: list = []

    def _plans_of(self, submission) -> dict:
        """``{(model, pk): plan}`` for the file of ``submission``, parsed once."""
        if submission.pk not in self.plans:
            from .catalog_sync import CHUNK_SIZE, _existing_rows, plan_catalog

            found: dict = {}
            try:
                graph = Graph().parse(
                    data=storage.read_original(submission.storage_key), format="turtle"
                )
                subjects = plan_catalog(graph).subjects
                for start in range(0, len(subjects), CHUNK_SIZE):
                    chunk = subjects[start : start + CHUNK_SIZE]
                    rows, _ = _existing_rows(chunk)
                    for plan in chunk:
                        target = rows[plan.iri]
                        if target is not None:
                            found[(type(target), target.pk)] = plan
            except Exception:  # noqa: BLE001 - a missing file leaves the row as it is
                logger.exception("Could not read the file of dataset submission %s", submission.pk)
            self.plans[submission.pk] = found
        return self.plans[submission.pk]

    def of(self, support: DatasetRowSupport, row: Any) -> dict:
        if support.facts is not None:
            return support.facts
        from .catalog_sync import legacy_columns

        submission = support.submission
        plan = self._plans_of(submission).get((type(row), row.pk))
        if plan is None:
            # Nothing of it is shown as the dataset's own words (``stated_apart``).
            support.facts = {
                "fallback": True,
                "name": row.name,
                "fields": {},
                "labels": dict(row.labels or {}),
                "citation": row.source_citation,
                "country": row.country or "",
            }
        else:
            support.facts = {
                **facts_of(plan, submission),
                "legacy": legacy_columns(plan, submission),
            }
        self.read.append(support)
        return support.facts

    def save(self) -> None:
        now = timezone.now()
        for support in self.read:
            support.updated_at = now
        DatasetRowSupport.objects.bulk_update(
            [s for s in self.read if not s._state.adding], ["facts", "updated_at"], batch_size=500
        )
        self.read = []


def content_type_of(row: Any) -> ContentType:
    return ContentType.objects.get_for_model(type(row), for_concrete_model=True)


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


def submissions_of(supports):
    """The submissions of ``supports``, without their validation reports."""
    return (
        DatasetSubmission.objects.filter(pk__in={s.submission_id for s in supports})
        .select_related("contributor")
        .defer("validation_report")
    )


# ── many rows at once ────────────────────────────────────────────────────


class RowBook:
    """The states and supports of many rows, read and written together."""

    def __init__(self, rows):
        from .importer import graph_iri_for

        rows = [r for r in rows if r is not None]
        by_type: dict[int, set] = {}
        for row in rows:
            by_type.setdefault(content_type_of(row).pk, set()).add(str(row.pk))
        self.states: dict[tuple, DatasetRowState] = {}
        self.supports: dict[tuple, list] = {}
        self.submissions: dict = {}  # one instance each, so lookups on it are cached
        self.sources: dict = {}
        self.reader = StoredFacts()
        self._new_states: list = []
        self._states: dict = {}
        self._new_supports: list = []
        self._supports: dict = {}
        for type_id, ids in by_type.items():
            for state in DatasetRowState.objects.filter(content_type_id=type_id, object_id__in=ids):
                self.states[(type_id, state.object_id)] = state
            found = list(
                DatasetRowSupport.objects.filter(
                    content_type_id=type_id, object_id__in=ids
                ).order_by("created_at")
            )
            # Read apart from the supports: a submission's report can be megabytes,
            # and a join would repeat it on every row.
            for submission in submissions_of(found):
                self.shared(submission)
            for support in found:
                support.submission = self.submissions[support.submission_id]
                self.supports.setdefault((type_id, support.object_id), []).append(support)
        self.source_pids = dict(
            DataSource.objects.filter(
                pk__in={r.source_id for r in rows if r.source_id}
            ).values_list("pk", "pid")
        )
        probe = DatasetSubmission()
        self.graph_namespace = graph_iri_for(probe).removesuffix(str(probe.pk))

    def shared(self, submission: DatasetSubmission) -> DatasetSubmission:
        return self.submissions.setdefault(submission.pk, submission)

    @staticmethod
    def key(row: Any) -> tuple:
        return (content_type_of(row).pk, str(row.pk))

    def state(self, row: Any) -> DatasetRowState:
        key = self.key(row)
        if key not in self.states:
            self.states[key] = DatasetRowState(content_type_id=key[0], object_id=key[1])
        return self.states[key]

    def all_supports(self, row: Any) -> list:
        return self.supports.get(self.key(row), [])

    def live(self, row: Any, without=None) -> list:
        return [
            s
            for s in self.all_supports(row)
            if s.withdrawn_at is None and s.submission_id != without
        ]

    def source_pid(self, row: Any) -> str:
        return self.source_pids.get(row.source_id) or "" if row.source_id else ""

    def has_curator_source(self, row: Any) -> bool:
        return bool(row.source_id) and not self.source_pid(row).startswith(self.graph_namespace)

    def source(self, submission: DatasetSubmission) -> DataSource:
        from .catalog_sync import ensure_data_source

        if submission.pk not in self.sources:
            source = ensure_data_source(submission)
            self.sources[submission.pk] = source
            self.source_pids[source.pk] = source.pid
        return self.sources[submission.pk]

    def keep_state(self, row: Any, state: DatasetRowState) -> None:
        self.states[self.key(row)] = state
        if state._state.adding:
            if state.pk not in self._states:
                self._new_states.append(state)
        self._states[state.pk] = state

    def support(self, row: Any, submission: DatasetSubmission, facts: dict) -> None:
        """``submission`` states ``row``."""
        for support in self.all_supports(row):
            if support.submission_id == submission.pk:
                support.facts, support.withdrawn_at = facts, None
                self._supports[support.pk] = support
                return
        type_id, object_id = self.key(row)
        support = DatasetRowSupport(
            content_type_id=type_id,
            object_id=object_id,
            submission=self.shared(submission),
            facts=facts,
        )
        self.supports.setdefault((type_id, object_id), []).append(support)
        self._new_supports.append(support)

    def withdraw_support(self, row: Any, submission) -> None:
        for support in self.live(row):
            if support.submission_id == submission.pk:
                support.withdrawn_at = timezone.now()
                self._supports[support.pk] = support

    def flush(self) -> None:
        now = timezone.now()
        states = [s for s in self._states.values() if not s._state.adding]
        supports = [s for s in self._supports.values() if not s._state.adding]
        for item in [*states, *supports]:
            item.updated_at = now
        DatasetRowState.objects.bulk_create(self._new_states, batch_size=500)
        DatasetRowState.objects.bulk_update(
            states, ["dataset_created", "original", "written", "withdrawn_by", "updated_at"],
            batch_size=500,
        )
        DatasetRowSupport.objects.bulk_create(self._new_supports, batch_size=500)
        DatasetRowSupport.objects.bulk_update(
            supports, ["facts", "withdrawn_at", "updated_at"], batch_size=500
        )
        for item in [*self._new_states, *self._new_supports]:
            item._state.adding = False
        self._new_states, self._new_supports = [], []
        self._states, self._supports = {}, {}
        self.reader.save()


def _columns_of(facts: dict) -> dict:
    return {
        **(facts.get("fields") or {}),
        "name": facts.get("name"),
        "labels": facts.get("labels"),
        "source_citation": facts.get("citation"),
        "country": facts.get("country"),
    }


def written_before(row: Any, state: DatasetRowState, book: RowBook) -> dict:
    """What the last import left in the row.

    Rows older than that record are compared with every form an import could have
    given each column: what the files say as read now, and as the importer before
    this table wrote them. Withdrawn datasets count, since their text may remain.
    """
    if state.written is not None:
        return state.written
    holder = book.source_pid(row)
    supports = sorted(
        book.all_supports(row),
        key=lambda s: holder == f"{book.graph_namespace}{s.submission_id}",
    )
    forms: dict[str, list] = {}
    old_columns: set = set()
    for support in supports:
        facts = book.reader.of(support, row)
        legacy = facts.get("legacy") or {}
        for columns in (_columns_of(facts), legacy):
            for name, value in columns.items():
                if value not in (None, "", {}):
                    forms.setdefault(name, []).append(value)
        old_columns |= {name for name, value in legacy.items() if value not in (None, "", {})}
    written: dict = {}
    for name, values in forms.items():
        current = getattr(row, name, None)
        if current in values:
            written[name] = current
        elif not (_empty(current) and name not in old_columns):
            written[name] = values[-1]  # differs: someone has edited it since
    return written


# ── writing a row ────────────────────────────────────────────────────────


def apply(
    row: Any, state: DatasetRowState, composed: dict, book: RowBook, is_new: bool = False
) -> list[str]:
    """Set the composed columns on ``row``; returns those left to a curator's value.

    The caller saves the row and then calls :func:`remember` with what is returned.
    """
    base = {} if state.dataset_created else (state.original or {})
    previous = dict(state.written or {})
    borrowed_before = previous.pop("_field_sources", [])
    written = dict(previous)
    columns = {k: v for k, v in composed["columns"].items() if not _empty(v)}
    fields = {f.name: f for f in row._meta.concrete_fields}
    kept = []
    for name in dict.fromkeys([*previous, *columns]):
        if name not in fields:
            continue
        current = getattr(row, name)
        default = fields[name].get_default()
        baseline = previous.get(name, base.get(name, default))
        value = columns.get(name, base.get(name, default))
        edited = current != baseline and not (_empty(current) and _empty(baseline))
        if not is_new and edited and current != value:
            kept.append(name)  # the baseline stays, so the next write sees the edit too
            continue
        setattr(row, name, value)
        if name in columns:
            written[name] = value
        else:
            written.pop(name, None)
    sources = dict(row.field_sources or {})
    for name in borrowed_before:
        sources.pop(name, None)
    borrowed = {k: v for k, v in composed["borrowed"].items() if k in written and k not in kept}
    sources.update(borrowed)
    row.field_sources = sources
    written["_field_sources"] = sorted(borrowed)
    if not is_new and state.written and book.has_curator_source(row):
        kept.append("source")
    else:
        row.source = book.source(composed["primary"])
    state.written = written
    return kept


def remember(row: Any, state: DatasetRowState, kept: list[str]) -> None:
    """Keep what the row holds after saving, to tell a later curator edit apart."""
    state.written = {
        name: value if name == "_field_sources" or name in kept else getattr(row, name)
        for name, value in (state.written or {}).items()
    }


# ── withdrawing ──────────────────────────────────────────────────────────


#: What withdrawing a dataset does to a row it supports.
HAND_OVER, UNPUBLISH, RESOURCED, RESTORE, NO_ORIGINAL, NOTHING = (
    "hand_over", "unpublish", "resourced", "restore", "no_original", "nothing",
)  # fmt: skip


def rows_of(submission) -> tuple[list[tuple[Any, list, DatasetRowState, str]], RowBook]:
    """``(row, other live supports, state, action)`` for each row ``submission`` supports."""
    wanted: dict[int, list[str]] = {}
    for type_id, object_id in DatasetRowSupport.objects.filter(
        submission=submission, withdrawn_at__isnull=True
    ).values_list("content_type_id", "object_id"):
        wanted.setdefault(type_id, []).append(object_id)
    rows: list = []
    for type_id, ids in wanted.items():
        model = ContentType.objects.get_for_id(type_id).model_class()
        for start in range(0, len(ids), 500):
            rows += model.objects.filter(pk__in=ids[start : start + 500])
    book = RowBook(rows)
    found = []
    for row in rows:
        others = book.live(row, without=submission.pk)
        state = book.state(row)
        mine = book.source_pid(row) == f"{book.graph_namespace}{submission.pk}"
        if others:
            action = HAND_OVER
        elif state.dataset_created:
            action = RESOURCED if book.has_curator_source(row) else UNPUBLISH
        elif state.original is not None:
            action = RESTORE
        else:
            action = NO_ORIGINAL if mine else NOTHING
        found.append((row, others, state, action))
    return found, book


def withdraw(submission, found, book: RowBook) -> None:
    """Take ``submission``'s statements off the rows of :func:`rows_of`."""
    for row, others, state, action in found:
        state.written = written_before(row, state, book)
        if action == HAND_OVER:
            composed = compose([(s.submission, book.reader.of(s, row)) for s in others])
            kept = apply(row, state, composed, book)
            row.save()
            remember(row, state, kept)
        elif action == UNPUBLISH:
            if is_public_row(row):
                row.status = WITHDRAWN_ROW_STATUS
                row.save()  # post_save removes the entity from graph/public
                state.withdrawn_by = submission
        elif action == RESTORE:
            _restore(row, state)
        elif action == NO_ORIGINAL:
            _drop_borrowed(row, state)
            row.source = None
            row.save()
        book.keep_state(row, state)
        book.withdraw_support(row, submission)
    book.flush()


def _drop_borrowed(row: Any, state: DatasetRowState) -> None:
    sources = dict(row.field_sources or {})
    for name in (state.written or {}).get("_field_sources", []):
        sources.pop(name, None)
    row.field_sources = sources


def _restore(row: Any, state: DatasetRowState) -> None:
    """Give a curator's row back what it held before any dataset touched it."""
    original = state.original
    written = state.written or {}
    _drop_borrowed(row, state)
    for name, value in written.items():
        if name != "_field_sources" and name in original and getattr(row, name) == value:
            setattr(row, name, original[name])
    row.source_id = original.get("source_id")
    row.save()
    state.written = {}  # no dataset text is left in the row
    state.original = None


# ── reading for the public record ────────────────────────────────────────


def stated_apart(row: Any) -> tuple[list[dict], list[dict]]:
    """``(sources, also_stated)`` from the datasets that are not the row's primary."""
    supports = list(
        DatasetRowSupport.objects.filter(
            content_type=content_type_of(row), object_id=str(row.pk), withdrawn_at__isnull=True
        ).order_by("created_at")
    )
    # Facts not yet read from their file are left out: a public read opens none.
    supports = [s for s in supports if s.facts is not None and not s.facts.get("fallback")]
    if len(supports) < 2:
        return [], []
    from .importer import graph_iri_for

    found = {s.pk: s for s in submissions_of(supports)}
    for support in supports:
        support.submission = found[support.submission_id]
    composed = compose([(s.submission, s.facts) for s in supports])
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
