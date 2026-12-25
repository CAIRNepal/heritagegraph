# hg: HeritageGraph from the command line

Full guide: [guides/command-line.md](../guides/command-line.md).

## Install

```
uv tool install "git+https://github.com/CAIRNepal/heritagegraph#subdirectory=cli"
```

From a checkout of this repository: `uv tool install ./cli`, or run it without installing with `uv run --project cli hg`.

## Develop

```
cd cli
uv sync
uv run ruff check . && uv run pytest
```

`tests/api_operations.txt` lists the server's operations; `tests/test_coverage.py` fails when one has neither a command nor a written reason. Refresh it with `scripts/dump_operations.py` after the API changes.
