# API rate limiting

HeritageGraph throttles the API in three layers. This page covers the app layer and how it identifies callers.

| Layer | Where | Purpose |
|---|---|---|
| Edge | Traefik `rate-limit-auth` (`infra/traefik/traefik-dynamic.yml`) | Coarse flood protection per source IP |
| App (DRF) | `REST_FRAMEWORK` in `settings/base.py` | Per-endpoint budgets |
| App (plain views) | `apps/graph/sparql_proxy.py` | The SPARQL proxy is not a DRF view, so it has its own counter |

## Default budgets

| Scope | Default | Env var |
|---|---|---|
| `anon` (per IP) | 120/min | `THROTTLE_ANON` |
| `user` (per user) | 600/min | `THROTTLE_USER` |
| `trusted_server` (landing site) | 3000/min | `THROTTLE_TRUSTED_SERVER` |
| `sparql` | 20/min | `THROTTLE_SPARQL` |
| `dataset_upload` | 20/day | `THROTTLE_DATASET_UPLOAD` |
| `assistant_anon` | 10/min | `THROTTLE_ASSISTANT_ANON` |
| `assistant_anon_daily` | 50/day | `THROTTLE_ASSISTANT_ANON_DAILY` |
| `assistant_user` | 20/min | `THROTTLE_ASSISTANT_USER` |
| `assistant_user_daily` | 200/day | `THROTTLE_ASSISTANT_USER_DAILY` |
| `assistant_global_daily` (all callers) | 5000/day | `THROTTLE_ASSISTANT_GLOBAL_DAILY` |

Other scopes (`token_obtain`, `register`, `project_create`, ...) are fixed in `base.py`. Exceeding a limit returns `429` with a `Retry-After` header.

## Identifying the caller (`NUM_PROXIES`)

`X-Forwarded-For` is a list the client can pre-fill; each proxy appends the address it saw. Only the **right-hand** entries are trustworthy. Using the first entry lets a caller invent a new identity per request and never be limited.

`apps/heritage_data/client_ip.py::get_client_ip` is the single helper. It counts back `NUM_PROXIES` entries from the right. DRF throttles, the SPARQL proxy and the auth audit log all use it.

| Setup | `NUM_PROXIES` |
|---|---|
| Local dev, no proxy | `0` (dev default; the header is ignored) |
| Production behind Traefik | `1` (production default) |
| Cloudflare in front of Traefik | `2` |

A wrong value breaks limits either way: too low shares one bucket among many users, too high lets callers spoof their identity. Set it with the `NUM_PROXIES` env var.

## AI assistant (`/api/v1/assistant/chat/`)

This endpoint pays for an LLM call on every request, so it has its own throttles (`apps/assistant/throttles.py`): a per-minute and a per-day budget per caller (tighter for anonymous callers), plus one global daily bucket that caps total spend even when abuse comes from many IPs. The project-wide default throttles still apply on top.

## Cache backend

Throttle counters are stored in the Django cache. Without `REDIS_URL` the cache is per-process, so with N gunicorn workers every limit is effectively N times higher. All compose files set `REDIS_URL` for the backend. `settings/production.py` logs a warning at startup when it is missing.

## Tests

```
cd heritage_graph
DJANGO_ENV=development python manage.py test apps.heritage_data.test_client_ip apps.assistant.test_throttling apps.graph.test_throttling
```

## Not done yet

Traefik's 30/min per IP is tighter than the app's 120/min anonymous budget and applies first; review it. Other `AllowAny` endpoints may also need their own scopes.
