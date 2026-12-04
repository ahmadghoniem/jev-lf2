# The touch-up run: two students (2026-12-02)

This file holds only the order of work, the two recipes and the bar. Every detail lives in the doc named beside it;
if a detail here and its owner disagree, the owner is right and this file is fixed.

The owner, 12-02: "i don't want to train 4 models tbh iwant 2 so settle this with the council get the council to go
through all of what's needed and do that in writing in a md file referencing other docs so not everything would be
written into one md and so there won't be duplicates". Founding intent (9e623e2a:281, 11-21): "it would make
decisions on its own, not that we would give it optimal answers".

## 1. Decisions (council lf2-s11 and the owner's answers; log: `~/.mngr/council/lf2-s11/disputes.md`)
| | Decision | Owner's words |
|---|---|---|
| D1 | Two students: plain + consequence head, looped + consequence head | "that's the call"; "i'd want the head added yes" |
| D2 | Both from base vela3-fast, not from plain-shown | "i'd start from scratch" |
| D3 | No rule rows: dizzy, the hold and Louis's transform become facts | dizzy: "we can teach it as a fact or smth and let the model handle it"; transform: "this one clearly has to go"; hold: "agreed" to facts only |
| D4 | Flips in training only where a move cannot work; the 12 clash and tactical families leave training | "go with what most seats agree on" |
| D5 | The better student plays 40 pairs against plain-shown | "agreed" |
| D6 | Five arrows and five shuriken: fan and spread in the text; teaching waits for two-enemy games | "Text only, test later" |
| — | The enemy kit's fist line goes; our melee specials' "sends a normal ball back" stays (housekeeping A10) | "i'd remove it"; "yes i want this" |
| — | No push-down rows; the head weighs as much as the good-move rows (housekeeping D1) | "i wanted to move away from spoon feeding" |
| — | Shown copy only; r7Y stays on disk and is not an arm | "just switch to our proven shown" |
| — | Good-move rows are attacks that dealt enemy HP themselves, nothing else: 1,929 rows on part 2's logs (part 2: 12,839); no credit for a block, jump back, roll or wait, which the flips, the head and the facts teach (12-02, offered a stratum-matched defensive credit of about 1,740 rows) | chose "Strict, attacks only" |
| — | The phase 4 data build runs on the laptop: the r8 build took 2.5 minutes there (`archive/data-receipts-2026-12-04/data-r8-shown/rebuild-r8.log`) and the scorer 30 seconds | "we can build the data locally if it woudl be faster" |

## 2. The two students (owned here; locked in council lf2-s11 round 2)
Same data, rows, order, seed (0) and optimizer updates for both; both log the sampled row and pair ids.
- **Start:** base vela3-fast. 1,200 steps, batch 32, token budget 16,384, warmup 60, cosine 8e-6 to 8e-7 (backbone),
  2e-4 to 2e-5 (heads), eval every 150, resumable save every 300, no extension, sealed files absent. Part 2's schedule
  (`git show c70f47e:r4/colab_r8.sh`, lines 10-11), kept because it is the one that produced the champion.
- **Action loss, weight 1.0:** cross-entropy on attributable good moments only (housekeeping D2); no push-down rows
  (the owner, 12-02: "move away from spoon feeding"; of part 2's 2,440 push-down rows, 1,119 had `rClean >= 0`, a
  net trade of zero or better before the next move, and 277 had `r >= 0`; round 4 recounted), so the only "cannot
  work" signal is the flips; no `prior` rows, no rule rows, no winner-action flips. Plus **0.5 x Brier on the action
  probabilities of good moments, in both students** (never on push-down or flip rows), so the loop comparison is not
  also a calibration comparison.
- **Flips:** the can't-work families only (housekeeping D3), 12 a step at 0.5 (part 2's; already on their own
  denominator). **Fact School:** the shown build (housekeeping D4, D13), 20 a step then 10 from step 700, on its own
  denominator (E7) at the weight that keeps part 2's share of the loss: part 2 pooled it with the fight rows, so 0.75
  and 0.35 acted as about 0.40 and 0.10 (Seat C, round 3); E7 measures the exact values before the lock.
- **Consequence head, weight 1.0** (raised from 0.5 when the push-down rows went; locked in round 4): training only,
  removed from the served model. It describes what happens; it does not mark a move as bad. Classes, masking and
  sources: housekeeping D6. Its loss averages the known parts within each option, then the labelled options of an ask,
  then the asks with any target, so a long menu or several readouts do not outweigh the action loss. It trains on its
  own sample each step (at least 8 asks with targets: attributable logs of any outcome and the scripted clashes, at
  action weight 0), so the 32 good-move rows are not diluted. The smoke run reports its coverage and each loss's
  gradient norm. Each loss source has its own denominator (housekeeping E7).
- **Student 1, plain:** no loop.
- **Student 2, looped:** layers 9-17 with the damped update (`vela3_encoder.py:38-40`); every loss above is the mean
  over K = 1, 2, 3, 4 on the same rows (layers 0-8 computed once). If the smoke run shows that does not fit the card or
  the time, flips and Fact School run once at K = 2 instead, decided at step 8 below, before training. **Served at
  K = 2, fixed now.** K = 1 equals one pass through the block (a plumbing check, housekeeping E3); it is not the plain
  student.

## 3. The bar (locked before the run)
**Measured first, before training:** plain-shown and base vela3-fast, eval-only, on the rebuilt val, the held-out clash
pairs and the multi-fact probes. Plain-shown never read the restored melee sentences, so its numbers are a reference on
new text, not a step 0.

**Gates for either student:**
- Hard blunders (an unpaid special, Louis's transform at 150 HP or more, a block with a broken guard) under 1%, counted
  over the asks that offer one, at least 300 such asks, per-type counts reported (housekeeping E4).
- Every can't-work family present with at least 40 state-only dev pairs; in each, state-only joint pass 0.70 or more and
  `top_ruled_out` 0.08 or less; family mean 0.85 or more.
- The head: balanced accuracy, over classes with 10 or more examples, 0.90 or more on held-in dev examples; on held-out
  groups at least 0.70 and 15 points over the majority-class baseline on the same scale (reported per class).

**The two scores (higher is better, both read from ordinary picks, so plain-shown takes them too; housekeeping D9):**
- *Clash score:* 1 minus the verified failure rate on a fixed set of held-out clash asks (the val half): a failure is a
  pick the engine says cannot work or loses the meeting, never "did not pick this special". Every offered option on a
  scored ask, wait, defend and evasions included, has its consequence verified; asks where any is unverified are
  dropped before any model runs. The denominator and a wait-only baseline are published.
- *Multi-fact score:* the same, on the probes whose answer needs two or more facts at once.

**Checkpoint pick (eligible checkpoints only):** the equal mean of the two scores; `val_pos` breaks ties.

**Against plain-shown:** better on both scores, and no drop over 2 points on supported slices (30 rows or more) of
options whose text did not change (movement, wait, defend).

**Which student goes on (round 3, Seat D):** first the gates and the bar against plain-shown, for each student. If both
pass: the looped one only if it is at least 1.5 points better on the mean of the two scores, paired 95% interval above
zero (resampled by clash group and source game), better on each, and its compiled p90 is 100 ms or less on the laptop's
real server path for full requests on a pinned val sample at K = 2; otherwise the plain one. If only one passes and
serves within the speed bar, that one. If no student passes both the quality bar and the speed bar (including when the only one that passes quality fails
speed), plain-shown stays and no games are played.

**Games:** the chosen student against plain-shown, 40 pairs CRAZY, the second rep reversed (housekeeping C2). Promoted
if the paired net HP's lower 95% bound is above zero and it wins at least as many; the six fixtures both part 2
students lost reported on their own (`p2-games-1202.md`).

## 4. Before any GPU run, in order
| # | Step | Owner of the detail | Verified by |
|---|---|---|---|
| 1 | Docs corrected | the docs themselves; `check-docs.mjs` clean | council |
| 2 | Phase 0: snapshot (done), reproducers, sealed-input guard | `housekeeping-1202.md` | one seat per item |
| 3 | Phase 1: game-test scripts, trainer clean-up, shown-only builds, GPU scripts | `housekeeping-1202.md` | one seat per item |
| 4 | Phase 2: the engine table, and the scripted engine clashes for the pairings it marks unsettled or thin | `housekeeping-1202.md` T1, T2, T3; `clashes/engine-proofs.md` | `pxq.py --doc`, frame data; one seat |
| 5 | Phase 3: text and keys, and the execution receipts in the tick logs (B8); then plain-shown on the new text (blunders under 1%) | `housekeeping-1202.md` | snapshot diff plus expected results; council at the gate |
| 6 | The held-out clash pairings frozen and hashed, before any training signal is built | `housekeeping-1202.md` D6, D12 | two seats |
| 7 | Phase 4: data rebuild on the laptop (the owner, 12-02), with the audit counts | `housekeeping-1202.md` | two seats; council at the gate |
| 8 | Phase 5: trainer (head, loop, gates, pick); the reference numbers of section 3; a dummy looped model compiled on the laptop on val asks; a 20-step smoke of both students on Colab: save, resume, reload at K = 2, no head in the served model, time and memory at all four depths | `housekeeping-1202.md` E1-E7 | two seats |
| 9 | Lock: both commits, data digest, the numbers above | this file | council go/no-go |

Then: the run on Colab, the offline verdict on val, the laptop speed check, the locked choice, the sealed holdout read
once on it, then the games.
