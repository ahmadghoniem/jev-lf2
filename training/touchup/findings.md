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
36 and the reflex blocks again: broken at 1044. Idle again ("answer too old"), the reflex blocks at 1056 with the
meter at 36: broken at 1059, idle ("answer invalidated after reflex"). Three breaks in 37 ticks (about 1.2 s). Of
the 52 ticks from 1011 to 1062, the keys were idle on 29, the reflex's on 10 and the model's on 13 (nine of them while
staggered, before the first block). These are thrown stars: before `142c3d6` a thrown block was still raised with a
worn guard (it was only labelled "guard worn"); what changed for them is the lane dodge, which under a worn guard
stepped out of the star's line even when the timing was tight. For melee swings the old rule refused the block.

What changed: before `142c3d6` (12-10) the swing block refused a hit that would break the guard
(`git show 142c3d6 -- src/executor/reflex.mjs`: `Math.max(0, guard - ticks) + bdefend <= GUARD_BREAK` went), and a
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

What changed (read in the code, 12-13): on `d163912` a model answer that arrived during a reflex was kept and used
when the reflex ended if it was at most 250 ms old, and an answer asked after the threat began took the keys from the
reflex (`answerOwns`). Since `f9e748e` (12-06, "one invalidation counter") every reflex tick and every HP loss bumps
an epoch (`src/executor/loop.mjs` `createInvalidationCounter`, `observeReflex`), and an answer asked in an older epoch
is dropped on restore (`loop.mjs` "answer invalidated after reflex"); `answerOwns` was retired. `08afc6d` (12-06)
added the first form of the drop; `7dd30eb` (12-11) kept it as "late answers by age or reflex/hit only".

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
