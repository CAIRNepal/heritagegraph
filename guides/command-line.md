# The `hg` command line

`hg` gives you the HeritageGraph platform from a terminal, for people, scripts and AI agents. Its source is in [`cli/`](../cli/).

## What works today

Reading published records without signing in works against the public server: `hg search`, `hg find`, `hg record list` and `hg record view`.

`hg auth login`, and so every command that needs an account, needs server endpoints that are not deployed to the public server yet. The same applies to `hg changes`, `hg gaps`, `hg snapshot` and the attachment, change request and withdrawal commands. Until the server is updated they say that it does not offer them, and `hg doctor` shows whether it supports sign-in.

## Install

You need [uv](https://docs.astral.sh/uv/getting-started/installation/) and Python 3.11 or newer.

```
uv tool install "git+https://github.com/CAIRNepal/heritagegraph#subdirectory=cli"
hg doctor
```

To turn a pipeline run or Turtle file into an upload, add the `runs` extra:

```
uv tool install "heritagegraph-cli[runs] @ git+https://github.com/CAIRNepal/heritagegraph#subdirectory=cli"
```

Update with `uv tool upgrade heritagegraph-cli`. Remove with `uv tool uninstall heritagegraph-cli`. From a checkout, `uv run --project cli hg --help` runs it without installing.

`hg next`, `hg decide`, `hg check` and the other pipeline commands come from [heritagegraph-skills](https://github.com/CAIRNepal/hg-skill). Install it in the same environment, or point `HG_SKILL_VENV` at the environment that has it.

Mercurial also installs a program called `hg`. If it comes first on your `PATH`, use `heritagegraph`, which is the same tool.

## Find and read

```
hg search nyatapola
hg find "Nyatapola temple" --kind monument    # is it already in the graph?
hg find --file names.csv                      # a CSV with a name column
hg record list monument --limit 10
hg record view hg-monument-12
hg connections hg-monument-12
hg changes --since 2026-12-01
hg gaps --kind monument
hg snapshot -o heritagegraph.nt               # the public graph as one file
```

A match is a suggestion, not proof, and no match does not mean a record is absent.

## Sign in

```
hg auth login                    # approve the code in your browser
hg auth login --scopes review    # reviewers ask for the extra scope
hg status                        # your work at a glance
hg auth logout
```

## Contribute

```
hg record create structure -f name="Test chaitya" --dry-run
hg submit data.ttl --dry-run     # report only, uploads nothing
hg submit data.ttl --title "Patan chaityas" --institution "Your institution" --licence cc-by --country NP
hg submission list
hg submission view <id>
hg submission withdraw <id> --reason "The community withdrew consent"
```

`hg submit` checks the converted file on your computer first (size, triple count, namespace and SHACL) and stops with exit code 7 if the server would refuse it; see [the dataset upload guide](../documentation/contribution/DATASET_UPLOAD_GUIDE.md#checks-on-your-computer).

A dataset goes to a moderator before anything is published. With it you can send `--review-summary`, `--evidence` and `--rights-file`; only you and moderators can read them.

## Review

```
hg submission queue
hg submission request-changes <id> --note "Add a source for each date"
hg review list
```

Publishing, merging, roles and accepting terms need a person at a terminal. `--yes` does not skip that.

## AI agents and scripts

```
hg help --json                   # every command, argument and exit code
HG_OUTPUT=json hg find Taleju
hg mcp install                   # prints how to add hg to an MCP client
hg api data/my-work/             # any endpoint
```

- `--json` prints `{"schema": "hg.<kind>/1", "data": ..., "next": ...}`, and `--jq` filters it.
- `--no-input` never prompts.
- Animations run only at a terminal. `HG_NO_ANIMATION`, `NO_COLOR`, `CI`, `--json` and `--no-input` turn them off.
- A server that lacks a feature gives the error code `endpoint_missing`, or `sign_in_unavailable` for `hg auth login`.
- `HG_TOKEN` and `HG_HOST` configure it without signing in. The token is only sent to that host.

| Exit | Meaning |
|---|---|
| 0 | success |
| 1 | unexpected failure |
| 2 | wrong usage or invalid input |
| 3 | not found |
| 4 | not signed in, or the token expired |
| 5 | not allowed |
| 6 | conflict or wrong state |
| 7 | checks failed or questions are blocking |
| 8 | still in progress |
| 9 | offline, rate limited or server error |

## How sign-in works

Approval happens in the browser, and each sign-in gets a scoped token that expires. See [sign-in and tokens](../documentation/auth/COMMAND_LINE.md).

## Another server

The default is `https://api.heritagegraph.cair-nepal.org`. For a local one:

```
hg config set host localhost:8000
```
