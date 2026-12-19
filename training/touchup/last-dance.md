# Last dance: final review, data, training (started 12-19, session 4ac022d8)

The owner's mission (12-19, 4ac022d8 pasted message and Hypermark notes): prune the docs to one source of truth (commits
and code beat docs), housekeeping (stale worktrees, redundant context), then one final review of everything on
`touchup` with the whole toolset (1-2 council rounds at most), the data rebuilt on today's code, train the next model
on Qualia, and play only the NEW model's games on the laptop. Speed first, then quality. Not built on the 12-12 recipe:
the touch-up is the base. No paid speed tests of workers: place them from past runs.

## Owner rulings in this mission
- Recall context before saying something is missing or needs a login (the Drex Max key was in `.env`).
- Drex Max 2.0 (`drex-max-v2`, `https://drex.nace.ai`, key `DREX_API_KEY` in `jev-harness/.env`) is a helper for fast
  judgments (sorting commits, screening rows), never a game player. Privacy of that key is not a concern (free key).
- The stall was only an example (owner 12-19 Hypermark): the review sweeps every problem seen or reported on 12-05,
  12-12 and earlier runs (the owner's own notes, the clock issue c20dcd73:3745), and the rules and code added since
  September that needed revisits, for ones broken all along.
- The council's first job is the review method: draw on the review before each earlier training run and draft better
  ways to review, including more uses of Drex Max v2. No council round starts without the owner's go (12-19: "you
  shouldn't have started yet"; round 1 stopped, `~/.mngr/council/lf2-lastdance/round-1-stopped`).
- Muse Spark is off the table. Helium = the solid agents, Muse Ember 1.1 = the quick small ones (owner 12-19).
- Executor helpers: compare what 12-12 removed, what came back, what is still gone; bring back only what games after
  12-12 show the model needs.
- The phantom win is not important. The checklist is open-ended, drafted by Claude first, then the council builds on it.
- Paired old-vs-new games are dropped: only the new model's games.
- Workers: Neon (+ Helium swarms), Helium alone, Muse Ember 1.1 (opencode `meta/muse-ember-1.1`), codex seats (Sol,
  Astra, Terra, Luna), Grok 4.7 medium (Grok Build), Weave last (slow). Sonnet subagents may review past worker runs.
  Antigravity's quota resets in about 8 h from 12-19 ~16:45: its remaining quota may be used fully.

## Access (checked 12-19 ~16:50)
| Tool | State |
|---|---|
| agy, codex (ChatGPT), opencode (Muse Ember 1.1 listed), pi (meta, weave keys) | ok |
| Drex Max v2 | ok (GET /v1/models 200) |
| Qualia | moved to `app.quadrillion.ai` (workspace `workspace-1ab61591-a01c-4795-a904-dc2240db0774`, "LF2 student model training"); owner logged in (12-19 18:51). The old `app.qualia.dev` login page is dead |
| grok | signed in 12-19 ~18:45 |
| pi nexus (Fireworks) | timed out; not needed |

## State
- `touchup` @ `887cb4f` (+ this file). Reach test done (F31). Re-ask on today's code: block 44.8% -> 33.3% of picks,
  run_out 8.1% -> 0% (unexplained, open), `scratch/reask-1219/shares.txt`.
- L30 moving-special pairs: built in `wt-l30` (branch `ts-l30`, uncommitted), 14 train / 0 dev pairs; fails side only
  at 411-969 px because the any-approach bound is strict; Firen pairs pair high MP with low MP. Not merged: design
  question for the plan/council.

## Council round 1 (12-19 ~20:00, scouting): `~/.mngr/council/lf2-lastdance/round-1/`, disputes in `disputes.md` there
- Settled: run_out 161 -> 0 is `9880766` (edge sentence removed); L30 not ready; 34 games live only in wt-fairtest and
  wt-oldexec (copy before removing); data-t8 built in 28 min, 12-12 training took 55 min; Neon at 2% weekly.
- Waiting on the owner: D1 recipe, D2 checkpoint pick, D3 helpers, D4 L20 games, D5 order, D6 clock, D7 builder bugs.

## Steps (status)
1. [ ] Housekeeping: remove merged worktrees (owner "agreed"), prune docs to one source of truth.
2. [~] Draft the A-to-Z plan (Claude: `~/.mngr/council/lf2-lastdance/chair.md`), council round 1 on it (Neon, Sol,
   Grok 4.7 med, Muse Ember 1.1; brief `~/.mngr/council/lf2-lastdance/brief-1.md`), round 2 if needed. Background
   Sonnet agent reading past worker runs for placement. Quadrillion tab: Ego Lite space 0 (the owner's, don't close).
3. [ ] Review round per the plan (checks against past failures, Qualia hiccups, archived reviews).
4. [ ] Data rebuild on today's code + data checks.
5. [ ] Train on Qualia; download; compile check; new model's games.
