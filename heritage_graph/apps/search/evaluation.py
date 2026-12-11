"""Relevance metrics over a golden set of curator-written queries."""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable

DEFAULT_GOLDEN = Path(__file__).parent / "fixtures" / "golden_queries.json"


@dataclass
class QueryResult:
    q: str
    group: str
    expect: list[str]
    max_rank: int
    rank: int | None  # 1-based rank of the first expected title, None if absent

    @property
    def passed(self) -> bool:
        return self.rank is not None and self.rank <= self.max_rank


def load(path: Path = DEFAULT_GOLDEN) -> list[dict[str, Any]]:
    return json.loads(Path(path).read_text(encoding="utf-8"))


def evaluate(
    golden: list[dict[str, Any]], run: Callable[[str], list[str]]
) -> tuple[dict[str, float], list[QueryResult]]:
    """``run(query)`` returns ranked titles. Returns metrics and per-query results."""
    results: list[QueryResult] = []
    recall = mrr = ndcg = 0.0
    for item in golden:
        titles = run(item["q"])[:10]
        expect = item["expect"]
        positions = [i + 1 for i, t in enumerate(titles) if t in expect]
        rank = positions[0] if positions else None
        results.append(
            QueryResult(
                item["q"], item.get("group", ""), expect, item.get("max_rank", 5), rank
            )
        )
        if rank is not None and rank <= 5:
            recall += 1
        if rank is not None:
            mrr += 1.0 / rank
        dcg = sum(1.0 / math.log2(p + 1) for p in positions)
        ideal = sum(1.0 / math.log2(i + 2) for i in range(min(len(expect), 10)))
        ndcg += dcg / ideal if ideal else 0.0
    n = max(1, len(golden))
    metrics = {"recall@5": recall / n, "mrr@10": mrr / n, "ndcg@10": ndcg / n}
    return metrics, results
