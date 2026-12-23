# 0003. Multilingual and multimodal knowledge graph

- Status: accepted (CAIR-Nepal Discord, 2026-12-22)
- Amends: `AGENTS.md` rule 11 ("Nepali is paused")
- Detail and plan: `guides/multilingual-and-multimodal-plan.md`

## Decision

1. **Record content is multilingual.** Translatable text is stored as a map from BCP-47 code to text and published as language-tagged RDF literals. Nepali content is allowed again. Turkish is supported from the first release.
2. **Interface translation is separate from content.** The interface ships in English and Turkish. The Nepali interface translation (`ne.json`, an interface language switch) stays paused; existing Nepali strings are kept as they are.
3. **One language registry** lists content and interface languages, with script and direction. Code reads languages from it, never from its own list.
4. **Machine translations are published only after human review.**
5. **Right-to-left content is supported in phase 1** for Ottoman Turkish (`ota`) inside the left-to-right interface. A mirrored RTL interface is not in scope.
6. **Media is a node in the graph**, typed with CRMdig and schema.org and linked to records with `crm:P138_represents`, carrying licence and credit. Only published, public-tier, consented media is projected.
7. **Media storage may move to an S3-compatible bucket (MinIO)** when local volumes are not enough.

## Consequences

- The ontology gains a `translatable` slot annotation and a small set of media classes; `make generate` and a data migration follow.
- Search normalises text per language (Turkish i, Devanagari, Arabic script).
- `check:locales` checks `en` against `tr` and treats `ne` as frozen.
