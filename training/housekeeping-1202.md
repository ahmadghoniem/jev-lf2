# Housekeeping and fixes after part 2 (2026-12-02)

The owner, 12-02: "since the training round right now is done we need to do a thorough housekeeping and fixes so work
on that alongside the council i also don't want the work to be done and then reviewd by the council and they find 5
out of 7 commits with bugs so what's the best idea to handle this".

## How the work runs, so the council finds problems before the code, not after
1. **This list first, reviewed before any code** (council lf2-s10 round 9). Every item has the file, what is wrong,
   and the check that proves it is fixed, written as an expected result. The seats fix the list, not commits.
2. **A before/after snapshot of what the student reads.** Before the first fix: render the asks of a fixed sample of
   moments (`snapshot`: 300 moments over all ten fighters, every menu option, from val games) to a file. After each
   fix, render again and diff. The diff must show only the change the item names; anything else is a bug caught at
   once. The same for Fact School and flip builders on a fixed seed.
3. **One item, one commit**, with its check and the existing checks passing (`check-options`, `check-motion`,
   `check-reach`, `check-dodge`, `check-punch-back`, the snapshot diff).
4. **A seat reviews every 2-3 commits** while the next ones are written (the fast seat; a finding stops the line), and
   the full council reviews the whole frozen set once at the end, against this list.

## The list

### A. Text the student reads (harness, `jev-harness/src/state/`)
| # | What is wrong | Fix | Check (expected) |
|---|---|---|---|
| A1 | `student.mjs:106` (old `LEARNED` list, every copy) strips each melee move's opening description before "It hits N ticks" (burning run, force field, melee specials' reach) | Shown keeps the description; the list applies to nothing once `learned` and `legacy` go | snapshot: burning run says it runs at the enemy and leaves fire; field and melee options regain their first sentence; nothing else changes |
| A2 | Force field: one timing line mixes the push (4 ticks, fall 20) and the field (12 ticks, 40, fall 70) | Two sentences: the push, then the field forming | snapshot on John's rows; engine-proofs F1-F4 |
| A3 | Weakening shots (winds, Dennis's chaser, Rudolf's star): damage now but no knock-down or stagger at this distance; the star says "same at any distance" | Damage and fall at the enemy's distance from the per-tick table | snapshot; engine-proofs "Hits that change" |
| A4 | Multi-hit moves: full-chain damage credited at first contact (D9) | Per-hit damage and the tick of each hit | snapshot; D9 probe rows |
| A5 | Guard cost printed only when peers differ | Every option: guard cost, or "goes through a block" over 60 | snapshot |
| A6 | Biscuit and blastpush timings leave out their box-less start frames | Timing from the first frame with a hit box | `framechain.py` per move |
| A7 | The fire run shows "the swing lands in 0 ticks" for the whole run | Show the run's contact timing | snapshot on Firen runs |
| A8 | Counter text never mentions the fire run; clash sentences wrong for breaker v breaker, piercing v piercing, the ice column's "Ball-breaker", the field's "sent back" | From one interaction table built from `clashes/engine-proofs.md` | snapshot; each clash row has an engine receipt |
| A9 | Five arrows / five shuriken: nothing says how many enemies the spread covers | Enemies inside the spread now | snapshot on 2-enemy arenas |

### B. The executor (`jev-harness/src/executor/`)
| # | What is wrong | Fix | Check |
|---|---|---|---|
| B1 | A force field picked from afar walks John in first (`actions.mjs:934-943`) | Cast where John stands | check-motion case |
| B2 | Lane steering can retarget onto another enemy mid-move (`loop.mjs:913`) | Steer to the chosen target only | check-motion case |
| B3 | `nextWindow` collapses a second opening of the same link | Keep each window | check-options case |

### C. r7Y's crutches and old code
| # | What | Check |
|---|---|---|
| C1 | `STUDENT_NUMBERS` `legacy` (default) and `learned`: remove; `shown` is the only copy; the server must report `numbers: shown` or play refuses | play.mjs refuses a model without it; r8 students load |
| C2 | r7Y baseline exception in `play.mjs`, the r7Y arm in `p2-games.sh`, `paired-series.mjs`, `paired-report.mjs` defaults | the paired scripts take any two current models |
| C3 | Old pipeline scripts `r4/colab_r4*.sh`..`colab_r7.sh`, `r4_pipeline.sh`..`r6_pipeline.sh`, `drive_copy_r6.sh`, the r8 night helpers: move to `r4/archive/` with a README line each | nothing imports them (`rg`) |
| C4 | r7Y and the r4-r6 report folders stay on disk (owner); `r8-plain-learned-bf16` weights (730 MB) leave the laptop (on Drive) | `rclone check` before delete |

### D. Data builders (`neon-plan/`)
| # | What | Check |
|---|---|---|
| D1 | `export-r4.mjs:181` pushes `defend` down against its own docstring (266 rows) | 0 `defend` unlike rows except broken guard / unblockable |
| D2 | `prior` rows: no imitation weight; `pos` requires `r > 0` | export summary counts; no `pos` row with `r <= 0` |
| D3 | `our_guard_broken` flips dropped to 0 (audit) and the `louis_passive_armour`, `ball_into_flame` dev flips dropped | 500 train / 60 dev pairs, the audit passes |
| D4 | Fact School: drop `mp_cost`, the printed `damage` subset and `recall_from_mp` from the shown build; `price` uses printed costs | kind counts |
| D5 | D9 per-hit dizzy window in `rule-rows.mjs` | the 76 D9 rows re-scored by hits that land in time |
| D6 | Clash facts and pairs from the interaction table (shape set by D10, the owner's decision) | probes on val |

### E. Trainer and tests
| # | What | Check |
|---|---|---|
| E1 | Selection and reports: `val_pos` headline, `prior` reported apart, `weakest3` not over thin movement slices | log fields |
| E2 | compile_check and any benchmark on val inputs, never `holdout.jsonl` | CLAUDE.md line updated |
| E3 | Loop: optional joint loss over K with Brier (RELOAD) | K=1 parity, unit run on 3 steps |

### F. Docs
| # | What |
|---|---|
| F1 | LEDGER: part 2 results, the five students, the games, the label findings, the bugs above |
| F2 | PLAN: part 2 closed; the touch-up round's design |
| F3 | CLAUDE.md: compile_check path (data-r6-calc/holdout is a val copy; use data-r8-shown/val.jsonl), shown only |
| F4 | `clashes/open-issues.md`: close what the list fixes |

Order: C1-C2 and A1 first (they change every ask), then A2-A9, B, D, E, F. The touch-up training waits for all of it.
