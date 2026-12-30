"""Keep the index current. Runs after the transaction commits."""

import logging
from contextlib import contextmanager
from contextvars import ContextVar

from django.db import transaction
from django.db.models.signals import post_delete, post_save

from . import versioning

logger = logging.getLogger(__name__)

BATCH_SIZE = 500

# {model: {pk, ...}} saved inside ``batched_reindex``, else None.
_batch: ContextVar[dict | None] = ContextVar("search_reindex_batch", default=None)
# Set once a batch has asked for the version bump its new claims need.
_claims_bumped: ContextVar[bool] = ContextVar("search_claims_bumped", default=False)


def _kinds():
    from apps.cidoc_data import public_catalog as cat

    return cat.KIND_BY_MODEL


def _reindex_one(model, pk):
    from . import indexing

    kind = _kinds().get(model)
    if kind is None:
        return
    try:
        obj = kind.model.objects.get(pk=pk)
    except kind.model.DoesNotExist:
        indexing.remove_record(kind.key, pk)
        return
    try:
        indexing.index_record(kind, obj)
    except Exception:  # search must never break a save
        logger.exception("search index update failed for %s %s", kind.key, pk)


@contextmanager
def batched_reindex():
    """Index the records saved inside the block together, after commit.

    Use it around bulk writes, inside their transaction: one index transaction
    per ``BATCH_SIZE`` records instead of one per record.
    """
    if _batch.get() is not None:
        yield
        return
    pending: dict[type, dict] = {}
    token = _batch.set(pending)
    bumped = _claims_bumped.set(False)
    try:
        yield
    finally:
        _batch.reset(token)
        _claims_bumped.reset(bumped)
    if pending:
        transaction.on_commit(lambda: _reindex_many(pending))


def _reindex_many(pending):
    from . import indexing

    for model, saved in pending.items():
        kind = _kinds()[model]
        pks = list(saved)
        for start in range(0, len(pks), BATCH_SIZE):
            chunk = pks[start : start + BATCH_SIZE]
            try:
                objs = list(kind.model.objects.filter(pk__in=chunk))
                for gone in set(chunk) - {obj.pk for obj in objs}:
                    indexing.remove_record(kind.key, gone)
                indexing.index_records(kind, objs)
            except Exception:  # one bad record must not leave the others unindexed
                logger.exception("batched search index update failed for %s", kind.key)
                for pk in chunk:
                    _reindex_one(model, pk)


def _on_save(sender, instance, **kwargs):
    if kwargs.get("raw") or sender not in _kinds():
        return
    pk = instance.pk
    pending = _batch.get()
    if pending is not None:
        pending.setdefault(sender, {})[pk] = None  # ordered, without duplicates
        return
    transaction.on_commit(lambda: _reindex_one(sender, pk))


def _on_delete(sender, instance, **kwargs):
    kind = _kinds().get(sender)
    if kind is None:
        return
    pk = instance.pk

    def _remove():
        from . import indexing

        try:
            indexing.remove_record(kind.key, pk)
        except Exception:
            logger.exception("search index removal failed for %s %s", kind.key, pk)

    transaction.on_commit(_remove)


def _on_structure(sender, instance, **kwargs):
    """A place's listing depends on the structures there, so index it again."""
    place = instance.has_current_location_id
    if kwargs.get("raw") or not place:
        return
    from apps.cidoc_data.models import Location

    pending = _batch.get()
    if pending is not None:
        pending.setdefault(Location, {})[place] = None
        return
    transaction.on_commit(lambda: _reindex_one(Location, place))


def _on_claim(sender, instance, **kwargs):
    """A claim is not indexed, but cached relation facets are read from claims.

    A bulk write accepts claims by the thousand, so inside ``batched_reindex``
    they ask for one bump between them. A claim that is not accepted may be
    one being taken down: it always asks for its own, as does a deletion
    (``_on_claim_deleted``).
    """
    if kwargs.get("raw"):
        return
    if _batch.get() is not None and instance.reconciliation_status == "accepted":
        if _claims_bumped.get():
            return
        _claims_bumped.set(True)
    transaction.on_commit(versioning.bump)


def _on_claim_deleted(sender, instance, **kwargs):
    transaction.on_commit(versioning.bump)


def _connect():
    from apps.cidoc_data import public_catalog as cat
    from apps.cidoc_data.models import ArchitecturalStructure, HeritageAssertion

    post_save.connect(
        _on_claim, sender=HeritageAssertion, dispatch_uid="search-claim"
    )
    post_delete.connect(
        _on_claim_deleted, sender=HeritageAssertion, dispatch_uid="search-claim-del"
    )

    post_save.connect(
        _on_structure,
        sender=ArchitecturalStructure,
        dispatch_uid="search-place-of-structure",
    )
    post_delete.connect(
        _on_structure,
        sender=ArchitecturalStructure,
        dispatch_uid="search-place-of-structure-del",
    )

    for model in cat.KIND_BY_MODEL:
        post_save.connect(
            _on_save, sender=model, dispatch_uid=f"search-save-{model.__name__}"
        )
        post_delete.connect(
            _on_delete, sender=model, dispatch_uid=f"search-del-{model.__name__}"
        )


_connect()
