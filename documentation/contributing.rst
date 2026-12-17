Contributing to HeritageGraph
=============================

Thank you for your interest in contributing to **HeritageGraph**, the Cultural Heritage Linked Open Data platform by CAIR-Nepal.

The contribution guide lives in the repository root so that it is always current:
`CONTRIBUTING.md <https://github.com/CAIRNepal/heritagegraph/blob/main/CONTRIBUTING.md>`_.
It covers setting up the stack, the branch to work from (``main``), which changes need a
maintainer discussion first, the conventions, and the checks to run before a pull request.

Project at a glance
-------------------

- **Backend:** Django REST Framework (``heritage_graph/``), PostgreSQL, Oxigraph for the graph store and Redis.
- **Curator app:** Next.js 15 and React 19 (``heritage_graph_ui/``), signed-in contribution, review and curation.
- **Public site:** Next.js (``heritage_graph_landing/``), the public exploration pages.
- **Ontology:** LinkML (``ontology/HeritageGraph.yaml``); run ``make generate`` after changing it.

Where to look next
------------------

- ``AGENTS.md``: commands, routes, API and environment variables.
- ``ARCHITECTURE.md``: service topology and data flow.
- ``CLAUDE.md``: coding conventions (they apply to people as well as AI agents).
- ``DOCS.md``: the documentation index.

Reporting issues
----------------

Use **GitHub Issues** and include the steps to reproduce, expected and actual behaviour,
screenshots if useful, and any error messages.

Join the conversation
---------------------

- **CAIR-Nepal Discord**: ask questions, propose ideas, and discuss larger changes before you start them: https://discord.gg/qSwRaWgk

License
-------

HeritageGraph is released under the MIT License. See ``LICENSE`` in the repository root.
