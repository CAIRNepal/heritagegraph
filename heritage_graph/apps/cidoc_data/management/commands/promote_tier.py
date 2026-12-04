"""Promote selected CIDOC records to the public access tier.

Dry run by default: nothing is written without ``--apply`` (which also needs
``--as USERNAME`` so the audit row names who decided). Only the selected rows
change; their media and related entities keep their own tiers.

    manage.py promote_tier --domain deity --ids 4 9
    manage.py promote_tier --domain deity --tier restricted --apply --as curator

The dry run lists relations (assertions) that would become newly visible to an
anonymous viewer: it applies the change inside a transaction, asks the single
visibility resolver before and after, then rolls back.
"""

from __future__ import annotations

from apps.cidoc_data.list_visibility import (
    PUBLIC_TIER,
    apply_assertion_read_visibility,
)
from apps.cidoc_data.models import HeritageAssertion, MetaData, PromotionAudit
from django.apps import apps
from django.contrib.auth import get_user_model
from django.contrib.auth.models import AnonymousUser
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction


class _DryRunRollback(Exception):
    pass


def _domain_models() -> dict:
    return {
        m._meta.model_name: m
        for m in apps.get_models()
        if issubclass(m, MetaData) and not m._meta.abstract
    }


def _visible_assertion_ids() -> set:
    qs = apply_assertion_read_visibility(
        HeritageAssertion.objects.all(), AnonymousUser()
    )
    return set(qs.values_list("pk", flat=True))


class Command(BaseCommand):
    help = "Move selected records to the public tier (dry run unless --apply)."

    def add_arguments(self, parser):
        parser.add_argument("--domain", required=True, help="Entity model, e.g. deity")
        parser.add_argument(
            "--ids", nargs="+", type=int, help="Primary keys to promote"
        )
        parser.add_argument("--tier", help="Select records currently at this tier")
        parser.add_argument("--apply", action="store_true", help="Write the change")
        parser.add_argument("--as", dest="actor", help="Username recorded in the audit")

    def handle(self, *args, **opts):
        models = _domain_models()
        model = models.get((opts["domain"] or "").lower())
        if model is None:
            raise CommandError(
                f"Unknown domain {opts['domain']!r}. "
                f"Choose from: {', '.join(sorted(models))}"
            )
        if not opts["ids"] and not opts["tier"]:
            raise CommandError("Select records with --ids and/or --tier.")
        actor = None
        if opts["apply"]:
            if not opts["actor"]:
                raise CommandError("--apply requires --as USERNAME for the audit row.")
            if not get_user_model().objects.filter(username=opts["actor"]).exists():
                raise CommandError(f"Unknown user {opts['actor']!r}.")
            actor = opts["actor"]

        qs = model.objects.exclude(access_tier=PUBLIC_TIER)
        if opts["ids"]:
            qs = qs.filter(pk__in=opts["ids"])
        if opts["tier"]:
            qs = qs.filter(access_tier=opts["tier"])
        records = [
            {"id": pk, "old_tier": t}
            for pk, t in qs.order_by("pk").values_list("pk", "access_tier")
        ]
        if not records:
            self.stdout.write("Nothing to promote.")
            return

        before = _visible_assertion_ids()
        try:
            with transaction.atomic():
                model.objects.filter(pk__in=[r["id"] for r in records]).update(
                    access_tier=PUBLIC_TIER
                )
                newly = sorted(_visible_assertion_ids() - before, key=str)
                if opts["apply"]:
                    olds = {r["old_tier"] for r in records}
                    PromotionAudit.objects.create(
                        actor=actor,
                        domain=model._meta.model_name,
                        records=records,
                        old_tier=olds.pop() if len(olds) == 1 else "mixed",
                        new_tier=PUBLIC_TIER,
                    )
                else:
                    raise _DryRunRollback
        except _DryRunRollback:
            pass

        self.stdout.write(
            ("APPLIED" if opts["apply"] else "DRY RUN (nothing written; use --apply)")
            + f": {len(records)} {model._meta.model_name} record(s) -> {PUBLIC_TIER}"
        )
        for r in records:
            self.stdout.write(f"  record {r['id']} ({r['old_tier']})")
        self.stdout.write(f"Relations newly visible to the public: {len(newly)}")
        for pk in newly:
            self.stdout.write(f"  assertion {pk}")
