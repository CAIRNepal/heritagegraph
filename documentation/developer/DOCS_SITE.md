# Contributing to the docs

The documentation site is built with MkDocs Material and published to GitHub Pages at <https://cairnepal.github.io/heritagegraph/>.

## Where pages live

| Folder | Becomes | Use it for |
|--------|---------|-----------|
| `documentation/` | Site root | Topic guides: auth, deployment, ontology, testing |
| `docs/en/guides/` | `guides/` | Short how-to and reference notes |
| `docs/en/` (plan, wireframes, schema notes) | `design/` | Design documents |
| `docs/specs/` | `specs/` | Feature specs |
| `docs/adr/` | `decisions/` | Architecture decision records |

Left out on purpose: `documentation/internal/` (historical planning notes), the legacy Sphinx files, and `docs/agents/` (configuration for coding agents). The mapping is in `scripts/build_docs.py`.

## Build and preview

```bash
pip install -r requirements-docs.txt
python scripts/build_docs.py   # merges both folders into .docs-src/
mkdocs serve                   # http://127.0.0.1:8000
```

`make docs-serve` does both steps. Edit the original files, not `.docs-src/`, which is regenerated on every build and is not committed.

## Adding a page

1. Add the Markdown file under the right folder.
2. Add it to `nav` in `mkdocs.yml`. Pages missing from `nav` still build but are only reachable through search and links.
3. Link to other pages with relative paths that work inside the assembled site. Do not link to files outside `documentation/` and `docs/`; use a full GitHub URL for those.

## Publishing

`.github/workflows/docs.yml` runs on every push to `main` that touches the docs, `mkdocs.yml`, the build script or the workflow. It builds the site and pushes it to the `gh-pages` branch. Pull requests get a build check only, so a broken page is caught before merge. There is nothing to run by hand.

The old `docs` branch holds an abandoned Sphinx skeleton and plays no part in publishing.
