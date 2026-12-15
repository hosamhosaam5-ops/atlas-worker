# Authenticated MCP handshake probe (opt-in)

Implemented 2026-12-15 from PR #104 as `scripts/mcp-handshake-probe.mjs`
(`npm run probe:mcp`) instead of workflow-only bash, so it runs identically
locally and in CI.

## What it does

- Looks for a bearer token in `ATLAS_MCP_ACCESS_TOKEN`, then
  `MCP_ACCESS_TOKEN`, then `MCP_BEARER_TOKEN` (first non-empty wins).
- **No token:** prints that an interactive OAuth flow or a configured token
  secret is still required and exits `0`. No credential is created or
  changed. This is the expected state today.
- **With a token:** POSTs `initialize`, `notifications/initialized`, and
  `tools/list` to `$ATLAS_MCP_BASE_URL/mcp` (default
  `https://atlas-worker.hosamhosaam5.workers.dev`), and calls the read-only
  `health` tool only if it is advertised. Exit `1` on any failed stage.
- The token value is **never printed or written to disk**; only the env var
  name it came from is reported. Session ids are likewise suppressed.
- Read-only: no writes, payments, deployment, or product activation. This
  is a probe, not an OAuth client creation flow — a configured token is
  required to prove the authenticated leg.

## Running it

Locally (token via environment, never in chat or a committed file):

```bash
ATLAS_MCP_ACCESS_TOKEN=… npm run probe:mcp
```

In CI: the workflow file cannot be pushed by Muse's GitHub tools (403 on
`.github/workflows/**`, verified 2026-12-15), so a ready-to-commit copy is
handed to the founder separately (`mcp-authenticated-handshake-probe.yml`:
`workflow_dispatch` + PR paths, secrets mapped to the three env names,
`npm run probe:mcp`). Until the founder commits it and sets one of the
three secrets, the authenticated leg remains unproven — that is a founder
step, not a code gap.
