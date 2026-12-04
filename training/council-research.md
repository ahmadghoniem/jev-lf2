# Research items for the next council (the owner, 12-03: "add it to a research item with the council i'd keep adding a
few to a list you maintain so we can get this done right")

Each item: the question, what we know with its source, and what the owner said. An item leaves this list when the owner
rules on it (the ruling goes to LEDGER.md "The owner's rulings").

## Open

- **R1. Step count and the per-step mix.** 1,200 steps (kept from part 2) on 1,926 good-move rows is ~20 passes over them;
  part 2 made ~3. Neon's option (12-03): 600 steps with 16 head and 16 flip asks per step (head exposure unchanged,
  flips and facts ~5 passes), ~40% less time. Or keep 1,200 and lean on the checkpoint pick (needs D9's probes).
  The owner: "add it to a research item with the council".
- **R2. Which rows count as good moves.** Strict (attacks that dealt HP, 1,926 rows; the owner's 12-02 pick "Strict,
  attacks only") or add the ~1,740 matched defensive-credit rows (defend, roll, jump back, wait that avoided damage)
  without part 2's push-down rows. Today defend has 0 good rows and 800 flips against it. The owner, 12-03: "i wasn't
  really sure when making this decision so we can revert it and look at it more throughly" and "tbh i don't think
  that's a bad change". Owner, 12-04: "i'd add them tbh", less the moments the reflex would have blocked anyway
  ("teaching the model to do smth that the harness does it on it's behalf is kind of redundant"). Against it, checked
  twice: lf2-s12 D1 (placebo `wait` +14.3 HP, `punch` +22.5) and the Round 3 review session, 12-04, on data-t3 train
  segment starts (`split.json` val and sealed out), threatened or danger on screen, no HP lost and no knockdown over 45
  ticks, against the other moves in the same `coarse` stratum: defend 951 rows "saved" 26.4 HP, jump back 387 / 40.2,
  roll 132 / 31.1, wait 86 / 15.3, and the placebos punch 27 / 34.1 and dash attack 28 / 28.5. Picking rows by "no HP
  lost" makes any move look protective, so these are not defensive successes. What survives is the observed block
  hold (lf2-s12 Seat A, 80 rows), and the reflex blocks every blockable swing and thrown weapon in its window itself
  (`jev-harness/src/executor/reflex.mjs:320-336`), so by the owner's rule those are redundant too; the head's
  block-hold asks (`--head-mix` slot 2) already show them.
- **R3. Teaching wait and defend: facts or rows.** The owner: "wait when the enemy is down ... and defend when the ball
  could be blocked ... follow best practices so we don't cloud the model judgment"; "i'm not sure if we should train
  the model the facts and let it work it out itself or we train it with labels and rows". Options in neon's 12-03 sheet:
  hand-written rule rows (against D3), the head's engine labels, reviving `downed_enemy_hittable` (500/60, text-also)
  and `incoming_piercing_vs_our_normal` (300/40, state-only) from the retired flips, the defensive credit of R2.
  `downed_enemy_hittable` is ruled out (the owner, 12-03: "agreed"; `LEDGER.md` "The owner's rulings").
  Evidence: plain-shown beat r7Y (more Fact School) 22-10 (`archive/docs/p2-games-1202.md`); flips it never trained on scored low
  (`probes-r8/compare.md`). The owner, 12-03, against teaching "close in" when the enemy is down: "closing in to melee
  range which we don't excel at is not a good idea tbh".
- **R4. The looped student's recipe.** K averaged over 1-4 costs ~5x plain per step (123 layer passes against 24) and
  needs checkpointing; 1-3 averaged is 81 (34% less); one random K in 1-3 per step (part 2's way) is ~33 on average and
  may fit 80 GB without checkpointing (neon's estimate, not measured). Which still trains the served K=2 well. On hold
  behind R5. Where each recipe comes from: random K in 1-3 is our cheap version of RELOAD (`research/vela-addons.md:83-84`,
  11-30: "RELOAD's all-K loss is about 4x"); part 2 trained it and it scored 69.2 against plain's 71.6. Council lf2-s10
  named one K per step as a departure from RELOAD and asked for the joint loss (its `report.md:97,131`), so
  touchup-plan.md:49 locked the mean over 1-4. lf2-s12 went back to random 1-3 on cost alone; its brief did not carry
  lf2-s10's reason. The owner, 12-03: "why not 1 to 4 like before?"
- **R5. The looped student's speed on the laptop.** Compiled K=2: p90 123 ms against the 100 ms bar (`LEDGER.md`
  "Looped model, compiled"), and the touch-up asks are ~29% longer. To try: CUDA graphs, FP8 or int8 weights (the
  RTX 4050 has FP8), shorter asks, a smaller loop block. The owner: "research speed first, then decide": agreed.
- **R6. Where to train.** Qualia (25 credits to Mar 3; H100 5.04/h, A100 80 GB 2.84/h) with Google Drive holding the
  data bundle and each run's `resume.pt` every save, so Colab can resume a run if the credits run out. Neon's plan
  (12-03): both plain students on a Qualia H100, ~6.3 credits at 600 steps, ~9.8 at 1,200, after eval_head is
  batched.
- **R7. The flip builder shares one random stream across families** (`build-flips.mjs` `rnd`): changing one family's
  pool reshuffles which pairs the others keep (the 12-03 guard-broken change swapped 801 of 2,187 other train pairs,
  counts unchanged). A seed per family would keep a family's sample stable when another changes.
- **R8. A data audit with Qualia's Lemma agent**, then a council review of what it finds. After the harness
  housekeeping pass the owner will specify.
- **R9. Is `incoming_piercing_vs_our_normal` genuine?** (`build-flips-extra.mjs:789-835`, 300/40 in
  `data-t3/flips-*-retired.jsonl`). The clash rule it teaches matches engine-proofs B2, but the builder injects John's
  biscuit, Henry's arrow or Henry's wind whatever the foe: 17 of 340 pairs put the ball with a foe who owns it. The
  owner, 12-03: "evaluate if it authentic and genuinie and doesn't have false / incorrect a data this goes to council
  for review". Council lf2-s12.
- **R10. The restored menu text (252 -> 332 chars per option).** Housekeeping A1/A3-A5 (council lf2-s11's finding that
  the shown-copy cuts were bugs), approved in bulk on 12-02 ("yeah go ahead so we can move to training the two new
  students with their fixes", c20dcd73:21057) without the length shown. The owner, 12-03: "when did we agree on that?
  ... maybe i wasn't fully aware of the magnitute of the decision". Weigh against R5 (the 100 ms bar).
- **R11. Two outside resources.** SideQuestions (cmpnd, 12-01: extra yes/no questions on the same state, combined by a
  small regression, evolved by GEPA) and Game Autoresearch Bench (11-25: agents training game bots on a fixed GPU
  budget). The owner: "let's see if they could be useful for us and recall context around what do you think they could
  help us with before rushing towards suggesting it". Council lf2-s12.
- **R12. Step count, Neon's review (12-04, agy conversation c00c1c01).** The owner: "pass it to neon only not worth the
  whole council"; seed averaging dropped ("nope i'm not doing that"). 600 steps at batch 32 makes 9.85 passes over the
  1,926 good-move rows, 3.96 over Fact School (not ~5), 5.24 over flips, 2.84 and 3.53 over the head's two small
  pools. Every r8 run picked its last step (1,200) on fight val, but no past run went past ~3.3 passes over fight
  rows; Fact School test KL bottomed at step 450 in all five r8 runs. Neon: keep 600, eval every 100 instead of 150;
  450 is the floor (with warmup and the Fact School taper moved); batch 16 halves good-move passes (untested). Found:
  `colab_touchup.sh` passes no `--clash-probes`/`--multifact-probes`, so `touchup_pick` ranks on val good-move top-1
  (`train_r4.py:1162`, 215 `pos` rows in data-t3 val, checked); a resume keeps the old total (`train_r4.py:1635`) and
  the resume check does not guard steps, schedule, batch or head mix; `block_broken_guard` has 28 val asks, so one
  blunder trips the 1% gate. Open: probes before the run or a re-pick after (`--keep-evals`), eval cadence, R2 timing.
