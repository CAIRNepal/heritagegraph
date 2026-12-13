"""Gold answers for the platform evaluation, computed from a kg/graph snapshot.

Plain Python over the snapshot's nodes and edges: no SPARQL and none of the
server's code, so a gold answer cannot share a bug with the answer it checks.
Each function returns a set of record IRIs, or a number for counts.
"""

from __future__ import annotations

import json
import unicodedata
from collections import defaultdict
from pathlib import Path
from typing import Dict, Iterable, List, Set

HG = "https://cair-nepal.org/heritagegraph/"
CRM = "http://www.cidoc-crm.org/cidoc-crm/"
DEDICATED_TO = HG + "dedicated_to"
LOCATED_IN = HG + "located_in"
HAS_TRADITION = HG + "hasReligiousTradition"
CURRENT_LOCATION = CRM + "P55_has_current_location"
FORMS_PART_OF = CRM + "P9i_forms_part_of"

TYPES = {
    "structure": HG + "ArchitecturalStructure", "place": CRM + "E53_Place", "festival": HG + "Festival",
    "deity": HG + "Deity", "tradition": HG + "ReligiousTradition", "person": CRM + "E21_Person",
}


def _fold(s: str) -> str:
    """Case- and accent-insensitive form of a label ("Avalokiteśvara" ~ "avalokitesvara")."""
    s = unicodedata.normalize("NFKD", s.casefold())
    return "".join(c for c in s if not unicodedata.combining(c)).strip()


class Graph:
    def __init__(self, snapshot: Dict) -> None:
        self.nodes = {n["id"]: n for n in snapshot["nodes"]}
        self.out: Dict[str, Dict[str, Set[str]]] = defaultdict(lambda: defaultdict(set))
        self.inn: Dict[str, Dict[str, Set[str]]] = defaultdict(lambda: defaultdict(set))
        for e in snapshot["edges"]:
            self.out[e["predicate"]][e["source"]].add(e["target"])
            self.inn[e["predicate"]][e["target"]].add(e["source"])

    @classmethod
    def load(cls, path: Path) -> "Graph":
        return cls(json.loads(Path(path).read_text(encoding="utf-8")))

    # -- lookup ----------------------------------------------------------------
    def of_type(self, kind: str) -> Set[str]:
        t = TYPES[kind]
        return {i for i, n in self.nodes.items() if t in n["types"]}

    def find(self, label: str, kind: str) -> str:
        """The one node of ``kind`` with this label in any language. Errors if none or several:
        a question whose subject is ambiguous in the data is a bad question."""
        want = _fold(label)
        hits = [i for i in self.of_type(kind)
                if any(_fold(v) == want for v in self.nodes[i]["labels"].values())]
        if len(hits) != 1:
            raise LookupError(f"{len(hits)} {kind} nodes labelled {label!r}: {hits}")
        return hits[0]

    def label(self, iri: str) -> str:
        labels = self.nodes.get(iri, {}).get("labels") or {}
        return labels.get("en") or next(iter(labels.values()), iri)

    # -- answers ---------------------------------------------------------------
    def dedicated_to(self, deity: str) -> Set[str]:
        return set(self.inn[DEDICATED_TO][deity])

    def places_within(self, place: str) -> Set[str]:
        """Everything with a located_in path to ``place`` (not the place itself)."""
        seen: Set[str] = set()
        todo = [place]
        while todo:
            for child in self.inn[LOCATED_IN][todo.pop()]:
                if child not in seen and child != place:
                    seen.add(child)
                    todo.append(child)
        return seen

    def records_in(self, place: str, kinds: Iterable[str] = ("structure",)) -> Set[str]:
        """Records whose current location is the place or a place inside it."""
        places = {place} | self.places_within(place)
        wanted = set().union(*(self.of_type(k) for k in kinds))
        return {r for p in places for r in self.inn[CURRENT_LOCATION][p] if r in wanted}

    def of_tradition(self, tradition: str, kinds: Iterable[str] = ("structure", "deity")) -> Set[str]:
        wanted = set().union(*(self.of_type(k) for k in kinds))
        return {r for r in self.inn[HAS_TRADITION][tradition] if r in wanted}

    def parts_of(self, whole: str) -> Set[str]:
        return set(self.inn[FORMS_PART_OF][whole])

    def all_of(self, kind: str) -> Set[str]:
        return self.of_type(kind)


def resolve(g: Graph, spec: Dict) -> object:
    """Evaluate one question's gold spec, e.g. {"fn": "dedicated_to", "deity": "Bhadrakali"}."""
    fn = spec["fn"]
    if fn == "dedicated_to":
        return g.dedicated_to(g.find(spec["deity"], "deity"))
    if fn == "places_within":
        return g.places_within(g.find(spec["place"], "place"))
    if fn == "records_in":
        return g.records_in(g.find(spec["place"], "place"), spec.get("kinds", ("structure",)))
    if fn == "of_tradition":
        return g.of_tradition(g.find(spec["tradition"], "tradition"), spec.get("kinds", ("structure", "deity")))
    if fn == "parts_of":
        return g.parts_of(g.find(spec["whole"], spec.get("kind", "festival")))
    if fn == "all_of":
        return g.all_of(spec["kind"])
    if fn == "count":
        return len(resolve(g, spec["of"]))
    if fn == "none":
        return set()
    raise ValueError(f"unknown gold function {fn!r}")


def entities(g: Graph, spec: Dict) -> List[str]:
    """IRIs of the entities a question names (they are not part of its answer)."""
    out = []
    for key, kind in (("deity", "deity"), ("place", "place"), ("tradition", "tradition"), ("whole", None)):
        if key in spec:
            out.append(g.find(spec[key], kind or spec.get("kind", "festival")))
    if "of" in spec:
        out += entities(g, spec["of"])
    return out
