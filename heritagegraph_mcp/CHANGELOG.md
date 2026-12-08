# Changelog: HeritageGraph MCP server

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.2.0]

The first version meant to be hosted beside the platform.

### Added
- Hosted app (`http_app.py`): `/mcp` answers 401 without a valid key before
  any MCP traffic; `/readyz` checks that the graph answers; `/metrics` serves
  Prometheus counters to the internal scrape or a token holder.
- Host and Origin allow-lists (`MCP_ALLOWED_HOSTS`, `MCP_ALLOWED_ORIGINS`).
- `HG_PLATFORM_SERVICE_KEY`, sent to the platform's SPARQL proxy for one
  throttle bucket of its own.
- OpenRouter provider (`HG_LLM_PROVIDER=openrouter`).
- One log line per tool call (tool, outcome, time, hashed caller), optional
  JSON logs, and a start-up summary that warns about open settings.
- Server instructions that describe the served graph when a graph profile is
  loaded.
- `scripts/smoke_http.py` for checking a deployment; CI builds and smoke-tests
  the image.

### Changed
- Two-stage Docker image with a health check and a declared data volume.
- Record sources are fetched in the background at start-up.

### Fixed
- A made-up bearer token no longer gets its own rate-limit bucket on a public
  server.
- LLM timeouts, connection errors and replies without choices fall back to
  predefined queries instead of failing the call.
- A missing LLM key or model no longer stops the server.
- The LLM call count resets at midnight UTC in status and metrics.

## [0.1.0]

- Brought into the platform repository: tools, query library, NL to SPARQL
  with validation and repair, rate limits.
- Vocabulary generated from the platform's LinkML schema, a graph profile and
  the platform query pack.
- Queries confined to `graph/public` and sent through the CARE proxy; answers
  link records to their pages, say which were not reviewed, and report the
  access tiers the proxy hides.
