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

## 2. The last asks of each game are never logged

- `runLoop` (`src/executor/loop.mjs`) returns while up to three asks are still out. `play.mjs`
  then calls `run.close()`, and an answer that lands afterwards is written to an ended stream,
  which Node drops without an error.
- Counted over the runs on 2026-10-22: 115 of 30,775 asks (0.4%) have no judgement row, in 112
  of 306 Drex games, always the final 1-2 asks of the game, near the KO.

Proposal:
- Keep the promises of asks still out and have `runLoop` (or `play.mjs` before `run.close()`)
  await them, capped at the deadline (`--deadline-ms`, default 1400).
- Check afterwards: `manifest.loop.decisions` equals the lines in `judgements.jsonl`.

## 4. Only play.mjs checks the one-driver lock

- `runs/.play.lock` is taken and checked only by `scripts/play.mjs`. `menu.mjs` and the other
  scripts that send keys do not check it.
- AGENTS.md notes that a stopped batch can leave its loop and `node` processes running. A new
  `series.mjs` then walks the menus with `menu.mjs --setup` while the old `play.mjs` is still
  pressing keys; the lock only stops the second `play.mjs`.

Proposal:
- Move the lock check into a shared helper and call it from `menu.mjs --setup` (and any script
  that sends keys), refusing to start while the lock's pid is alive.
