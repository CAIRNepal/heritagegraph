# Contributing to HeritageGraph

Thanks for your interest in contributing. HeritageGraph is a CAIR-Nepal open-source project
(MIT licensed, see [LICENSE](LICENSE)). This guide covers how to get set up, what kind of
change needs a conversation first, and what to check before you open a pull request.

## Getting started

1. **Fork and branch.** `main` is the default branch. Branch from it and open your pull
   request against it:
   ```bash
   git switch main
   git pull
   git switch -c my-change
   ```
2. **Run the stack.** Docker is the fastest path:
   ```bash
   cp .env.example .env
   make setup        # or: docker compose up --build
   ```
   For a local (non-Docker) setup, see [README.md](README.md). The main commands are
   `make backend` (Django on :8000), `make frontend` (curator app on :3000) and
   `make landing` (public site).

## What needs a discussion first

The look, structure and behaviour of the platform are settled, so changes are incremental.

- **Go ahead and open a pull request** for a feature that fits the existing design (a form,
  endpoint, filter, page section or command), a bug, test, accessibility or performance
  fix, and small revisions such as copy, translations, spacing, patch dependency bumps
  and doc fixes.
- **Talk to the maintainers on the CAIR-Nepal Discord channel first** for anything larger:
  a new theme, brand, colour, font or icon set; redesigned pages or navigation; renamed,
  removed or reorganised routes; a swapped core technology; breaking changes to the
  ontology, data model, review and publication workflow or access rules; large refactors;
  or API changes that break existing clients.

Please do not split a large change into small pull requests to avoid the discussion.

## Conventions

The full rules are in [CLAUDE.md](CLAUDE.md), which applies to people as much as to AI
agents. Project facts and commands are in [AGENTS.md](AGENTS.md); system design is in
[ARCHITECTURE.md](ARCHITECTURE.md); vocabulary is in [GLOSSARY.md](GLOSSARY.md).

- **Backend:** Python 3.12, Django REST Framework, `ruff check .` and `ruff format .`.
  Use UUID primary keys and `created_at` and `updated_at` on new models, permission
  classes instead of inline user checks, and the canonical status transition guards
  rather than assigning `status` directly.
- **Frontend:** Next.js 15, React 19, TypeScript, Tailwind v4 and shadcn/ui. Named
  exports, `.tsx`, Tailwind utilities only, and colours, radii and fonts from the tokens
  in `globals.css`. Do not edit `src/components/ui/`; wrap it.
- **Text:** every user-visible string goes in both `messages/en.json` and
  `messages/ne.json`. Use the `HgIcon` set for icons. No emoji in code, docs, commit
  messages or UI copy.
- **Ontology changes:** edit `ontology/HeritageGraph.yaml` (and `tools/ui-classmap.yaml`
  for new UI types), run `make generate`, and commit the regenerated files with it. Never
  hand-edit `*.generated.*` files. See
  [documentation/ontology/ONTOLOGY.md](documentation/ontology/ONTOLOGY.md).

## Before you open a pull request

Backend, from `heritage_graph/`:

```bash
ruff check .
python manage.py makemigrations --check --dry-run   # commit migrations with model changes
python manage.py test                               # or one app, e.g. apps.cidoc_data
```

Frontend, from `heritage_graph_ui/` (and `heritage_graph_landing/` if you touched it):

```bash
npx tsc --noEmit
npx eslint src
npm test
npm run check:locales      # en.json and ne.json must have the same keys
```

Also run `npm run check:contrast` after changing a colour token and `npm run check:fonts`
after changing font wiring.

From the repository root:

```bash
make check       # generated files, ontology, registry and SHACL are in sync
make test-e2e    # full platform E2E, for changes to the data flow
```

On Windows, run Vitest from PowerShell. From Git Bash the drive-letter casing makes Vitest
load twice and fail.

Then:

- Add tests for what you changed, including an anonymous and a forbidden case for a new
  endpoint.
- Update the docs that describe it: [AGENTS.md](AGENTS.md) for a new app, model, route or
  environment variable, [ARCHITECTURE.md](ARCHITECTURE.md) for a change in service
  topology or data flow, and `nav` in `mkdocs.yml` for a new page. The docs build is
  strict, so a broken link fails CI.
- Keep commits focused, with an imperative subject ("Add reviewer queue filter") and a
  body that explains why. Never commit `.env`, `node_modules/`, `__pycache__/`, `.next/`
  or generated build output such as `site/`.

## Where things live

See [DOCS.md](DOCS.md) for the documentation index: architecture, ontology, auth, forms,
deployment and testing guides.

## Reporting issues

Open a GitHub issue with steps to reproduce, expected and actual behaviour, and
environment details. Send security-sensitive reports privately to the maintainers.
