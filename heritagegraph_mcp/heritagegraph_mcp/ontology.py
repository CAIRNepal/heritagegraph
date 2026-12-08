"""Parses HeritageGraph.ttl into a compact, searchable schema index.

The index serves three consumers:

* the SPARQL guard  - `vocabulary` is the set of declared term IRIs;
* the NL->SPARQL generator - `context_for(question)` returns the slice of the
  ontology most relevant to a question (classes, the properties whose
  domain/range touch them, their definitions), within a character budget, so
  the prompt stays small even as the ontology grows;
* the hg_ontology tool - browsing terms by name, kind or keyword.

Retrieval is BM25 over label + local name (camelCase split) + definition,
followed by one hop of expansion along domain/range so a selected class brings
its properties with it and vice versa.
"""

from __future__ import annotations

import math
import re
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from typing import Dict, Iterable, List, Optional, Set

from rdflib import OWL, RDF, RDFS, BNode, Graph, Literal, Namespace, URIRef
from rdflib.collection import Collection

SKOS = Namespace("http://www.w3.org/2004/02/skos/core#")
SCHEMA = Namespace("http://schema.org/")
SH = Namespace("http://www.w3.org/ns/shacl#")
DCT = Namespace("http://purl.org/dc/terms/")

PREFIXES: Dict[str, str] = {
    "hg": "https://cair-nepal.org/heritagegraph/",
    "crm": "http://www.cidoc-crm.org/cidoc-crm/",
    "crminf": "http://www.cidoc-crm.org/extensions/crminf/",
    "crmsci": "http://www.cidoc-crm.org/extensions/crmsci/",
    "prov": "http://www.w3.org/ns/prov#",
    "rdf": "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
    "rdfs": "http://www.w3.org/2000/01/rdf-schema#",
    "owl": "http://www.w3.org/2002/07/owl#",
    "xsd": "http://www.w3.org/2001/XMLSchema#",
    "skos": "http://www.w3.org/2004/02/skos/core#",
    "dcterms": "http://purl.org/dc/terms/",
    "schema": "http://schema.org/",
    "time": "http://www.w3.org/2006/time#",
    "geo": "http://www.opengis.net/ont/geosparql#",
}

STOP = set("""a an the of in on at to for from by with and or is are was were be been which who whom
what when where why how do does did that this these those there their its it as into within over
under during between per any all each some given particular specific list show me find tell about
has have had can could would should will shall may might""".split())

_KIND = {
    OWL.Class: "class",
    OWL.ObjectProperty: "object_property",
    OWL.DatatypeProperty: "datatype_property",
    OWL.NamedIndividual: "individual",
}


def tokenize(text: str) -> List[str]:
    text = re.sub(r"(?i)\bheritagegraph\b", " ", text)       # the system's own name: no signal
    text = re.sub(r"([a-z])([A-Z])", r"\1 \2", text)          # camelCase
    text = re.sub(r"^[A-Z]\d+[a-z]?_", "", text)              # E53_ / P55_ CRM codes
    toks = re.findall(r"[a-zA-Z][a-zA-Z]+", text.lower())
    return [_stem(t) for t in toks if t not in STOP]


def _stem(t: str) -> str:
    """Prefix stemmer: robust for matching question words to ontology names
    (temples/Temple, enshrined/Enshrinement, festivals/Festival)."""
    if t.endswith("ies") and len(t) > 4:
        t = t[:-3] + "y"
    elif t.endswith("s") and not t.endswith("ss") and len(t) > 3:
        t = t[:-1]
    return t[:6]


def compact(iri: str) -> str:
    for p, ns in sorted(PREFIXES.items(), key=lambda kv: -len(kv[1])):
        if iri.startswith(ns) and re.fullmatch(r"[A-Za-z0-9_\-.#]*", iri[len(ns):] or "x"):
            local = iri[len(ns):]
            if "#" in local or local.startswith("-"):
                return f"<{iri}>"
            return f"{p}:{local}"
    return f"<{iri}>"


@dataclass
class Term:
    iri: str
    kind: str
    label: str = ""
    definition: str = ""
    parents: List[str] = field(default_factory=list)      # subClassOf / subPropertyOf (named)
    domain: List[str] = field(default_factory=list)
    range: List[str] = field(default_factory=list)
    inverse: List[str] = field(default_factory=list)
    members: List[str] = field(default_factory=list)      # enumeration individuals of a class
    deprecated: bool = False
    replaced_by: List[str] = field(default_factory=list)
    # From SHACL: (path, value class or datatype) actually used on instances of this class.
    shape_props: List[tuple] = field(default_factory=list)
    # Which loaded ontologies declare the term ("ontology", "platform-vocabulary").
    sources: List[str] = field(default_factory=list)
    # From the graph profile: instances of a class / triples using a property.
    # None when no profile is loaded, 0 when the data does not use the term.
    usage: Optional[int] = None
    # From the graph profile: (property, value class or datatype, count) that
    # instances of this class actually carry, most frequent first.
    observed_props: List[tuple] = field(default_factory=list)

    @property
    def curie(self) -> str:
        return compact(self.iri)

    def line(self) -> str:
        """One dense line for an LLM prompt."""
        c = self.curie
        if self.kind == "class":
            s = f"{c} [class]"
            if self.parents:
                s += " subClassOf " + ", ".join(compact(p) for p in self.parents[:3])
        elif self.kind.endswith("property"):
            dom = "|".join(compact(d) for d in self.domain[:4]) or "?"
            rng = "|".join(compact(r) for r in self.range[:4]) or "?"
            s = f"{c} [{'datatype' if self.kind.startswith('datatype') else 'object'} property] {dom} -> {rng}"
            if self.inverse:
                s += f" (inverse {compact(self.inverse[0])})"
        else:
            s = f"{c} [individual]"
            if self.parents:
                s += " a " + compact(self.parents[0])
        if self.usage is not None and self.kind != "individual":
            # With a graph profile, say whether a query on this term can return anything.
            s += f" [{self.usage} in the data]" if self.usage else " [not in the data]"
        if self.kind == "class" and self.observed_props:
            carried = ", ".join(
                f"{compact(p)}->{compact(v) if v.startswith('http') else v}"
                for p, v, _ in self.observed_props[:6])
            s += f" carries {carried}"
        if self.definition:
            s += f" : {self.definition[:180]}"
        elif self.label:
            s += f" : {self.label}"
        if self.members:
            s += " | values: " + ", ".join(compact(m) for m in self.members[:12])
        if self.shape_props:
            s += "\n    properties used on it (SHACL): " + ", ".join(
                f"{compact(p)}" + (f"->{compact(v)}" if v else "") for p, v in self.shape_props[:14])
        return s

    def as_dict(self) -> Dict[str, object]:
        return {"iri": self.iri, "curie": self.curie, "kind": self.kind, "label": self.label,
                "definition": self.definition, "parents": [compact(p) for p in self.parents],
                "domain": [compact(d) for d in self.domain], "range": [compact(r) for r in self.range],
                "inverse": [compact(i) for i in self.inverse],
                "values": [compact(m) for m in self.members], "deprecated": self.deprecated,
                "replaced_by": [compact(r) for r in self.replaced_by],
                "shape_properties": [{"path": compact(p), "value": compact(v) if v else None}
                                     for p, v in self.shape_props],
                "declared_in": self.sources, "used_in_data": self.usage,
                "observed_properties": [{"path": compact(p), "value": compact(v) if v.startswith("http") else v,
                                         "count": n} for p, v, n in self.observed_props]}


def _clean(text: str) -> str:
    text = re.sub(r"^\s*Scope note:\s*", "", text)
    return re.sub(r"\s+", " ", text).strip()


def _en(g: Graph, s, p) -> str:
    best = ""
    for o in g.objects(s, p):
        lang = getattr(o, "language", None)
        if lang in (None, "en"):
            return _clean(str(o))
        best = best or _clean(str(o))
    return best


def _named(g: Graph, node) -> List[str]:
    """Named classes behind a node (expands owl:unionOf)."""
    if isinstance(node, URIRef):
        return [str(node)]
    if isinstance(node, BNode):
        u = g.value(node, OWL.unionOf)
        if u is not None:
            return [str(x) for x in Collection(g, u) if isinstance(x, URIRef)]
    return []


class OntologyIndex:
    def __init__(self, path, shapes_path: str = ""):
        """``path`` is one ontology file or a list of them. Several files are
        merged into one index: the bundled HeritageGraph release and the
        platform vocabulary generated from the live schema, for example."""
        self.paths: List[str] = [path] if isinstance(path, str) else [p for p in path if p]
        self.graph = Graph()
        # Version of each loaded ontology, keyed by its IRI. ``version`` stays the
        # first file's (the HeritageGraph release); the rest are listed alongside.
        self.versions: Dict[str, str] = {}
        self._declared_in: Dict[str, List[str]] = defaultdict(list)
        for p in self.paths:
            part = Graph()
            part.parse(p)
            name = p.rsplit("/", 1)[-1]
            for ont in part.subjects(RDF.type, OWL.Ontology):
                self.versions[str(ont)] = str(part.value(ont, OWL.versionInfo) or "")
                name = str(ont).rstrip("/").rsplit("/", 1)[-1]
            for subj in set(part.subjects(RDF.type, None)):
                if isinstance(subj, URIRef):
                    self._declared_in[str(subj)].append(name)
            self.graph += part
        self.terms: Dict[str, Term] = {}
        self.profile: Dict[str, object] = {}
        self.version = ""
        self._build()
        if shapes_path:
            self._load_shapes(shapes_path)
        self._build_bm25()

    def _load_shapes(self, path: str) -> None:
        """SHACL node shapes say which properties instances of a class actually
        carry (inherited ones included) and with what value class/datatype.
        That is tighter grounding for query generation than domainIncludes."""
        g = Graph()
        g.parse(path)

        def value_of(ps) -> str:
            for p in (SH["class"], SH.datatype, SH.node):
                v = g.value(ps, p)
                if isinstance(v, URIRef):
                    return str(v)
            alt = g.value(ps, SH["or"])
            if alt is not None:
                for item in Collection(g, alt):
                    v = g.value(item, SH["class"])
                    if isinstance(v, URIRef):
                        return str(v)
            return ""

        for shape, cls in g.subject_objects(SH.targetClass):
            t = self.terms.get(str(cls))
            if t is None:
                continue
            props = []
            for ps in g.objects(shape, SH.property):
                path_ = g.value(ps, SH.path)
                if not isinstance(path_, URIRef):
                    continue
                pt = self.terms.get(str(path_))
                if pt is not None and pt.deprecated:
                    continue
                order = g.value(ps, SH.order)
                props.append((int(order) if isinstance(order, Literal) else 999, str(path_), value_of(ps)))
            props.sort()
            t.shape_props = [(p, v) for _, p, v in props]
        self.has_shapes = True

    # -- graph profile ------------------------------------------------------
    def load_profile(self, path: str) -> None:
        """Attach what the served graph actually contains (scripts/profile_graph.py)."""
        import json

        with open(path, encoding="utf-8") as f:
            self.profile = json.load(f)
        classes = self.profile.get("classes", {})
        predicates = self.profile.get("predicates", {})
        usage = self.profile.get("class_usage", {})
        for iri, t in self.terms.items():
            if t.kind == "class":
                t.usage = int(classes.get(iri, 0))
                t.observed_props = [(u["predicate"], u["value"], int(u["count"])) for u in usage.get(iri, [])]
            elif t.kind.endswith("property"):
                t.usage = int(predicates.get(iri, 0))

    def is_used(self, iri: str) -> bool:
        """True when no profile is loaded (nothing to go on) or the data uses the term."""
        if not self.profile:
            return True
        return iri in self.profile.get("classes", {}) or iri in self.profile.get("predicates", {})

    # -- construction --------------------------------------------------------
    def _build(self) -> None:
        g = self.graph
        self.version = next(iter(self.versions.values()), "")
        for rdf_type, kind in _KIND.items():
            for s in g.subjects(RDF.type, rdf_type):
                if not isinstance(s, URIRef) or str(s) in self.terms:
                    continue
                t = Term(str(s), kind, _en(g, s, RDFS.label),
                         _en(g, s, SKOS.definition) or _en(g, s, RDFS.comment))
                par_p = RDFS.subClassOf if kind == "class" else RDFS.subPropertyOf
                if kind == "individual":
                    t.parents = [str(o) for o in g.objects(s, RDF.type)
                                 if isinstance(o, URIRef) and o != OWL.NamedIndividual]
                else:
                    t.parents = [str(o) for o in g.objects(s, par_p) if isinstance(o, URIRef)]
                for p in (RDFS.domain, SCHEMA.domainIncludes):
                    for o in g.objects(s, p):
                        t.domain += _named(g, o)
                for p in (RDFS.range, SCHEMA.rangeIncludes):
                    for o in g.objects(s, p):
                        t.range += _named(g, o)
                t.inverse = [str(o) for o in g.objects(s, OWL.inverseOf) if isinstance(o, URIRef)]
                t.deprecated = any(str(o).lower() == "true" for o in g.objects(s, OWL.deprecated))
                t.replaced_by = [str(o) for o in g.objects(s, DCT.isReplacedBy) if isinstance(o, URIRef)]
                self.terms[str(s)] = t
        # Enumeration individuals (typed with an hg class but not owl:NamedIndividual).
        for s, o in g.subject_objects(RDF.type):
            if isinstance(s, URIRef) and str(o) in self.terms and self.terms[str(o)].kind == "class" \
                    and str(s) not in self.terms:
                self.terms[str(s)] = Term(str(s), "individual", _en(g, s, RDFS.label),
                                          _en(g, s, SKOS.definition), [str(o)])
        for t in self.terms.values():
            t.sources = list(self._declared_in.get(t.iri, []))
        for t in self.terms.values():
            if t.kind == "individual":
                for p in t.parents:
                    if p in self.terms:
                        self.terms[p].members.append(t.iri)
        # Everything declared as a subject counts as vocabulary (covers annotation props).
        self.vocabulary: Set[str] = {str(s) for s in g.subjects() if isinstance(s, URIRef)}
        self.deprecated: Set[str] = {i for i, t in self.terms.items() if t.deprecated}
        self.has_shapes = False
        self._props_by_class: Dict[str, List[str]] = defaultdict(list)
        for t in self.terms.values():
            if t.kind.endswith("property") and not t.deprecated:
                for c in t.domain + t.range:
                    self._props_by_class[c].append(t.iri)

    def _build_bm25(self) -> None:
        self._docs: Dict[str, Counter] = {}
        for iri, t in self.terms.items():
            if t.deprecated:
                continue  # never offer deprecated terms to the generator
            local = re.split(r"[/#]", iri)[-1]
            text = f"{local} {local} {t.label} {t.label} {t.definition}"
            self._docs[iri] = Counter(tokenize(text))
        n = len(self._docs) or 1
        df: Counter = Counter()
        for c in self._docs.values():
            df.update(c.keys())
        self._idf = {w: math.log(1 + (n - d + 0.5) / (d + 0.5)) for w, d in df.items()}
        self._avgdl = sum(sum(c.values()) for c in self._docs.values()) / n

    # -- retrieval -----------------------------------------------------------
    def search(self, text: str, kinds: Optional[Iterable[str]] = None, k: int = 20) -> List[Term]:
        q = tokenize(text)
        kinds = set(kinds) if kinds else None
        scores = []
        for iri, doc in self._docs.items():
            t = self.terms[iri]
            if kinds and t.kind not in kinds:
                continue
            dl = sum(doc.values()) or 1
            s = 0.0
            for w in q:
                f = doc.get(w, 0)
                if f:
                    s += self._idf.get(w, 0) * f * 2.2 / (f + 1.2 * (0.25 + 0.75 * dl / self._avgdl))
            if s > 0:
                if iri.startswith(PREFIXES["hg"]):
                    s *= 1.15  # prefer HeritageGraph's own terms over generic CRM
                scores.append((s, iri))
        scores.sort(reverse=True)
        return [self.terms[i] for _, i in scores[:k]]

    def context_for(self, question: str, budget_chars: int = 9000) -> str:
        """Ontology slice for an LLM prompt: top hits plus one hop along domain/range."""
        hits = self.search(question, k=30)
        if self.profile:
            # Terms the data uses first: a query built on them can return rows.
            hits.sort(key=lambda t: t.usage == 0)
        chosen: List[str] = []
        seen: Set[str] = set()

        def add(iri: str) -> None:
            if iri in self.terms and iri not in seen:
                seen.add(iri)
                chosen.append(iri)

        for t in hits:
            add(t.iri)
            if t.kind == "class":
                if t.observed_props:  # profile-grounded: what instances carry in the served data
                    for p, v, _ in t.observed_props[:10]:
                        add(p)
                        if v.startswith("http"):
                            add(v)
                elif t.shape_props:  # SHACL-grounded: properties really used on this class
                    for p, v in t.shape_props[:10]:
                        add(p)
                else:
                    for p in self._props_by_class.get(t.iri, [])[:8]:
                        if not self.terms.get(p, t).deprecated:
                            add(p)
                for par in t.parents[:2]:
                    add(par)
            elif t.kind.endswith("property"):
                for c in (t.domain + t.range)[:4]:
                    add(c)
        # Always useful anchors.
        for anchor in ("http://www.cidoc-crm.org/cidoc-crm/P4_has_time-span",
                       "http://www.cidoc-crm.org/cidoc-crm/P82a_begin_of_the_begin",
                       "http://www.cidoc-crm.org/cidoc-crm/P82b_end_of_the_end",
                       "http://www.cidoc-crm.org/cidoc-crm/P55_has_current_location"):
            add(anchor)
        lines, used = [], 0
        order = {"class": 0, "object_property": 1, "datatype_property": 2, "individual": 3}
        # With a profile, everything the data uses comes before anything it does
        # not, whatever the kind: an empty class must not crowd a used property
        # out of the budget.
        def rank(i: str):
            unused = bool(self.profile) and self.terms[i].usage == 0
            return (unused, order.get(self.terms[i].kind, 9), chosen.index(i))

        for iri in sorted(chosen, key=rank):
            ln = self.terms[iri].line()
            if used + len(ln) + 1 > budget_chars:
                break
            lines.append(ln)
            used += len(ln) + 1
        return "\n".join(lines)

    def get(self, name: str) -> Optional[Term]:
        if name in self.terms:
            return self.terms[name]
        if ":" in name and not name.startswith("http"):
            p, local = name.split(":", 1)
            if p in PREFIXES:
                return self.terms.get(PREFIXES[p] + local)
        for t in self.terms.values():  # by local name or label
            if t.iri.endswith("/" + name) or t.label.lower() == name.lower():
                return t
        return None

    def stats(self) -> Dict[str, int]:
        c = Counter(t.kind for t in self.terms.values() if not t.deprecated)
        d = dict(c)
        d["deprecated"] = len(self.deprecated)
        d["classes_with_shapes"] = sum(1 for t in self.terms.values() if t.shape_props)
        return d

    @staticmethod
    def prefix_block(names: Iterable[str] = ("hg", "crm", "crminf", "prov", "rdf", "rdfs", "owl",
                                              "xsd", "skos", "schema", "geo")) -> str:
        return "\n".join(f"PREFIX {n}: <{PREFIXES[n]}>" for n in names)
