"""The growing query library: generated and curated queries, persisted as JSONL.

Predefined queries (the CQs and any .rq packs) are only the seed. Every
question the generator answers with rows is recorded here:

  * status "pending"  - generated, worked once, not yet reviewed. Shown to
                        curators (hg_learned_queries); not reused by the router
                        unless HG_AUTO_LEARN=true.
  * status "approved" - reviewed (hg_save_query) or auto-learned. Registered in
                        the "learned" category at start-up and immediately when
                        approved, so the router reuses it like any predefined
                        query, and the generator uses it as a few-shot example.

One JSON object per line; the file is append-only, the last record for an id
wins, so the history of edits/approvals is preserved.
"""

from __future__ import annotations

import hashlib
import json
import re
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

from .qa_registry import QAQuery, QARegistry

CATEGORY = "learned"


def make_id(question: str) -> str:
    words = re.findall(r"[a-z0-9]+", question.lower())[:6]
    h = hashlib.sha1(question.strip().lower().encode()).hexdigest()[:6]
    return ("l_" + "_".join(words))[:48].rstrip("_") + "_" + h


class LearnedStore:
    def __init__(self, path: str):
        self.path = Path(path) if path else None
        self._lock = threading.Lock()
        self._items: Dict[str, Dict[str, Any]] = {}
        if self.path and self.path.exists():
            for line in self.path.read_text(encoding="utf-8").splitlines():
                try:
                    rec = json.loads(line)
                    self._items[rec["id"]] = rec
                except (json.JSONDecodeError, KeyError):
                    continue

    def _append(self, rec: Dict[str, Any]) -> None:
        self._items[rec["id"]] = rec
        if not self.path:
            return
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.path.open("a", encoding="utf-8") as f:
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")

    def add(self, question: str, sparql: str, rows: int, status: str, origin: str,
            query_id: Optional[str] = None, notes: str = "") -> Dict[str, Any]:
        qid = query_id or make_id(question)
        with self._lock:
            prev = self._items.get(qid, {})
            if prev.get("status") == "approved" and status == "pending":
                return prev  # never demote a curated query
            rec = {"id": qid, "question": question.strip(), "sparql": sparql, "rows": rows,
                   "status": status, "origin": origin, "notes": notes,
                   "uses": prev.get("uses", 0) + (1 if origin == "generated" else 0),
                   "ts": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
            self._append(rec)
            return rec

    def list(self, status: str = "") -> List[Dict[str, Any]]:
        items = [r for r in self._items.values() if not status or r["status"] == status]
        return sorted(items, key=lambda r: (-r.get("uses", 0), r["ts"]))

    def get(self, qid: str) -> Optional[Dict[str, Any]]:
        return self._items.get(qid)

    def register_approved(self, reg: QARegistry) -> int:
        if CATEGORY not in {c["name"] for c in reg.categories()}:
            reg.register_category(CATEGORY, "Queries learned from earlier questions: generated from the "
                                            "ontology and approved by a curator (or auto-learned).")
        n = 0
        for rec in self._items.values():
            if rec["status"] == "approved" and reg.get(rec["id"]) is None:
                register_one(reg, rec)
                n += 1
        return n


def register_one(reg: QARegistry, rec: Dict[str, Any]) -> None:
    if CATEGORY not in {c["name"] for c in reg.categories()}:
        reg.register_category(CATEGORY, "Queries learned from earlier questions.")
    reg.replace(QAQuery(id=rec["id"], category=CATEGORY, question=rec["question"],
                        sparql=rec["sparql"].replace("{{", "{ {").replace("}}", "} }"),
                        notes=rec.get("notes") or f"Learned query ({rec.get('origin')})."))
