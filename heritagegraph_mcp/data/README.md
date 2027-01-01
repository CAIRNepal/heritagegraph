# Bundled ontology and data

The server is self-contained: everything it needs ships in this folder and is used by default.

| File | What it is | Used by |
|---|---|---|
| `HeritageGraph.ttl` | HeritageGraph ontology 1.1.0 (OWL 2 DL) | ontology index, SPARQL guard, KG |
| `HeritageGraph.shacl.ttl` | SHACL shapes (class → property usage) | query generation grounding |
| `kathmandu-mini-abox.ttl` | Kathmandu Valley demonstrator data | default local KG |
| `cq-abox-32.rq` | 32 competency questions as SPARQL | predefined query library |
| `cq-inference.rq` | inference-dependent CQs | reference for `HG_REASONING=owlrl` |
| `cq_expected.json`, `cq_inference_expected.json` | frozen expected answers | tests, `scripts/eval_nl.py` |
| `held_out_cqs.csv` | expert held-out questions (to be filled) | `scripts/eval_nl.py held-out` |
| `platform/HeritageGraph-platform.ttl` | **generated**: the platform's classes and properties at the IRIs its data uses (`slot_uri`, `class_uri`), plus its relation codes (`hg:located_in`, `hg:dedicated_to`, …) | ontology index, SPARQL guard |
| `platform/graph-profile.json` | **generated**: what the platform's public graph contains (classes, predicates, what each class's instances carry), counts only | prompt grounding, query routing |

## The platform vocabulary and profile

The HeritageGraph platform publishes its data with the IRIs its LinkML schema
(`ontology/HeritageGraph.yaml`, versioned separately from the published ontology;
see "Ontology version" in the repository README) assigns, and with `hg:<code>` for
relations that have no slot. `HeritageGraph.ttl` above is the 1.1.0 release and
declares neither, so on its own the guard would reject correct queries over the
live graph. Both files are loaded together (`HG_ONTOLOGY_FILES`).

Regenerate them when the platform changes:

```bash
make mcp-vocab                       # from the repo root; or:
python scripts/sync_platform_vocab.py
python scripts/profile_graph.py --endpoint <platform SPARQL endpoint> \
    --graph https://cair-nepal.org/heritagegraph/graph/public
```

CI fails when `platform/HeritageGraph-platform.ttl` no longer matches the
schema. The profile holds no records, only vocabulary IRIs and counts; the
committed one was taken from the development store on 8 December 2026.

Ontology and data: © CAIR-Nepal, CC BY 4.0. DOI 10.5281/zenodo.23435676.

To release a new ontology version, replace the files here and bump the version in the
changelog. On start-up the server reads the version from `owl:versionInfo`, and `hg_status`
reports it. Your own instance data can be added with `HG_DATA_FILES`, or you can point
`HG_KG_BACKEND=sparql` at a triple store. The bundled ontology still grounds generation and
validation.
