# Verified findings

Each finding: the numbers, the check that reproduces them (run from `jev-harness/`), and a real example.
Arms: baseline = 12-05 `t5-loop-head` on harness `d163912` (25 games); step 160 = 12-12 model on 12-12 `main` (40);
old-exec = step 160 on `main` minus the seven 12-12 executor commits (9).

## F1. Guard breaks went from 0.5 to 9.5 a game, and half of all HP lost now follows one (12-13)

| | baseline | step 160 | old-exec |
|---|---|---|---|
| Guard breaks per game | 0.52 (13 in 25 games) | 9.47 (379 in 40) | 8.44 (76 in 9) |
| Breaks while the reflex held the block | 2 of 13 (15%) | 350 of 379 (92%) | 72 of 76 (95%) |
| HP lost in the 60 ticks (2 s) after a break, per game | 32 of 419 (7.6%) | 362 of 669 (54.0%) | 368 of 623 (59.2%) |

Check: `node training/touchup/tools/guard-breaks.mjs training/touchup/runs/<arm>.txt` and
`node training/touchup/tools/break-hp.mjs training/touchup/runs/<arm>.txt` (windows merged, no double count).

Example: `runs/2026-12-12T18-58-25` (Henry vs Rudolf, CRAZY), ticks 1011-1062. A star staggers Henry at 1011 and
puts his guard meter at 45 (the break line is 30; it drains 1 a tick). At 1022 the meter is still 36 and the reflex
blocks the next star: the guard breaks at 1026. Henry stands idle ("answer too old") until 1038; at 1039 the meter is
36 and the reflex blocks again: broken at 1043. Idle again ("answer too old"), the reflex blocks at 1056 with the
meter at 36: broken at 1058, idle ("answer invalidated after reflex"). Three breaks in 33 ticks (about 1.1 s; Neon's
recount, 12-13). Of the 52 ticks from 1011 to 1062, the keys were idle on 29, all of them with the guard broken; the
reflex's on 10 and the model's on 13 (the model itself picked defend at 1020-1021, before the reflex took over at 1022).
These are thrown stars: before `142c3d6` a thrown block was still raised with a
worn guard (it was only labelled "guard worn"); what changed for them is the lane dodge, which under a worn guard
stepped out of the star's line even when the timing was tight. For melee swings the old rule refused the block.

What changed: before `142c3d6` (12-10) the swing block refused a hit that would break the guard
(`142c3d6` on `src/executor/reflex.mjs`: `Math.max(0, guard - ticks) + bdefend <= GUARD_BREAK` went), and a
lane dodge under a worn guard stepped out even when the timing was tight. It went because a guard-breaking hit is
still blocked at a tenth of its damage (the 11-27 finding behind dropping "give up early"); the per-move count of HP
lost after a guard-breaking block against unblocked, which the 12-10 ruling said would decide exceptions, was never
run. The old-exec arm kept `142c3d6`, which is why last night's A/B showed no difference.

Not yet separated: how much of the rise is the reflex rule and how much is the step-160 model standing in front of
volleys more (reflex block starts per game: swings 3.4 → 15.6, thrown 3.4 → 9.2).

## F2. The model's answer is thrown away after a reflex; over half of HP lost lands while the fighter stands idle (12-13)

| Share of all game ticks | baseline | step 160 | old-exec |
|---|---|---|---|
| Idle: "answer too old" | 1.4% | 4.1% | 3.3% |
| Idle: "no answer since the reflex" | 0.1% | 3.1% | 4.1% |
| Idle: "answer invalidated after reflex" | (rule did not exist) | 1.4% | 1.6% |
| HP lost on an idle-after-reflex tick (or the 2 before), per game | 28 of 419 (6.6%) | 357 of 669 (53.3%) | 353 of 623 (56.7%) |

F1 and F2 overlap: a broken guard ends the block reflex, the pending answer is dropped, the fighter stands idle and
the next hits land. Check: `node training/touchup/tools/idle-why.mjs <list>`, `node training/touchup/tools/idle-hp.mjs <list>`.

Who gets the keys when a reflex ends: baseline the model 136 of 295 times (idle 158); step 160 the model 0 of 1,121
(idle 1,117); old-exec 0 of 181. Check: `node` over `ticks.jsonl`, source `reflex*` followed by a non-reflex source
(Neon's count, reproduced by Claude 12-13).

Of the HP that `idle-hp.mjs` counts for step 160, 73.6% landed while we were already helpless or blocking (guard
broken 41.9%, blocking 14.5%, staggered, dizzy); 26.4%, about 94 HP a game, landed in a stance where we could have
acted (neutral, landing, walking). So the number above overstates what a kept answer could save; 94 HP a game is
the bound (Neon, 12-13, from `t[i-1].me.doing`).

What changed (read in the code, 12-13, Neon's correction): on `d163912` a model answer that arrived during a thrown
block or lane dodge was parked and used when the reflex ended if it was at most 250 ms old; one asked after the threat
began took the keys from `block_thrown`/`block_swing` (`answerOwns`). `f9e748e` (12-06) bumped the epoch only when a
new defence reflex started (and on danger, swing or dizzy changes), so an answer asked during a reflex survived it.
`7dd30eb` (12-11) made every reflex tick and every HP loss bump it (`git show f9e748e:src/executor/loop.mjs` against
`src/executor/loop.mjs` `createInvalidationCounter`): no answer can survive a reflex, and the parking branch is dead.

## F3. Picks: defend went from 0% to 45%, two thirds of it with nothing being swung (12-13)

| | baseline | step 160 | old-exec |
|---|---|---|---|
| Picks | 5,335 | 19,025 | 3,458 |
| defend | 0 (0%) | 8,586 (45.1%) | 1,326 (38.3%) |
| defend while the foe was not attacking | 0 | 5,767 of 8,586 (67%) | 896 of 1,326 (68%) |
| attack (non-special) | 2,487 (46.6%) | 2,049 (10.8%) | 579 (16.7%) |
| attack picks that dealt HP within 25 ticks | 1,018 of 2,487 (41%) | 449 of 2,049 (22%) | 69 of 579 (12%) |
| picks dropped before they were carried out | 429 (8.0%) | 3,962 (20.8%) | 788 (22.8%) |

`defend` was on the baseline's menu (150 of its first 153 asks in `runs/2026-12-05T00-46-57`); it never picked it.
Check: `node scripts/pick-outcomes.mjs $(cat training/touchup/runs/<arm>.txt) --out <f>` then group by `group`,
`foeState`, `dealt`, `dropped`.

## F4. The block habit comes from training, not the harness (12-13)

- The 12-05 model scored on the 12-12 run's own 1,206 boards (`engine-tools/local-results/rescore-t5loop.json`) picked
  defend 0 times (punch 520, shoot 139). Check: count `picks` in that file.
- The 12-12 run (`train/models/t8-eval160-bf16/log.jsonl`): `our_guard_broken` `mean_p_good` 0.030 at step 0, 0.714 at
  step 40, 0.589 at 160; defend the top pick in 0, 16 and 18 of 40 scenario groups (Neon; the first two checked by
  Claude in the log).
- Cause: `9b40db8` (12-12) ran the two-board contrast on every pair family, so the 756 pairs where block is the move
  that only works on one board push block up on the board where it works; `--skip-fight-rows` left nothing to balance
  it. data-t5 had more block pairs (800 of 1,832) without the contrast, and its model never picked block.

## F5. A quarter of attack attempts are cancelled before they start (12-13)

Step 160, 39 manifests (`manifest.json` `loop.attackReceipts`): 3,044 attempts, 1,251 started, 807 (26.5%) ended by
a newer answer (`new_answer`), 482 short of MP, 185 replaced, 157 by the swing-block reflex. The 12-05 harness kept no
receipts, so there is no baseline number. Until `7dd30eb` (12-11) a different answer replaced an attack being lined up
only if it scored at least twice as high (`CLOSE_CALL`), and specials held 15 ticks (`SETUP_HOLD_TICKS`); `53da709`
put back a 10-tick hold for specials only.

## F6. What the model did when the old rule handed it a guard-breaking hit (12-13, approximate)

On the 12-05 harness the swing block refused a hit that would break the guard. Approximation of those moments: an
enemy within 90 px on our line winding up or attacking, our guard meter 15 or more, the reflex not holding the keys,
we standing, walking, running or blocking. 55 such moments in 25 games: the model punched 22 times, stood idle 23
times ("answer too old"), fired a special or shot 8, run-attacked once. Over the next 30 ticks we lost 42 HP and dealt
14 per moment; 9 still ended in a break. Check: `node training/touchup/tools/worn-handoff.mjs training/touchup/runs/loop-head.txt`.
**This count depends on the definition.** WeaverOS (12-13) rebuilt the reflex's own view with the real `incoming()`:
on the 12-05 games the old refusal itself fired on only about 2 moments in 25 games. With a swing due within 6 ticks
and the guard meter 15 or more, it found 136 moments: the model held the keys on 127 (punch 53, stay_down 34), idle 8.
So under the old rule the model was almost never handed a guard-breaking hit; the 55 above are swings while the guard
was worn, not refusals.

## F8. Per hit, a guard-breaking block costs less than taking the same move unblocked (12-13, WeaverOS)

HP lost from the hit through the next 30 ticks, per event (`hp_30t`):

| arm | breaks | mean after a break | unblocked hits | mean after an unblocked hit |
|---|---|---|---|---|
| 12-05 | 13 | 49.5 | 232 | 59.5 |
| step 160 | 379 | 38.9 | 635 | 55.7 |
| old-exec | 76 | 43.8 | 127 | 60.0 |

A break's 30 ticks: chip 3 HP, about 20 while broken, 35-47 after it recovers; an unblocked hit: about 37 on the hit
and 19-23 after. The chip is 9% of the same move's unblocked damage. Projection for step 160's 350 reflex-held breaks:
taking each move's average unblocked hit instead would have cost 6,484 HP more (old-exec: 1,132 more). Exceptions
where the break cost more: turning_kick (+14 mean), energy_disk, knife, chasing_ball, arrow (small n).
Caveats: an unblocked hit is not exactly what the old rule produced (the model could also step away or attack), and
breaks cluster under pressure. Check: `node training/touchup/tools/guardbreak/q3-summary.mjs`,
`node training/touchup/tools/guardbreak/counterfactual.mjs` (WeaverOS's scripts, session 115a56a9).
So F1's rise is not explained by the rule per hit; it is that step 160 stands in front of far more volleys (breaks
0.5 → 9.5 a game) and then idles after them (F2).

## F7. The reflex reacted to an enemy gust within 0-3 ticks of its appearing (12-13)

105 enemy gusts (`henry_wind`, Henry's or Louis's) in the 80 games: the reflex took the keys on 57, at a median of 1-2
ticks after the gust appeared (blocked 41, stepped off 16); we still lost HP within 20 ticks after 59. Check:
`node training/touchup/tools/gust-react.mjs training/touchup/runs/<arm>.txt`. The gust's frame 0 has `bdefend 60` and
frame 1 `bdefend 36` (`henry_wind-r.txt`), so blocking it on those frames breaks the guard by itself. A first-frame
unseen delay was tried on `main` (`9cb3bac`) and reverted (`be24b8d`): the owner wants options to pick from first
("i want to know a few options to pick from first"); options pending.

## Baselines and earlier run results (consolidated 12-13)

- **12-05 `data-t5` run (Qualia A100s; `train/models/t5-plain-bf16/log.jsonl`, `train/models/t5-loop-head-bf16/log.jsonl`):**
  Both arms peaked at step 100 and failed the run's gates (`GATES_FAILED`; gates were dropped afterwards). Fact School
  test top-1 rose from 39% (step 0) to 72% at step 100 and 83% at step 600 (plain), and `val_pos` from 5% to 67-78%.
  Multi-fact probes fell from 13/28 to 5/28 (~3 SE); bad-move avoidance on 809 val rows fell from 84.6% to ~70%. The
  apparent clash rise (31% -> 37-43%) was an ungraded-pick scoring bug fixed in `61dec71` (`probe_credit` returns `None`).
  Cause (council lf2-recipe, 12-11): all 1,513 fight rows were landed attacks seen ~13 times over 600 steps at batch 32;
  `banded_pick` excluded step 0 and `--no-step0-eval` skipped loop step 0.
- **12-12 `data-t8` run (Qualia A100, 55 min, 3.3 credits; `train/models/t8-eval160-bf16/log.jsonl`):**
  Ended `START_WON`: every trained checkpoint broke the 15% ungraded-picks rule. Astra's engine-only regrade (branch
  `regrade`) still left step 0 the only eligible checkpoint: step 40 missed by one clash board (15 of 96, score 0.493
  against 0.295), step 160 scored highest (0.576) with 42% of clash picks ungraded. Reflex-credited grades were rejected
  for the pick (always-wait scores ~90% on clash). All 10 checkpoints (bf16) are on Drive at `gdrive:lf2-models/data-t8-evals/`.
- **Loop depth K cheap test (12-05, `engine-tools/loop_k_check.py`, `engine-tools/local-results/loop-k-check.log`):**
  Part 2 `plain-shown-loop` (one random K in 1-3 per step) scored 69.2% vs `plain-shown` 71.6% (`archive/part2-student-scores.md`).
  On the 12-05 98-row quiz, `t5-loop-head` step 100 failed 60 vs `t5-plain` step 100 64 (`engine-tools/local-results/cheap-check-loop-head-s100.json`,
  `cheap-check-plain-s100.json`). Serving `t5-loop-head` at K = 1, 2, 3, 4 failed 61, 60, 59, 61 of 98 (K=1 and K=2 picked
  the same move on 92 of 98 while median confidence fell 0.84, 0.75, 0.56, 0.42). At this data size extra serve-time trips
  buy nothing; whether training with the loop helps remains untested (origin of damped loop: RELOAD, arXiv:2611.07736).
- **`sonata_lift` / `stay_down` bias precedent (12-05):** in the 25 baseline games `stay_down` was picked 99% over
  `flip_up` because no natural training row offered either and all 88 `sonata_lift` pairs pushed `flip_up` down
  (`training/train/select_flips.py:11-12`). Direct precedent for unbalanced pair families distorting live picks (H3).

## F9. Five games of step 160 on the fair-test harness (12-13)

Branch `fairtest` (`../wt-fairtest`, `8fd5ee2`): the pre-12-10 guard check back, and a pending answer survives a reflex
(only a reflex's start drops earlier answers; losing HP does not). Step 160, CRAZY, the five fixtures Henry v Rudolf,
Rudolf v John, John v Davis, Woody v Dennis, Deep v Freeze; compared with the same fixtures from the 12-12 games
(step 160 on `main`, 10 games) and the 12-05 games (the 12-05 model, 7 games). Runs: `training/touchup/runs/fairtest.txt`.

| | 12-05 model | step 160, `main` | step 160, fair test |
|---|---|---|---|
| Net HP a game (dealt - lost) | +190 | -303 | -241 |
| Survived | 5 of 7 won | 0 of 10 | 2 of 5 to the time limit, 3 lost |
| Guard breaks a game | 0.9 | 12.1 | 4.4 |
| Reflex ends that hand the keys to the model | 49 of 94 | 0 of 335 | 12 of 72 |
| Idle share of ticks | 7.5% | 12.3% | 7.8% |
| Picks: defend / plain attacks | 0% / 18% | 49% / 7% | 28% / 24% |

At the 72 reflex ends of the fair test, the model's answer was "too old" 38 times: a question was asked a median 2
ticks before the reflex ended, so its answer was still on the way and the one before it had aged past 250 ms. Five
games are few; the direction is clear on guard breaks, idle time and the handover, not on net HP.

## F10. The owner's notes on the fair-test games (12-13)

- **"runs backward way too often for no reason"** (Henry v Rudolf, Deep v Freeze): step 160 picks `run_out` 15.2 times a
  game on `main` (40 games) and 12.8 in the fair test; 585 of 607 and 63 of 64 with nothing in `danger`, 129 and 15 of
  them while the enemy was dizzy or down. The 12-05 model had `run_out` on 150 of 153 menus (`runs/2026-12-05T00-46-57`)
  and picked it 0 times in 25 games. data-t8 has 59 `run_out_at_edge` pairs where `run_out` is the move that works on
  one board, the same push as F4; in the run's evals `run_out` is the top pick in 0 of 80 board groups at step 0 and 3
  at step 160 (`train/models/t8-eval160-bf16/log.jsonl`). Example: Henry v Rudolf tick 760, Rudolf dizzy 361 px away,
  nothing in danger: `run_out` 0.22 over `jump_attack` 0.14.
- **"it jumps on its own"**: `jump_attack` 9.2 a game on `main` (51 of 92 from over 120 px), 39 a game in the fair
  test (18 of 195 from over 120 px; 0.9 a game for the 12-05 model). Example: tick 1169, Rudolf dizzy 467 px away,
  `jump_attack` 0.39. The menu offers every attack at any range since the out-of-reach hide went (`bfe69b7`, 12-08).
- **"fired at an empty line"** (Henry v Rudolf tick 1051): `shoot` was picked at 1029 and fired at 1031 with Rudolf 38-43
  px off our line (an arrow needs about 16). The aim hold that waited for the line went with the 12-12 executor
  removals, which the fair-test branch keeps.
- **"rolls"**: no roll was pressed in that game; the backward moves are the `run_out` picks and 4 reflex sidesteps.

## F11. Woody casts "teleport to an ally" in a one-on-one (12-13)

The 12-05 harness hid moves that need an ally when there is none (the `needs` hide; Woody's teleport to an ally was
offered on 0 of 270 asks in his two 12-05 games). `3d28564` (12-08) removed that hide, so the menu now offers "MP cost
50. Gone 18 ticks; reappears next to an ally." with no ally on the stage. Step 160 picked it 42, 99, 44 and 78 times in
its four Woody games on `main`, and 98 times in 222 asks in the fair-test Woody v Dennis (second fair-test batch). In
those games Woody stays where he is and casts (tick 210: x 1263 before and after, MP 141 to 109). `wait` is on the
menu (201 of those 222 asks). Fact School in data-t8 does teach it ("only with an ally on your side", 28 train rows mention the ally moves), and step 160 picks it anyway.

## F12. Henry picks the flute the moment he can afford it (12-13)

The owner saw Henry use the flute (`special_sonata_of_the_death`, MP 350) as a weapon fell to the ground. Every flute
pick in the 12-12 games was made with MP at or just above its cost: 350, 350, 350, 350, 352, 355, 357 and 376 MP
(`runs/2026-12-12T00-52-15` t229, `01-09-15` t370 and t751, `20-29-04` t950, `19-43-29` t2003,
the old-executor Henry v Rudolf game t1623). At `19-43-29` t2003 Rudolf was 473 px away and running; the flute lifts
only within 156 in front, and the model gave it 0.60. Weapons and items are not in the state at all, and
`phase.enemies_left` was 1 at every pick, so a fallen weapon was not counted as an enemy; the star landing at t1999 was a
coincidence of timing.

## F13. Shots picked with the enemy off our line (12-13)

Ranged picks (plain shots and ball specials) made with the enemy more than 20 px off our line: the 12-05 model 20 of 247
(8%), step 160 on `main` 220 of 962 (23%), step 160 in the 25 fair-test games 102 of 482 (21%). Until 12-12 the
executor's aim hold kept such a shot until the line matched; since then it fires where it stands. Example, the owner's
note "fired into the lane while no one was there" (second fair-test batch, Woody v Deep): Woody's energy ball picked at
ticks 38, 157, 659, 837 and 992 with Deep 35 to 56 px off the line.

## F14. Neon's swarm review: what was rechecked (12-13)

Neon's second opinion (agy conversation 63cb5f72) found these; each was rechecked here before it went in.
- The MP pairs push ally and flute moves up with no ally or out of reach: in `training/data-t8/flips-train-all.jsonl`,
  family `mp_unaffordable_special` rules out `special_teleport_to_friend` on 11 pairs and `special_heal_other` on 15,
  every one with `phase.allies: 0` on the board where the move "works"; `flip_good_loss`
  (`training/train/train.py:611-616`) raises the move there. The flute's 11 pairs have the good board at 375-379 MP
  (two at 493 and 500) with the enemy 4 to 401 px away, four of them past the flute's 156.
- The same family skips each fighter's cheapest ranged special (`if (spec.mp === cheapestRanged) continue;`,
  `training/build-flips-projectiles.mjs:1202`), so those specials get no "can't afford it" pairs.
- Picking block while running rolls: the block stance holds Defend while running (`src/executor/actions.mjs:358-359`),
  and Defend during a run is the game's roll.
- A landing answer clears the action to idle (`src/executor/loop.mjs:484-486`, `idleWhy = 'landed'`).
- F5 counted 39 of the 40 games: `training/touchup/runs/challenger.txt` has no newline after its last line.
- Two counts given on 12-13 were wrong (rechecked): step 160 on `main` won 4 of its 40 games (manifests in
  `training/touchup/runs/challenger.txt`), not 0; and the fair-test John v Davis game counted as won was not: at tick
  6010 Davis (338 HP) moved from `threats` to `allies` in the game reader and the loop ended the game as won, so the
  fair test won 6 of 24 real games.

## F15. Steps 40, 160 and 360 of the 12-12 run, from its log (Neon, conversation 686b5dbc; 12-14)

From `training/train/models/t8-eval160-bf16/log.jsonl` (the same file as `t8-eval40-bf16`'s): every trained checkpoint
broke the 15% ungraded-picks rule, so the trainer's own pick was step 0 (`checkpoint_pick`, `all_trained_ineligible`);
steps 40 and 160 were downloaded by hand (session 606becb0, the two-model cap). Scenario groups with block as the top
pick: 16 (step 40), 18 (160), 3 (320), 3 (360); running away: 0, 3, 0, 0; unpaid specials on the blunder set: 200, 93,
29, 25 of 3,660. Steps 320 and 360 are the only checkpoints that pass both diagnostic gates (`gate_flips`,
`gate_blunder`). Against that, step 360 fails more probes (79 of 162 against 42 at step 160), and block's place went to
walking in (`close_in`/`close_distance` top in 13 groups) and jump attack (top in 4), and `stay_down` is top in 5.
Both runs trained on a random K in {1, 2, 3} per step and are evaluated and served at K = 2.

## F16. Questions that give the answer away (Neon, conversation 3babcea1; 12-14)

The untrained model (step 0 of the 12-12 run) scores 42.7% on the Fact School test against 26.2% chance
(`log.jsonl` `facts_test`; 1,151 of 1,240 test rows have 4 options). The cues, measured with no model on
`training/data-t8/facts/test.jsonl`: picking the option sharing the most words with the question gets 41.8%, the
longest option 34.9%, and 80% of test rows sit in kinds where some such shortcut beats chance by 12 points or more.
Examples: `price` prints every special's cost in the question, so the dearest one is always the unaffordable answer
(85 of 85 rows) without reading the state's MP; `melee_reach_check` prints the reach and the distance (160 of 160);
`follow_up_link` names the move whose `then_` key is the answer; 28 of 36 hand-written rule kinds have a right answer
1.5-4.6 times longer than its distractors (the `rules` group: 57% at step 0, longest option 61%). Every kind is capped
at 4 options (`training/factschool_gen.py` `make_option_set`, `min(3, len(others))`).

The other test sets: on the scenario groups, always picking `wait` scores 60%, because every option a group's facts do
not touch is graded `works` (`training/build-scenarios.mjs`, `unaffected_by_facts`); 8 lying-enemy groups grade no
option `fails`. On the multifact probes, `wait` works on all 19 `field_between_behind_mp` boards. In the pair
families, five menu sentences change only the ruled-out option's text between the two boards (`flip_up`'s edge
sentence, `stay_down`'s throw charge, `run_out`'s edge distance, `punch`'s ball timing, the lying-enemy note), so the
board can be told apart from the text alone.

## F17. Why step 360 walks into hazards and jump-attacks an invisible Rudolf (Neon, conversation 686b5dbc; 12-14)

From `training/train/models/t8-eval160-bf16/log.jsonl` and `training/data-t8`: no active pair ever rules out walking in
(`close_in` 0 of 1,285 pairs, `close_distance` and `run_in` 0 of 2,650); the one family that did,
`field_punishes_walk_in`, is in `PENDING_REDESIGN` (`training/train/select_flips.py`). As the block push faded after
step 160, walk-ins took the freed share: `john_standing_field` top pick `close_in` 0 -> 15 boards, failing 17 of 26
offered boards; the same pattern in 13 groups (balls, ice, reflections, fire run). Jump attack: `melee_out_of_reach`
skips `j+a` (`training/build-flips-reach.mjs`), `combatMove` returns null for it (`training/engine-targets.mjs`), the
invisibility family is retired and its B boards never set the invisibility (no `invisible_ticks`), while
`ball_overlap_miss` pushes Henry's air arrow up on 52 pairs. Fixes proposed inside existing families (not built):
re-enable the field walk-in family with path proofs, add walk-ins to `ruled_out` on proven hazard pairs, fix and
re-enable the invisibility family, stop skipping jump attacks in the reach family.

## F18. The 12-05 landing "jump twice" was a dash away; three landing bugs still live (Neon, conversation 3705da7c; 12-14)

In the 25 12-05 games the landing dash fired 41 times; 37 of the 38 `land_dash_toward` dashes went away from the
enemy. The landing step taps Jump with the direction up to 3 ticks before touchdown and releases the direction the
next tick, so on the landing frame (215) the game dashes along the leftover drift (px.js @873789). Check:
`runs/2026-12-05T00-57-11` ticks 863-872: Right+Jump at 863 (enemy to the right), only Jump held 864-866, the dash at
867 moves x 1164 -> 1061 and the enemy gap 289 -> 384. Still live on `touchup` (`src/executor/loop.mjs` landing
step), with two more: landing moves are offered during a jump attack, which never runs them (19% of missed landing
picks in the 12-12 and fair-test games), and a landing pick expires after 250 ms though a jump lasts 12-21 ticks.
No pair family or Fact School row has ever taught a landing choice; data-t5's fight rows offered `land_*` on 94 rows
and rewarded something else on all 94.

## F19. Why the asks doubled in length (12-14)

`node scratch/ask-size.mjs <run dirs>` (median per ask): 11-07 games 8 options of about 110 characters, about 7 options
withheld, state about 370 characters, 500-600 tokens; 12-05 games 15-18 options of 175-230 characters, 1,300-1,850
tokens; 12-12 games 17 options of about 135 characters, 2 withheld, state about 630 characters, about 1,120 tokens.
The doubling since November is the menu hides removed on 12-08 (about 7 more options per ask) plus the state's
own-move fields of 12-12 (`01b30dd`, `d0301b9`). Answers took about 50 ms then and about 97 ms now; the looped model
(K = 2) adds about a third (`training/touchup/infra.md`).
