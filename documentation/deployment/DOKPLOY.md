# Deploying HeritageGraph on Dokploy

Use the repository file **`docker-compose-dokploy.yml`** as the Compose definition for a Dokploy project (same idea as Coolify: the platform terminates TLS and routes to containers).

## Quick checklist

1. **Compose file:** `docker-compose-dokploy.yml` at repo root; use the **monorepo root** as the Docker build context for **backend** and **frontend** (the Next.js `frontend` image needs `tools/` + `ontology/` for the `npm run build` prebuild).
2. **Secrets in Dokploy:** `POSTGRES_PASSWORD`, `DJANGO_SECRET_KEY`, `NEXTAUTH_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GRAFANA_ADMIN_PASSWORD` (the compose file refuses to start without it) and `LANDING_SERVER_KEY`. For the **in-app assistant**, set **`OPENROUTER_API_KEY`** and at least **`OPENROUTER_MODEL_STANDARD`** (and optional `OPENROUTER_MODEL_FAST` / `OPENROUTER_MODEL_PREMIUM`). **`ANTHROPIC_API_KEY`** is only needed if you restore the suspended OCR worker.
3. **URLs:** `NEXT_PUBLIC_API_URL` (public `https://…` API), `NEXTAUTH_URL` (public `https://…` app), `CORS_ALLOWED_ORIGINS` (comma-separated **app** origins, e.g. `https://dev.heritagegraph.xyz` — required for browser API calls after sign-in).
4. **`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`:** Set on **both** `frontend` and `backend` (same OAuth client). Missing `GOOGLE_CLIENT_ID` on the backend yields failed sign-in (`BACKEND_REJECTED`).
5. **`ALLOWED_HOSTS`:** Must list every **API** hostname that hits Django **plus** `backend` (NextAuth uses `INTERNAL_BACKEND_URL=http://backend:8000`). Example:  
   `devapi.heritagegraph.xyz,api.heritagegraph.xyz,localhost,backend`  
   Do **not** point `INTERNAL_BACKEND_URL` at the public API URL unless that hostname is in `ALLOWED_HOSTS`. Omitting `backend` causes `400` / DisallowedHost (`BACKEND_DISALLOWED_HOST` on login).
6. **Domains in Dokploy:** API → **backend** port **8000**; dashboard → **frontend** **3000**; landing → **landing** **3000**; MCP server → **mcp** port **8080** (optional, see [MCP server](#mcp-server)). Redis is internal only (no public route).

## Production deployment with Google sign-in (step by step)

Follow this top to bottom for a first production deploy. Google is the **only** public login in production: the password routes are not mounted (`PASSWORD_AUTH_PATHS_ENABLED = False`) and the dev email login is always off, whatever the dev flags say. Replace the example hostnames with your own.

| Role | Example hostname | Dokploy domain target |
|------|------------------|-----------------------|
| Landing site (public) | `heritagegraph.cair-nepal.org` | `landing` port **3000** |
| App (dashboard, sign-in, contribute) | `app.heritagegraph.cair-nepal.org` | `frontend` port **3000** |
| API (Django) | `api.heritagegraph.cair-nepal.org` | `backend` port **8000** |

Redis, Postgres, Oxigraph, Prometheus and Grafana are internal only: **do not** give them a public domain. Oxigraph's `/update` endpoint has no authentication.

### Step 1: Create the Google OAuth client

In [Google Cloud Console → APIs & Services → Credentials](https://console.cloud.google.com/apis/credentials):

1. **OAuth consent screen:** user type **External**, fill in app name, support email and authorized domain, then **Publish app** (status *In production*). While it is in *Testing*, only listed test users can sign in and everyone else gets `access_denied`.
2. **Create credentials → OAuth client ID → Web application.**
3. **Authorized JavaScript origins:** `https://app.heritagegraph.cair-nepal.org` (the `NEXTAUTH_URL` origin).
4. **Authorized redirect URIs:** `https://app.heritagegraph.cair-nepal.org/api/auth/callback/google`
5. Copy the **Client ID** and **Client secret**.

The redirect URI is always `<NEXTAUTH_URL>/api/auth/callback/google`. It must match exactly: scheme, host and no trailing slash. Add a second URI for any other app hostname (for example a dev environment).

How the pieces fit: the browser signs in through NextAuth (frontend). NextAuth gets a Google token and then calls Django over the internal network (`INTERNAL_BACKEND_URL`). Django verifies the token with `google-auth` against `GOOGLE_CLIENT_ID`. So the **same client ID** has to be set on both `frontend` and `backend`, and the secret on `frontend`.

### Step 2: Create the Dokploy Compose project

1. **Create → Compose**, source **Git**, repository `CAIRNepal/heritagegraph`, the branch you deploy, compose path **`docker-compose-dokploy.yml`** (repo root, monorepo build context).
2. Choose **Docker Compose** (not Stack) so `build:` contexts work.
3. Paste the environment from Step 3 into the **Environment** tab.

### Step 3: Environment variables

Generate the secrets on your machine; never commit them:

```bash
openssl rand -base64 48   # DJANGO_SECRET_KEY
openssl rand -base64 32   # NEXTAUTH_SECRET
openssl rand -hex 24      # POSTGRES_PASSWORD, GRAFANA_ADMIN_PASSWORD, LANDING_SERVER_KEY (one each)
```

```env
# --- Secrets (required: compose fails fast if missing) ---
POSTGRES_PASSWORD=<generated>
DJANGO_SECRET_KEY=<generated>          # a default or guessable key aborts startup in production
NEXTAUTH_SECRET=<generated>
GRAFANA_ADMIN_PASSWORD=<generated>
GOOGLE_CLIENT_ID=<xxxx>.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=<from Google>

# --- Public URLs (https only) ---
NEXT_PUBLIC_API_URL=https://api.heritagegraph.cair-nepal.org
NEXTAUTH_URL=https://app.heritagegraph.cair-nepal.org
LANDING_SITE_URL=https://heritagegraph.cair-nepal.org

# --- Django host / origin policy ---
ALLOWED_HOSTS=api.heritagegraph.cair-nepal.org,localhost,backend
CORS_ALLOWED_ORIGINS=https://app.heritagegraph.cair-nepal.org,https://heritagegraph.cair-nepal.org
CSRF_TRUSTED_ORIGINS=https://api.heritagegraph.cair-nepal.org,https://app.heritagegraph.cair-nepal.org
RDF_RESOURCE_BASE_URI=https://api.heritagegraph.cair-nepal.org

# --- Landing -> backend catalog throttle (same value on both services) ---
LANDING_SERVER_KEY=<generated>

# --- MCP server (optional; see "MCP server" below) ---
SPARQL_SERVICE_KEY=<generated>          # same value reaches backend and mcp
MCP_ADMIN_KEYS=<generated>                  # curators only; see the MCP server section

# --- Optional ---
MCP_API_KEYS=<generated>[,<generated>...]   # empty leaves the MCP server open to anyone (the default)
OPENROUTER_API_KEY=<key>                    # in-app assistant only; the MCP server holds no LLM key
OPENROUTER_MODEL_STANDARD=anthropic/claude-3-5-haiku-20241022
```

Leave `INTERNAL_BACKEND_URL` and `LANDING_API_INTERNAL_URL` unset: they default to `http://backend:8000`, which is what you want. The compose file already pins `HERITAGEGRAPH_DEV_AUTH=false` and `NEXT_PUBLIC_DEV_AUTH=false`; do **not** override them in production.

> **Why the defaults are not enough.** The compose defaults point at `*.heritagegraph.xyz`. On any other domain you must set `CORS_ALLOWED_ORIGINS`, `CSRF_TRUSTED_ORIGINS` and `ALLOWED_HOSTS` yourself, or sign-in works in the browser but API calls are blocked (CORS) and Django admin login fails (CSRF).

**Build-time variables:** `NEXT_PUBLIC_API_URL`, `NEXTAUTH_URL` (which feeds `NEXT_PUBLIC_APP_URL`) and `LANDING_SITE_URL` (which feeds `NEXT_PUBLIC_LANDING_URL`, where signing out goes) are compiled into the `frontend` and `landing` bundles. Set them **before the first build**. Changing them later does nothing until you rebuild without cache.

### Step 4: Domains and TLS

In the Compose app's **Domains** tab add the three rows from the table above, with **HTTPS** on and certificate **Let's Encrypt**. Point DNS `A` records for all three hostnames at the Dokploy server first, otherwise certificate issuance fails. Django trusts the proxy's `X-Forwarded-Proto` header, and the session and CSRF cookies are `Secure`, so the site must be reached over HTTPS.

### Step 5: Deploy and wait for health

Click **Deploy**. The first build is slow (Next.js builds, Python image). On backend start the entrypoint, with no manual steps, runs:

- migrations (with `MIGRATION_AUTO_REPAIR=1`) and `collectstatic`;
- the schema registry rebuild and relationship predicate seed;
- the RDF bootstrap (`rdf_load_tbox`, then `rdf_rebuild --if-empty`) against Oxigraph;
- identity cluster bootstrap and entity resolution.

All services should reach *healthy*. `backend` has a 120 s start period, so give it time before you suspect a failure.

### Step 6: Smoke-test Google sign-in

```bash
curl -fsS https://api.heritagegraph.cair-nepal.org/health/                       # 200
curl -fsS "https://api.heritagegraph.cair-nepal.org/api/v1/cidoc/kg/graph/?scope=reviewed&node_limit=5" | head -c 200
curl -fsS https://app.heritagegraph.cair-nepal.org/api/auth/providers | head -c 300   # must list "google"
```

Then open `https://app.heritagegraph.cair-nepal.org`, click **Sign in with Google** and complete the Google prompt. You should land back in the app signed in, with the **Dev Sign-in** option absent. Also check that the landing site at `https://heritagegraph.cair-nepal.org` shows records.

### Step 7: Make the first admin

Sign in with Google once so your user exists, then promote it. Passwords are not used to sign in, so promote by email:

```bash
# In Dokploy: Compose app → backend service → Terminal (or `docker exec -it <backend-container> bash`)
python manage.py shell -c "
from django.contrib.auth import get_user_model
U = get_user_model()
print(U.objects.filter(email='you@example.org').update(is_staff=True, is_superuser=True), 'user(s) promoted')
"
python manage.py setup_roles                       # create Contributors / Reviewers / Moderators groups
python manage.py setup_roles --assign-superuser    # superusers: Moderators group + expert_curator role
```

After that, sign out and back in; the `/platform-admin/users` page can assign reviewer and other roles from the UI. See [PLATFORM_WORKFLOWS.md](../contribution/PLATFORM_WORKFLOWS.md) for what each role can do.

Optionally set `DJANGO_SUPERUSER_USERNAME`, `DJANGO_SUPERUSER_EMAIL` and `DJANGO_SUPERUSER_PASSWORD` on the `backend` service if you also want a password superuser for `/admin/` (they are not passed through by the compose file by default; add them to the backend `environment:` block).

### Google sign-in troubleshooting

| Symptom | Cause and fix |
|---------|---------------|
| `redirect_uri_mismatch` from Google | The redirect URI in Cloud Console does not equal `<NEXTAUTH_URL>/api/auth/callback/google` exactly. Fix the console entry, or `NEXTAUTH_URL`, then redeploy |
| `access_denied` / "app not verified" for non-test users | Consent screen still in *Testing*. Publish it (Step 1) |
| No "Sign in with Google" button | `GOOGLE_CLIENT_ID` or `GOOGLE_CLIENT_SECRET` missing on `frontend`. Check `/api/auth/providers` |
| Sign-in returns to the login page with `BACKEND_REJECTED` | `GOOGLE_CLIENT_ID` missing or different on `backend`; it must equal the frontend's |
| `BACKEND_DISALLOWED_HOST` / `400` on login | `backend` is missing from `ALLOWED_HOSTS` or `INTERNAL_BACKEND_URL` points at the public API. Use `http://backend:8000` |
| Signed in, but the dashboard shows 403 or CORS errors | `CORS_ALLOWED_ORIGINS` does not list the app origin, or `NEXT_PUBLIC_API_URL` was wrong at build time (rebuild) |
| Session breaks after about an hour | Google did not issue a refresh token. Make sure the client is a *Web application* and users re-consent (the app already requests `prompt=consent`) |
| `/admin/` login fails with a CSRF error | `CSRF_TRUSTED_ORIGINS` is missing the API origin (scheme required) |
| Backend exits at start with `DJANGO_SECRET_KEY must be set...` | Secret unset or left at a default value |
| Compose refuses to start with `GRAFANA_ADMIN_PASSWORD is required` | Set it in the Dokploy environment |

See also [TROUBLESHOOTING.md](../TROUBLESHOOTING.md) and the auth guides in [`../auth/`](../auth/).

### Devenv vs production (same compose file)

Compose defaults point at **production** hosts (`api.heritagegraph.xyz` / `heritagegraph.xyz`). A Dokploy app named like `…-devenv-…` that serves `dev.heritagegraph.xyz` **must override** these in the Dokploy environment (and **rebuild** frontend/landing — `NEXT_PUBLIC_*` is baked at build time):

| Variable | Devenv value |
|----------|----------------|
| `NEXT_PUBLIC_API_URL` | `https://devapi.heritagegraph.xyz` |
| `NEXTAUTH_URL` | `https://dev.heritagegraph.xyz` |
| `CORS_ALLOWED_ORIGINS` | `https://dev.heritagegraph.xyz` (add others if needed) |
| `ALLOWED_HOSTS` | `devapi.heritagegraph.xyz,localhost,backend` |
| `INTERNAL_BACKEND_URL` | `http://backend:8000` (do not use the public API URL) |
| `RDF_RESOURCE_BASE_URI` | `https://devapi.heritagegraph.xyz` (optional, for FAIR IRIs) |

Verify after deploy:

```bash
# Must be 200 + JSON (not HTML 404). If this 404s, Museum live mode cannot load.
curl -sS "https://devapi.heritagegraph.xyz/api/v1/cidoc/kg/graph/?scope=reviewed&node_limit=5" | head -c 200

# Empty `nodes: []` means Postgres has no published CIDOC rows yet (or run
# `python manage.py rdf_rebuild` in the backend container after seeding data).
```

Google Cloud Console: authorized redirect URI must include `https://dev.heritagegraph.xyz/api/auth/callback/google` for the devenv app.

## Redeploying from `main`

Deploy hooks and branch selection are configured in **Dokploy** and your **Git host**, not in `docker-compose-dokploy.yml`.

### 1. Dokploy source

1. Open the **Compose** application → **Settings** / **Source** (labels may vary by Dokploy version).
2. Set the Git **branch** to **`main`** (production / build branch).
3. Confirm the compose file path is **`docker-compose-dokploy.yml`** at the **repository root** and the build context is the **monorepo root** (see Quick checklist above).

### 2. Git provider webhook (alternative on GitHub)

If you prefer the Git host to call Dokploy directly (no Actions), use **only** this path on GitHub—not **also** Actions with **`DOKPLOY_WEBHOOK_URL`** (**double deploy**).

In Dokploy, open **Deployments** and copy the **Webhook URL** for this compose app. It looks like:

`http://<dokploy-host>:<port>/api/deploy/compose/<secret-token>`

Use that full URL (do **not** commit it into this repo):

- **GitHub:** **Settings → Webhooks → Add webhook**
  - **Payload URL:** paste the URL from Dokploy.
  - **Content type:** `application/json`.
  - **Which events:** *Just the push event* (or push only).
- **GitLab:** **Settings → Webhooks** — same URL and push events.

**Network:** The Git host must reach your Dokploy instance (firewall / port open). Prefer **HTTPS** if Dokploy or your reverse proxy exposes it; some orgs disallow plain **HTTP** webhooks.

**GitHub “every branch” pushes:** The webhook fires on all branch pushes; Dokploy should build only the branch configured in step 1 (`main`). If your Dokploy build runs on every hook regardless of branch, avoid using the repo webhook for every branch push—use the optional GitHub Actions workflow below (it runs only when started by hand).

**Secrets:** The path token in the URL is a **secret**. Rotate it in Dokploy if it leaks, then update the Git webhook (and any CI secret).

### 3. GitHub Actions (manual run)

Workflow [`.github/workflows/dokploy-deploy.yml`](../../.github/workflows/dokploy-deploy.yml) is started by hand: GitHub → **Actions** → **Dokploy deploy hook** → **Run workflow**, on **`main`**.

**Operator checklist:**

1. In Dokploy, copy the full **Deployments → Webhook URL** (`…/api/deploy/compose/<token>`). Treat the URL as **secret**; rotate the token if it leaked and update CI.
2. In GitHub: **Repository → Settings → Secrets and variables → Actions → New repository secret** named **`DOKPLOY_WEBHOOK_URL`** with that URL — **do not commit** it to git.

From a machine where [GitHub CLI](https://cli.github.com/) is logged in (`gh auth login`) and you have **`admin`/secrets permission** on the repo, you can set the secret without pasting into the GitHub UI (replace placeholders):

```bash
REPO_OWNER=CAIRNepal
REPO_NAME=heritagegraph
WEBHOOK_URL='https-or-http-url-from-dokploy-deployments'
printf '%s' "$WEBHOOK_URL" | gh secret set DOKPLOY_WEBHOOK_URL --repo "$REPO_OWNER/$REPO_NAME"
```

3. In Dokploy, confirm **Compose → Source**: branch **`main`**, file **`docker-compose-dokploy.yml`** at repo root, monorepo build context (**§ Quick checklist** above).

**Do not use both** a repository webhook and this workflow with the secret set—you will trigger **two** deploys per push. Prefer either:

- Repository webhook only, **or**
- Actions workflow with `DOKPLOY_WEBHOOK_URL`, and **no** GitHub repository webhook to the same hook.

If the secret is not set, the workflow skips the POST (no failure) so you can rely on a repo webhook only.

### 4. Verify

1. Note the last deployment in Dokploy **Deployments** (e.g. last 10 list).
2. Start the workflow (GitHub → **Actions** → **Dokploy deploy hook** → **Run workflow**) so the webhook POST runs.
3. In GitHub **Actions**, open the **“Dokploy deploy hook”** run and confirm **“Trigger Dokploy webhook”** did not skip (if **`DOKPLOY_WEBHOOK_URL`** was set).
4. In Dokploy, confirm a **new** deployment appears and finishes; logs should show a clone/checkout of **`main`**.

## OCR and async tasks

**Current status:** The OCR / document-ingestion pipeline is **suspended** in active compose files (`OCR_ENABLED` defaults `false`; `ocr-worker` is not in the running stack). The active stack runs **`backend`**, **`postgres`**, **`frontend`**, **`landing`**, **`redis`**, and **`oxigraph`**.

| Variable | Service(s) | Notes |
|----------|------------|--------|
| `RDF_SYNC_ENABLED` | `backend` | Optional. Default off unless `RDF_ENDPOINT_URL` is set; `true` projects accepted records to Oxigraph. Core flows do not need it |
| `ASYNC_TASKS_ENABLED` | `backend` | Optional. Default off unless `CELERY_BROKER_URL` is set (no worker is shipped); when off, background tasks are skipped with a log line |
| `RDF_ENDPOINT_URL` / `RDF_QUERY_URL` | `backend` | Point at internal `http://oxigraph:7878/...` in compose |
| `CELERY_BROKER_URL` / `CELERY_RESULT_BACKEND` | `backend` (when async enabled) | `redis://redis:6379/0` and `…/1` |
| `OCR_ENABLED` | `backend` | Default `false` — set `true` only after restoring `ocr-worker` |
| `POSTGRES_PASSWORD`, `DJANGO_SECRET_KEY`, etc. | `backend`, others | Required |
| `OPENROUTER_API_KEY` | `backend` | Required for the in-app assistant; read per request, so an unset key fails only `/api/v1/assistant/chat/` |
| `OPENROUTER_MODEL_STANDARD` | `backend` | Defaults to `anthropic/claude-3-5-haiku-20241022`; `…_FAST` / `…_PREMIUM` fall back to it |
| `CSRF_TRUSTED_ORIGINS` | `backend` | Comma-separated, **scheme required** (`https://host`). Appends to the `heritagegraph.xyz` origins pinned in `settings/base.py` — set this when deploying on any other domain, or Django admin login fails CSRF |
| `HERITAGEGRAPH_SCHEMA_EXTENSION_PATH` | `backend` | Defaults to `/app/schema-overlay/extensions.yaml` on the `backend-schema-overlay` volume, so published schema extension proposals survive a redeploy |

### Build-time vs runtime variables

`NEXT_PUBLIC_*` are compiled into the browser bundle, so they are read from **build args**, not the running container — changing them in Dokploy has no effect until the image is rebuilt. Compose defaults them to the public `https://` origins; an unset variable previously resolved to `http://localhost:*` inside the Dockerfile and shipped that to browsers.

**To revive OCR:** restore the `ocr-worker` service in compose, build the `ocr-worker` Docker target, set `OCR_ENABLED=true`, and add `ANTHROPIC_API_KEY` for Claude Vision rescue. See [`../pipelines/OCR.md`](../pipelines/OCR.md).

**Identity bootstrap:** `heritage_graph/entrypoint.sh` runs `bootstrap_identity_clusters` in the background on every backend start (idempotent). Duplicate detection and merging (`refresh_identity_candidates`) are run by hand.

## Migrations

`MIGRATION_AUTO_REPAIR=1` is set for the **backend** service in this compose file. On startup, the entrypoint runs `repair_migration_history` before `migrate`, which fixes the common `InconsistentMigrationHistory` case (`admin` recorded before `users` with a custom user model).

To disable after the database is healthy, set `MIGRATION_AUTO_REPAIR=0` (or remove it) in Dokploy and redeploy.

## Graph and visibility maintenance

Run this once after deploying the release that keeps Kumari records and Living Goddess claims off public surfaces and limits where a claim writes in the graph. There are no new migrations.

In order:

1. Back up PostgreSQL and the Oxigraph volume.
2. Deploy.
3. In the backend container, run `python manage.py rdf_rebuild`. The boot-time run uses `--if-empty` and skips a store that already has data. The command also removes private records and withheld claims from every named graph, drops queued inserts that carry them and discards the cached public dump. It stops with an error if the store refuses a removal; fix the store and run it again. Run it in the container that serves the API, because the dump is a file there.
4. Run `python manage.py kg_purge_orphans`, review the list, then run it with `--apply`.
5. Run `python manage.py report_kumari_persons` and give the list to a curator. It prints ids and counts only; `--show-names` adds names, so keep that output out of shared logs.
6. Review past records with `python manage.py shell`:

```python
from apps.cidoc_data.models import HeritageAssertion as A

# Claims that name a graph of their own. Only reviewers can set this now.
A.objects.exclude(named_graph="").values_list(
    "pk", "asserted_property", "named_graph", "reconciliation_status", "contributed_by"
)

# Claims marked replaced although no accepted claim replaces them.
A.objects.filter(reconciliation_status="superseded").exclude(
    superseded_by__reconciliation_status="accepted"
).values_list("pk", "asserted_property", "contributed_by", "updated_at")
```

For the first list, check that the named graph holds what you expect; `rdf_load_tbox` and `rdf_rebuild` restore what the repository and the database hold; anything else comes back from the store backup. For the second, decide each claim again in the review queue.

The `kg/graph` response cache can serve one earlier copy for up to `KG_GRAPH_CACHE_TTL` (15 minutes by default). A dataset or document graph loaded after the rebuild is not filtered until the next one.

## Releasing the public catalog changes

For the release that adds the new catalog categories, relation links and Explore filters. Do the [graph and visibility maintenance](#graph-and-visibility-maintenance) first if it has not been done; this needs its own, second `rdf_rebuild`.

In order:

1. Back up PostgreSQL and the Oxigraph volume.
2. Deploy. The entrypoint indexes a category that has no search rows yet. `search_reindex --missing` skips a category that is only partly indexed; repair one with `python manage.py search_reindex --kind <kind>`.
3. In the backend container, run `python manage.py import_wikidata_heritage --no-rebuild` to re-import the Wikidata snapshot: it gained labels, and a name that is still one Wikidata gave is updated (a curator's rename is kept). The rebuild in step 7 publishes it.
4. Run `python manage.py report_connectivity` and keep the output.
5. Link what is already held: `python manage.py link_danam_places <file.nq>` and `python manage.py link_text_relations` are dry runs; read them, then add `--apply`.
6. Before rebuilding, review the claims marked replaced although no accepted claim replaces them (the second query under [graph and visibility maintenance](#graph-and-visibility-maintenance)) and decide each one in the review queue. The rebuild publishes what the database says.
7. Run `python manage.py rdf_rebuild`.

## Urgent takedown

Unpublishing a record or disputing a claim takes it out of the API and the graph at once. A change made with a bulk `update()`, which sends no signal, can stay in the catalog's cached counts, facets and map points for up to 60 seconds. The landing site keeps its own copy of catalog responses for `CATALOG_REVALIDATE_SECONDS` (300 by default), including rendered record pages, so clear it:

```bash
docker compose -p <project> -f docker-compose-dokploy.yml up -d --force-recreate --no-deps landing
```

The landing service mounts no volume, so a new container starts with an empty cache. Restarting the same container is not enough, because the cache is kept in its file system. Browsers may still show a response for up to 6 minutes (`max-age=60` plus `stale-while-revalidate=300`; the landing's own `/api` routes allow up to 15). If a CDN or caching proxy sits in front, purge it too.

## MCP server

The `mcp` service lets AI assistants (Claude, ChatGPT and other MCP clients)
query the public graph. It reads `graph/public` through the backend's CARE
SPARQL proxy, so it sees what an anonymous visitor sees and nothing more.
Code and settings: [`heritagegraph_mcp/`](https://github.com/CAIRNepal/heritagegraph/tree/main/heritagegraph_mcp).

1. **Secrets.** Generate one value each with `openssl rand -hex 24`:
   - `SPARQL_SERVICE_KEY`: shared by `backend` and `mcp`. The server's queries
     then use one bucket at `THROTTLE_SPARQL_SERVICE` (600/min) instead of the
     per-IP `THROTTLE_SPARQL` (20/min), which all its users would otherwise share.
   - `MCP_API_KEYS` (optional): comma-separated keys clients send as
     `Authorization: Bearer <key>`. Empty serves read-only to anyone, which is
     the intended setup for a public read-only graph: the rate limits protect
     the backend. Set keys only to identify or cut off a caller.
   - `MCP_ADMIN_KEYS`: curator keys, the only ones that may approve generated
     queries with `hg_save_query`.
2. **LLM: the client's own.** `HG_LLM_PROVIDER` defaults to `sampling`, so the
   server is a set of tools over the graph and holds no LLM key. Questions that
   no predefined query answers are written by the connected client's own model
   (MCP sampling). A client that does not support
   sampling still gets predefined queries, plus the plain tools (`hg_search`,
   `hg_describe`, `hg_ontology`, `hg_sparql`) for its own model to use.
   `MCP_LLM_DAILY_BUDGET` is `0` (unlimited): the budget also counts sampling
   calls, which are the client's own. To run a model on the server instead, set `MCP_LLM_PROVIDER=openrouter`,
   `OPENROUTER_API_KEY` (and optionally `MCP_LLM_MODEL`) and give
   `MCP_LLM_DAILY_BUDGET` a number.
3. **Domain.** Add a domain on `heritagegraph.cair-nepal.org` with path `/mcp` →
   `mcp` port **8080**, HTTPS on, and leave **Strip path** off: the server serves
   `/mcp` itself. Only `/mcp` is public on that host; `/healthz`, `/readyz` and
   `/metrics` stay on the internal network. If the host is different, set
   `MCP_ALLOWED_HOSTS` to it: other Host headers get 421. Clients connect to
   `https://heritagegraph.cair-nepal.org/mcp`. Set `NEXT_PUBLIC_MCP_URL` to that
   address so `/methods` shows it.
4. **Check it.**

   ```bash
   # from inside the network (Dokploy terminal on the backend service):
   curl -s http://mcp:8080/readyz   # {"ok": true, ...}
   # from anywhere: only /mcp is public, so skip the health probes
   python heritagegraph_mcp/scripts/smoke_http.py https://heritagegraph.cair-nepal.org --mcp-only   # add --key <key> only if MCP_API_KEYS is set
   ```

   `/readyz` answers 503 when the server cannot read the graph through the
   backend. The **MCP smoke test** workflow runs the same script with
   `--mcp-only` from GitHub (repository variable `MCP_URL`, secret `MCP_SMOKE_KEY`).

5. **Tell researchers.** Set `NEXT_PUBLIC_MCP_URL=https://heritagegraph.cair-nepal.org/mcp`
   and rebuild the `frontend` image (the value is baked in at build time).
   `/methods` then shows the endpoint and how to add it to Claude Code; while
   it is empty, the section stays hidden.

Prometheus scrapes the service as `mcp:8080` (job `mcp`): calls per tool and
outcome, LLM use against the budget, and whether the platform API answered.
`/metrics` is not served on the public host.

## Heritage Atlas

The atlas is a Leaflet map of Nepal over two baked shaded-relief images and an elevation grid in **`heritage_graph_ui/public/atlas/`** (regenerate with **`python tools/bake_atlas_relief.py`**). Nothing is copied at build time and no tile server is needed for the default view.

The optional **Streets** layer (and the museum map) use OpenStreetMap tiles by default. For production traffic set **`NEXT_PUBLIC_MAP_TILE_URL`** (and **`NEXT_PUBLIC_MAP_TILE_ATTRIBUTION`**) to a keyed provider; its host is added to the CSP automatically.

**Operator-only UI:** Set **`NEXT_PUBLIC_ATLAS_SHOW_ERROR_DETAIL=true`** on the **`frontend`** service to show **`AtlasErrorBoundary`** exception text after a hard failure. Leave unset for normal deployments.

## More help

- [TROUBLESHOOTING.md](../TROUBLESHOOTING.md) — migration history, CORS, OAuth.
- [deploy_on_coolify.md](deploy_on_coolify.md) — same stack pattern; substitute “Dokploy” for “Coolify” where relevant.
