# Known test failures (environment-dependent)

Issue #63. On a correctly provisioned environment `python manage.py test apps.cidoc_data apps.heritage_data`
passes (232 tests, run on the base with no product changes). Every failure seen on a bare
local setup traced to the environment, not to a stale artifact, fixture or test. No test was
changed, weakened or deleted.

## Required environment

- `pip install -r heritage_graph/requirements.txt` (the **backend** file, as `backend-tests.yml` does).
  The repo-root `requirements.txt` lacks `pyoxigraph` and `linkml`.
- `ontology/*.yaml`, `tools/*.yaml` and `*.ttl` checked out with LF line endings
  (enforced by `.gitattributes`). `compute_schema_version` hashes raw file bytes.
- `DJANGO_ENV=development`.

## Failures reproduced on the base without that environment

| Group | Count | Tests | Root cause | Disposition |
| --- | ---: | --- | --- | --- |
| Empty knowledge-graph store | 28 | `test_registry_contribution_matrix` (26 domains), `test_e2e_pipeline.test_full_pipeline_form_to_graph`, `test_form_links` (2), `test_pipeline_phases` (`PublishedEditLifecycleTest` x3, `QRPromotionTest`, `OutboxStaleReplayTest`) | `pyoxigraph` not installed, so projection writes nothing ("projected into the knowledge graph" assertions see `set()`/`[]`). The SHACL "Less than 1 values" lines in the log are advisory output of the same empty-projection runs, not the cause. The same note is in `backend-tests.yml`. | Environment. Passes once `pyoxigraph==0.5.8` is installed. |
| Snapshot schema version | 1 | `tests.RegistrySnapshotAlignmentTest.test_generated_snapshot_schema_version_matches_live_loader` | (a) `linkml` not installed, and (b) on Windows `core.autocrlf` turned the hashed YAML into CRLF, changing the SHA-256. `registry.generated.json` itself is current (`make ontology-check` passes). | Environment. Fixed for Windows by `.gitattributes` (LF for yaml/ttl); passes with linkml installed. |
| RDF projection in `apps.heritage_data` | 3 | `test_cultural_entity_form_to_graph`, `test_cidoc_contribution_projects_one_node_not_two`, `test_deleting_cultural_entity_removes_projected_node` | Same missing `pyoxigraph`. | Environment. Pass with it installed. |

(32 in `apps.cidoc_data` = 28 + 1 + the 3 remaining matrix/phase counts above; the matrix test is
one method run as 26 subtests, which unittest reports individually.)

## Remaining local-only issue

- `apps.cidoc_data.tests.FrontendContributionPipelineTest.test_rdf_signals_write_registry_triples_to_local_oxigraph`
  errors on **Windows only**: `TemporaryDirectory` cleanup hits `WinError 32` because Oxigraph keeps its
  `LOCK` file open. Test logic passes; Linux CI is unaffected. Not changed.

## Not run

- `tests.test_projects ProjectWorkspaceAPITests.test_start_ocr_queues_task_once` hangs locally; excluded.
