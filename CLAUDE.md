# CLAUDE.md

Coding conventions for AI agents working in this repository. Project facts, commands and gotchas are in [`AGENTS.md`](AGENTS.md); system design is in [`ARCHITECTURE.md`](ARCHITECTURE.md). Follow the patterns already in the code; where this file and the code disagree, the code wins and this file needs a fix.

## Scope of changes: incremental only

The platform's look, structure and behaviour are settled. Make incremental changes only. Anything larger needs a discussion with the maintainers on the CAIR-Nepal Discord channel first; stop and ask rather than proceed.

- **Allowed without discussion:** adding a feature or function that fits the existing design (a form, endpoint, filter, page section, command) using existing patterns, components and tokens; bug, test, accessibility and performance fixes that keep behaviour and appearance; minor revisions such as copy, small spacing tweaks, translations, patch dependency bumps and doc fixes.
- **Needs Discord discussion first:** changing the theme, brand, colour tokens, fonts, logo, icons, radius or overall visual language; restyling or redesigning pages or navigation; reorganising routes or removing or renaming existing pages and features; swapping a core technology (framework, auth, database, graph store, UI library, proxy); breaking changes to the ontology, data model, review and publication workflow or access rules; large refactors without a feature; deployment or public API changes that break existing clients.
- If a request falls in the second group, say what would change and ask the user to take it to Discord. Do not start the work, and do not split a large change into small pull requests to get around this rule.

## Project

- **HeritageGraph**: Cultural Heritage Linked Open Data platform by CAIR-Nepal.
- **Stack:** Django REST Framework, Next.js 15 and React 19, NextAuth v4 with Google OAuth, PostgreSQL, Oxigraph, Redis, Traefik.
- **Branches:** `main` is the default and the branch that publishes the docs. Open pull requests against it.
- **Design and product intent:** [`DESIGN.md`](DESIGN.md), [`PRODUCT.md`](PRODUCT.md). Vocabulary: [`GLOSSARY.md`](GLOSSARY.md). Decisions: `docs/adr/`.
- **No emoji** in code, docs, commit messages, UI copy or icons. Use the HeritageGraph icon set (`HgIcon`) for icons.

## Backend (Django REST Framework)

### Tooling

- Python 3.12 (Dockerfile and CI). Dependencies are pinned in `heritage_graph/requirements.txt`; `pip` only, no Poetry.
- Lint and format with `ruff` (configured in `pyproject.toml`): `ruff check .` and `ruff format .`.
- Tests: `cd heritage_graph && python manage.py test` (or one app, `apps.cidoc_data`). CI also runs `makemigrations --check` and a fresh `migrate`, so commit migrations with model changes.
- Dev server: `make backend`. Production: gunicorn.

### Settings

`settings/__init__.py` reads `DJANGO_ENV` and imports `development.py` or `production.py`, which both start with `from .base import *  # noqa: F403`.

- Put environment-specific values in `development.py` or `production.py`, not `base.py`.
- Secrets come from the environment (`environ.Env` / `os.environ`). Never hardcode them; document new variables in `.env.example`.
- `ROOT_URLCONF` is `"urls"` (the file is `heritage_graph/urls.py`).

### Models

Follow the `CulturalEntity` / `Revision` / `Activity` pattern for new contribution data, not the legacy flat `Submission`.

```python
import uuid
from django.db import models


class MyModel(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        db_table = "my_model"  # explicit, snake_case
```

- UUID primary keys for new models, explicit `db_table`, and `created_at` and `updated_at` on every model.
- Use `JSONField` for flexible data instead of many `CharField`s.
- CIDOC models, serializers and registry data are generated from the ontology. Change `ontology/HeritageGraph.yaml` and run `make generate`; do not hand-edit `*.generated.*` files.
- Status changes go through the canonical transition guards (`cidoc_data/canonical_status.py`, `dataset_submissions/transitions.py`), never by assigning `status` directly.

### Serializers

```python
class MySerializer(serializers.ModelSerializer):
    class Meta:
        model = MyModel
        fields = "__all__"  # or an explicit list
        read_only_fields = ["id", "created_at", "updated_at"]
```

- Nest related serializers for reads; use separate serializers for create when the shape differs.
- Validate in `validate_<field>()` or `validate()`.
- Call `serializer.is_valid(raise_exception=True)`.

### Views, URLs and permissions

```python
class MyViewSet(viewsets.ModelViewSet):
    queryset = MyModel.objects.all()
    serializer_class = MySerializer
    permission_classes = [permissions.IsAuthenticated]

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)
```

- Prefer `ModelViewSet`; use `@action` for custom endpoints; override `get_queryset()` to scope by user.
- Use permission classes (`apps/<app>/permissions.py`), not inline `request.user` checks.
- Register viewsets on a `DefaultRouter` in `apps/<app>/urls.py`, with a singular, hyphenated `basename`, and include the app URLs from the root `urls.py`.
- **CIDOC reads:** never filter visibility inline. Reads go through `apps/cidoc_data/list_visibility.py` (applied by `ContributionFlowMixin.get_queryset`). A new route under the data plane must be covered in `test_access_layer.py` or listed in `ROUTE_COVERAGE`.
- Return DRF `Response` objects with proper status codes. Log through the `logging` module; never log secrets, tokens or full prompts.

### Signals

Define receivers in `apps/<app>/signals.py` and import them from `AppConfig.ready()`. Side effects that publish data (RDF projection) belong in `transaction.on_commit`.

## Frontend (Next.js 15)

### Framework

- Next.js 15 App Router, React 19, TypeScript (`.tsx`; no new `.jsx`), Tailwind CSS v4, next-intl, `npm` only.
- Node 20. Run commands from `heritage_graph_ui/` (or `heritage_graph_landing/` for the public site).

### Checks to run before a pull request

```bash
npx tsc --noEmit
npx eslint src
npm test               # Vitest
npm run check:locales  # en.json and ne.json parity
npm run check:contrast # after changing a colour token
npm run check:design   # leftovers of the old design language
npm run check:fonts    # after changing font wiring
```

CI runs type-check, ESLint and locale parity.

### File naming

```
src/app/(dashboard)/knowledge/entity/page.tsx   route pages (route groups add no URL prefix)
src/components/ui/button.tsx                    shadcn primitives (lowercase)
src/components/DataTable.tsx                    custom components (existing files use PascalCase or kebab-case; match the neighbours)
src/hooks/use-mobile.ts                         hooks (kebab-case, use- prefix)
src/lib/utils.ts                                utilities (kebab-case)
```

### Components

```tsx
"use client"; // only when the component needs state, effects or browser APIs

import { useState } from "react";
import { Button } from "@/components/ui/button";

interface MyComponentProps {
  title: string;
  onAction?: () => void;
}

export function MyComponent({ title, onAction }: MyComponentProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      <h2 className="font-serif text-xl font-semibold">{title}</h2>
      <Button onClick={onAction}>Open</Button>
    </div>
  );
}
```

- Named exports; `interface` for props; destructure props in the signature.
- Prefer server components. Add `"use client"` only when needed.
- All user-visible strings come from `messages/en.json` through next-intl, not literals. **Interface languages are English and Turkish; the Nepali interface is paused** ([ADR 0003](docs/adr/0003-multilingual-and-multimodal-graph.md)). Add new strings to `en.json` and `tr.json`. Do not add `ne.json` keys or a Nepali interface switch; keep the existing `ne.json` as it is. The landing site (`heritage_graph_landing`) has no next-intl: its strings are in `src/i18n/messages/{en,tr}/<area>.json`, read with `useT` or `<T>` (see AGENTS rule 13). Record *content* is a separate matter: Nepali, Turkish and other registry languages are allowed in data, and content in a right-to-left script (Ottoman, `ota`) gets `lang` and `dir` from the language registry.

### Styling

- Tailwind utilities only. Merge classes with `cn()` from `@/lib/utils`.
- Colours, radii and shadows are tokens in `src/app/globals.css`. **Never add a custom colour inside a component.** Corners are square (`--radius: 0`); `rounded-full` is for avatars, dots and round icon buttons. Boundaries are hairlines, not shadows.
- Typography is set by the brand fonts through `font-sans`, `font-serif` and `font-mono`: Jost for text, Cormorant Garamond SemiBold for display and h1 to h3, Geist Mono for code. Do not set Cormorant Garamond below SemiBold or for running prose.
- Nepali text uses taller line height and no letter-spacing; the Devanagari faces are bound under `:lang(ne)`.
- Reuse the shell styles in `src/lib/shell-styles.ts` for buttons and links.

### shadcn/ui

```bash
npx shadcn@latest add <component-name>
```

Style "new-york". Primitives live in `src/components/ui/`; do not edit them, wrap them.

### API calls and authentication

```tsx
"use client";
import { useSession } from "next-auth/react";
import { useEffect, useState } from "react";

export function MyDataComponent() {
  const { data: session } = useSession();
  const [data, setData] = useState<unknown>(null);

  useEffect(() => {
    if (!session?.accessToken) return;
    fetch(`${process.env.NEXT_PUBLIC_API_URL}/data/endpoint/`, {
      headers: { Authorization: `Bearer ${session.accessToken}` },
    })
      .then((res) => res.json())
      .then(setData);
  }, [session]);

  return <div>{/* render data */}</div>;
}
```

- Use `NEXT_PUBLIC_API_URL`; never hardcode a host. Prefer the helpers in `src/lib/api-client.ts` and `api-paths.ts` over raw `fetch`.
- Protected endpoints need `Authorization: Bearer <session.accessToken>`. The token is a Google ID token that Django verifies.
- NextAuth is configured in `src/lib/auth.ts` (source of truth); type augmentations are in `types/next-auth.d.ts`. The session carries `accessToken`, `user.username` and `user.email`.
- The UI hides what a user cannot do, but the API is always the authority. Do not rely on client-side gating for security.

### Routing

- Route groups: `(site)` public pages, `(entity)` public server-rendered entity pages, `(dashboard)` the signed-in shell. None adds a URL prefix (`/knowledge/entity`, not `/dashboard/knowledge/entity`).
- Knowledge pages: `/knowledge/<domain>`. Contribute pages: `/contribute/<domain>`, gated by `RequireAuth` in the contribute layout.
- `src/middleware.ts` requires a session for `/curation`, `/platform-admin`, `/moderation`, `/account`, `/progression` and `/community/reviewer-request`.

## Docker

- Multi-stage builds, non-root users (`django` UID 1000, `nextjs` UID 1001), a `HEALTHCHECK` on every image, Alpine bases for Node.
- Compose service names are lowercase single words (`postgres`, `backend`, `frontend`, `landing`, `traefik`, `oxigraph`, `redis`).
- Environment variables use `${VAR:-default}`. Internal services use `expose`, not `ports`; Traefik handles external routing.
- Networks: `proxy` (routed) and `backend` (internal).
- Variable naming: `UPPER_SNAKE_CASE`; `NEXT_PUBLIC_` for browser-visible frontend values (inlined at build time); `DJANGO_` and `DB_` prefixes for Django and database; `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` for OAuth.

## Deploying

Production runs on Dokploy from `docker-compose-dokploy.yml` on `main`. Deploy when the user asks for it, or as part of a task they said may be deployed.

1. Push to `main` and check that CI has no new failures.
2. If the change has a migration or a bulk data import follows, back up the database first (`pg_dump -Fc` in the `postgres` container).
3. Run `python scripts/deploy_production.py --check` to see which commit will deploy, then `python scripts/deploy_production.py`. It triggers Dokploy's webhook and waits for the API to come back.
4. Check the change on the live site. The script proves only that the API restarted.

- The API is unavailable while the backend container restarts, so group changes instead of deploying each one. Keep work that grows with the number of records out of the blocking part of `heritage_graph/entrypoint.sh`.
- The webhook address is a secret and this repository is public. The script reads it from `DOKPLOY_WEBHOOK_URL`, `.env.deploy` (ignored by git) or `~/.config/heritagegraph/deploy.env`. Never write the address, the server login or any passphrase into a tracked file, a commit message or a pull request.

## Git

- Commit messages: imperative mood ("Add feature"), a short subject, a body that explains why.
- Do not add `Co-Authored-By` trailers or other AI attribution to commits or pull requests; commits carry only the author's own identity.
- Never commit `.env`, `node_modules/`, `__pycache__/`, `.next/` or generated build output (`site/`, `.docs-src/`).
- Keep generated files in sync: `make check` must pass.

## Documentation

The docs site is built from `documentation/` and `docs/` by `scripts/build_docs.py` and published by `.github/workflows/docs.yml` on pushes to `main` (see `documentation/developer/DOCS_SITE.md`). Pull requests run a strict build, so broken links fail CI.

- Update `AGENTS.md` when you add an app, model, route or environment variable.
- Update `ARCHITECTURE.md` when you change service topology or the data flow.
- Update `documentation/developer/SKILLS.md` when you add a capability.
- Add new pages to `nav` in `mkdocs.yml`.
- Write plainly. State what is true now, give the command or file that proves it, and do not leave status notes or to-do lists in reference docs.

## Checklists

### New Django app

1. `python manage.py startapp <name>` inside `apps/`.
2. Add it to `INSTALLED_APPS` in `base.py`.
3. Add its URLs to the root `urls.py`.
4. Add models, serializers, views, permissions and signals.
5. Create migrations (CI checks them) and tests.
6. Document it in `AGENTS.md`.

### New ontology domain (contribute and knowledge pages)

1. Add the LinkML class in `ontology/HeritageGraph.yaml` and a row in `tools/ui-classmap.yaml` (registry key, `apiEndpoint`).
2. Run `make generate` and commit the generated files.
3. Add the Django model, serializer and viewset in `cidoc_data`, and register it in `urls.py`.
4. Add thin pages: `src/app/(dashboard)/contribute/<key>/page.tsx` and `knowledge/<key>/`.
5. Cover the new routes in `test_access_layer.py`.
6. Document it in `documentation/ontology/ONTOLOGY.md` and `AGENTS.md`.

### New frontend page

1. Create the directory under the right route group.
2. Add `page.tsx` (and `data.tsx` for local data).
3. Add the navigation link in `src/app/(dashboard)/components/app-sidebar.tsx` (signed-in pages) or `site-nav.tsx` (public pages).
4. Add strings to both locale files.
5. List the route in `AGENTS.md`.

### New API endpoint

1. Add the view or viewset in the right app and register it in `urls.py`.
2. Add a serializer and permission class if needed.
3. Add a test, including an anonymous and a forbidden case.
4. Document it in `AGENTS.md`.

## Agent skills

- **Issue tracker:** GitHub Issues for `CAIRNepal/heritagegraph`, via `gh`. See `docs/agents/issue-tracker.md`.
- **Triage labels:** `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.
- **Domain docs:** single context. `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
