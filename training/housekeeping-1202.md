# Housekeeping and fixes after part 2 (2026-12-02), version 2

The owner, 12-02: "since the training round right now is done we need to do a thorough housekeeping and fixes so work
on that alongside the council i also don't want the work to be done and then reviewd by the council and they find 5
out of 7 commits with bugs so what's the best idea to handle this".

Version 2 takes in council lf2-s10 round 9 (all three seats reviewed version 1 before any code;
`~/.mngr/council/lf2-s10/round-9/`). Items they added carry the seat letter.

## How the work runs
1. **Expected results before code.** For each item: a failing check or minimal reproducer of the bug, and the
   expected result written down. One seat approves the expected behaviour before coding (C).
2. **Snapshots.** Before the first fix, a pinned snapshot of what the student reads, and after each fix a diff:
   - 300 fixed val moments (never holdout), about 30 per fighter plus LouisEX, every offered option key at least 3
     times; pinned run/tick, arena, target slot, reply lead and renderer commit (A, C).
   - Must include: the weakening shots at each distance band; John at gaps 50 and 250-350 with and without incoming
     balls, weapons and a fire run; Firen as us and as the running enemy; Freeze with Down_punch, Sword, ball,
     whirlwind and the ice sword; dizzy (D9 multi-hit cases), holds at 0-4 punches including Rudolf, block pose 110,
     broken guard 112, ground fire under us, follow-up windows, landing crouch, wake-up, stage edges, both facings,
     two-enemy synthetic arenas (A, C).
   - Snapshot: state, menu keys and order, text, calc fields, source ids; for executor items also key traces, target
     identity and timing; a parallel `enemykit.mjs` dump for all ten fighters (A, C).
   - A snapshot shows what changed; the expected result shows whether it is right (C).
3. **One item per commit**, its check plus: the five harness checks, `eslint no-undef`, and a fast downstream smoke
   (flip builders, `rule-rows.mjs`, `factschool_gen.py` on a small sample), since those parse menu text with regexes
   and audit allowlists (A).
4. **Review before dependent work:** a seat reviews each diff and its passing check before any item that depends on
   it starts (C); the full council reviews at each phase gate and once at the end on pinned commits and an artifact
   manifest, including failed cases.

## Phase 0: baseline
| # | Item | Check |
|---|---|---|
| P0.1 | The snapshot tool and the pinned baseline (above) | reruns byte-identical on an unchanged tree |
| P0.2 | Reproducers for every bug below, failing now | each fails before its fix |
| P0.3 | Sealed inputs guarded at the runner: benchmarks and compile checks read val; `--sealed end` needs a locked checkpoint and bundle digest (C, E2) | mocked runs with no holdout file pass |

## Phase 1: shown only (fail-closed)
| # | Item | Check |
|---|---|---|
| C1 | `student.mjs`: one copy, shown (the owner: "just switch to our proven shown"); `SAID` and `withoutSaid` stay (the shown text's cuts and the flip audits need them; muse N10). `vela_server.py:224` and `play.mjs:76-84` stop synthesising `legacy`: the model's config and `/health` must say `numbers: shown`, or play refuses (B, C) | mocked health replies: missing, malformed, learned, wrong model, wrong variant all refused; plain-shown accepted |
| C2 | `p2-games.sh`, `paired-series.mjs`, `paired-report.mjs`: two explicit shown arms, no r7Y default or baseline bypass; per series pin both models, renderer and fixtures; reverse each fixture's order in rep 2; the report fails unless all 40 pairs are valid (C) | mocked interrupted and resumed series |
| C5 | `train_r4.py` r4-r7 options (`SHORT`, `ALWAYS`, `LEARNED`, `student_text`, `--strip-short`, `--strip-taught`, `--drop-text`, `--drop-list`, `--price-out`, `--select-lean`, `--names`, `recall_test`, `price_test`, `best_legacy`) and the unused `lookup` head in `vela3_encoder.py:192-198,287-300` removed (A, B) | `rg` shows no caller; plain-shown `--eval-only` on val unchanged |
| C6 | Shown-only build and checker: `rebuild-r8.sh`, `overnight-r8.sh`, `r8/check_r8.py`, `build-probes-r8.mjs` (A, C) | a dry build of one copy |

r7Y stays on disk; with `legacy` gone it can no longer be served by the harness (the owner, 12-02: remove the
crutches). Its past manifests and reports stay.

## Phase 2: one engine table (the base for the text)
| # | Item | Check |
|---|---|---|
| T1 | `src/lf2data/profile.mjs`: per-hit and per-spawn records (tick from the keys, damage, fall, guard cost, kind, box) for every move; `clashOf` without the column mother's box-less frames (S1, open-issues #11); box-less spawn frames and the biscuit's speed (frames 40-42 dvx 0) (A) | every move against `framechain.py`: biscuit spawn +10, live at 44; Louis's blastpush six box-less ticks; Henry's wind live at spawn (C) |
| T2 | The interaction table from `clashes/engine-proofs.md` (balls, weapons, field, column, fire, melee trades), each row with its rule and receipt, both orders | `pxq.py --doc clashes/engine-proofs.md`; every row cites a rule |

## Phase 3: text and executor (each pair lands together)
| # | Item | Check |
|---|---|---|
| A1 | Remove only the cuts at `student.mjs:103` (reach) and `:106` (each melee move's opening description) and the `dash_attack` patch at `:133`; the hold's worked totals (`:107-108`) go at their source in `options.mjs`, not unmasked (A, C) | burning run, force field and melee specials regain their first sentence and reach; no "5th punch ends the hold" or "deal N in all"; no doubled knock-down lines; same option keys |
| A2+B1 | Force field: the push (4 ticks, 20, fall 20) and the field forming (12 ticks, 40, fall 70, guard 0) as two events; remove "closing in first" (`options.mjs:439`); the executor casts where John stands with no approach keys, and the text says whether the field will stand in the incoming path before contact (A, B, C) | check-motion at gaps 260 and 340: zero walk-in ticks; a ball crossing before the field forms is unaffected; re-enable the John probe rows |
| A3 | Per-projectile phases, not one falloff rule: winds change damage and fall by tick; Dennis's chaser 65 for 3 ticks then 40, fall 70 throughout; Rudolf's star 25 for 2 ticks then 22, fall 20 (C) | both sides of each change, at expiry, off-line; "staggers", not "knocks down", where fall <= 60 on a fresh enemy (A) |
| A4+D5 | Multi-hit moves: per-impact damage, fall and tick (possible impacts, if contact holds); the dizzy rule rows use the same values (B, C) | Davis 25x4 at ticks 2/9/18/29; Louis's 1000-foot deadline between impacts; `rule-rows.mjs` reads the new format with no 0/null fallbacks |
| A5 | Guard cost per hit, including 0, and the sum for multi-hit moves against 30 and 60; a blocked hit that breaks the guard still chips (B, C) | guard at 30 and 31, hit cost 60 and 61, front and rear; `enemy_guard_worn` and `our_guard_near_break` pools keep their size |
| A6 | Timings from the keys: spawn, first damaging box, contact (C) | all ten fighters' projectiles against `framechain.py` |
| A7 | The fire run: a contact window with its condition ("if it holds the line; steering changes it"), not "0 ticks"; `takes_effect_in` agrees; the point-blank block reflex unchanged (A, B, C) | gap 250 with Firen in frame 257; check-dodge and check-motion still block point-blank swings and runs |
| A8 | Text from the interaction table: breaker v breaker and piercing v piercing both stop; the column is not a ball-breaker; the field's exceptions (Deep's ball and the super arrow vanish); the ice ball flies on after turning a ball (#13); ground fire is blocked, +3 guard a touch (#18); Louis's blastpush also blows behind him (#16) (A) | each sentence matches its table row; `factschool_gen.py` regexes unbroken |
| A9+M8 | Five arrows and five shuriken: say they fire a fan of 5 and its spread; the state carries the number of live enemies (B, A) | one enemy, two in the fan, two lined up, a second outside it; the move stays offered with one enemy |
| B2 | Steering and the held-loop stop follow the chosen target's slot, not `threats[0]` (`loop.mjs:913-946`) (C) | two enemies swapping order mid-move for the run, dash sword, c_foot, fly crash; no steering key when the slot is gone |
| B3 | Follow-up windows: keep each opening of the same link, with distinct names; the menu and dispatch resolve by window, not by name (`frames.mjs:384-426`, `options.mjs:1736`, `actions.mjs:545-551`) (A, C) | the reproducer `a>30` on frames 10-11 and 13-14 gives two windows; Deep 275->276 and Woody's teleports unchanged |
| B4 | `reflex.mjs:512` no `fire_step` while blocking (open-issues #19; the owner 11-27: "we need this fixed") (A) | ground-fire-in-block-pose case |
| B5 | Freeze's held ice sword uses its swing frames for timing (#15) (A) | check-reach case |
| B6 | Falling and landing parity: hit kinds 10/11, fall 40/41, height at contact; landing asked offline exactly as live (frames 210, 212, 215, jump attacks, specials) (C) | parity fixtures |

## Phase 4: data rebuild (Instabox, after phase 3)
| # | Item | Check |
|---|---|---|
| D1 | `defend` never pushed down except with a recorded contact reason (broken guard, unblockable) (A) | 0 of the 266 train and 85 val rows left without a reason |
| D2+E1 | Labels: `pos` needs an attributed outcome (the chosen move's keys or object, its target, contact), not only `r > 0`; `rClean <= 0` passive credit gated; `prior` dropped from training and split out of val (`val_prior`) (A, B, C) | 0 `pos` with `r <= 0` or unattributed; report the `rClean` shares; a neutral row injected changes no loss or score |
| D3 | Production flips: broken guard back (500/60, the pose outlasting the reply), Louis's armour and flame dev pairs; flip audits updated for the new text (A, C) | no family at 0 pairs; `state_only` and `text_also` counts per family |
| D4 | Fact School, shown build: drop what the menu now prints: `mp_cost` 252, printed `damage` 198, `recall_from_mp` 78, `startup_ticks` 252, `spawn_deadzone` 42, `hp_cost` 6, `hp_threshold` 6, `damage_bands` 4; `guard_cost` 198, `reach_range` 216, `fall_value` once A5/A1 print them; `keys` 252 and `recall_from_keys` 124 unless a use is shown; `price` keeps, with the printed costs in the question (A, B, C) | the exact dropped list and counts; 0 generator warnings |
| D7 | Rudolf's hold: `turn_into_held` allowed, not trained against (`rule-rows.mjs:233-243`) (A, B) | Rudolf hold rows |
| D8 | Scorer attribution: the 61 negative clean windows; ask order versus applied order; delayed projectile hits by object owner; MP spent as its own field (B, C) | fixtures; at least recorded if not fixed |
| D9 | Probes kept working after the text changes: `fix_probes.py`, `compare.py` (with the `state_only`/`text_also` split), `build-probes-r8.mjs` split checks (A, B) | the probe build passes |
| D12 | Build hashes: both source commits, frame tables, split manifests, outputs; source-game isolation across rows, rules, facts, flips (C) | manifest |
| D6 | Clashes (D10 closed, round 10): a training-only consequence head on each option of the live ask, targets from the interaction table (T2); attributable outcome rows plus scripted engine clash outcomes where logs are thin; no winner-action flips; one-change clash pairs as held-out tests on 30-50% of pairings | head trains on held-in pairings; held-out pairs scored before any game |

## Phase 5: trainer and tests
| # | Item | Check |
|---|---|---|
| E1 | Selection: `val_pos` headline; `prior` apart; `weakest3` on supported slices only (40 rare / 100 core) with denominators (C) | a fixture with a collapsed family fails |
| E3 | Loop: mean CE + 0.5 Brier over K=1-4 on the same examples; K=1 logit parity; fixed-K save and reload. The matched retest itself (same start, 300 updates, two seeds, +1.5 pp multi-fact, p90 <= 100 ms) is a separate run (B, C) | tiny deterministic inputs |

## Phase 6: records, archive, docs
| # | Item |
|---|---|
| M5 | The sealed result for plain-shown recorded with checkpoint and holdout hashes and exit status (running on Colab) |
| M9 | `scratch/p2-analyze.py` fixed (special prefix, frame-based melee share, MP 500); corrected numbers in LEDGER |
| C3 | Old scripts to `r4/archive/` after their callers are retired (`overnight-r6.sh` calls `r6_pipeline.sh`; `r8_loop.sh` calls `r8_watch.sh`) (C) |
| C4 | The laptop copy of plain-learned (730 MB, on Drive): delete only with the owner's go |
| F1-F4 | LEDGER, PLAN, CLAUDE.md (compile_check on val), open-issues closed with receipts |
