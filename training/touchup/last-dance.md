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
- Codex work goes to Sol (`gpt-6.2-sol`), not Astra (owner 12-19: "Do it with sol not astra next time").
- The council plans and ideates; Muse Ember 1.1, Helium and Weave execute and never sit on it (owner 12-19, on
  round 1). Council from round 2: Sol, Neon, Grok 4.7 medium.
- Rulings on round 1 (owner 12-19, 4ac022d8 after the round-1 report):
  - D2: drop the 15% ungraded-picks rule as a blocker ("make it non blocking"); grade the picks it left ungraded
    ("diff grade them"). Steps 40, 160 and 360 were each as good or better in places (F15); keeping step 0 was bad.
  - D1: 360 steps, not 600; more only if the council argues for it. Fight rows only if they don't spoon-feed the
    model (Neon's chess analysis, c20dcd73:19300) and the other seats agree; the owner is not keen yet.
  - D4: no training data from the step-160 model's own play by default (the owner recalls a paper favouring data we
    write ourselves; to check, c20dcd73:19300 / 836eb6b2:4850 on arXiv 2402.04494).
  - D7: both builder claims get checked (Helium, 12-19).
  - The 5 unmerged branches are not merged blindly: they may contradict today's direction.
  - Past training-data mistakes (e.g. the ally pairs with `allies: 0`, F14) are mined from the transcripts into a
    checklist the new bundle is checked against (Muse Ember 1.1, 12-19).
  - D3 (run/dash attack approach helper): the owner is unsure; open.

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
- Done 12-19: the 34 games (25 fair test 12-13, 9 old executor 12-12), their logs and the old executor's `invalid/`
  copied into `jev-harness/runs/` (diff-checked). Builders treat every run not in `split.val`/`split.sealed` as train
  (`training/build-flips-reach.mjs:58-59`), so they feed the next build's train side.
- 12-19: D7 checked by Helium (`~/.mngr/council/lf2-lastdance/d7-check.md`): both builder bugs real; loop_stop_lying
  rules out the loop's own exit on 26 of 45 pairs; L1's text drops 63% of cheapest-ranged MP pairs. Live menu bug: the
  exit frames of Firen's inferno (283) and Dennis's whirlwind kick (288) read "Another round of ...".
- 12-19: Muse Ember 1.1 catalogued 64 past training-data mistakes (`~/.mngr/council/lf2-lastdance/data-mistakes.md`).
- 12-19: L20 playing (owner: "If you think they worth to be played do it"): `scratch/l20-games.sh`, label
  `l20-train-160`. D3 closed: the run/dash approach helper stays out for now (owner "agreed").
- 12-19: council round 2 (Sol, Neon, Grok) on `brief-2.md`, answers in `~/.mngr/council/lf2-lastdance/round-2/`.
  All three: 360 steps, lr 8e-6, no attack rows, cap the block pairs (Sol 8%, Neon 120/120 + run_out_at_edge 40,
  Grok at most 10% after selection), drop loop_stop_lying and L30 this run, fix the exit-frame menu text, pin the
  close-distance text on both boards of MP pairs (Sol: conditional wording instead), grade defend and leap attack in
  the probes, 15% rule printed only, the new model plays the 20 CRAZY fixtures. Split: step 0 as a hard floor (Grok:
  export nothing if no step beats it) vs best trained step flagged (Sol, Neon); clock check before the data freeze
  (Sol) vs beside it on the 15 new games (Neon, Grok). Their builder, Helium, has 1% Antigravity weekly left until
  Sun 01:30.
- 12-19, owner "Go with the recommended": lr 8e-6; block pairs at most 8% measured on the finished selection; the
  best trained step is always exported, flagged if below step 0; the clock check runs beside the fixes on the 15 new
  games (Muse Ember); Codex Astra builds (gpt-6.3-astra high), Sol reviews. Slices, all in the main checkout on
  disjoint files: B probes + pick rule + lr (`~/.mngr/codex/briefs/lastdance-b-pick.md`), C block cap + retire
  loop_stop_lying + pre-GPU checks (`lastdance-c-gates.md`), A exit-frame text + MP-pair stop pin
  (`lastdance-a-text.md`, starts after the 15 games since it edits `src/`).
- 12-19 ~21:00: the 15 L20 games done (3 won, 12 lost, no notes). Codex hit its 5-hour limit (back 23:53) mid-slice:
  A finished and chair-verified (close_distance drops 508 -> 0); B's pick rule done, its probe grading unverified
  (chair added the no-clean-step fallback); C done (block 7.96%/8.00% on a data-t8 replay; punch then 15.7%, over the
  15% one-option check). Committed as three commits. Clock check (Muse Ember, `clock-check.md`): 21 of 32,384 reads
  skipped one update (0.065%), none hiding a hit or state change: no fix before the build. data-t9 build started;
  Grok reviews the three commits meanwhile (Sol is out until 23:53).
- 12-19 ~23:00: data-t9 built and sealed (`d1a240a`; three build fixes on the way: edge pairs on room behind, val
  render parity via the drawn stop, 15% one-option cap; Grok fixed the leap grading and four Fact School giveaways).
  Pairs 2,502 train / 357 dev; block 7.99% / 7.84%; punch 14.51% / 14.85%. `touchup` pushed to GitHub (owner "Go
  ahead"). Qualia: the agent's included AI usage is at 0% (resets in 3 days), so the run was launched by hand from the
  workspace terminal through Ego Lite: clone checked out at `d1a240a` (branch `touchup-run`), `data-t9.tgz` sha256
  `69c7ed69...`, preflight "build checks ok", one A100 (4 CPU, 32 GB, on-demand, 2.84 credits/h; 8.56 credits left),
  `DATA=work/data/data-t9 WORK=work SAVE_ROOT=work/save bash training/train/run.sh > work/run-t9.log` started
  21:01 UTC. Remove the A100 from the compute panel as soon as it ends.
- Waiting on the owner: D1 recipe, D2 checkpoint pick, D3 helpers, D4 L20 games, D5 order, D6 clock, D7 builder bugs.

## Steps (status)
1. [ ] Housekeeping: remove merged worktrees (owner "agreed"), prune docs to one source of truth.
2. [~] Draft the A-to-Z plan (Claude: `~/.mngr/council/lf2-lastdance/chair.md`), council round 1 on it (Neon, Sol,
   Grok 4.7 med, Muse Ember 1.1; brief `~/.mngr/council/lf2-lastdance/brief-1.md`), round 2 if needed. Background
   Sonnet agent reading past worker runs for placement. Quadrillion tab: Ego Lite space 0 (the owner's, don't close).
3. [ ] Review round per the plan (checks against past failures, Qualia hiccups, archived reviews).
4. [ ] Data rebuild on today's code + data checks.
5. [ ] Train on Qualia; download; compile check; new model's games.
