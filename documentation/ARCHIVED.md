# Archived Sphinx site (legacy)

The files `documentation/conf.py`, `index.rst`, `introduction.rst`, `contributing.rst`, `Makefile`, and `make.bat` are a **legacy Sphinx** docs site — do not edit them.

**Current documentation** lives in:

- [`documentation/README.md`](README.md) — topic hub
- [`DOCS.md`](../DOCS.md) — root index
- [`tests/README.md`](../tests/README.md) — E2E runners

Add or update guides under `documentation/<topic>/`, not in the Sphinx `.rst` files.

## MkDocs (current static site)

The site is assembled from `documentation/` and `docs/` by `scripts/build_docs.py` and published by `.github/workflows/docs.yml`. See [Contributing to the docs](developer/DOCS_SITE.md).
