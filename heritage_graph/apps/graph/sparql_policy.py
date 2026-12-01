"""Publication policy for anonymous SPARQL (#95).

The store holds more than the published graph: assertion, provenance, project
draft, document, ingest and imported graphs. An anonymous caller may query only
the **public** graph, which is the only graph the publication policy feeds
(``is_published_for_rdf``). That is enforced by restricting the query *dataset*
(SPARQL protocol ``default-graph-uri`` / ``named-graph-uri``, or the equivalent
``pyoxigraph`` arguments), not by inspecting the query text, because a text
filter cannot be made complete: ``GRAPH ?g { ... }`` and ``FROM NAMED`` read any
graph the dataset exposes. Query text is still checked for the two constructs
that could step outside the dataset: ``FROM`` / ``FROM NAMED`` (re-declaring the
dataset) and ``SERVICE`` (federation to another endpoint).

Reviewers and staff keep full access.
"""

from __future__ import annotations

import re

MAX_PUBLIC_QUERY_CHARS = 20_000

# Strip string literals, IRIs and comments so keywords inside them neither
# trigger a rejection nor hide a keyword.
_NOISE = re.compile(
    r'"""(?:.|\n)*?"""'
    r"|'''(?:.|\n)*?'''"
    r'|"(?:\\.|[^"\\\n])*"'
    r"|'(?:\\.|[^'\\\n])*'"
    r'|<[^<>"{}|^`\\\s]*>'
    r"|#[^\n]*"
)
_FORBIDDEN = re.compile(r"(?<![?$\w:])(service|from)\b", re.IGNORECASE)


def is_privileged_sparql_caller(user) -> bool:
    """Reviewers and staff query the whole store; everyone else the public graph."""
    from apps.cidoc_data.public_scope import is_privileged

    return bool(is_privileged(user))


def public_graph_iri() -> str | None:
    from apps.graph.kg_engine.partitions import GraphPartition

    return GraphPartition.PUBLIC.uri()


def public_query_violation(query: str) -> str | None:
    """Why ``query`` may not run against the public dataset, or None if it may."""
    if len(query or "") > MAX_PUBLIC_QUERY_CHARS:
        return "Query is too long for the public SPARQL endpoint."
    stripped = _NOISE.sub(" ", query or "")
    if _FORBIDDEN.search(stripped):
        return (
            "FROM, FROM NAMED and SERVICE are not allowed on the public SPARQL "
            "endpoint; queries run against the published graph only."
        )
    return None


def public_dataset_params(graph_iri: str) -> dict[str, str]:
    """SPARQL-protocol parameters that pin the dataset to the public graph."""
    return {"default-graph-uri": graph_iri, "named-graph-uri": graph_iri}
