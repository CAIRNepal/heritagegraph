#!/usr/bin/env python3
"""Reduce a full HeritageGraph knowledge-graph export to a dataset that uploads cleanly.

A KG export (``heritage_graph.ttl``) holds the catalog records *and* everything
that supports them (assessments, condition states, geometries, places, objects,
events) under its own IRI namespace. The dataset-upload page accepts only
catalog records: every subject must be one of the 7 supported classes, carry an
``rdfs:label``, and have an IRI ``<RESOURCE_NS><key>/<token>`` whose key matches
its class (see documentation/contribution/DATASET_UPLOAD_GUIDE.md). This tool
makes that reduction:

* keeps subjects of a supported class; everything else is dropped;
* a subject that is both ArchitecturalStructure and BuddhistMonument keeps only
  BuddhistMonument (the subclass), because the importer refuses a subject with
  two catalog classes;
* rewrites each IRI to ``<RESOURCE_NS><key>/<token>`` (token = the last path
  segment of the old IRI, shortened with a hash suffix if it breaks the token
  rule) and rewrites links between kept records to match;
* drops links to dropped subjects (compositions, events, assessments, ...), but
  carries a structure's geometry over as ``geo:asWKT``;
* writes enum values (existence status, architectural style) as the plain
  literals the schema expects, and a deity's religious tradition as a
  ``hg:ReligiousTradition#<name>`` IRI;
* drops a non-catalog type (Consecration, Enshrinement, ...) from a record that
  lacks a property the SHACL shape for that type requires;
* prints what it dropped, so nothing disappears silently.

Usage:
    python tools/kg_export_to_dataset.py heritage_graph.ttl dataset.ttl
"""

from __future__ import annotations

import argparse
import hashlib
import re
import sys
from collections import Counter
from pathlib import Path
from urllib.parse import quote

from rdflib import RDF, SH, BNode, Graph, Literal, Namespace, URIRef

HG = "https://cair-nepal.org/heritagegraph/"
CRM = "http://www.cidoc-crm.org/cidoc-crm/"
GEO = Namespace("http://www.opengis.net/ont/geosparql#")
DEFAULT_RESOURCE_NS = HG + "resource/"
TOKEN_RE = re.compile(r"[A-Za-z0-9._-]{1,64}")

# Class IRI -> registry key (the IRI segment). Keep in step with
# apps/dataset_submissions/catalog_sync.py CLASS_KEY.
CLASS_KEY = {
    HG + "ArchitecturalStructure": "structure",
    HG + "BuddhistMonument": "monument",
    HG + "Festival": "festival",
    HG + "Deity": "deity",
    CRM + "E21_Person": "person",
    HG + "Guthi": "guthi",
    HG + "RitualEvent": "ritual",
}
STRUCTURE = HG + "ArchitecturalStructure"
MONUMENT = HG + "BuddhistMonument"

ROOT = Path(__file__).resolve().parents[1]
SHAPES = ROOT / "ontology" / "shapes" / "generated-heritagegraph-minimal-shacl.ttl"

# The schema types these slots as enums (plain literals); a KG export writes the
# value as a vocabulary IRI such as ``hg:ExistenceStatus#Extant``.
ENUM_PREFIX = {
    HG + "existenceStatus": HG + "ExistenceStatus#",
    HG + "hasArchitecturalStyle": HG + "ArchitecturalStyle#",
}
# The schema types this slot as a class (an IRI); a KG export writes the tradition
# as text. Supporting nodes cannot ride along (every subject must be a catalog
# class), so the value becomes a vocabulary IRI instead. The importer reads the
# label back out of it (``catalog_sync._field_value``).
TRADITION = HG + "hasReligiousTradition"
TRADITION_PREFIX = HG + "ReligiousTradition#"


class ConversionError(Exception):
    """The export cannot be converted without losing or clashing records."""


def _token(iri: str) -> str:
    """The IRI's last path segment, made valid for the importer's token rule.

    A segment that is already valid is kept. Otherwise disallowed characters
    become ``-`` and the result is cut to 55 characters plus ``-`` and 8 hex
    digits of the original's hash, so the change is deterministic and two long
    names that share a prefix stay apart.
    """
    segment = iri.rstrip("/").rsplit("/", 1)[-1]
    if TOKEN_RE.fullmatch(segment):
        return segment
    digest = hashlib.sha1(segment.encode("utf-8")).hexdigest()[:8]
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "-", segment).strip("-") or "record"
    return f"{cleaned[:55]}-{digest}"


def _catalog_class(graph: Graph, subject) -> str | None:
    """The one catalog class a subject keeps, or None if it has none."""
    found = {str(t) for t in graph.objects(subject, RDF.type) if str(t) in CLASS_KEY}
    if not found:
        return None
    if {STRUCTURE, MONUMENT} <= found:
        found.discard(STRUCTURE)  # the subclass says more
    if len(found) > 1:
        raise ConversionError(
            f"{subject} has several catalog classes ({sorted(found)}); "
            "decide which one it is before converting."
        )
    return found.pop()


def required_paths(shapes: Graph) -> dict[str, set[str]]:
    """Class IRI -> the property IRIs its SHACL shape requires (``sh:minCount`` >= 1)."""
    required: dict[str, set[str]] = {}
    for shape in shapes.subjects(RDF.type, SH.NodeShape):
        for cls in shapes.objects(shape, SH.targetClass):
            for prop in shapes.objects(shape, SH.property):
                minimum = shapes.value(prop, SH.minCount)
                path = shapes.value(prop, SH.path)
                if (
                    minimum is not None
                    and int(minimum) >= 1
                    and isinstance(path, URIRef)
                ):
                    required.setdefault(str(cls), set()).add(str(path))
    return required


def convert(
    source: Graph,
    resource_ns: str = DEFAULT_RESOURCE_NS,
    shapes: Graph | None = None,
) -> tuple[Graph, dict]:
    """Return ``(dataset graph, report)`` for a KG export graph.

    ``shapes`` (default: the generated minimal SHACL) is used to drop a
    non-catalog type from a record that lacks a property that type's shape
    requires: a record cannot be asserted to be a ``Consecration`` without the
    object it consecrated.
    """
    if shapes is None:
        shapes = Graph()
        shapes.parse(str(SHAPES), format="turtle")
    required = required_paths(shapes)
    plan: dict[URIRef, tuple[URIRef, str]] = {}  # old subject -> (new IRI, class)
    claimed: dict[str, URIRef] = {}
    shortened = 0
    subjects = {s for s in source.subjects() if isinstance(s, URIRef)}
    for subject in sorted(subjects, key=str):
        cls = _catalog_class(source, subject)
        if cls is None:
            continue
        token = _token(str(subject))
        if token != str(subject).rstrip("/").rsplit("/", 1)[-1]:
            shortened += 1
        new = URIRef(f"{resource_ns}{CLASS_KEY[cls]}/{token}")
        if new in claimed:
            raise ConversionError(
                f"{subject} and {claimed[new]} would both become {new}."
            )
        claimed[new] = subject
        plan[subject] = (new, cls)

    out = Graph()
    for prefix, ns in source.namespaces():
        out.bind(prefix, ns, override=False)
    out.bind("geo", GEO)

    dropped: Counter[str] = Counter()
    converted: Counter[str] = Counter()
    for old, (new, cls) in plan.items():
        drop_structure = cls == MONUMENT
        for p, o in source.predicate_objects(old):
            if p == RDF.type and str(o) == STRUCTURE and drop_structure:
                continue
            if str(p) in ENUM_PREFIX and isinstance(o, URIRef):
                prefix = ENUM_PREFIX[str(p)]
                if str(o).startswith(prefix):
                    out.add((new, p, Literal(str(o)[len(prefix) :])))
                    converted[str(p)] += 1
                else:
                    dropped[str(p)] += (
                        1  # e.g. a Getty AAT concept: not a schema enum value
                    )
                continue
            if str(p) == TRADITION and isinstance(o, Literal) and str(o).strip():
                out.add(
                    (new, p, URIRef(TRADITION_PREFIX + quote(str(o).strip(), safe="")))
                )
                converted[str(p)] += 1
                continue
            if p == GEO.hasGeometry:
                wkt = next(source.objects(o, GEO.asWKT), None)
                if wkt is not None:
                    out.add(
                        (new, GEO.asWKT, Literal(str(wkt), datatype=GEO.wktLiteral))
                    )
                else:
                    dropped[str(p)] += 1
                continue
            if isinstance(o, URIRef) and o in plan:
                out.add((new, p, plan[o][0]))
            elif isinstance(o, URIRef) and o in subjects:
                dropped[str(p)] += 1  # a link to a record this file no longer contains
            elif isinstance(o, BNode):
                dropped[str(p)] += 1
            else:
                out.add((new, p, o))

    retyped: Counter[str] = Counter()
    for new in {n for n, _ in plan.values()}:
        have = {str(p) for p in out.predicates(new)}
        for t in list(out.objects(new, RDF.type)):
            missing = required.get(str(t), set()) - have
            if missing and str(t) not in CLASS_KEY:
                out.remove((new, RDF.type, t))
                retyped[str(t)] += 1

    report = {
        "triples_in": len(source),
        "triples_out": len(out),
        "subjects_in": len(subjects),
        "subjects_out": len(plan),
        "by_class": Counter(CLASS_KEY[c] for _, c in plan.values()),
        "tokens_shortened": shortened,
        "converted_values": converted,
        "types_dropped": retyped,
        "dropped_links": dropped,
    }
    return out, report


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("source", type=Path, help="KG export (.ttl)")
    ap.add_argument("output", type=Path, help="dataset to write (.ttl)")
    ap.add_argument(
        "--resource-ns",
        default=DEFAULT_RESOURCE_NS,
        help="IRI namespace of the output records",
    )
    args = ap.parse_args(argv)

    graph = Graph()
    graph.parse(str(args.source), format="turtle")
    try:
        dataset, report = convert(graph, args.resource_ns)
    except ConversionError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    dataset.serialize(destination=str(args.output), format="turtle")

    print(f"Read {report['triples_in']:,} triples, {report['subjects_in']:,} subjects.")
    print(
        f"Wrote {report['triples_out']:,} triples, {report['subjects_out']:,} records to {args.output}:"
    )
    for key, n in sorted(report["by_class"].items()):
        print(f"  {n:6d} {key}")
    if report["tokens_shortened"]:
        print(
            f"  {report['tokens_shortened']} IRI token(s) were too long or had odd characters and were shortened (hash suffix)."
        )
    if report["converted_values"]:
        print("Rewritten to the schema's form (predicate: count):")
        for p, n in report["converted_values"].most_common():
            print(f"  {n:6d} {p}")
    if report["types_dropped"]:
        print(
            "Type dropped because the record lacks what that class requires (class: count):"
        )
        for t, n in report["types_dropped"].most_common():
            print(f"  {n:6d} {t}")
    if report["dropped_links"]:
        print("Dropped links to records not in the dataset (predicate: count):")
        for p, n in report["dropped_links"].most_common():
            print(f"  {n:6d} {p}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
