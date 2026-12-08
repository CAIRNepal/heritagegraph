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

Ontology and data: © CAIR-Nepal, CC BY 4.0. DOI 10.5281/zenodo.23435676.

To release a new ontology version, replace the files here and bump the version in the
changelog. On start-up the server reads the version from `owl:versionInfo`, and `hg_status`
reports it. Your own instance data can be added with `HG_DATA_FILES`, or you can point
`HG_KG_BACKEND=sparql` at a triple store. The bundled ontology still grounds generation and
validation.
