# Robustness proposals (not built)

Three faults found on 2026-10-22 by reading the code against a list of agent-harness bugs
(iii-hq/workers). Nothing here is built; per AGENTS.md, propose to the user and build only after
they agree. Remove each section once it is built or turned down.

## 1. A dead or reloaded game can hang a batch

- `src/cdp/client.mjs`: `send()` has no timeout, and nothing handles the socket closing. If
  lf2.exe crashes or the page reloads mid-game, every pending `evaluate` waits forever.
- `scripts/series.mjs` runs `play.mjs` with `spawnSync` and no `timeout`, so the batch waits
  with it and nothing says why.
- 13 of 1077 runs (as of 2026-10-22) have no `manifest.json`. Whether any were hangs rather
  than batches stopped by hand is not known.

Proposal:
- Reject pending `send()` calls after a timeout (a few seconds; game reads take milliseconds).
- On `ws.onclose` / `ws.onerror`, reject every pending call with "game connection lost", so
  `play.mjs` ends through `stop()` and writes the manifest with `aborted`.
- In `series.mjs`, give each `play.mjs` a `timeout` of `--seconds` + 60 s and report a timeout
  as its own failure.
