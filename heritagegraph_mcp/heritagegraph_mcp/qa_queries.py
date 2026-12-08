"""Populates the QA registry.

* `competency` - parsed from the ontology repository's cq-abox-32.rq so the
  served queries are exactly the ones the ontology's evaluation suite checks.
  Point HG_CQ_FILE at a newer copy and the MCP picks up new CQs on restart.
* `lookup` - parameterised building blocks an agent (or the NL pipeline) uses
  to resolve names to IRIs and inspect entities.
"""

from __future__ import annotations

import re
from dataclasses import replace
from pathlib import Path
from typing import Dict, Tuple

from .qa_registry import QAParam, QAQuery, QARegistry

_CQ_HEADER = re.compile(r"^# CQ(\d+):\s*(.+)$", re.M)

_DIMENSIONS = [(range(1, 7), "structural"), (range(7, 19), "ritual and festival"),
               (range(19, 26), "institutional and syncretic"), (range(26, 33), "Living Goddess (Kumari)")]

P = """PREFIX hg: <https://cair-nepal.org/heritagegraph/>
PREFIX crm: <http://www.cidoc-crm.org/cidoc-crm/>
PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
"""


def load_competency_questions(reg: QARegistry, path: str) -> int:
    text = Path(path).read_text(encoding="utf-8")
    heads = list(_CQ_HEADER.finditer(text))
    n = 0
    for i, m in enumerate(heads):
        num, question = int(m.group(1)), m.group(2).strip()
        end = heads[i + 1].start() if i + 1 < len(heads) else len(text)
        body = text[m.end():end].strip()
        dim = next((d for r, d in _DIMENSIONS if num in r), "general")
        reg.register(QAQuery(
            id=f"cq{num}", category="competency", question=question, sparql=body,
            notes=f"Competency question CQ{num} ({dim}). Returns all matching rows; "
                  "filter for a specific entity in your answer or use the lookup queries.",
        ))
        n += 1
    return n


def register_lookups(reg: QARegistry) -> None:
    c = "lookup"
    reg.register(QAQuery(
        id="find_entities", category=c,
        question="Find entities whose name or label contains some text",
        keywords=("search", "name", "called", "label"),
        sparql=P + """SELECT DISTINCT ?entity ?label ?type WHERE {
  ?entity rdfs:label|skos:prefLabel|skos:altLabel ?label .
  FILTER(CONTAINS(LCASE(STR(?label)), LCASE({{text}})))
  OPTIONAL { ?entity a ?type . FILTER(isIRI(?type)) }
} LIMIT {{limit}}""",
        params=(QAParam("text", "string", "Text to look for in labels (case-insensitive)"),
                QAParam("limit", "int", "Max rows", 25, 1, 200)),
        notes="Use first to turn a name (e.g. 'Kumari', 'Taleju') into an entity IRI.",
        example={"text": "Taleju"}))
    reg.register(QAQuery(
        id="describe_entity", category=c,
        question="Describe an entity: all its properties and values",
        keywords=("describe", "details", "about", "properties"),
        sparql=P + """SELECT ?property ?value ?valueLabel WHERE {
  {{entity}} ?property ?value .
  OPTIONAL { ?value rdfs:label ?valueLabel }
} LIMIT {{limit}}""",
        params=(QAParam("entity", "iri", "Entity IRI (from find_entities)"),
                QAParam("limit", "int", "Max rows", 100, 1, 500)),
        example={"entity": "https://cair-nepal.org/heritagegraph/example/TalejuTemple"}))
    reg.register(QAQuery(
        id="entity_backlinks", category=c,
        question="Which entities point to a given entity, and through which property?",
        keywords=("incoming", "referenced", "linked", "related"),
        sparql=P + """SELECT ?subject ?subjectLabel ?property WHERE {
  ?subject ?property {{entity}} .
  OPTIONAL { ?subject rdfs:label ?subjectLabel }
} LIMIT {{limit}}""",
        params=(QAParam("entity", "iri", "Entity IRI"),
                QAParam("limit", "int", "Max rows", 100, 1, 500)),
        example={"entity": "https://cair-nepal.org/heritagegraph/example/TalejuTemple"}))
    reg.register(QAQuery(
        id="instances_of_class", category=c,
        question="List all instances of a class (including its subclasses)",
        keywords=("list", "all", "instances", "every", "kind", "type"),
        sparql=P + """SELECT DISTINCT ?instance ?label ?class WHERE {
  ?class rdfs:subClassOf* {{class}} .
  ?instance a ?class .
  OPTIONAL { ?instance rdfs:label ?label }
} LIMIT {{limit}}""",
        params=(QAParam("class", "iri", "Class IRI, e.g. https://cair-nepal.org/heritagegraph/Temple"),
                QAParam("limit", "int", "Max rows", 100, 1, 500)),
        notes="Relies on the TBox being loaded with the data (true for the default setup).",
        example={"class": "https://cair-nepal.org/heritagegraph/Temple"}))
    reg.register(QAQuery(
        id="class_counts", category=c,
        question="How many instances does each class have in the knowledge graph?",
        keywords=("count", "statistics", "how", "many", "overview"),
        sparql=P + """SELECT ?class (COUNT(DISTINCT ?s) AS ?instances) WHERE {
  ?s a ?class . FILTER(STRSTARTS(STR(?class), "https://cair-nepal.org/heritagegraph/")
                       || STRSTARTS(STR(?class), "http://www.cidoc-crm.org/cidoc-crm/"))
  FILTER NOT EXISTS { ?s a <http://www.w3.org/2002/07/owl#Class> }
  FILTER NOT EXISTS { ?s a <http://www.w3.org/2002/07/owl#ObjectProperty> }
} GROUP BY ?class ORDER BY DESC(?instances) LIMIT {{limit}}""",
        params=(QAParam("limit", "int", "Max rows", 50, 1, 500),)))


_BLOCK = re.compile(r"^# id:\s*([a-z][a-z0-9_]*)\s*$", re.M)
_META = re.compile(r"^#\s*(question|notes|keywords|param|range|example):\s*(.+)$", re.M)


def load_query_pack(reg: QARegistry, path: Path) -> int:
    """Load a user-authored .rq pack. Category = file name. Block format:

        # id: temples_by_deity
        # question: Which temples enshrine a given deity?
        # notes: Optional guidance for the agent.
        # keywords: shrine, god
        # param: deity iri Deity IRI (from find_entities)
        # range: deity hg:Deity
        # param: limit int Max rows = 50
        PREFIX hg: <https://cair-nepal.org/heritagegraph/>
        SELECT ... {{deity}} ... LIMIT {{limit}}

    A param line is `name type description [= default]`; no default = required.
    A range line `name class [class ...]` gives the classes an iri param takes.
    Files using the `# CQn: question` format are also accepted."""
    text = path.read_text(encoding="utf-8")
    cat = re.sub(r"[^a-z0-9_]", "_", path.stem.lower()).strip("_") or "custom"
    if not cat[0].isalpha():
        cat = "pack_" + cat
    if cat not in {c["name"] for c in reg.categories()}:
        reg.register_category(cat, f"Predefined queries from {path.name}.")
    if _CQ_HEADER.search(text) and not _BLOCK.search(text):
        n = 0
        heads = list(_CQ_HEADER.finditer(text))
        for i, m in enumerate(heads):
            end = heads[i + 1].start() if i + 1 < len(heads) else len(text)
            reg.register(QAQuery(id=f"{cat}_cq{m.group(1)}", category=cat, question=m.group(2).strip(),
                                 sparql=text[m.end():end].strip()))
            n += 1
        return n
    heads = list(_BLOCK.finditer(text))
    for i, m in enumerate(heads):
        end = heads[i + 1].start() if i + 1 < len(heads) else len(text)
        block = text[m.end():end]
        meta = {"question": "", "notes": "", "keywords": "", "params": [], "example": {}}
        ranges: Dict[str, Tuple[str, ...]] = {}
        for k, v in _META.findall(block):
            v = v.strip()
            if k == "param":
                head, _, default = v.partition("=")
                parts = head.split(None, 2)
                if len(parts) < 2:
                    raise ValueError(f"{path.name}:{m.group(1)}: bad param line {v!r}")
                name, typ = parts[0], parts[1]
                desc = parts[2].strip() if len(parts) > 2 else ""
                dflt = default.strip() or None
                if dflt is not None and typ == "int":
                    dflt = int(dflt)
                meta["params"].append(QAParam(name, typ, desc, dflt))
            elif k == "range":
                name, *classes = v.split()
                if not classes:
                    raise ValueError(f"{path.name}:{m.group(1)}: bad range line {v!r}")
                ranges[name] = tuple(classes)
            elif k == "example":
                import json as _json
                meta["example"] = _json.loads(v)
            else:
                meta[k] = v
        names = {p.name for p in meta["params"]}
        for name in ranges:
            if name not in names:
                raise ValueError(f"{path.name}:{m.group(1)}: range for unknown param {name!r}")
        params = tuple(replace(p, range=ranges[p.name]) if p.name in ranges else p
                       for p in meta["params"])
        sparql = "\n".join(ln for ln in block.splitlines() if not _META.match(ln)).strip()
        reg.register(QAQuery(id=m.group(1), category=cat, question=meta["question"] or m.group(1),
                             sparql=sparql, params=params, notes=meta["notes"],
                             example=meta["example"],
                             keywords=tuple(w.strip() for w in meta["keywords"].split(",") if w.strip())))
    return len(heads)


def load_query_packs(reg: QARegistry, locations) -> int:
    n = 0
    for loc in locations:
        p = Path(loc)
        files = sorted(p.glob("*.rq")) if p.is_dir() else ([p] if p.suffix == ".rq" and p.exists() else [])
        for f in files:
            n += load_query_pack(reg, f)
    return n


def build_registry(cq_file: str, packs=()) -> QARegistry:
    reg = QARegistry()
    reg.register_category(
        "competency",
        "The HeritageGraph competency questions (Kathmandu Valley living heritage): "
        "architectural structures and styles, rituals, festivals, deities and enshrinement, "
        "Guthi endowments and custody, hereditary ritual roles, syncretism, and the Kumari "
        "(Living Goddess) institution. Answers come from instance data.")
    reg.register_category(
        "lookup",
        "Generic entity lookups: search by name, describe an entity, its incoming links, "
        "instances of a class, class statistics. Use to resolve names to IRIs.")
    if cq_file and Path(cq_file).exists():
        load_competency_questions(reg, cq_file)
    register_lookups(reg)
    load_query_packs(reg, packs)
    return reg
