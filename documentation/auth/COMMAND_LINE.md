# Command line access

The `hg` command line tool uses the platform API with a token tied to your account. The tool lives in `cli/`; this page covers the platform side.

## Signing in

`hg auth login` uses the OAuth device flow (RFC 8628):

1. The tool asks `POST /api/v1/auth/device/code/` for a one-time code.
2. You open `/device` in the web app, sign in, check the code and approve it.
3. The tool receives an `hgu_` token from `POST /api/v1/auth/device/token/`.

Both the API and the web app must be deployed with these routes. `hg doctor` reports whether the API has them.

A token cannot approve another sign-in. Set `CURATOR_APP_URL` on the backend so the approval link points at your web app.

## Scopes and lifetime

| Scope | Allows |
|---|---|
| `read` | Safe requests |
| `contribute` | Creating and editing your own contributions |
| `review` | Review decisions, if your account has the role |
| `moderate` | Moderation, if your account has the role |
| `admin` | Administration, if your account has the role |

A token gets `read` and `contribute` by default. It never grants more than your account can do. Tokens last 90 days, or 8 hours when they carry an elevated scope, and stop working after 30 days without use. List and revoke them on `/account`.

Every write route needs an entry in `_WRITE_RULES` in `heritage_graph/apps/users/tokens.py`; a route without one is refused to tokens, and `apps/users/test_api_tokens.py` fails.

## Decisions kept for people

The tool asks for a typed `yes` at a terminal before approving or publishing, merging identities, changing roles, accepting contributor terms or deciding a withdrawal. This is a guard in the tool; the API's role checks remain the authority.

## In an AI client

`hg mcp install` prints the command that adds `hg mcp serve` to an MCP client. The tools run as the signed-in account with the token's scopes, never prompt, and cannot take decisions kept for a person.
