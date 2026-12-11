"""Keep the index current. Runs after the transaction commits."""

import logging

from django.db import transaction
from django.db.models.signals import post_delete, post_save

logger = logging.getLogger(__name__)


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


def _on_save(sender, instance, **kwargs):
    if kwargs.get("raw") or sender not in _kinds():
        return
    pk = instance.pk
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


def _connect():
    from apps.cidoc_data import public_catalog as cat

    for model in cat.KIND_BY_MODEL:
        post_save.connect(
            _on_save, sender=model, dispatch_uid=f"search-save-{model.__name__}"
        )
        post_delete.connect(
            _on_delete, sender=model, dispatch_uid=f"search-del-{model.__name__}"
        )


_connect()
