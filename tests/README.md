# HeritageGraph — test runners

This folder holds **E2E runner scripts and configuration** outside the Django app tree.
Django test modules remain under `heritage_graph/apps/` (required for `manage.py test` discovery).

## Quick start

```bash
# Full suite (40 tests)
make test-e2e

# Or directly
./tests/run_e2e.sh

# Core smoke only (11 tests)
./tests/run_e2e.sh --skip-unit

# With live HTTP probes (backend must be running)
PLATFORM_E2E_LIVE_URL=http://127.0.0.1:8000 ./tests/run_e2e.sh
```

## Layout

| File | Purpose |
|------|---------|
| [`config.py`](config.py) | Test module labels, coverage summary, live probe paths |
| [`run_platform_e2e.py`](run_platform_e2e.py) | **Canonical** Python runner |
| [`run_e2e.sh`](run_e2e.sh) | Shell wrapper (used by `make test-e2e`) |
| [`run_landing_smoke.py`](run_landing_smoke.py) | Plain-HTTP smoke check of the public API + landing app (stdlib only) |

## Landing app + public API smoke check

Needs a running backend and a running landing app (no browser, no extra packages):

```bash
# backend (dev, sqlite)
cd heritage_graph && DJANGO_ENV=development python manage.py migrate && python manage.py runserver 8000

# landing app: NEXT_PUBLIC_* are build-time, so build with the env set
cd heritage_graph_landing
npm ci
NEXT_PUBLIC_API_URL=http://127.0.0.1:8000 NEXT_PUBLIC_APP_URL=http://localhost:3000 npm run build
# the standalone server does not serve static assets by itself (the Dockerfile copies them):
cp -r .next/static .next/standalone/.next/static && cp -r public .next/standalone/public
PORT=3001 HOSTNAME=127.0.0.1 npm start

# smoke check
HG_API_URL=http://127.0.0.1:8000 HG_LANDING_URL=http://127.0.0.1:3001 python tests/run_landing_smoke.py
```

It checks discovery (documented keys, `page_size`, 400 on a bad type), `featured/`, `/schema/` (lists discovery/search/featured/related and no curator paths), then the landing pages `/` (including a served stylesheet), `/explore`, `/api`, a `/view/<resource>/<id>` page for a published record found via the API, and a 404 for an unknown record. If the database has no published records the record-page check is reported as `SKIP` (seed one record with `status="accepted"` to enable it). Exit code is non-zero on any failure or if the API is unreachable.

## Where test code lives

| Area | Location |
|------|----------|
| Platform E2E (API + identity + KG) | `heritage_graph/apps/graph/test_platform_e2e.py` |
| Form → graph pipeline | `heritage_graph/apps/cidoc_data/test_e2e_pipeline.py` |
| Entity resolution | `heritage_graph/apps/cidoc_data/test_contribution_entity_resolution.py` |
| Museum enrichment | `heritage_graph/apps/graph/test_museum_graph_enrichment.py` |
| Contribution queue | `heritage_graph/apps/heritage_data/tests/` |

## Documentation

Full testing guide: [`documentation/testing/TESTING.md`](../documentation/testing/TESTING.md)

## Legacy entry point

`python manage.py run_platform_e2e` still works (thin wrapper around this runner).
