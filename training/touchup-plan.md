# The touch-up run: two students (2026-12-02)

This file holds only the order of work, the two recipes and the bar. Every detail lives in the doc named beside it;
if a detail here and its owner disagree, the owner is right and this file is fixed.

The owner, 12-02: "i don't want to train 4 models tbh iwant 2 so settle this with the council get the council to go
through all of what's needed and do that in writing in a md file referencing other docs so not everything would be
written into one md and so there won't be duplicates". Founding intent (9e623e2a:281, 11-21): "it would make
decisions on its own, not that we would give it optimal answers".

## 1. Decisions (council lf2-s11 round 1 and the owner's answers; log: `~/.mngr/council/lf2-s11/disputes.md`)
| | Decision | Owner's words |
|---|---|---|
| D1 | Two students: plain + consequence head, looped + consequence head | "that's the call"; "i'd want the head added yes" |
| D2 | Both from base vela3-fast, not from plain-shown | "i'd start from scratch" |
| D3 | No rule rows: dizzy, the hold and Louis's transform become facts | dizzy: "we can teach it as a fact or smth and let the model handle it"; transform: "this one clearly has to go"; hold: "agreed" to facts only |
| D4 | Flips in training only where a move cannot work; the 12 clash and tactical families leave training | "go with what most seats agree on" |
| D5 | The better student plays 40 pairs against plain-shown | "agreed" |
| D6 | Five arrows and five shuriken: fan and spread in the text; teaching waits for two-enemy games | "Text only, test later" |
| — | The enemy kit's "Any punch or kick of its sends a normal ball of yours back at you" goes | "it should be removed" |
| — | Shown copy only; r7Y stays on disk and is not an arm | "just switch to our proven shown" |

## 2. The two students (owned here)
Same data, rows, order, seed (0) and optimizer updates for both:
- **Start:** base vela3-fast. 1,200 steps, batch 32, token budget 16,384, warmup 60, cosine 8e-6 to 8e-7 (backbone),
  2e-4 to 2e-5 (heads), eval every 150, no extension, `--sealed off`. Part 2's schedule (`r4/colab_r8.sh:10-11`).
- **Action loss:** cross-entropy on attributable good moments only (housekeeping D2); push-down only on verified
  failures (D1); no `prior` rows; no rule rows; no winner-action flips.
- **Flips:** the can't-work families only (housekeeping D3), 12 a step at 0.5.
- **Fact School:** the shown build with the printed numbers dropped and the new facts added (housekeeping D4, D13),
  schedule 0:20:0.75 then 700:10:0.35.
- **Consequence head:** training only, dropped from the served model. For each offered option, from its `[O]` vector
  on the live ask, the class of what happens when it meets the enemy's move or object, and what happens to us
  (housekeeping D6). Masked when nothing meets. Weight 0.5. 30-50% of clash pairings held out of every training
  signal and kept as tests.
- **Student 1, plain:** no loop.
- **Student 2, looped:** layers 9-17 looped with the damped update, each step's loss the mean over K = 1, 2, 3, 4 of
  (the losses above + 0.5 x Brier) on the same rows; served at a fixed K = 2 (K = 3 if it meets the speed bar); K = 1
  equals the plain forward pass (housekeeping E3; background `research/vela-addons.md`).

Loss weights are proposals until council round 2 confirms them; they are locked before the run.

## 3. The bar (locked before the run)
- **Gates for either student:** hard blunders under 1% (the expanded set, housekeeping E4); every can't-work family
  present, each at state-only joint pass 0.70 or more, mean 0.85 or more; the head 85% or more on held-in pairings.
- **Against plain-shown (eval-only on the rebuilt val, the no-head, no-loop reference):** better on held-out clash
  pairs and the multi-fact probes, and no slice drop over 2 points on supported core slices (40 rare, 100 core).
- **Loop over plain:** at least +1.5 points on held-out clash pairs and multi-fact probes, paired 95% interval above
  zero, and compiled p90 at 100 ms or less on the laptop on val asks. Otherwise the plain student.
- **Games:** the chosen student against plain-shown, 40 pairs CRAZY, the second rep in reversed order (housekeeping
  C2). Promoted if the paired net HP's lower 95% bound is above zero and it wins at least as many; the six fixtures
  both part 2 students lost reported on their own (`p2-games-1202.md`). If neither student clears the offline bar,
  plain-shown stays.
- **Sealed holdout:** read once, on the chosen student, after it is locked.

## 4. Before any GPU run, in order
| # | Step | Owner of the detail | Verified by |
|---|---|---|---|
| 1 | Docs corrected (this pass) | the docs themselves; `check-docs.mjs` clean | council round 2 |
| 2 | Phase 0: snapshot (done), reproducers, sealed-input guard | `housekeeping-1202.md` | one seat per item |
| 3 | Phase 1: game-test scripts, trainer clean-up, shown-only builds | `housekeeping-1202.md` | one seat per item |
| 4 | Phase 2: the engine table (per-hit records, interactions) | `housekeeping-1202.md`, `clashes/engine-proofs.md` | `pxq.py --doc`, `framechain.py`; one seat |
| 5 | Phase 3: text and keys | `housekeeping-1202.md` | snapshot diff plus expected results; one seat; council at the gate |
| 6 | Phase 4: data rebuild on Instabox | `housekeeping-1202.md` | the audit counts; council at the gate |
| 7 | Phase 5: trainer (head, loop, gates, selection) | `housekeeping-1202.md` | unit tests; two seats |
| 8 | 20-step smoke run of both students on Colab: save, reload, config says shown, no head in the served model | `r4/` run script | chair |
| 9 | Lock: both commits, data digest, the bar above | this file | council go/no-go |

Then: the run on Colab, the offline verdict, the sealed read, the laptop speed check on val, the games.
