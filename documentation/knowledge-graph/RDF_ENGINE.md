# HeritageGraph Knowledge Graph Engine

Oxigraph is the **runtime knowledge graph** for HeritageGraph. PostgreSQL remains the system of record for forms and review; the **KG engine** materializes publishable RDF, serves SPARQL, and unifies agent + contribution writes.

**Ontology files are unchanged** — the engine uses the existing LinkML registry, `HeritageGraph.ttl`, and generated SHACL shapes.

---

## Architecture

```
PostgreSQL (CIDOC, CulturalEntity, HeritageAssertion)
        │
        ▼
apps/graph/kg_engine/          ← single orchestration layer
  ├── partitions.py            ← public / schema / document / prov graphs
  ├── uris.py                  ← canonical resource IRIs
  ├── projector.py             ← registry → triples
  ├── store.py                 ← Oxigraph HTTP or pyoxigraph local
  ├── promotion.py             ← document → public graph
  ├── engine.py                ← KnowledgeGraphEngine API
  └── outbox.py                ← retry failed writes
        │
        ▼
Oxigraph (SPARQL 1.1)
```

### Graph partitions

| Partition | Default IRI | Contents |
|-----------|---------------|----------|
| **PUBLIC** | `…/graph/public` | Published CIDOC + merged entities + promoted agent assertions |
| **SCHEMA** | `…/graph/schema` | TBox from `ontology/HeritageGraph.ttl` (`rdf_load_tbox`) |
| **DOCUMENT** | `…/graph/document/{uuid}` | Per-upload OCR/agent ingest |
| **PROV** | `…/graph/prov/…` | Reserved for provenance bundles |

---

## API

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/cidoc/kg/stats/` | GET | Triple counts, type histogram, health |
| `/cidoc/kg/neighborhood/?uri=…` | GET | Inbound/outbound edges in public graph |
| `/cidoc/kg/query/` | POST | Read-only SPARQL `{"query": "SELECT …"}` |
| `/cidoc/sparql/?query=…` | GET | Legacy SPARQL proxy |

---

## Operations

```bash
# Migrate (outbox table)
python manage.py migrate graph

# Load TBox (existing OWL file, no edits)
make rdf-load-tbox

# Rebuild public graph from Postgres
make rdf-rebuild

# Diagnose config + counts
make rdf-diagnose

# Remove ghost subjects whose Postgres row was deleted (dry-run without --apply)
python manage.py kg_purge_orphans

# Retry failed writes
python manage.py rdf_drain_outbox
```

### Keeping the public graph in sync

`rdf_rebuild` iterates live rows, so it refreshes or withholds any subject it
still finds in Postgres — but it cannot see a subject whose row was deleted
outside the delete signals (bulk SQL cleanup, fixtures torn down out of band).
Those orphans stay in `graph/public` indefinitely and are indistinguishable from
real heritage to every public consumer: the KG projection, the Atlas, and the
Museum all render them. `kg_purge_orphans` reports them and, with `--apply`,
deletes them. Run it after any out-of-band deletion:

```bash
python manage.py rdf_rebuild && python manage.py kg_purge_orphans --apply
```

Two related guards worth knowing:

- **Publication requires an identifying label.** `label_for_instance` falls back
  to the primary key, so a contentless row would otherwise publish as a bare
  digit or a stray keystroke. `has_publishable_label` in
  `apps/cidoc_data/publication_policy.py` withholds those regardless of status.
- **An embedded reader can serve a stale snapshot.** In the local pyoxigraph
  fallback, a process holding no writer handle caches a point-in-time
  `Store.read_only` snapshot (see `apps/graph/kg_engine/store.py`). A dev server
  will not see writes made by a separate management-command process until it is
  restarted. Production uses the Oxigraph HTTP endpoint and is unaffected.

### Docker

```bash
docker compose up -d oxigraph backend
docker exec heritage-backend python manage.py migrate graph
docker exec heritage-backend python manage.py rdf_load_tbox
docker exec heritage-backend python manage.py rdf_rebuild
```

On container start, `heritage_graph/entrypoint.sh` (when `RDF_SYNC_ENABLED=true`, the default) runs
an idempotent bootstrap sequence:

1. `seed_relationship_predicates --prune`
2. Wait for Oxigraph → `rdf_load_tbox` → `rdf_rebuild --if-empty`
3. `bootstrap_identity_clusters`
4. `refresh_identity_candidates --auto-merge`
5. `backfill_assertion_provenance`, then the advisory `kg_rigor_audit` when `RUN_KG_RIGOR_AUDIT=true`

Failures in steps 2–5 are logged as warnings so the API still starts; Postgres remains the system of record.

---

## Environment

See `.env.example` for `RDF_*` variables. Key flags:

| Variable | Default | Purpose |
|----------|---------|---------|
| `RDF_SYNC_ENABLED` | `true` | Master switch |
| `RDF_PUBLIC_GRAPH_URI` | `…/graph/public` | Published data |
| `RDF_KG_PROMOTE_ON_AUTO_ACCEPT` | `false` | Off by default; machine output is never auto-accepted or auto-promoted |
| `RDF_SHACL_VALIDATE_ON_WRITE` | `false` | SHACL before publish |
| `RDF_KG_OUTBOX_ENABLED` | `true` | Queue failed writes |

---

## Roadmap to “full” semantic KG (no ontology rewrite required)

| Phase | Status | Item |
|-------|--------|------|
| **A** | Done | Unified engine, partitions, public graph, rebuild |
| **B** | Done | KG HTTP API, agent → public promotion, outbox |
| **C** | Next | SPARQL-backed `/graphview` (replace REST heuristics) |
| **D** | Next | Curator “accept document” → `promote_document_graph_to_public` |
| **E** | Next | Wikidata/Getty entity resolution in engine |
| **F** | Optional | External OWL reasoner → `graph/inferred` materialization |
| **G** | Optional | SPARQL federation endpoint |
| **Identity bootstrap** | Done | `bootstrap_identity_clusters` + `refresh_identity_candidates --auto-merge` on deploy (entrypoint) |
| **LOD / quality** | Partial | VoID, SKOS vocab export, `kg_verify`, `kg_rigor_audit` — see `make kg-verify`, `documentation/knowledge-graph/PIPELINE.md` |

**Target maturity after C–D:** Level 3–4 (knowledge graph with semantic query surface).

---

## Code entry points

```python
from apps.graph.kg_engine import get_kg_engine

engine = get_kg_engine()
engine.publish_metadata_instance(person_row)
engine.neighborhood("https://cair-nepal.org/heritagegraph/resource/person/1")
engine.rebuild_public_graph()
```

Legacy imports via `apps.cidoc_data.rdf_publish` remain supported.

---

## Related documentation

| Doc | Topic |
|-----|--------|
| [PIPELINE.md](PIPELINE.md) | Full ingestion → museum pipeline & SOTA roadmap |
| [../contribution/FORMS.md](../contribution/FORMS.md) | Registry-driven forms & RDF projection from slots |
| [../testing/TESTING.md](../testing/TESTING.md) | `make test-e2e`, RDF validation |
| [../../ARCHITECTURE.md](../../ARCHITECTURE.md) | System topology & entrypoint bootstrap |
