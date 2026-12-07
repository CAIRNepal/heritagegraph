# HeritageGraph

HeritageGraph is a Linked Open Data platform for cultural heritage, built by [CAIR-Nepal](https://github.com/CAIRNepal). Contributors record monuments, people, events and objects through ontology-driven forms. Reviewers approve each contribution. Approved records are published as RDF in a knowledge graph that anyone can query with SPARQL or the REST API.

The data model is event-centric and follows CIDOC-CRM, with PROV-O for provenance.

## How the system fits together

| Part | Technology | Role |
|------|-----------|------|
| Curator app | Next.js 15, NextAuth, Google OAuth | Contribution forms, review queues, knowledge pages |
| Public landing site | Next.js 15 | Public-facing browse and explore pages |
| API | Django REST Framework | Authentication, workflow, REST endpoints, SPARQL proxy |
| System of record | PostgreSQL | Users, drafts, review state, audit trail |
| Knowledge graph | Oxigraph | Published RDF, queried with SPARQL |
| Ontology | LinkML | One schema generates the forms, the API shapes and the RDF mapping |

Start with the [developer guides](guides/developers/index.md) for the full picture and the reasoning behind these choices.

## Find what you need

=== "I want to contribute data"

    - [Dataset upload guide](contribution/DATASET_UPLOAD_GUIDE.md)
    - [Forms system](contribution/FORMS.md)
    - [Feature walkthrough](FEATURE_WALKTHROUGH.md)
    - [Citations and provenance](guides/citations-and-provenance.md)

=== "I review contributions"

    - [Dataset moderation guide](contribution/DATASET_MODERATION_GUIDE.md)
    - [Roles and permissions](auth/AUTH_ROLES_DEVELOPER_GUIDE.md)

=== "I develop the platform"

    - [Conventions](developer/CONVENTIONS.md)
    - [YAML-driven schema workflow](guides/developers/yaml-schema-workflow.md)
    - [Ontology and registry](ontology/ONTOLOGY.md)
    - [Testing](testing/TESTING.md)
    - [Troubleshooting](TROUBLESHOOTING.md)

=== "I deploy or operate it"

    - [Production deployment](deployment/DEPLOYMENT.md)
    - [Dokploy](deployment/DOKPLOY.md) and [Coolify](deployment/deploy_on_coolify.md)
    - [Caching](performance/CACHING.md)
    - [Rate limiting](guides/rate-limiting.md)

=== "I query the graph"

    - [RDF engine and SPARQL API](knowledge-graph/RDF_ENGINE.md)
    - [SPARQL federation](graph/SPARQL_FEDERATION.md)
    - [API versioning](api/VERSIONING.md)

## Design notes, specs and decisions

These come from the repository's `docs/` folder and record how and why things are being built. Some describe work in progress, so check the status line at the top of each page.

- [Design](design/contribution-workflow.md): the end-to-end contribution workflow, the implementation plan and [wireframes](design/wireframes/index.md).
- [Specs](specs/102-pilot-readiness.md): pilot readiness and media access rights.
- [Decisions](decisions/0001-two-read-contracts.md): architecture decision records.

## Source and licence

Code: [github.com/CAIRNepal/heritagegraph](https://github.com/CAIRNepal/heritagegraph). To fix or add a page, edit the Markdown under `documentation/` or `docs/` and open a pull request. The site rebuilds when it merges. See [Contributing to the docs](developer/DOCS_SITE.md).
