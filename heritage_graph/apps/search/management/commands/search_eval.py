import json

from apps.search import evaluation, services
from django.core.management.base import BaseCommand, CommandError


class Command(BaseCommand):
    help = "Score search against a golden set: recall@5, MRR@10, nDCG@10."

    def add_arguments(self, parser):
        parser.add_argument("--golden", default=str(evaluation.DEFAULT_GOLDEN))
        parser.add_argument("--mode", choices=["keyword", "hybrid"], default="keyword")
        parser.add_argument(
            "--json", action="store_true", help="Print metrics as JSON."
        )
        parser.add_argument(
            "--baseline",
            help="A JSON metrics file; fail if any metric drops by more than 0.02.",
        )

    def handle(self, *args, **opts):
        golden = evaluation.load(opts["golden"])

        def run(q):
            hits = services.retrieve(q, k=10, mode=opts["mode"], channel="web")
            return [h.title for h in hits]

        metrics, results = evaluation.evaluate(golden, run)
        failed = [r for r in results if not r.passed]
        if opts["json"]:
            self.stdout.write(json.dumps(metrics, indent=2))
        else:
            for k, v in metrics.items():
                self.stdout.write(f"{k}: {v:.3f}")
            for r in failed:
                self.stdout.write(
                    f"BELOW MINIMUM [{r.group}] {r.q!r}: "
                    f"rank {r.rank}, wanted <= {r.max_rank}"
                )
        if opts["baseline"]:
            with open(opts["baseline"], encoding="utf-8") as fh:
                base = json.load(fh)
            drops = {
                k: base[k] - metrics[k]
                for k in base
                if k in metrics and base[k] - metrics[k] > 0.02
            }
            if drops:
                raise CommandError(f"Metrics dropped against the baseline: {drops}")
