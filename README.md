# HeritageGraph

<img width="2400" height="771" alt="HeritageGraph-horizontal-full-colour" src="https://github.com/user-attachments/assets/2631f215-6915-45f0-a81a-d095d381e470" />

HeritageGraph is an initiative taken by researchers at **CAIR-Nepal**.

While many individuals and organizations are doing remarkable work to preserve cultural heritage at the ground level, the growing trend is that today most users discover and interact with knowledge through the internet via browsers, search engines, and even chatbots like ChatGPT.

To make heritage truly accessible in the digital age, we need to go beyond physical preservation and digitally preserve, publish, and democratize access of knowledge where,

- 🕸️ **Crawlers** can crawl,
- 🤖 **Agents** can interact,
- 👩‍💻 **Developers** can query, and
- 💬 **Users** can seek answers through chatbots.

We intend to provide **unparalleled digital access** to the knowledge of our shared heritage.

---

## 🌏 Why Cultural Heritage?

There is a powerful quote:

> _“If you want to know where we should head in the future, then you should know where we came from our past, our shared understanding of it, and the experiences of our forefathers. These things serve as a strong moral compass for where to go and what to pursue in the future.”_

Heritage is not just memory, it’s **direction**.

---

## 🚀 Getting Started

Sounds interesting and want to try it out?

Clone the repository:

```bash
git clone https://github.com/CAIRNepal/heritagegraph
```

Switch to the working branch (`main`):

```bash
git switch main
```

### Quick Start with Docker (Recommended)

The fastest way to get everything running:

```bash
# 1. Copy the environment template
cp .env.example .env

# 2. Build and start all services
make setup
# Or: docker-compose up --build
```

Once running, access:

| Service | URL | Description |
|---------|-----|-------------|
| Frontend | http://frontend.localhost | Main application UI |
| Backend API | http://backend.localhost/api | REST API |
| API Docs | http://backend.localhost/docs | Swagger documentation |
| Authentication | NextAuth (Google OAuth in production) | Authentication provider used by the frontend and backend |
| Traefik | http://traefik.localhost:8080 | Reverse proxy dashboard |

> 📖 **Full deployment guide**: See [documentation/deployment/DEPLOYMENT.md](documentation/deployment/DEPLOYMENT.md) for production setup, SSL, backups, and more.

> 📖 **Dokploy**: Compose stack (`docker-compose-dokploy.yml`) and redeploying from **`main`** are documented in [DOKPLOY.md](documentation/deployment/DOKPLOY.md) (GitHub Actions hook + optional Git webhook).

### Useful Commands

```bash
make help              # Show all available commands
make docker-up         # Start all Docker services
make docker-down       # Stop services
make docker-logs       # View logs
make backend           # Local Django dev server
make frontend          # Local Next.js dev server
make test-e2e          # Platform E2E test suite
make backup            # Backup database
make prod-up           # Start in production mode
```

---

If you want to contribute :-) \
Here is a guide for setting up frontend and backend.

## Command line

`hg` is the platform from a terminal, for people, scripts and AI agents. Install it with [uv](https://docs.astral.sh/uv/):

```bash
uv tool install "git+https://github.com/CAIRNepal/heritagegraph#subdirectory=cli"
hg search nyatapola
```

From a checkout, `uv run --project cli hg --help` runs it without installing. Signing in needs server endpoints that are not released yet. See the [command line guide](guides/command-line.md).

---

## 🖥️ Frontend

The frontend is built with **Next.js** and uses **shadcn** components.

> ⚠️ **Note:** Avoid adding custom colors directly to components. We manage colors globally via `global.css` using **tweakcn**.

Setup:

```bash
cd heritage_graph_ui
npm install
npm run dev
```

Access the app at:

- Main app (authenticated UI) → [http://localhost:3000/](http://localhost:3000/)
- Public exploration site (Docker + Traefik) → [http://landing.localhost](http://landing.localhost)
- **Platform admin** (staff or expert curators only) → `/platform-admin/users` — see [Platform admin](#platform-admin-in-app) below

---

## Platform admin (in-app)

The dashboard includes a **platform admin** area for day-to-day user and reviewer access management. It complements the Django admin (`/admin/`): use Django admin for full model access and superuser setup; use the in-app UI for searchable user directory and **reviewer role assignment**.

| | |
|--|--|
| **UI routes** | `/platform-admin` (redirects to `/platform-admin/users`), `/platform-admin/users/[id]` for detail and role assignment |
| **Who can access** | Django **`is_staff`** users, or users with an active **expert curator** reviewer role (`can_manage_roles` in `/api/user/info`) |
| **User directory API** | `GET /data/api/platform-admin/users/` — list & retrieve; supports `search`, `ordering`, and limit/offset pagination |
| **Assign reviewer role** | `POST /data/api/reviewer-roles/assign/` — updates `ReviewerRole` and syncs **`Reviewers`** / **`Moderators`** Django groups |

Ensure role groups exist (e.g. `python manage.py setup_roles`). See [AUTH_ROLES_DEVELOPER_GUIDE.md](documentation/auth/AUTH_ROLES_DEVELOPER_GUIDE.md) for how contributor, reviewer, staff, and `ReviewerRole` map to permissions.

---

## ⚙️ Backend

The backend is powered by **Django REST Framework** and uses **Google OAuth** for authentication (NextAuth issues a Google ID token that Django verifies via `google-auth`).

> ⚠️ **Note:** Make sure to set up the required `.env` file (see `.env.example`).

Setup:

```bash
# From repo root — or use: make setup
python3 -m venv .venv
source .venv/bin/activate   # Linux/Mac
pip install -r heritage_graph/requirements.txt
cd heritage_graph
python manage.py migrate
```

Create a superuser (optional, for admin access):

```bash
python manage.py createsuperuser
```

Run the backend:

```bash
python manage.py runserver
```

Access the backend at (development):

- API → `http://backend.localhost/api` or `http://localhost:8000`
- Admin dashboard → `http://backend.localhost/admin` or `http://localhost:8000/admin` (use superuser credentials)
- Platform admin APIs → under `/data/api/platform-admin/` and `/data/api/reviewer-roles/` (Bearer token; staff or expert curator as documented above)

---

## 🤝 Contributing

- Start from the `main` branch.
- Open an issue or submit a PR with improvements.

---

## 📚 Documentation for AI Agents & Developers

This project includes comprehensive documentation designed to help both human developers and AI coding assistants work effectively. **See [DOCS.md](DOCS.md) for the full categorized index;** the most-used docs are listed below.

**Documentation hub:** [`documentation/README.md`](documentation/README.md) — topic guides, testing, deployment, and internal notes.

| Document | Purpose |
|----------|---------|
| [AGENTS.md](AGENTS.md) | 🤖 **Start here** — Master guide for AI agents. Project overview, critical rules, directory structure, API summary |
| [documentation/ontology/ONTOLOGY.md](documentation/ontology/ONTOLOGY.md) | 🧬 **Ontology** (version: [below](#ontology-version)) — registry types, lifecycle events, enums, LUX interop |
| [documentation/contribution/FORMS.md](documentation/contribution/FORMS.md) | 📋 **How forms work** — Add fields, enums, sections, and new entity types |
| [documentation/auth/AUTH.md](documentation/auth/AUTH.md) | 🔐 Authentication — NextAuth + Google OAuth + Django token verification |
| [documentation/auth/AUTH_ROLES_DEVELOPER_GUIDE.md](documentation/auth/AUTH_ROLES_DEVELOPER_GUIDE.md) | 👥 Roles & permissions — contributor / reviewer / staff |
| [CLAUDE.md](CLAUDE.md) | 📝 Coding conventions for Python/Django and TypeScript/Next.js |
| [documentation/developer/SKILLS.md](documentation/developer/SKILLS.md) | 🗺️ Feature capability matrix |
| [ARCHITECTURE.md](ARCHITECTURE.md) | 🏗️ System design — topology, auth flow, data models, Docker |
| [documentation/testing/TESTING.md](documentation/testing/TESTING.md) | ✅ E2E tests and validation (`make test-e2e`, `tests/`) |
| [documentation/TROUBLESHOOTING.md](documentation/TROUBLESHOOTING.md) | 🔧 Known issues, debugging, deploy checklist |
| [documentation/deployment/DEPLOYMENT.md](documentation/deployment/DEPLOYMENT.md) | 🚀 Production Docker, SSL, backups |

> **AI agents:** Read `AGENTS.md` first, then consult other files as needed for your task.

---

## 📜 License

The code is released under the [MIT License](LICENSE). The ontology and CAIR-Nepal's own data are
released under [CC BY 4.0](LICENSE-DATA). Records, images and datasets from other sources keep the
licence of their source, which is shown with them. If you use HeritageGraph in your research, please cite it (see [`CITATION.cff`](CITATION.cff)).


## Nepal Cultural Heritage Linked Open Data (NCHLOD)

The canonical LinkML schema is [`ontology/HeritageGraph.yaml`](ontology/HeritageGraph.yaml)
(event-centric CIDOC-CRM + PROV-O). UI types are listed in `tools/ui-classmap.yaml` (see
[`documentation/ontology/ONTOLOGY.md`](documentation/ontology/ONTOLOGY.md)). Regenerate derived
artifacts with `make generate` or `make ontology`.

### Ontology version

<!-- ontology-version:start -->
<!-- Generated by tools/ontology_version.py from ontology/ontology-lock.json; run `make ontology-version`, do not edit by hand. -->

| Ontology | Version |
| --- | --- |
| Platform schema ([`ontology/HeritageGraph.yaml`](ontology/HeritageGraph.yaml)) | **1.3.0** |
| Upstream HeritageGraph release merged | [v1.1.0](https://github.com/CAIRNepal/heritagegraphontology/releases/tag/v1.1.0) (2026-12-10), commit [`d8d03fc`](https://github.com/CAIRNepal/heritagegraphontology/commit/d8d03fc94df7210d88924d050c06f8a64bb4db64) |
| Terms | 95 classes, 198 slots, 10 enumerations |
| Schema sha256 | `dc548238c2c53587` |
| Form registry version | `c1fad72e8e19377d` |

Upstream documentation: <https://cairnepal.github.io/heritagegraphontology/>. 
The contribute forms are generated from the same schema and show this version. `make check` fails when this table, the forms or the schema disagree.
<!-- ontology-version:end -->

The two numbers are separate version lines. The platform schema is what the app, the forms and the
API use: the upstream release plus the platform's own additions. The upstream release is the
published ontology. The MCP server bundles that release together with a vocabulary file generated
from the platform schema.

To move to a newer upstream release: put its `HeritageGraph.yaml` in `ontology/upstream/`, update
`ontology/ontology-lock.json` (version, tag, commit, file, sha256, and a new `platform_version`),
run `python tools/merge_ontology_upgrade.py`, then `make generate`. `make ontology-upstream-status`
reports whether upstream has published a newer release.
