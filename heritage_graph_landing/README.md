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
| `NEXT_PUBLIC_API_URL` | Public HeritageGraph API base URL |
| `NEXT_PUBLIC_APP_URL` | Curator app URL (target of "Curator access") |

Both are inlined at build time (compose passes them as build args).

## Build / Docker

    npm run build
    docker compose build landing   # from the repo root; served at landing.localhost

## Design

Tokens from `DESIGN.md` live as CSS variables in `src/app/globals.css`; components use token utilities only.
