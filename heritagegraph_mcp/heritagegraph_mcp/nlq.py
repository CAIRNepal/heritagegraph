"""Natural-language question answering over HeritageGraph.

Pipeline for one question (hg_ask):

    question
      |-- plan cache hit? ------------------------------> execute
      |-- 1. ROUTE to a predefined query
      |       lexical rank of the 37 canned questions
      |       score >= direct threshold  -> use it, no LLM call
      |       else LLM picks among top-k (or says none), fills params,
      |       using entity candidates linked from the KG
      |-- 2. GENERATE when no predefined query fits
      |       prompt = ontology slice retrieved for the question
      |              + nearest competency queries as few-shot examples
      |              + entity candidates linked by label
      |       validate (syntax, read-only, no SERVICE, every hg:/crm: term
      |       declared in the ontology) -> execute
      |       on rejection/KG error/zero rows: feed the error + suggestions
      |       back and retry, up to HG_GEN_MAX_ATTEMPTS
      |-- 3. EXECUTE with an enforced LIMIT; enrich IRIs with labels
      `-- 4. ANSWER: LLM summarises only the returned rows (or a plain
              template answer when no LLM is configured)

Every response carries the SPARQL that was run and where it came from
(canned:<id> | generated | cache), so answers are auditable. Generated
queries that return rows are logged (HG_GENERATED_QUERY_LOG) for curators to
review and promote into the predefined set.
"""

from __future__ import annotations

import asyncio
import json
import re
import time
import unicodedata
from collections import OrderedDict
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Set, Tuple

import anyio

from .kg import KGError, withheld_note
from .learned import LearnedStore, register_one
from .llm import LLM, LLMUnavailable
from .ontology import PREFIXES, STOP, OntologyIndex, compact
from .qa_registry import QAQuery, QARegistry, query_alternatives, query_terms
from .ratelimit import DailyBudget
from .sparql_guard import QueryRejected, SparqlGuard, answer_problems

_CODE = re.compile(r"```(?:sparql|SPARQL)?\s*([\s\S]*?)```")
_JSON = re.compile(r"\{[\s\S]*\}")
_LABEL_PROPS = "rdfs:label|skos:prefLabel"


# --------------------------------------------------------------------------- #
# helpers
# --------------------------------------------------------------------------- #

# Combining marks belong to the word they sit on. Python's \w leaves out the
# Devanagari vowel signs, so "शिव" would split into "श" and "व" and never match
# its own label. (The danda, U+0964-5, is punctuation and stays out.)
_MARKS = "\u0300-\u036f\u0900-\u0963\u0966-\u097f"
_WORD = re.compile(rf"(?:[^\W_]|[{_MARKS}])+")
_NAME = re.compile(rf"[^\W\d_](?:[\w\-'{_MARKS}])+")


# How close to the best lexical score a query must be to be preferred for
# being more specific (its parameters filled from the question).
_CLOSE = 0.9
_COUNT_INTENT = re.compile(r"\b(how many|number of|count of|count the|how much)\b", re.I)
_AGGREGATE = re.compile(r"\bCOUNT\s*\(", re.I)


def counting_first(ranked: List[Tuple[float, QAQuery]], within: float = 0.5) -> List[Tuple[float, QAQuery]]:
    """For a "how many" question, put queries that count ahead of ones that list.

    Only queries scoring at least ``within`` of the best move up, so an
    unrelated count never beats a relevant list."""
    best = ranked[0][0]
    return sorted(ranked, key=lambda sq: (not (_AGGREGATE.search(sq[1].sparql) and sq[0] >= within * best),
                                          -sq[0]))


def listing_first(ranked: List[Tuple[float, QAQuery]], within: float = 0.8) -> List[Tuple[float, QAQuery]]:
    """For a question that does not ask how many, let a listing query that
    scores close to the best go ahead of counting ones: "Which towns are in X?"
    wants the towns, not a number. "Which deities have the most temples?" still
    gets its counts, as no list query comes close."""
    best = ranked[0][0]
    return sorted(ranked, key=lambda sq: (not (not _AGGREGATE.search(sq[1].sparql) and sq[0] >= within * best),
                                          -sq[0]))


# Romanised Sanskrit and Nepali names carry diacritics ("Theravāda",
# "Avalokiteśvara") that people rarely type. Each plain letter also matches its
# accented forms when labels are searched.
_ACCENTED = {"a": "aāáàâäã", "e": "eēéèêë", "i": "iīíìîï", "o": "oōóòôö", "u": "uūúùûü",
             "n": "nñṅṇ", "s": "sśṣ", "t": "tṭ", "d": "dḍ", "r": "rṛṝ", "l": "lḷ", "m": "mṃ",
             "h": "hḥ", "c": "cç"}


def named_in(question: str, entities: List[Dict[str, str]]) -> List[Dict[str, str]]:
    """The linked entities whose full name is written in the question."""
    text = _spaced(question)
    return [e for e in entities if _spaced(e["label"]).strip() and _spaced(e["label"]) in text]


def name_fits(question: str, label: str) -> bool:
    """The question names this label: in full, or by a whole word of it
    ("Bhairav" fits "Akash Bhairav"; "Kali" does not fit "Bhadrakali")."""
    text, name = _spaced(question), _spaced(label)
    if name.strip() and name in text:
        return True
    return any(f" {w} " in name for w in text.split() if len(w) >= 3 and w not in STOP)


def without_names(question: str, entities: List[Dict[str, str]]) -> str:
    """The question without the entity names written out in it, for matching
    against the query library: "Name the temples of Akash Bhairav" is a
    question about temples of someone, and the name's words only dilute that."""
    text = _spaced(question)
    for e in sorted(entities, key=lambda e: -len(e["label"])):
        name = _spaced(e["label"])
        if name.strip() and name in text:
            text = text.replace(name, " ")
    return " ".join(text.split()) or question


def accent_pattern(word: str) -> str:
    """A regex for ``word`` that also matches it written with diacritics."""
    return "".join(f"[{_ACCENTED[c]}]" if c in _ACCENTED else re.escape(c) for c in _fold(word))


def _fold(text: str) -> str:
    """Lower case without Latin diacritics. Devanagari is left as it is."""
    text = unicodedata.normalize("NFKD", text.lower())
    return unicodedata.normalize("NFC", "".join(c for c in text if not "\u0300" <= c <= "\u036f"))


def _spaced(text: str) -> str:
    """Folded words padded with spaces, for whole-word containment tests."""
    return " " + " ".join(_WORD.findall(_fold(text))) + " "


def _expand(curie: str) -> str:
    prefix, _, local = curie.partition(":")
    return PREFIXES[prefix] + local if prefix in PREFIXES and not curie.startswith("<") else curie.strip("<>")


def _norm(q: str) -> str:
    return " ".join(re.findall(r"[a-z0-9]+", q.lower()))


class _TTLCache:
    def __init__(self, size: int, ttl: int):
        self.size, self.ttl = size, ttl
        self._d: "OrderedDict[str, Tuple[float, Any]]" = OrderedDict()

    def get(self, k: str):
        v = self._d.get(k)
        if not v:
            return None
        if time.time() - v[0] > self.ttl:
            self._d.pop(k, None)
            return None
        self._d.move_to_end(k)
        return v[1]

    def put(self, k: str, v: Any) -> None:
        self._d[k] = (time.time(), v)
        self._d.move_to_end(k)
        while len(self._d) > self.size:
            self._d.popitem(last=False)


def simplify_rows(result: Dict[str, Any], labels: Dict[str, str]) -> List[Dict[str, Any]]:
    out = []
    for row in result.get("rows", []):
        r = {}
        for k, t in row.items():
            if t.get("type") == "uri":
                iri = t["value"]
                r[k] = {"iri": iri, "label": labels.get(iri) or compact(iri)}
            else:
                r[k] = t.get("value")
        out.append(r)
    return out


def _row_text(r: Dict[str, Any]) -> str:
    return "; ".join(f"{k}={v['label'] if isinstance(v, dict) else v}" for k, v in r.items())


@dataclass
class Plan:
    source: str                 # canned:<id> | generated
    sparql: str
    query_id: Optional[str] = None
    params: Dict[str, Any] = field(default_factory=dict)


# --------------------------------------------------------------------------- #
# prompts
# --------------------------------------------------------------------------- #

GEN_SYSTEM = """You translate questions into SPARQL 1.1 queries over HeritageGraph, a knowledge graph of the living cultural heritage of Nepal (Kathmandu Valley) built on CIDOC-CRM, CRMinf and PROV-O.

How the graph is modelled (follow these patterns):
- Change happens through typed events, not fixed attributes: production (crm:E12_Production, crm:P108_has_produced), condition assessments (crm:E14_Condition_Assessment -> crm:E3_Condition_State -> hg:hasConditionType), custody transfers, consecration, destruction.
- Dates hang off events via crm:P4_has_time-span with crm:P82a_begin_of_the_begin / crm:P82b_end_of_the_end. Bikram Sambat and Nepal Sambat dates may also be recorded.
- Time-bounded roles are Tenure nodes (e.g. hg:KumariTenure bounded by selection, enthronement, retirement events); the person and the deity she embodies are distinct.
- Cross-tradition deity identifications are hg:SyncreticRelationship nodes with a type and sources, never owl:sameAs.
- Guthi trusts are actors that keep structures, perform rituals and hold endowments.
- Contested claims (who built something, when) are crminf:I2_Belief assertions with source, agent and confidence, not plain facts; look there when a question is about disputed or attributed facts.
- Enumeration values are IRIs such as <https://cair-nepal.org/heritagegraph/ConditionType#Damaged>.
- Labels may exist in several languages (e.g. @en and @ne); prefer FILTER(LANG(?l) = "" || LANGMATCHES(LANG(?l), "en")) for display unless the question is in Nepali.

Rules:
- Use ONLY the classes, properties and individuals listed under ONTOLOGY (plus rdf:, rdfs:, owl:, skos:, xsd:). Never invent terms.
- Respect property direction: a property listed as "Domain -> Range" goes from a Domain instance to a Range instance.
- Write a read-only SELECT (or ASK for yes/no questions). Declare every prefix you use. Use DISTINCT.
- Return human-readable names: OPTIONAL { ?x rdfs:label ?xLabel } for each entity you return.
- For class membership that may involve subclasses use ?x a/rdfs:subClassOf* hg:Class.
- When the question names a specific thing, use its IRI from KNOWN ENTITIES if present; otherwise match labels with FILTER(CONTAINS(LCASE(STR(?label)), "name")).
- Prefer OPTIONAL for attributes that may be missing, so the query does not return nothing.
- End with LIMIT.
- Output ONLY the query in a ```sparql code block. If the ontology cannot express the question, output a ```sparql block containing only: # UNANSWERABLE: <reason>"""

# Modelling notes for the served graph, each shown only when the graph profile
# says the data uses every term it mentions, so the prompt never describes a
# pattern the data does not have. (These describe the HeritageGraph platform's
# public graph; the release's own patterns are in GEN_SYSTEM.)
_HG = "https://cair-nepal.org/heritagegraph/"
_CRM = "http://www.cidoc-crm.org/cidoc-crm/"
DATA_NOTES = [
    ([_HG + "ArchitecturalStructure"],
     "Temples, stupas, shrines and other buildings are typed hg:ArchitecturalStructure."),
    ([_CRM + "P55_has_current_location", _HG + "located_in"],
     "A structure links to its place with crm:P55_has_current_location; places nest with hg:located_in, "
     "so use crm:P55_has_current_location/hg:located_in* to reach a city or district."),
    ([_HG + "dedicated_to"], "A structure links to the deity it is dedicated to with hg:dedicated_to."),
    ([_HG + "hasReligiousTradition"],
     "Deities and structures link to their tradition (Hinduism, Buddhism) with hg:hasReligiousTradition."),
    (["http://www.w3.org/2004/02/skos/core#exactMatch"],
     "Records link to their Wikidata item with skos:exactMatch."),
    ([_CRM + "P3_has_note"], "Short descriptions are in crm:P3_has_note and rdfs:comment."),
    ([_CRM + "P168_place_is_defined_by"],
     "Coordinates are WKT points in crm:P168_place_is_defined_by."),
    (["http://www.opengis.net/ont/geosparql#asWKT"],
     "Records projected before ontology 1.1.0 give coordinates as WKT points in geo:asWKT."),
    (["http://schema.org/image"], "Photographs are linked with schema:image."),
]


def data_notes(onto: OntologyIndex) -> str:
    """The notes that hold for the served data (empty without a profile)."""
    if not onto.profile:
        return ""
    lines = [note for terms, note in DATA_NOTES if all(onto.is_used(t) for t in terms)]
    if lines:
        lines.append("Terms marked [not in the data] have no instances here: a query that needs them returns nothing.")
    return "\n".join(f"- {line}" for line in lines)


ROUTE_SYSTEM = """You decide whether one of a few predefined SPARQL queries answers a user's question.
The predefined queries are only a starting set; a new query will be written from the ontology whenever none fits, so do NOT force a match.
Choose a candidate only if its results contain everything the question asks for (extra rows that can be filtered afterwards are fine). If the question asks for anything the candidate does not return (another attribute, a count, a different relation, a constraint the candidate cannot express), answer null.
Reply with JSON only: {"query_id": "<id or null>", "params": {...}, "reason": "<short>"}.
Fill IRI parameters only with IRIs from KNOWN ENTITIES or the ontology. Use null when no candidate fits."""

ANSWER_SYSTEM = """You answer questions about Nepal's cultural heritage using ONLY the knowledge-graph rows provided.
- Be concise and factual. Use the human-readable labels, not IRIs.
- If the rows only partly answer the question, say what is and isn't covered.
- If there are no rows, say the knowledge graph has no matching data; do not use outside knowledge.
- Do not mention SPARQL or rows unless asked."""


class NLQueryEngine:
    def __init__(self, settings, ontology: OntologyIndex, registry: QARegistry,
                 guard: SparqlGuard, kg, budget: DailyBudget,
                 store: Optional[LearnedStore] = None):
        self.s = settings
        self.store = store
        self.onto = ontology
        self.reg = registry
        self.guard = guard
        self.kg = kg
        self.budget = budget
        self.cache = _TTLCache(settings.plan_cache_size, settings.plan_cache_ttl_s)
        self._sem: Optional[asyncio.Semaphore] = None
        self._fits: Dict[str, bool] = {}

    # -- does a library query fit the served data? ----------------------------
    def missing_terms(self, q: QAQuery) -> List[str]:
        """Classes and properties the query needs that the served data never uses.

        Empty without a graph profile. Enumeration values and unknown IRIs are
        not judged: the profile records classes and predicates only."""
        if not self.onto.profile:
            return []
        # A branch of an a|b path is covered when any other branch is in the data.
        covered: Set[str] = set()
        for group in query_alternatives(q.sparql):
            if any(self.onto.is_used(iri) for iri in group):
                covered |= group
        out = []
        for iri in sorted(query_terms(q.sparql) - covered):
            t = self.onto.terms.get(iri)
            if t is not None and t.kind != "individual" and not self.onto.is_used(iri):
                out.append(iri)
        return out

    def fits_data(self, q: QAQuery) -> bool:
        if q.id not in self._fits:
            self._fits[q.id] = not self.missing_terms(q)
        return self._fits[q.id]

    # -- infrastructure -------------------------------------------------------
    async def _llm(self, llm: LLM, system: str, user: str, max_tokens: Optional[int] = None) -> str:
        if not self.budget.take():
            raise LLMUnavailable("Daily LLM budget exhausted")
        if self._sem is None:
            self._sem = asyncio.Semaphore(max(1, self.s.llm_concurrency))
        async with self._sem:
            return await llm.complete(system, user, max_tokens or self.s.llm_max_tokens)

    async def run(self, sparql: str, limit: int, offset: int = 0,
                  forms=("SELECT", "ASK")) -> Tuple[str, Dict[str, Any]]:
        checked = self.guard.check(sparql, allowed_forms=forms, limit=limit, offset=offset)
        res = await anyio.to_thread.run_sync(self.kg.query, checked.sparql)
        return checked.sparql, res

    async def labels_for(self, result: Dict[str, Any]) -> Dict[str, str]:
        iris = {t["value"] for row in result.get("rows", []) for t in row.values()
                if t.get("type") == "uri"}
        iris = [i for i in iris if not re.search(r'[\s<>"{}|^`\\]', i)][:300]
        if not iris:
            return {}
        values = " ".join(f"<{i}>" for i in iris)
        q = (f"PREFIX rdfs: <{PREFIXES['rdfs']}> PREFIX skos: <{PREFIXES['skos']}>\n"
             f"SELECT ?s ?l WHERE {{ VALUES ?s {{ {values} }} ?s {_LABEL_PROPS} ?l . "
             f"FILTER(!isLiteral(?l) || LANG(?l) = '' || LANGMATCHES(LANG(?l), 'en')) }}")
        try:
            res = await anyio.to_thread.run_sync(self.kg.query, q)
        except KGError:
            return {}
        out: Dict[str, str] = {}
        for r in res.get("rows", []):
            out.setdefault(r["s"]["value"], r["l"]["value"])
        for i in iris:  # ontology terms are labelled in the TBox even on a remote store
            if i not in out and i in self.onto.terms and self.onto.terms[i].label:
                out[i] = self.onto.terms[i].label
        return out

    async def link_entities(self, question: str, k: int = 20) -> List[Dict[str, str]]:
        """Find KG entities whose labels match names in the question."""
        words = _NAME.findall(question)   # unicode: Devanagari labels too
        proper = [w for w in words if w[0].isupper() and w.lower() not in STOP]
        native = [w for w in words if not w.isascii()]
        cand = proper + native or [w for w in words if len(w) >= 5 and w.lower() not in STOP]
        cand = list(dict.fromkeys(w.lower() for w in cand))[:6]
        if not cand:
            return []
        pattern = "|".join(accent_pattern(w) for w in cand).replace("\\", "\\\\")
        q = (f"PREFIX rdfs: <{PREFIXES['rdfs']}> PREFIX skos: <{PREFIXES['skos']}>\n"
             f"SELECT DISTINCT ?e ?label ?type WHERE {{ ?e {_LABEL_PROPS} ?label . "
             f"FILTER(isIRI(?e) && REGEX(STR(?label), \"{pattern}\", \"i\")) "
             f"OPTIONAL {{ ?e a ?type . FILTER(isIRI(?type)) }} }} LIMIT 200")
        try:
            res = await anyio.to_thread.run_sync(self.kg.query, q)
        except KGError:
            return []
        seen: Dict[str, Dict[str, str]] = {}
        for r in res.get("rows", []):
            iri = r["e"]["value"]
            if iri in self.onto.terms:   # schema terms are not entities
                continue
            e = seen.setdefault(iri, {"iri": iri, "label": r["label"]["value"], "type": "", "types": []})
            t = r.get("type", {}).get("value", "")
            if t and t not in e["types"]:
                e["types"].append(t)
            if t and t.startswith(PREFIXES["hg"]) or (t and not e["type"]):
                e["type"] = compact(t)
        # Labels written out in full in the question come first, longest first
        # ("Kathmandu District" before "Kathmandu"); after them shorter labels,
        # which are usually the exact name ("Taleju" over "Taleju Bell ...").
        text = _spaced(question)
        return sorted(seen.values(), key=lambda e: (
            _spaced(e["label"]) not in text,
            -len(e["label"]) if _spaced(e["label"]) in text else len(e["label"])))[:k]

    def _classes(self, types: List[str]) -> set:
        """The given classes and every named superclass the ontology knows."""
        seen: set = set()
        stack = list(types)
        while stack:
            c = stack.pop()
            if c not in seen:
                seen.add(c)
                t = self.onto.terms.get(c)
                stack.extend(t.parents if t else ())
        return seen

    def fill_params(self, q: QAQuery, question: str, entities: List[Dict[str, str]]
                    ) -> Tuple[Optional[Dict[str, str]], List[str]]:
        """Fill q's required iri params from entities named in the question.

        Only params with a declared range are filled, and only from entities of
        that class. A label written out in full in the question wins (the longest
        one, so "Kathmandu District" beats "Kathmandu"); otherwise the shortest
        matching label is used and the alternatives are named in a note."""
        text = _spaced(question)
        params: Dict[str, str] = {}
        notes: List[str] = []
        for p in q.params:
            if not p.required:
                continue
            if p.type != "iri" or not p.range:
                return None, []
            want = {_expand(c) for c in p.range}
            fits = [e for e in entities if e["iri"] not in params.values()
                    and want & self._classes(e.get("types") or [])]
            if not fits:
                return None, []
            named = [e for e in fits if _spaced(e["label"]) in text]
            if named:
                pick = max(named, key=lambda e: len(e["label"]))
            else:
                # A part of the name will do only as a whole word of the label:
                # "Bhairav" finds "Akash Bhairav", but "Kali" must not find
                # "Bhadrakali" and answer for the wrong goddess.
                words = [w for w in text.split() if len(w) >= 3 and w not in STOP]
                fits = [e for e in fits if any(f" {w} " in _spaced(e["label"]) for w in words)]
                if not fits:
                    return None, []
                pick = fits[0]
                if len(fits) > 1:
                    others = ", ".join(e["label"] for e in fits[1:6])
                    notes.append(f"{p.name}: the question names no {p.range[0]} exactly; used "
                                 f"{pick['label']} <{pick['iri']}>. Other matches: {others}. "
                                 "Ask again with the full name to choose another.")
            params[p.name] = pick["iri"]
            notes.append(f"{p.name} = {pick['label']} <{pick['iri']}>")
        return params, notes

    def _more_specific(self, ranked, question: str, entities, notes: List[str]) -> Optional[Plan]:
        """A query close to the best (general, parameterless) one whose
        parameters names in the question fill, if there is one."""
        top_s, top_q = ranked[0]
        for s, q in ranked[1:]:
            if s >= _CLOSE * top_s and any(p.required for p in q.params):
                params, fnotes = self.fill_params(q, question, entities)
                if params is not None:
                    notes.append(f"matched {q.id} (score {s}) over the general {top_q.id} "
                                 "and took its parameters from names in the question")
                    notes.extend(fnotes)
                    return Plan(f"canned:{q.id}", q.render(params), q.id, params)
        return None

    # -- 1. routing -----------------------------------------------------------
    async def route(self, question: str, llm: Optional[LLM], entities: List[Dict[str, str]]
                    ) -> Tuple[Optional[Plan], List[str]]:
        notes: List[str] = []
        ranked = [(s, q) for s, q in self.reg.rank(without_names(question, entities), 12)
                  if s >= self.s.route_min_threshold]
        skipped = [q.id for _, q in ranked if not self.fits_data(q)]
        ranked = [(s, q) for s, q in ranked if self.fits_data(q)][:6]
        if skipped:
            notes.append("skipped predefined queries the served data cannot answer: " + ", ".join(skipped[:5]))
        if not ranked:
            return None, notes
        ranked = counting_first(ranked) if _COUNT_INTENT.search(question) else listing_first(ranked)
        top_s, top_q = ranked[0]
        if not any(p.required for p in top_q.params):
            # A close match that names fill ("How many temples are in
            # Kathmandu?") is more specific than a general one, with or
            # without an LLM to choose.
            plan = self._more_specific(ranked, question, entities, notes)
            if plan is not None:
                return plan, notes
        if top_s >= self.s.route_direct_threshold and not any(p.required for p in top_q.params):
            notes.append(f"matched predefined query {top_q.id} lexically (score {top_s})")
            return Plan(f"canned:{top_q.id}", top_q.render({}), top_q.id), notes
        if llm is None:
            # Without an LLM a query without parameters is taken only when it is
            # the best match. Lower matches count only when names in the question
            # fill their parameters: a question about an unknown name is
            # declined, not answered with a general list.
            if not any(p.required for p in top_q.params):
                if top_s < self.s.route_nollm_min:
                    notes.append(f"no LLM configured; the best match, {top_q.id}, is too weak "
                                 f"(score {top_s} < {self.s.route_nollm_min}) to answer this question")
                    return None, notes
                notes.append(f"no LLM configured; best lexical match {top_q.id} (score {top_s})")
                return Plan(f"canned:{top_q.id}", top_q.render({}), top_q.id), notes
            for s, q in ranked:
                if not any(p.required for p in q.params):
                    continue
                params, fnotes = self.fill_params(q, question, entities)
                if params is not None:
                    notes.append(f"no LLM configured; matched {q.id} (score {s}) and took its "
                                 "parameters from names in the question")
                    notes += fnotes
                    return Plan(f"canned:{q.id}", q.render(params), q.id, params), notes
            return None, notes
        def _param(p) -> str:
            return f"{p.name}({p.type}{'' if p.required else ', optional'})"

        cands = "\n".join(
            f"- id={q.id} | {q.question}"
            + (" | params: " + ", ".join(_param(p) for p in q.params) if q.params else "")
            for _, q in ranked)
        ents = "\n".join(f"- {e['label']} <{e['iri']}> {e['type']}" for e in entities) or "(none found)"
        raw = await self._llm(llm, ROUTE_SYSTEM,
                              f"QUESTION: {question}\n\nCANDIDATES:\n{cands}\n\nKNOWN ENTITIES:\n{ents}",
                              max_tokens=300)
        m = _JSON.search(raw or "")
        if not m:
            return None, notes
        try:
            choice = json.loads(m.group(0))
        except json.JSONDecodeError:
            return None, notes
        qid = choice.get("query_id")
        q = self.reg.get(qid) if isinstance(qid, str) else None
        if q is None or q.id not in {c.id for _, c in ranked}:
            return None, notes
        params = {k: v for k, v in (choice.get("params") or {}).items()
                  if k in {p.name for p in q.params} and v not in (None, "")}
        # The model's choice of entity gets the same check as the lexical path:
        # it must be one the question names ("Kali" is not Bhadrakali).
        by_iri = {e["iri"]: e for e in entities}
        for p in q.params:
            if p.type != "iri" or p.name not in params:
                continue
            iri = str(params[p.name]).strip("<>")
            e = by_iri.get(iri)
            if e is None or not name_fits(question, e["label"]):
                label = e["label"] if e else iri
                notes.append(f"LLM chose {q.id} with {p.name} = {label}, which the question does not name; "
                             "not using it")
                return None, notes
        try:
            sparql = q.render(params)
        except ValueError as e:
            notes.append(f"router chose {q.id} but params were invalid ({e}); generating instead")
            return None, notes
        notes.append(f"LLM routed to predefined query {q.id}: {choice.get('reason', '')}".strip())
        return Plan(f"canned:{q.id}", sparql, q.id, params), notes

    # -- 2. generation --------------------------------------------------------
    def _examples(self, question: str, n: int = 3) -> str:
        ex = [q for _, q in self.reg.rank(question, 16)
              if q.category != "lookup" and not any(p.required for p in q.params) and self.fits_data(q)][:n]
        return "\n\n".join(f"# Q: {q.question}\n{q.sparql}" for q in ex)

    def generation_prompt(self, question: str, entities: List[Dict[str, str]]) -> str:
        ctx = self.onto.context_for(question, self.s.ontology_context_chars)
        ents = "\n".join(f"- \"{e['label']}\" <{e['iri']}> {e['type']}" for e in entities) or "(none found)"
        notes = data_notes(self.onto)
        return (f"PREFIXES:\n{OntologyIndex.prefix_block()}\n\n"
                + (f"THIS GRAPH (how the served data is modelled):\n{notes}\n\n" if notes else "")
                + f"ONTOLOGY (relevant slice):\n{ctx}\n\n"
                f"EXAMPLE QUERIES over this graph:\n{self._examples(question)}\n\n"
                f"KNOWN ENTITIES (matched by label):\n{ents}\n\n"
                f"QUESTION: {question}")

    async def generate(self, question: str, llm: LLM, entities: List[Dict[str, str]],
                       limit: int, execute: bool = True) -> Dict[str, Any]:
        """Generate -> validate -> (execute) -> repair loop."""
        prompt = self.generation_prompt(question, entities)
        attempts: List[Dict[str, Any]] = []
        feedback = ""
        empty_retry_used = False
        for i in range(max(1, self.s.gen_max_attempts)):
            raw = await self._llm(llm, GEN_SYSTEM, prompt + feedback)
            m = _CODE.search(raw or "")
            sparql = (m.group(1) if m else raw or "").strip()
            if "UNANSWERABLE" in sparql[:200]:
                reason = sparql.split("UNANSWERABLE:", 1)[-1].strip()
                return {"ok": False, "unanswerable": True, "reason": reason, "attempts": attempts}
            att: Dict[str, Any] = {"attempt": i + 1, "sparql": sparql}
            attempts.append(att)
            try:
                checked = self.guard.check(sparql, allowed_forms=("SELECT", "ASK"), limit=limit)
            except QueryRejected as e:
                att["error"] = str(e)
                feedback = (f"\n\nYOUR PREVIOUS QUERY:\n```sparql\n{sparql}\n```\nwas rejected: {e}\n"
                            + "\n".join(e.hints) + "\nFix it and output the corrected query only.")
                continue
            problems = answer_problems(checked.sparql, named_in(question, entities))
            if problems:
                att["error"] = " ".join(problems)
                feedback = (f"\n\nYOUR PREVIOUS QUERY:\n```sparql\n{sparql}\n```\nwas rejected: "
                            + " ".join(problems) + "\nFix it and output the corrected query only. If the "
                            "ontology cannot express the question, reply UNANSWERABLE: <reason>.")
                continue
            if not execute:
                return {"ok": True, "sparql": checked.sparql, "terms": sorted(compact(t) for t in checked.terms),
                        "attempts": attempts}
            try:
                res = await anyio.to_thread.run_sync(self.kg.query, checked.sparql)
            except KGError as e:
                att["error"] = str(e)
                feedback = (f"\n\nYOUR PREVIOUS QUERY:\n```sparql\n{sparql}\n```\nfailed on the "
                            f"knowledge graph: {e}\nFix it and output the corrected query only.")
                continue
            n = len(res.get("rows", [])) if res.get("form") == "SELECT" else 1
            att["rows"] = n
            if n == 0 and not empty_retry_used and i + 1 < self.s.gen_max_attempts:
                empty_retry_used = True
                feedback = (f"\n\nYOUR PREVIOUS QUERY:\n```sparql\n{sparql}\n```\nran but returned 0 rows. "
                            "It may be too strict: check property directions against the ONTOLOGY, use "
                            "rdfs:subClassOf* for types, make non-essential details (such as labels) "
                            "OPTIONAL but keep the answer and the entities the question names in the "
                            "required part, match names by label. If the graph cannot hold the answer, "
                            "reply UNANSWERABLE: <reason>. Otherwise output a corrected query only.")
                continue
            return {"ok": True, "sparql": checked.sparql, "result": res,
                    "terms": sorted(compact(t) for t in checked.terms), "attempts": attempts}
        return {"ok": False, "reason": "Could not produce a valid query", "attempts": attempts}

    # -- 4. answer ------------------------------------------------------------
    async def synthesize(self, question: str, rows: List[Dict[str, Any]], boolean: Optional[bool],
                         llm: Optional[LLM], truncated: bool) -> Tuple[str, bool]:
        if boolean is not None:
            return ("Yes." if boolean else "No."), False
        if llm is None:
            if not rows:
                return "The knowledge graph has no data matching this question.", False
            return (f"{len(rows)} result(s)" + (" (truncated)" if truncated else "") + ":\n"
                    + "\n".join(f"- {_row_text(r)}" for r in rows[:25])), False
        body = "\n".join(_row_text(r) for r in rows[:150]) or "(no rows)"
        try:
            text = await self._llm(llm, ANSWER_SYSTEM,
                                   f"QUESTION: {question}\n\nROWS ({len(rows)}"
                                   f"{', truncated' if truncated else ''}):\n{body}", max_tokens=700)
            return text.strip(), True
        except LLMUnavailable:
            return await self.synthesize(question, rows, None, None, truncated)

    # -- entry point ----------------------------------------------------------
    async def ask(self, question: str, llm: Optional[LLM], limit: int,
                  allow_generation: bool = True, synthesize: bool = True) -> Dict[str, Any]:
        notes: List[str] = []
        key = _norm(question)
        plan: Optional[Plan] = self.cache.get(key)
        gen_info: Optional[Dict[str, Any]] = None
        result = None
        if plan:
            notes.append("query plan reused from cache")
        else:
            entities = await self.link_entities(question)
            mode = self.s.nl_mode
            if mode == "predefined":
                allow_generation = False
            if mode == "generate" and llm is not None and allow_generation:
                plan = None  # predefined queries serve only as few-shot examples
                notes.append("mode=generate: writing a new query from the ontology")
            else:
                try:
                    plan, rnotes = await self.route(question, llm, entities)
                    notes += rnotes
                except LLMUnavailable as e:
                    notes.append(f"LLM routing unavailable ({e}); trying lexical match")
                    llm = None
                    plan, rnotes = await self.route(question, None, entities)
                    notes += rnotes
            if plan is None:
                if llm is None:
                    return {"ok": False, "question": question,
                            "detail": "No predefined query matches this question, and generating new "
                                      "queries needs an LLM (set HG_LLM_PROVIDER). Try hg_qa_list to see "
                                      "what can be answered, or write SPARQL with hg_sparql.",
                            "notes": notes}
                if not allow_generation:
                    return {"ok": False, "question": question,
                            "detail": "No predefined query matches and generation is disabled.", "notes": notes}
                try:
                    gen_info = await self.generate(question, llm, entities, limit)
                except LLMUnavailable as e:
                    return {"ok": False, "question": question, "detail": str(e), "notes": notes}
                if not gen_info["ok"]:
                    return {"ok": False, "question": question,
                            "detail": ("The ontology cannot express this question: " + gen_info["reason"])
                            if gen_info.get("unanswerable") else gen_info["reason"],
                            "attempts": gen_info["attempts"], "notes": notes}
                plan = Plan("generated", gen_info["sparql"])
                result = gen_info["result"]
                notes.append(f"query generated from the ontology in {len(gen_info['attempts'])} attempt(s)")
        try:
            if result is None:
                sparql, result = await self.run(plan.sparql, limit)
            else:
                sparql = plan.sparql
        except (QueryRejected, KGError) as e:
            return {"ok": False, "question": question, "detail": str(e), "sparql": plan.sparql, "notes": notes}

        boolean = result.get("boolean") if result.get("form") == "ASK" else None
        labels = await self.labels_for(result)
        rows = simplify_rows(result, labels)
        truncated = len(rows) >= limit
        answer, used_llm = (await self.synthesize(question, rows, boolean, llm, truncated)
                            if synthesize else ("", False))
        if rows or boolean is not None:
            self.cache.put(key, plan)
            if plan.source == "generated":
                self._learn(question, sparql, len(rows), out_notes=notes)
        out: Dict[str, Any] = {
            "ok": True, "question": question, "answer": answer, "source": plan.source,
            "sparql": sparql, "row_count": len(rows), "truncated": truncated,
            "rows": rows, "notes": notes,
        }
        if boolean is not None:
            out["boolean"] = boolean
        if result.get("withheld"):
            out["withheld"] = result["withheld"]
            notes.append(withheld_note(result["withheld"]))
        if gen_info:
            out["ontology_terms_used"] = gen_info.get("terms", [])
            out["generation_attempts"] = len(gen_info["attempts"])
        if plan.params:
            out["params"] = plan.params
        if rows and not used_llm and llm is None:
            out["hint"] = "Rows are returned verbatim; summarise them for the user."
        return out

    def _learn(self, question: str, sparql: str, n: int, out_notes: List[str]) -> None:
        """Grow the query library from questions the generator answered."""
        if self.store is None:
            return
        status = "approved" if self.s.auto_learn else "pending"
        try:
            rec = self.store.add(question, sparql, n, status, "generated")
        except OSError:
            return
        if rec["status"] == "approved":
            register_one(self.reg, rec)
        out_notes.append(f"saved to the query library as {rec['id']} ({rec['status']})")
