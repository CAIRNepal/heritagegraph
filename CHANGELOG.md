# Changelog

All notable changes to HeritageGraph are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the project aims to follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- **Record pages:** a lead sentence composed from published facts and accepted
  relations, the evidence behind each connection, a small graph of the record's
  neighbourhood, a section order per category, and records related through a
  shared deity, festival, place or tradition
  (`/cidoc/public/records/<ref>/related/`). Relation entries gain `evidence`.
- **Explore by meaning:** the public catalog filters by `deity`, `tradition`,
  `festival` and `within` (a place and the places inside it), filters a
  structure class together with its subclasses, and returns clustered map points
  with `map=1`. The public site's Explore page has these filters, removable
  filter chips and a map view, and record pages of places, deities, traditions
  and festivals link to the matching list. The map draws Nepal and Türkiye.
- **Dataset validation report:** says how many triples the import will leave out
  of the graph.
- **Public catalog:** `category` can now be `places`, `traditions`, `iconography`
  or `events`. A record carries `relation_groups` (totals per relation, and per
  type at a place) and `events`, and `/cidoc/public/records/<ref>/relations/`
  pages through every relation.
- **Dataset checks on the contributor's computer:** the upload page and `hg submit`
  (CLI 0.3.0) check size, Turtle syntax, triple count, namespace and SHACL before
  sending a file. The server checks every upload as before.
- **MCP server** (`heritagegraph_mcp/`, the `mcp` service on Dokploy): lets AI
  assistants query the published graph through the CARE SPARQL proxy, with
  record links and review status in every answer. A `SPARQL_SERVICE_KEY` gives
  it one throttle bucket of its own at `THROTTLE_SPARQL_SERVICE`. Its answers
  are measured on the published graph (`heritagegraph_mcp/eval/platform/`).
- **Methods page:** a section on using HeritageGraph from an AI assistant,
  shown once `NEXT_PUBLIC_MCP_URL` is set. Docs: "AI assistants (MCP server)".
- **Assistant abuse controls**: chat sessions with server-held history, strict request
  validation, per-IP, per-subnet and per-session limits, a suspicion-only Turnstile
  check, spend tracking with an automatic and manual kill switch
  (`manage.py assistant_switch`), and a Traefik edge limit. Suggested pages now come
  from a server-side route registry and need a click. Plan:
  `specs/008-storytelling-assistant/README.md`.
- **Gold-standard evaluation runner** (`manage.py kg_evaluate`) — precision / recall / F1
  for type assignment, relationship triples, and external alignment against
  `evaluation/gold/`.
- **Linked Yale LUX layer** in the museum projection — a connected sample of imported
  LUX stubs is surfaced as a clearly-tagged external layer (`sourceLayer: lux`,
  configurable via `RDF_LUX_SAMPLE_LIMIT`), kept separate from the curated graph.
- Release metadata: `.zenodo.json`, versioned `CITATION.cff`, this changelog.

### Changed
- **Curation gate at projection time** — RDF projection now publishes only entities
  in a published review status (`apps.cidoc_data.publication_policy`), and the public
  `kg/graph` defaults to `scope=reviewed` (unauthenticated callers cannot request the
  unreviewed graph).
- CIDOC-CRM/LinkedArt interop scaffolding added to the ontology for LUX alignment
  (non-contributable classes, kept out of the contribution forms).

### Fixed
- Wikidata imports took no English name from items whose default name is
  under `mul` (Shiva, Vishnu, Kali, Chamunda were named only in Nepali). The
  snapshot now fetches `mul` and the importer uses it; re-fetch and re-import
  to apply it to existing records.
- The SPARQL proxy rejected every POST with 403 (CSRF); it is read-only and
  now accepts POST as documented.
- Embedded-store read coherence: reads reuse the process's read-write handle so
  freshly written edges/deletes are visible (dev/embedded only).
- Cultural Entity contribution pipeline (serializer, projection, museum-renderable type).
- Green test suite (58 tests): publication-gated projection test and the LUX
  museum-projection mock updated for the sample path.

## [0.1.0] - 2026-06-10

Initial public baseline: CIDOC-CRM knowledge-graph engine on Oxigraph with a
contribution → review → projection pipeline, provenance partitions, SHACL,
RDFS/OWL inference, FAIR publishing (nanopublications, RDF-star, linksets,
VoID/DCAT, SKOS), and graph / atlas / museum frontends.
