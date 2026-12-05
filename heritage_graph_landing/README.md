# heritage_graph_landing

Public exploration site for HeritageGraph (Next.js 15, React 19, Tailwind v4, npm).
Standalone deployment: it talks only to the public API and links out to the curator app by URL. It must not import curator code.

## Develop

    cp .env.example .env.local
    npm install
    npm run dev      # http://localhost:3001

## Environment

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | Public API base URL as visitors see it (build time) |
| `NEXT_PUBLIC_APP_URL` | Curator app URL: Contribute / Sign in links (build time) |
| `API_INTERNAL_URL` | Where the server reads the catalog, e.g. `http://backend:8000` (runtime) |
| `SITE_URL` | This site's public origin, for canonical URLs and sitemap (runtime) |

All data comes from the backend's public catalog; there is no bundled sample data. Data flow, record URLs (Wikidata ids), failure behaviour and deployment gotchas are in `documentation/deployment/LANDING_SITE.md`.

## Build / Docker

    npm run build
    docker compose build landing   # from the repo root; served at landing.localhost

## Design

Tokens from `DESIGN.md` live as CSS variables in `src/app/globals.css`; components use token utilities only.
