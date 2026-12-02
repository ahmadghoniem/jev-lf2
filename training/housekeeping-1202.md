# Housekeeping and fixes after part 2 (2026-12-02), version 3

The owner, 12-02: "since the training round right now is done we need to do a thorough housekeeping and fixes so work
on that alongside the council i also don't want the work to be done and then reviewd by the council and they find 5
out of 7 commits with bugs so what's the best idea to handle this".

Version 2 took in council lf2-s10 round 9 (`~/.mngr/council/lf2-s10/round-9/`; items carry the seat letter of that
council). Version 3 takes in council lf2-s11 round 1 (`~/.mngr/council/lf2-s11/round-1/`; its findings carry
"s11" and the seat letter there: A grok, B muse, C gemini, D sol) and the owner's rulings of 12-02, which
`touchup-plan.md` lists. This file owns each fix and its check; the run order and the bar are in `touchup-plan.md`.

## How the work runs
1. **Expected results before code.** For each item: a failing check or minimal reproducer of the bug, and the
   expected result written down. One seat approves the expected behaviour before coding (C).
2. **Snapshots.** Before the first fix, a pinned snapshot of what the student reads, and after each fix a diff
   (`jev-harness/scripts/snapshot-asks.mjs`; what it covers and what needs fixtures is in its header). A snapshot
   shows what changed; the expected result shows whether it is right (C).
3. **One item per commit**, its check plus: the five harness checks, `eslint no-undef`, and a fast downstream smoke
   (flip builders, `factschool_gen.py` on a small sample), since those parse menu text with regexes and audit
   allowlists (A).
4. **Review before dependent work:** a seat reviews each diff and its passing check before any item that depends on
   it starts (C); the full council reviews at each phase gate and once at the end on pinned commits and an artifact
   manifest, including failed cases.

## Phase 0: baseline
| # | Item | Check |
|---|---|---|
| P0.1 | **Done** (jev-harness dde4a73, b17291e): `snapshot-asks.mjs`, 300 pinned val moments, baseline `runs/snapshots/base.jsonl` | reruns byte-identical on an unchanged tree |
| P0.1b | Fixtures for what val cannot give: two-enemy arenas, LouisEX, holds at each punch count including Rudolf | each fixture renders |
| P0.2 | Reproducers for every bug below, failing now | each fails before its fix |
| P0.3 | Sealed inputs guarded at the runner: benchmarks and compile checks read val; `--sealed end` needs a locked checkpoint and bundle digest (C, E2) | mocked runs with no holdout file pass |

## Phase 1: shown only, scripts (fail-closed)
| # | Item | Check |
|---|---|---|
| C1 | **Done** (jev-harness a9c739e): `student.mjs` one copy, shown; `vela_server.py:224` and `play.mjs` refuse anything but `numbers: shown` | mocked health replies |
| C2 | `paired-series.mjs`, `paired-report.mjs`: two explicit shown arms, no r7Y default or baseline bypass (`:62-63`); `/health` checked for variant and numbers (`:40-41`); per series pin both models, renderer and fixtures; the second rep reverses each fixture's order (today `:47` gives every fixture the same order in both reps: s11 C, D); the report fails unless all 40 pairs are valid | mocked interrupted and resumed series; rep 2 order reversed on all 20 fixtures |
| C5 | `train_r4.py` r4-r7 options removed (`SHORT`, `ALWAYS`, `LEARNED`, `student_text`, `--strip-short`, `--strip-taught`, `--drop-text`, `--drop-list`, `--price-out`, `--select-lean`, `--names`, `recall_test`, `price_test`, `best_legacy`; four of them default on, so an eval without `--no-strip-taught` strips "Damage is N": s11 C) and the unused `lookup` head in `vela3_encoder.py:192-198,287-300` (A, B) | `rg` shows no caller; plain-shown `--eval-only` on val unchanged |
| C6 | Shown-only builds: `rebuild-r8.sh` and `build-probes-r8.mjs` **done** (neon-plan 785cf56); `overnight-r8.sh` and `r8/check_r8.py` left (A, C) | a dry build |
| C7 | GPU scripts sized to the card: token budget per GPU (the T4's 15.6 GB retried out-of-memory allocations through the sealed eval), the ssh time limit per card, and a timeout that does not stop the session (`r4/r8_sealed.sh`; the 12-02 sealed eval was rescued by `r4/r8_sealed_finish.sh`) | a mocked timeout leaves the session up |

r7Y stays on disk; with `legacy` gone it can no longer be served by the harness (the owner, 12-02: remove the
crutches). Its past manifests and reports stay.

## Phase 2: one engine table (the base for the text)
| # | Item | Check |
|---|---|---|
| T1 | `src/lf2data/profile.mjs`: per-hit and per-spawn records (tick from the keys, damage, fall, guard cost, kind, box) for every move, per phase for the weakening shots (the wind's guard cost 60/36/16/16 too: s11 C); box-less spawn frames and the biscuit's speed (frames 40-42 dvx 0); `ticksToMeet` (`enemykit.mjs:467-471`) walks past box-less spawn frames instead of returning null (s11 C). `clashOf` without the column's box-less frames is **done** (4487357) | every move against `framechain.py`: biscuit spawn +10, live at 44; Louis's blastpush six box-less ticks; Henry's wind live at spawn (C) |
| T2 | The interaction table from `clashes/engine-proofs.md` (balls, weapons, field, column, fire, melee trades), each row with its rule and receipt, both orders; contact edge cases without a proof (Woody's knee over the run, the column touching Firen first, melee trades under hit freeze) are marked unsettled and stay out of the head's targets until a scripted engine test settles them (s11 C, D) | `python -I scratch-r7/pxq.py --doc clashes/engine-proofs.md`; every row cites a rule |

## Phase 3: text and executor (each pair lands together)
| # | Item | Check |
|---|---|---|
| A1 | Remove the cuts at `student.mjs:52` (reach) and `:55` (each melee move's opening description) and the `dash_attack` patch at `:80`; the hold's worked totals (masked at `:56-57`) go at their source in `options.mjs:1366`, not unmasked (A, C; lines corrected by s11 A, B, C) | burning run, force field and melee specials regain their first sentence and reach; no "5th punch ends the hold" or "deal N in all"; no doubled knock-down lines; same option keys |
| A2+B1 | Force field: the push (4 ticks, 20, fall 20) and the field forming (12 ticks, 40, fall 70, guard 0) as two events; remove "closing in first" (`options.mjs:439`); the executor casts where John stands with no approach keys (`actions.mjs:935-943`), and the text says whether the field will stand in the incoming path before contact (A, B, C) | check-motion at gaps 260 and 340: zero walk-in ticks; a ball crossing before the field forms is unaffected; re-enable the John probe rows |
| A3 | Per-projectile phases, not one falloff rule: winds change damage, fall and guard cost by tick; Dennis's chaser 65 for 3 ticks then 40, fall 70 throughout; Rudolf's star 25 for 2 ticks then 22, fall 20 (C) | both sides of each change, at expiry, off-line; "staggers", not "knocks down", where fall <= 60 on a fresh enemy (A) |
| A4 | Multi-hit moves: per-impact damage, fall and tick (possible impacts, if contact holds) (B, C) | Davis 25x4 at ticks 2/9/18/29; Louis's 1000-foot frame 257 (guard 60, fall 70) not lost behind frame 250 |
| A5 | Guard cost per hit, including 0, and the sum for multi-hit moves against 30 and 60; a blocked hit that breaks the guard still chips (B, C); `options.mjs:816` prints it only when a fighter's moves differ, so Louis's blastpush, Freeze's ball, John's biscuit and others print none: print it always (s11 C) | guard at 30 and 31, hit cost 60 and 61, front and rear |
| A6 | Timings from the keys: spawn, first damaging box, contact (C) | all ten fighters' projectiles against `framechain.py` |
| A7 | The fire run: a contact window with its condition ("if it holds the line; steering changes it"), not "0 ticks" (`policies.mjs:254-255`, `reflex.mjs:19-21`, `arena.mjs:908`: a live box reads as contact now even far away); `takes_effect_in` agrees; the point-blank block reflex unchanged (A, B, C; s11 A, D) | gap 250 with Firen in frame 257; check-dodge and check-motion still block point-blank swings and runs |
| A8 | Text from the interaction table. **Done** in 4487357 (12-01): field exceptions (#12), the ice ball flies on (#13), breaker v breaker and piercing v piercing in the enemy line (#14), the wind as a gust (#16), ground fire blocked +3 guard (#18), melee specials send a normal ball back (#7). **Left:** our own shot's tag is one word ("Ball-breaker.", `options.mjs:874-875`) with no same-class line; the column line (`enemykit.mjs:156`) omits that piercing and breaker shots break it and fly on; the ice-sword line says Deep's ball vanishes (`options.mjs:428`) against M3; the field's "sent back" misses Dennis's chaser, which homes again (s11 A, D) | each sentence matches its table row; `factschool_gen.py` regexes unbroken |
| A9 | Five arrows and five shuriken: say they fire a fan of 5 and its spread; `phase.enemies_left` is already in the state (`arena.mjs:1096`). Teaching it waits for two-enemy games (the owner, 12-02: "Text only, test later") (B, A) | one enemy, two in the fan, a second outside it; the move stays offered with one enemy |
| A10 | Remove the enemy kit's "Any punch or kick of its sends a normal ball of yours back at you." (`enemykit.mjs:394`; the owner, 12-02: "it should be removed"; also wrong for Henry and Rudolf, whose plain Attack shoots or throws (M5), and incomplete for Freeze (M3) and Deep (B5): s11 C). Our own melee specials' "Its strike sends a normal ball it touches back" (`options.mjs:806-811`) stays (the owner, 12-02: "yes i want this") | the line is gone from all ten kits; ours unchanged |
| A11 | The hold's menu follows the timer, not the punch count: a throw or Rudolf's turn is offered while the engine still allows it (`options.mjs:1485`; engine-proofs H1-H3) (s11 D) | an early fifth punch, a slow fourth, Rudolf's turn while the grip is live |
| B2 | Steering and the held-loop stop follow the chosen target's slot, not `threats[0]` (`loop.mjs:904-946`) (C; s11 C, D) | two enemies swapping order mid-move for the run, dash sword, c_foot, fly crash; no steering key when the slot is gone |
| B3 | Follow-up windows: keep each opening of the same link, with distinct names; the menu and dispatch resolve by window, not by name (`frames.mjs:384-426`, `options.mjs:1736`, `actions.mjs:545-551`) (A, C) | the reproducer `a>30` on frames 10-11 and 13-14 gives two windows; Deep 275->276 and Woody's teleports unchanged |
| B4 | `reflex.mjs:512` no `fire_step` while blocking (open-issues #19; the owner 11-27: "we need this fixed") (A) | ground-fire-in-block-pose case |
| B5 | Freeze's held ice sword uses its swing frames for timing, with its falling-body and guard text (#15) (A; s11 C) | check-reach case |
| B6 | Falling and landing parity: hit kinds 10/11, fall 40/41, height at contact; landing asked offline exactly as live (frames 210, 212, 215, jump attacks, specials) (C) | parity fixtures |
| B7 | `reflex.mjs:404` `bdefendOf` caches `most \|\| 16`, so a hit whose guard cost is 0 (the force field) reads as 16 (s11 C) | the field's frame reads 0 |

## Phase 4: data rebuild (Instabox, after phase 3)
| # | Item | Check |
|---|---|---|
| D1 | `defend` never pushed down except with a recorded contact reason (broken guard, unblockable); today 266 train and 85 val, 59 and 1 of them with a broken guard (A; s11 all) | 0 left without a reason |
| D2+E1 | Labels: `pos` needs an attributed outcome (the chosen move's keys or object, its target, contact), not only `r > 0`; today 1,122 of 3,710 outcome-positive train rows have `r <= 0` and 2,362 `rClean <= 0`. `prior` dropped from training and split out of val (`val_prior`). The clean window also ends at a reflex (s11 C: a reflex fired inside 44 of 459 sampled `rClean > 0` windows) (A, B, C) | 0 `pos` with `r <= 0` or unattributed; report the `rClean` shares; a neutral row injected changes no loss or score |
| D3 | Flips in training only where the move cannot work (the owner, 12-02, D4): `mp_unaffordable_special`, `louis_armour_hp`, `flute_lift`, `ball_overlap_miss`, `flip_air_invulnerable`, `unblockable_incoming`, `our_guard_broken` back (500/60; 0 pairs shipped in part 2), `downed_enemy_hittable` and `icicle_on_frozen` once their pairs change only the state. Out of training: `enemy_guard_worn`, `our_guard_near_break` (also against G6: a guard-breaking block still takes a tenth), `ground_fire`, `ice_ball_converts_ours`, `force_field_forming`, `standing_field_between`, `incoming_piercing_vs_our_normal`, `punch_back_vs_strong_ball`, `reflect_special_vs_strong_ball`, `burning_enemy_melee`, `ball_into_flame`, `thrown_fall` (s11 C; their clash content goes to D6) | no kept family at 0 pairs; `state_only` and `text_also` counts per family |
| D4 | Fact School, shown build: drop what the menu now prints: `mp_cost` 252, printed `damage` 198, `recall_from_mp` 78, `startup_ticks` 252, `spawn_deadzone` 42, `hp_cost` 6, `hp_threshold` 6, `damage_bands` 4; `guard_cost` 198, `reach_range` 216, `fall_value` once A5/A1 print them; `keys` 252 and `recall_from_keys` 124 unless a use is shown; `price` keeps, with the printed costs in the question (A, B, C). `knocks_down` and `guard_cost` from T1's per-phase records (today the wind is "yes" at every range and the 1000-foot's guard is frame 250's); test wording matches train (s11 C) | the exact dropped list and counts; 0 generator warnings |
| D6 | Clashes (lf2-s10 D10): a training-only consequence head on each option of the live ask, targets from the interaction table (T2); attributable outcome rows plus scripted engine clash outcomes where logs are thin; no winner-action flips; one-change clash pairs as held-out tests on 30-50% of pairings | head trains on held-in pairings; held-out pairs scored before any game |
| D7 | No rule rows (the owner, 12-02, D3): `rule-rows.mjs` output and the exporter's Louis transform rows (`export-r4.mjs:153-156,207`) leave the training data; 1,966 rows today | 0 `cat: rule` rows |
| D8 | Scorer attribution: the 61 negative and 87 zero-length clean windows (sort by applied tick, not ask tick: `score-r4.mjs:102,130`); delayed projectile hits by object owner; MP spent as its own field (B, C; s11 C, D) | fixtures for out-of-order and same-name replies, a reflex interruption, a delayed shot |
| D9 | Probes kept working after the text changes: `fix_probes.py` folded into the builder, `compare.py` reads the picked step's flips (today the last `eval_flips`, `compare.py:22`) with the `state_only`/`text_also` split, `build-probes-r8.mjs` split checks (A, B; s11 C, D) | the probe build passes |
| D10 | Exporter left-overs: the `pair` rows (24 train, 0 val) removed; the rare reweighting capped per tag (`field_standing` is 1,637 of 2,012 rare rows); val and holdout keep the moments `cannotWork` and `ruledOutNotNegative` drop today (63), as blunder rows (s11 C) | counts in the export summary; the summary matches the files (s11 A: 12,936 against 12,839 train) |
| D12 | Build hashes: both source commits, frame tables, split manifests, outputs; source-game isolation across rows, facts, flips and the held-out clash pairings (C; s11 D) | manifest |
| D13 | New facts in place of the rule rows (D3): the hold (15 a punch, 30 the throw, the timer; at our key timing no throw after the 4th punch: engine-proofs H3, `clashes/grab.md`); dizzy (each move's impacts and when the enemy recovers); Louis's transform (below 150 HP, the winds it makes) | each fact against its engine receipt |

## Phase 5: trainer and tests
| # | Item | Check |
|---|---|---|
| E1 | Selection: `val_pos` headline; `prior` apart; `weakest3` on supported attributable slices only (40 rare / 100 core) with denominators (C). In part 2 three `run_*` slices drew most of the gap between students (s11 C: 1.82 of the 2.37 points between plain-shown and the loop) | a fixture with a collapsed family fails |
| E2 | `--held-out` names checked: a name with no dev pairs stops the run (part 2 passed `louis_passive_armour`; the family is `louis_armour_hp`, so nothing was held out: `held_out: {}` in every `select_score`) (s11 C) | a wrong name exits before step 0 |
| E3 | Loop (student 2, `touchup-plan.md`): mean over K=1-4 of the losses + 0.5 Brier on the same examples; K=1 logit parity; fixed-K save and reload; the server's compiled path with a loop checked on val asks (B, C; s11 C) | tiny deterministic inputs; p90 on the laptop |
| E4 | Flip gates: every planned family present (a missing one fails), each supported family gated on state-only joint pass, not only `top_ruled_out` (calc-learned passed at 0% joint on `mp_unaffordable_special`); hard blunders include a transform at 150 HP or more and a block with a broken guard, reported over the asks that offer one (s11 B, C) | collapsed-family and missing-family fixtures fail |
| E5 | The consequence head: per-option `[O]` readout, masked when nothing meets, dropped from the served model; its accuracy logged on held-in and held-out pairings | the saved served model has no head weights |

## Phase 6: records, archive, docs
| # | Item |
|---|---|
| M5 | The sealed result for plain-shown recorded with checkpoint and holdout hashes and exit status (running on Colab r8s; `r4/r8_sealed_finish.sh` brings it home) |
| M9 | `scratch/p2-analyze.py` fixed (special prefix, frame-based melee share, MP 500); corrected numbers in LEDGER |
| C3 | Old scripts to `r4/archive/` after their callers are retired (`overnight-r6.sh` calls `r6_pipeline.sh`; `r8_loop.sh` calls `r8_watch.sh`) (C) |
| C4 | **Done** 12-02: the laptop copy of plain-learned deleted (the owner's yes) |
| F1-F4 | Docs corrected in the lf2-s11 pass (LEDGER, PLAN, CLAUDE.md, AGENTS.md, clashes/, research/); verified in council round 2 |
