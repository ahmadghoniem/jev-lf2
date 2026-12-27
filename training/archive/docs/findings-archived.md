# Archived findings, in full (moved out of `training/touchup/findings.md` on 12-27)

Same numbers as before. The live file keeps one line for each. "Not fixed" below was true on the date in the title; the live line says what became of it.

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

## F2. On 12-12 `main`, the model's answer was thrown away after a reflex; over half of HP lost landed while idle (12-13; reverted `97e805f`)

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
`git show harness-1212:src/executor/loop.mjs` `createInvalidationCounter`): on 12-12 `main` no answer could survive a
reflex, and the parking branch was dead. Reverted on `touchup` in `97e805f` (12-13): only a reflex's start or a
knockdown bumps the epoch now; losing HP does not (`src/executor/loop.mjs` `createInvalidationCounter`).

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

## F5. A quarter of attack attempts are cancelled before they start (12-13)

Step 160, all 40 manifests (`manifest.json` `loop.attackReceipts`, `training/touchup/runs/challenger.txt`): 3,129
attempts, 1,290 started, 829 (26.5%) ended by a newer answer (`new_answer`), 495 short of MP, 186 replaced, 164 by the
swing-block reflex. The 12-05 harness kept no
receipts, so there is no baseline number. Until `7dd30eb` (12-11) a different answer replaced an attack being lined up
only if it scored at least twice as high (`CLOSE_CALL`), and specials held 15 ticks (`SETUP_HOLD_TICKS`); `53da709`
put back a 10-tick hold for specials only.

## F6. The old guard-break refusal almost never fired on the 12-05 games (12-13)

On the 12-05 harness the swing block refused a hit that would break the guard. Rebuilding the reflex's own view with the
real `incoming()` (WeaverOS, 12-13): on the 25 12-05 games the old refusal itself fired on only about 2 moments. With a
swing due within 6 ticks and the guard meter 15 or more, it found 136 worn-guard moments: the model held the keys on
127 (punch 53, stay_down 34), idle 8. An earlier rough proxy (enemy within 90 px on our line winding up or attacking,
guard meter >= 15, reflex idle, standing/walking/running/blocking: `node training/touchup/tools/worn-handoff.mjs training/touchup/runs/loop-head.txt`)
counted 55 worn-guard swings (punch 22, idle "answer too old" 23, special/shot 8, run-attack 1; 42 HP lost / 14 dealt
over 30 ticks; 9 breaks) — those are swings while the guard was worn, not refusals. Under the old rule the model was
almost never handed a guard-breaking hit.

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
unseen delay was tried (`9cb3bac`) and reverted (`be24b8d`) while the owner weighed options ("i want to know a few
options to pick from first"). On 12-14 the owner picked a 6-tick unseen window on `touchup`, first for gusts
(`dd38192`, `c3fa77a`) and then for every special-only shot with no windup foresight (`19a51c9`, `rulings.md`).
**12-19 (L26): the window and the windup blindness are gone** - the owner ruled that every artificial delay comes out
("Remove everything that has to do with, artificial. Stuff remove it"; "Remove all of that. That is how it was
meant"), so the reflex sees a gust from its first frame and foresees it from the caster's windup again, as in F7's
first measurement. The 12-13/12-14/12-17 windows are undone (`src/executor/reflex.mjs`, `scripts/check-dodge.mjs`
C14, C17, C18); this finding's numbers (the reflex on the gust within 0-3 ticks) are what the harness does again.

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
  removals, which the fair-test branch kept (line hold restored on `touchup` in `34f7d1f`, `a21380b`).
- **"rolls"**: no `roll_away` option was picked in that game, but the fighter did roll twice (frame 102 in the first
  run of `training/touchup/runs/fairtest.txt`, Henry v Rudolf): at tick 22 from turning before `special_super_arrow`
  (Left tap then Defend+Left read as a double-tap run + Defend) and at tick 1089 from picking `defend` while running
  (after `run_out`). Across runs: 132 running-block rolls in 40 games on `main` and 51 in 25 fair-test games, plus ~3 a
  game from turn-then-Defend combos (`e34a8b7`); both causes fixed on `touchup` (`e34a8b7`, `5afd8e5`, `9c7b213`). The
  other backward moves in that game were the `run_out` picks and 4 reflex sidesteps.

## F11. Woody casts "teleport to an ally" in a one-on-one (12-13; fixed `f41b21a`)

The 12-05 harness hid moves that need an ally when there is none (the `needs` hide; Woody's teleport to an ally was
offered on 0 of 270 asks in his two 12-05 games). `3d28564` (12-08) removed that hide, so on 12-12 `main` and the
fair-test branch the menu offered "MP cost 50. Gone 18 ticks; reappears next to an ally." with no ally on the stage.
Step 160 picked it 42, 99, 44 and 78 times in its four Woody games on `main`, and 98 times in 222 asks in the fair-test
Woody v Dennis (second fair-test batch). In those games Woody stayed where he was and cast (tick 210: x 1263 before and
after, MP 141 to 109). `wait` was on the menu (201 of those 222 asks). Fact School in `data-t8` did teach it ("only with
an ally on your side", 28 train rows mentioned the ally moves), and step 160 picked it anyway. Fixed on `touchup`
(`f41b21a`, 12-14, `rulings.md`): one-on-one only — ally-only moves are withheld (`oneVsOne`), `phase.allies` /
`ally_status` are removed, and ally Fact School rows and MP pairs are dropped (takes effect in training at the next data
build).

## F12. Henry picks the flute the moment he can afford it (12-13)

The owner saw Henry use the flute (`special_sonata_of_the_death`, MP 350) as a weapon fell to the ground. Every flute
pick in the 12-12 games was made with MP at or just above its cost: 350, 350, 350, 350, 352, 355, 357 and 376 MP
(`runs/2026-12-12T00-52-15` t229, `01-09-15` t370 and t751, `20-29-04` t950, `19-43-29` t2003,
the old-executor Henry v Rudolf game t1623). At `19-43-29` t2003 Rudolf was 473 px away and running; the flute lifts
only within 176 in front centre-to-centre (box edge 156; `1309417`), and the model gave it 0.60. Weapons and items are
not in the state at all, and `phase.enemies_left` was 1 at every pick, so a fallen weapon was not counted as an enemy;
the star landing at t1999 was a coincidence of timing.

## F13. Shots picked with the enemy off our line (12-13; line hold restored `34f7d1f`)

Ranged picks (plain shots and ball specials) made with the enemy more than 20 px off our line: the 12-05 model 20 of 247
(8%), step 160 on `main` 220 of 962 (23%), step 160 in the 25 fair-test games 102 of 482 (21%). Until 12-12 the
executor's aim hold kept such a shot until the line matched; on 12-12 `main` and the fair-test branch it fired where it
stood (line hold restored on `touchup` in `34f7d1f`, `a21380b`). Example, the owner's note "fired into the lane while no
one was there" (second fair-test batch, Woody v Deep): Woody's energy ball picked at ticks 38, 157, 659, 837 and 992
with Deep 35 to 56 px off the line.

## F14. Neon's swarm review: what was rechecked (12-13)

Neon's second opinion (agy conversation 63cb5f72) found these; each was rechecked here before it went in.
- In `data-t8` (`training/data-t8/flips-train-all.jsonl`), the MP pairs pushed ally and flute moves up with no ally or
  out of reach: family `mp_unaffordable_special` ruled out `special_teleport_to_friend` on 11 pairs and
  `special_heal_other` on 15, every one with `phase.allies: 0` on the board where the move "works"; `flip_good_loss`
  (`training/train/train.py:611-616`) raised the move there. The flute's 11 pairs had the good board at 375-379 MP
  (two at 493 and 500) with the enemy 4 to 401 px away, four of them (190, 266, 283, 401) past the flute's 176
  centre-to-centre reach (`1309417`). Fixed on `touchup` (`3ad77ba`, `bddbbc1`, `f41b21a`: no ally teleport, heal orb or
  1v1 flute in MP pairs; takes effect at the next data build).
- The same family skips each fighter's cheapest ranged special (`if (spec.mp === cheapestRanged) continue;`,
  `training/build-flips-projectiles.mjs:1224`), so those specials get no "can't afford it" pairs.
- On 12-12 `main` and the fair-test branch, picking block while running rolled because the block stance held Defend
  while running, and Defend during a run is the game's roll. Fixed on `touchup` in `e34a8b7`
  (`src/executor/actions.mjs:386-394`: brakes first unless a hit is due within 12 ticks or a weapon is inbound).
- A landing answer clears the action to idle once no longer airborne (`src/executor/loop.mjs:501-503`,
  `idleWhy = 'landed'`); `5e0fdad` fixed late landing answers arriving after touchdown so they are dropped as
  `windowClosed` instead of replacing a jump attack and setting idle.
- F5 originally counted 39 of the 40 games (`training/touchup/runs/challenger.txt` has no trailing newline); recounted
  across all 40 manifests in F5 above.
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
Examples in `data-t8`: `price` printed every special's cost in the question, so the dearest one was always the
unaffordable answer (85 of 85 rows) without reading the state's MP; `melee_reach_check` printed the reach and the
distance (160 of 160); `follow_up_link` names the move whose `then_` key is the answer; 28 of 36 hand-written rule kinds
have a right answer 1.5-4.6 times longer than its distractors (the `rules` group: 57% at step 0, longest option 61%).
Every kind in `data-t8` was capped at 4 options. On `touchup` (12-14, takes effect at the next data build): `3261ca9`
removed the answer-giving numbers from `price` and `melee_reach_check`, and `f5460f2` raised `OPTIONS_PER_QUESTION` from
4 to 6 (`training/factschool_gen.py:3051-3057` `make_option_set`).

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

## F21. Unaffordable picks in play come from the moves the MP pairs skip (12-15)

Specials and follow-ups whose attempt ended `short_mp` (attack receipts in `ticks.jsonl`; MP and cost from the
judgement row the pick came from): step 160's 40 games (12-12 `main`) 471 of 1,938 special picks (24.3%) and 24 of 195
follow-ups (12.3%); the fair test (25) 60 of 903 (6.6%) and 13 of 83 (15.7%). In 483 of 495 (step 160) and 65 of 73
(fair test) the MP was already short when the question was asked. Step 160: Freeze's ice blast 299, Firen's fire ball
62, Rudolf's shadow clones 29. Ice blast and fire ball are their fighters' cheapest ranged special, which the MP pair
family skips (`training/build-flips-projectiles.mjs` `cheapestRanged`), and Firen and Dennis are not in the family's
fighter list at all; data-t8's train pairs have ice blast on 14 boards (only as a second move ruled out) and fire ball on
none. On its own dev pairs step 160 passed 81-100% with the unaffordable move almost never on top
(`training/train/models/t8-eval160-bf16/log.jsonl`, `eval_flips` `mp_unaffordable_special`). The four-times gap against the
fair test is the line-up (`scratch/short-mp-by-fighter.mjs`, 12-15): the fair test played only Deep, Henry, John,
Rudolf and Woody, while Freeze (324 of 449, 72.2%) and Firen (81 of 243, 33.3%) give 405 of step 160's 471; on the
same five fighters step 160 had 61 of 716 (8.5%) against the fair test's 60 of 903 (6.6%). The cheapest-ranged skip
dates from the family's design on 11-23 (Neon-plan session `7dd96416:2545`: "same side of `cheapestRangedMp`, non-`held`
fighters so `runText` never diffs"): a pair must differ in MP only, and crossing the cheapest ranged cost moves the
"close the distance" stop point (`standoffFor`), while Firen and Dennis have held moves whose option text says how long
they run with the MP now (`runText` in `src/state/options.mjs`), so their pairs would change that text too.

Against the teaching (12-15, `scratch/mp-pick-rates.mjs`, `scratch/mp-emphasis.mjs`; step 160, 40 games on `main` plus
the 25 of the fair test, per ask that offered the special): the model picked a special it could not pay for about 5% as
often as when it could (asks 11-100 MP short: 0.04-0.07 of the rate with the MP; 1-10 short: 0.18; over 100 short: 0.01).
The leaks are the cheapest ranged specials: Freeze's ice blast picked on 16.0% of short asks against 37.3% with the MP,
Firen's fire ball 9.2% against 20.4%, Davis's energy ball 5.5% against 27.1%; with 0-14 MP pairs each in data-t8. Moves
with 40+ pairs (Henry's three, Deep's dash sword) 0-0.2%. Pairs are not the whole story: Dennis's moves (no pairs) 0-1.0%.
No natural training row picked a special short of its MP.

## F22. Specials picked just short of their MP: the three unpaired moves, plus MP that regrows before the press (12-16)

`node scratch/mp-near-cost.mjs` (step 160's 40 games on 12-12 `main` plus the fair test's 25; picks of a special short
of its MP against the move's own pick rate with the MP, 1 = MP ignored):

| Short by | Ratio, all specials | Ratio without ice blast, fire ball, energy ball | Picks | Attempt started anyway |
|---|---|---|---|---|
| 1-5 MP | 0.23 | 0.11 | 130 | 48 |
| 6-10 | 0.12 | 0.03 | 73 | 4 |
| 11-15 | 0.05 | 0.01 | 27 | 0 |
| 16-25 | 0.04 | 0.01 | 50 | 1 |
| 26-50 | 0.04 | 0.01 | 116 | 0 |

The 0.18 of F21's 1-10 band is mostly the moves with no MP pairs (Freeze's ice blast 99 of its 203 picks, Firen's
fire ball 25); without the three cheapest-ranged specials it is 0.11 at 1-5 short and 0.03 at 6-10, the level of every
band past 10. What is left at 1-5 short is partly harmless: 48 of the 130 attempts started, because the MP regrew
while the answer travelled and the move lined up. The data: no MP pair in data-t8 has a board within 25 MP of the cost
on either side (`MP_MARGIN = 25`, `training/pair-margins.mjs`, the owner's 12-11 "no flipping at 41 to teach 40"), so
the boundary itself was never shown. The fix that covers the bulk is the cheapest-ranged MP pairs (F21).

## F23. Keeping a block answer through a reflex block would save about 0.3 HP a game (12-16)

`node scratch/keep-block-reflex.mjs <fair-test run dirs>` (25 games, 12-13 harness: only a reflex's start or a knockdown
drops answers): 283 reflex blocks ended; 229 handed over to idle, 141 of them with the model's latest answer `defend`.
Those idle gaps last a median 3 ticks (about 0.1 s), and 106 of the 141 handovers were still in the block pose. HP lost
in the gap while open (neutral, walking, landing) and facing the hitter: 406 in 13 cases, but 10 of those had the guard
meter at 45, the value a hit that lands sets (engine-proofs G2): the hit had already landed. With the meter under 25,
3 cases and 8 HP in 25 games. The narrower rule (drop on a knockdown, keep a block answer through a reflex block) is
not worth building.

## F24. How soon a thrown shot reaches us after it first shows (12-17)

`node scratch/shot-age.mjs training/touchup/runs/challenger.txt training/touchup/runs/fairtest.txt` (step 160's 40 games
on 12-12 `main` and the 5 fair-test games the list holds; a shot "reaches us" on the first tick it is within 40 across
and 15 deep; age counted from the tick its slot first held it):

| Shot | Reached us | Within 0-2 ticks | 3-5 | 6-8 | 9+ |
|---|---|---|---|---|---|
| Rudolf's plain star, Henry's plain arrow (foe's) | 328 | 32 (10%) | 142 (43%) | 84 (26%) | 70 (21%) |
| Shots only a special spawns (foe's) | 130 | 40 (31%) | 15 (12%) | 12 (9%) | 63 (48%) |

A 3-tick reflex window misses the 0-2 column; a 6-tick one misses 0-5 (174 of 328 stars and arrows, 53%). The owner
set 3 ticks for every shot on 12-17 (`456d16c`). `scratch/shot-age-special.mjs` is the same scan over the special-only
names. **12-19 (L26): the window is out** - every artificial delay is removed ("Remove all of that. That is how it was
meant"), so the reflex reacts to a shot from its first frame and the 0-2 column is seen again. The table above still
measures the games that were played with a window; it is now the count of what the harness reacts to again.

## F25. The one-board graders saw every ball as new after 19a51c9 (12-17)

`training/paid-cancel.mjs` (`probeReflexFor`) and `training/build-probes.mjs` (`reflexKind`) call a fresh reflex per
board. From 19a51c9 (12-14) the reflex hid a special's shot for its first ticks counted from its own first call, so to
these graders every ball was brand new and never blocked: `training/scripts/check-paid-cancel.mjs` 4c failed from then
on, and probe rows would carry reflexKind "none" for every ball. Fixed in `768200f` (a shot there on the first call is
old); the check passes again. **12-19 (L26): the whole window is out**, so the graders see a shot on their first call
exactly as a game does, and `768200f`'s special case is no longer needed.

## F26. The landing dash went along the drift, not the pick (12-17, rechecking Neon 3705da7c)

`node scratch/landing-dash-dir.mjs training/touchup/runs/loop-head.txt` (the 25 12-05 games): of 36 landing dashes
picked as "toward", 35 moved away from the enemy and 1 toward; the 2 "away" picks moved away. The direction key went up
the tick after Jump was tapped (`runs/2026-12-05T00-57-11` ticks 863-867), and the crouch dashes along the leftover drift
when no direction is down (px.js @873789). Step 160's 40 games and the fair test have no landing dash at all (12 and 39
ticks with a landing pick in force). Fixed in `e11fdb3` with the other two landing bugs.

## F28. Our MP loops kept running while they could not hit (12-17)

`node scratch/loop-stop-moments.mjs --all`: ticks inside Firen's burning run and flame and Dennis's whirlwind kick where
the 11-16 executor stop (removed 12-11, `7dd30eb`) would have ended the loop: the enemy knocked down, falling 100+ away,
or past the move's reach + 25 and moving away.

| | Loops | Loops with such a moment | Their ticks | MP spent in them | Asks there: the stop picked |
|---|---|---|---|---|---|
| Step 160 (8 Firen/Dennis games) | 67 | 14 (21%) | 102 of 724 (14%) | 298 | 5 of 23 (run away 12, Defend 4) |
| Every crazy model game since 10-22 (159) | 275 | 68 (25%) | 1,267 of 7,216 (18%) | 3,570 | 5 of 35 |

Of the 1,267 ticks: enemy down 870, falling clear 163, past reach and moving away 234. No training row or quiz covers the
stop today. The owner, 12-17: leave the stop to the model ("i don't want to" bring the executor stop back) and teach it.

## F29. What the 12-08 run steering did that nothing does now (12-17)

`3d28564` (12-08) added two steerings that `422d557` removed on 12-12 and the 12-13 restore (`6d8da63`) did not bring
back: a plain run toward the enemy stepped onto his line, and running away drifted off a non-homing ball's line.
`node scratch/runout-ball.mjs`: of 536 run-aways in step 160's games and 337 in the fair test, 2 and 1 had a shot on our
line due within 30 ticks, and none was hit by it. The plain run toward the enemy was picked 0 times in step 160's games
and once in the fair test. Neither ran in any model game we measured.

## F30. A loop's hit cannot touch a lying enemy (12-19, the L15b engine check)

A hit is resolved only when BOTH the hitter's live frame has a hit box and the victim's live frame has a body box.
`px.js` XNl6 (@893296) gates the whole hit test on it:
`null!=e.Je[t].e0.f[e.Je[t].Ts]&&0!=e.Je[t].e0.f[e.Je[t].Ts].Tn&&null!=e.Je[s].e0.f[e.Je[s].Ts]&&0!=e.Je[s].e0.f[e.Je[s].Ts].Xn`,
where the parser builds `Tn` from the `<i` tags
(hit boxes, @823526) and `Xn` from the `<b` tags (body boxes, @823571). Every fighter's lying frames 230/231 carry
`bdy: []` (`build/<fighter>.json`; the two-frame lying pose, `next 219`), so `Xn` is 0 and no hit box has anything to
meet. The endless MP loops are ordinary hits: Firen's burn_run frames 258-261 (`kind 0, injury 45`) and his flame's
frames are the same kind of box, so a loop cannot land on a lying enemy either. The same absence is what makes an
endless loop worthless there (F28). Check: `python -I training/engine-tools/pxq.py "<the XNl6 quote>"` finds it exactly
once. Harness side: `src/state/arena.mjs` `unhittable`/`enemyHitWindow` read the same absence. This is the proof the
L15 part (b) pair (`build-flips-loop-stop.mjs`, family `loop_stop_lying`) rests on.

## F32. Balls of ours that are gone are still told to the model (12-22)

The game keeps removed objects in its list and marks them off with an "exists" flag (engine-proofs W7: `t.We[s]=!1`).
The tick log honours it (`logActive`, `src/state/arena.mjs` observer), the ask does not (`readArena`'s `ownEnergy`, used
by `ownProjectiles` since `08afc6d`, 12-06). A gone ball stays at its last place (frame 0, speed 0) until its slot is
reused: `2026-12-20T00-25-15` lists one at x 667 from tick 444 to 938. t9's 79 games: 2,550 asks (15%), 3,415 of 5,836
balls listed; the first games with it are 12-11. Removing them from 450 of those asks, same model, same options: 148
picks change (33%), block 133 -> 63, run away 72 -> 46, walk in 56 -> 140; unchanged asks repeat the live pick 437 of
450. Ask fixed 12-22 (`readArena`, check in `check-fight-screen.mjs`). The data builders drop them from saved games too
(`dropGone`, `training/history.mjs`), and `check-data.py` fails a bundle that has any. In data-t9 it finds 218 of the 319
training rows that list own balls, 229 of 299 pairs, 150 of 223 checking rows, 78 of 168 quiz rows, 126 of 211 scenarios.
Scripts: `scratch/ghost-own-balls-asks.mjs`, `scratch/ghost-own-balls-test.py`. Found by the 12-22 video review.

## F33. A recorded game starts late (12-22)

`play.mjs` waits for the recorder before the first tick, after `menu.mjs` has already started the round. First tick 2.5-2.7 s
after the run opens when recording, 0.75 s when not. Our HP already lost at the first tick: 30 of 51 recorded t9 games
(1,415 HP; enemy 0), 0 of 28 unrecorded. So recorded and unrecorded games are not comparable. Unrecorded older games have
some of it too (12-11 and 12-12: 27 of 203, first tick after about 1.1 s). Not fixed yet.

## F35. Louis's transform reads HP, but weakly (12-22)

Left-out Louis pairs (same moment, only HP differs), t9: chance 0.094 where it works against 0.040 where it cannot, higher
in 92 of 100 train pairs; top pick in 12 against 5. 34 dev pairs: 0.098 against 0.065, higher in 27, top pick 0 against 1.
It learned the direction from the option's own text and neighbouring HP/MP pairs, not enough to decide the pick.
Script `scratch/louis-pairs.py`.

## F41. Specials out of a hold (12-23)

Davis (dragon punch, many punch), Deep (dash sword), Dennis (chasing ball, many-foot, whirlwind kick), Louis (throw
move), LouisEX (air push) and Rudolf (transform) have them; Firen, Freeze, Henry, John and Woody have none. The menu has
offered them since 11-30 (`followUpOptions`, `src/state/options.mjs`); picks per fighter: `scratch/hold-special-asks.mjs`.
No pair teaches any of them. Dennis's last ball round running back into the first one is free: seen once in 429 games
(`2026-09-28T10-44-32` tick 919, `scratch/dennis-free-round.mjs`). MP loops in the t9 games: 9 of 55 ran on while the
enemy was down, 178 MP in 14 games (`scratch/loop-waste-t9.mjs`).

## F42. Harness fixes after the t9 games (12-23)

- Hold and roll menus show the price and damage of every special, and Davis's and Deep's leap attack out of a roll gets
  its second Attack: it rose but never swung in 24 of 26 saved uses (`f863980`).
- Only a neck hold reads as holding the enemy (LouisEX's air push did too, `94f643e`, `2adf2ca`).
- A recorded game restarts the round once the recorder runs: 30 of 51 recorded games had started late (`9845656`).
- Kept by the owner 12-25 (was a beta, `ca249cc`): the automatic block faces against the attacker's own facing when they overlap. In
  the 79 t9 games 26 automatic blocks would face the other way; 19 (73%) lost over 5 HP within 8 ticks
  (`scratch/block-face.mjs`).
- Played live in the 90 overnight games of 12-23 (label `t9-fixed-1223`, CRAZY, 18 won, 20%; `scratch/fix-check.mjs`,
  before = the 79 t9 games): recorded games already hurt at the start 30 of 51 -> 0 of 90; asks told of a gone ball 2,391
  of 4,438 -> 4 of 2,116 flagged, none proven; overlap blocks losing over 5 HP 19 of 26 -> 15 of 100 (about 20 of the 100
  are one Davis v Louis exchange); own loops cut by the automatic block 18 of 55 -> 0 of 63; leap attack out of a roll or
  strike rose into its swing 6 of 7; LouisEX's air push read as a hold 9 of 17 asks -> 0 of 25. The question at every
  punch in a hold is still untested: no punch was picked in 33 holds.

## F43. Hold pairs, second draft, and the "mirror leftovers" (12-23)

`training/build-flips-hold.mjs` now covers every hold special (`scratch/hold-pairs-1223/`: 216 train, 7 dev). The 19
"same-fighter" pairs of data-t9 are all Rudolf turned into the enemy he caught, which the 12-05 ruling allows: kept.

## F44. The model never picks "stop" during its own MP-using move (12-23)

169 t9 games, crazy: 821 asks while Dennis's whirlwind kick (515) or Firen's fire run / fire breath (306) was running, all
with the stop option; picked 0 times, about 1% chance on average (`scratch/loop-picks.mjs`). Dennis's picks were another
move in 441 of 515 (walk in 132, energy ball 98), which cannot start until the kick ends. The six passes where the gap
grew (`scratch/loop-away.mjs`): Dennis had passed the enemy or faced away in five, the enemy outran him in one (Henry,
`2026-12-23T00-23-01`). So "the enemy got away" was the wrong reading.

It did pick block (`defend`) in 50 of the 821 (6%). Block is the same Defend key as the stop option, so it ended the move
within 6 ticks all 34 times it was newly picked (`scratch/loop-ended-by.mjs`). In the 90 overnight games the stop option
and block were listed together on all 551 such asks (`scratch/menu-by-window.mjs`).

## F45. The brake before a move was refused by our own double-tap guard (12-25, fixed `4d9ad63`)

When a new answer replaces "run away", the fighter brakes first with one press the other way. If that key had been let go
less than 200 ms before (he had just been walking at the enemy), `keyboard.mjs` held it back and `stopRunFirst` counted it
as sent, so the next try came 7 ticks later. 148 of 660 brakes in the 90 games of 12-23 (147 of them after "run away"):
6.5 ticks and 63 px on average, against 1.0 tick when sent (`scratch/brake-held.mjs`). Clips 5.2, 5.3 and 5.6 of the
behaviour page. Clips 4.2 and 7.2 are not this: the model picked "run away" for one answer. 693 of 1,212 "run away" spells
(57%) last one answer (`scratch/run-out-why.mjs`).

## F50. LouisEX's rolls, repeated air pushes, answers that miss a drain move (12-25)

- LouisEX's run carries a hit box, so our code read it as an attack and did not brake: 12 of 12 blocks picked in it became rolls
  (`scratch/louisex-1225.py`). Fixed in `f60ad32`. The opposite key is the right brake: the game reads it at once in a run.
- His air push starts again on Attack (frames 263/264 go back to 260), for 100 MP. Before the hold fix 5 of 9 pushes were such repeats,
  from hold punches pressed while nobody was held; after it 0 of 13.
- In the 90 games 42 of 551 answers asked in a drain move landed after it ended (`scratch/drain-late.mjs`). The moves ended by MP
  running out 45 of 63 times, by a key 16, by a hit 2.
- The off-screen mark was wrong too: in 30 of the 90 games 240 of 1,036 marked enemies were still inside the camera.

## F52. Council `lf2-touchup-review` (12-25, two rounds): don't train yet

Report: `~/.mngr/council/lf2-touchup-review/report.md`. Nothing from it is fixed yet; the owner decides first.
- The 106 landing pairs in data-t9 all show the moment 1 tick before landing; live, 451 of 499 landing questions (90%) of the 12-23 games came
  4-5 ticks before. In 27 of the 36 `landing_dash_into_hit` pairs the enemy's hit is due before our keys would land.
- Live, he dashed at a calm enemy in 314 of 323 landings (97%) and at a swinging one in 31 of 116 (27%): the split those pairs teach.
  Menu and data changed on the same day, so the pairs are a likely cause, not a proven one.
- The 90 games of 12-23 are missing from `excluded` in `split-final.json`: 145 quiz rows and 3 hold pairs came from them.
- Dennis's whirlwind kick reaches 39 px behind his centre and hit 51 px behind (`2026-12-23T00-40-47` tick 880), so "passed by 40 px" is no miss.

## F56. Moments with several enemies: 32 games, not 3 (12-26)

- `scratch/multi-enemy-1226.json`: every saved game searched; 32 have 2+ living enemies at once. The draft used 3, because only games since 10-22 save the full fight with each question.
  22 are Henry against Rudolf's clones, most from September.
- `scratch/fan-old-games.mjs`: rebuilds the moment from the old ticks; checked on 2026-11-19T03-24-35, where distances, lines and sides come out as really asked (enemy MP, and for some the guard meter,
  are not in the old logs). 31 moments from 19 more games with two or more enemies in the five arrows' paths (at most 2 a game).

## F57. The drain-move and wrong-way fixes (12-26)

- `f711030`: "carry on" and "stop" from the first tick (all three moves; the fire breath's first 7 ticks too), one name for stop. 161 questions in the 90 games had the full menu there. The automatic block took
  the keys in 0 of 477 of those ticks. A stop picked early waits for the first frame that takes it: 6 ticks in the fire run, 11 in the fire breath, 8 in the whirlwind kick at most.
- `b47883d`: out of a block with the enemy behind, one tap toward him first (1 tick). px.js turns a block on frame 110 only; on 111, right after a blocked hit, 0 of 21 saved back presses turned him, on 110 139 of 147.
- Only LouisEX's run hits by itself, so only his run read as "attacking" (all 11 fighters' frames checked); blocks picked in a run by the others became a roll in 5 of 134, his in 10 of 10. His state still
  says "attacking" while he runs (council, "can wait").

## F59. The camera can be rebuilt, and faults the council found in the drafts (12-26)

- The game's camera (`px.js` `J6av`): target = our x + 130 facing right, - 130 facing left, 0 while lying, minus 397, clamped to the stage; speed = ((target - camera) / 14 + 5.38 x speed) / 7.
  Run from tick 1 over 140 games with a measured camera (`~/.mngr/council/lf2-touchup-review-2/checks/cam3.py`): 37 of 34,611 enemies marked wrong on questions after the first 2 s; in the
  first 2 s 95 of 1,999 (Seat A's count). Games before 12-20 save no camera, but save what this needs.
- `landing_dash_edge`: 40 of the 60 "failed" dashes still gain ground, 31 more than 40, the most 218.
- Five-arrow draft: `build-flips-count.mjs` does not read the split (4 of 32 training and 4 of 10 checking pairs from sealed games), and every enemy in the training pairs has a copied "30 of 500" MP.
- All 4 leap pairs credit another attack. 2 of the 9 checking pairs of `falling_enemy_late` flip up too.

