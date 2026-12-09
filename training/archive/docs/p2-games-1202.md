# Part 2 game test: plain-shown against r7Y (2026-12-02, overnight)

The owner, 12-02: "pick the winnder and download it and play the game with it overnight and analyze the games".

## The pick
Gates first, then the val score (council lf2-s10 D7); from each student's `r4/models/r8-<arm>-bf16/best_meta.json`
and `slice-report.json`:

| Student | Gates | Score | Val top-1 | Blunders |
|---|---|---:|---:|---:|
| **plain-shown** | pass | **71.6%** | 58.6% | 0.03% |
| calc-shown | pass | 69.8% | 58.5% | 0.13% |
| plain-shown-loop (finished 05:26 on an A100) | pass | 69.2% | 57.2% | 0.03% |
| plain-learned | fails (blunders 2.6%) | 66.5% | 55.0% | 2.6% |
| calc-learned | fails (blunders 3.2%) | 65.1% | 54.1% | 3.2% |

## The series
80 CRAZY games, 40 pairs (20 fixtures twice; each fighter twice as player), each pair the same fixture for both
students. `jev-harness/runs/paired-p2-final.jsonl`, report `runs/paired-p2-final-report.json`
(`node scripts/paired-report.mjs --label p2-final` at jev-harness 1468821, before C2 pinned series), analysis `python -I scratch/p2-analyze.py p2-final`.

| | plain-shown | r7Y |
|---|---:|---:|
| Won | **22 of 40 (55%)** | 10 of 40 (25%) |
| HP dealt a game | 385 | 329 |
| HP taken a game | 389 | 461 |
| Net HP a game | -4 | -131 |

Paired difference (plain-shown minus r7Y, same fixture), 95% interval from resampling whole matchups:
- **net HP a game: +127 (+47 to +204)**
- net HP per 1,000 ticks: +99 (+1 to +186)

Both intervals are above 0. By fighter (mean net HP difference over its 4 pairs): Rudolf +296, Dennis +288,
Davis +234, Louis +195, Freeze +106, Woody +105, Henry +63, Deep +53, Firen -20, John -46.

Caveat: r7Y plays today's harness through its old ("legacy") copy of the asks. It went 13-7 on 11-25 on other
fixtures and an older harness, so the two records are not comparable.

## What changed in play
Corrected after council lf2-s10 round 8 (Seats A and C): the first version counted `run_*` and `punch_held` as
specials, read "HP lost to melee" from the enemy's `doing` on the tick before, and called MP of 400 or more "full".
Counts are action changes in the tick log, not presses or contacts.
- **Specials (`special_*` only):** 21.9% of plain-shown's action changes (731 of 3,337) against 19.2% of r7Y's (686
  of 3,565). Davis's many punch 51 against 10, Louis's transform 18 against 7, Woody's cleg 24 against 5.
- **Pressure:** run attack 152 against 53, dash attack 121; jump back 244 against 449; plain-shown never chose
  jump up or jump over (r7Y jump up 206).
- **MP:** at 500 on 1.9% of alive ticks against 4.5% (Seat A).

## Where both are weak (the touch-up list)
- **Fixtures both lose every time:** Firen v Henry, Firen v John, Freeze v Henry, Woody v Deep, Deep v Davis,
  Dennis v Freeze.
- **Specials never or almost never picked, by either student:**
  - Firen's burning run and explosion (Firen: ball 78, flame 1);
  - Henry's super arrow and 5-arrow volley (only the blastpush, 20);
  - John's force field (1) and biscuit (2);
  - Rudolf's disappear and transform (r7Y transformed once);
  - Freeze's whirlwind (plain-shown 1, r7Y 6). John's biscuit: r7Y 7.
- **HP lost to plain melee:** with the enemy in punch frames 60-73 on the tick before, about 29.5% (plain-shown) and
  31.2% (r7Y) of HP lost (Seat C); a proxy, since a ball can land in the same tick. The first version's 56-61% counted
  every enemy "attacking" tick, specials included. Melee against melee is still a meeting the data does not teach
  (`clashes/coverage-1202.md`).
- **Possible contributors to the rare picks of Firen's run and John's field, beyond the labels:** the student copy strips each melee move's
  description before "It hits N ticks" (`jev-harness/src/state/student.mjs:25` since C1; :106 before), so the shown menu says of
  the burning run only "MP cost 75. It hits 6 ticks after the keys. Damage is 45. A hit sets the enemy on fire...", and
  of the force field "Damage is 40 from the field" with the push's 4-tick timing; and a force field picked from afar
  walks John in first (`src/executor/actions.mjs:473`). Firen could pay for the explosion in only 3 of 816 offers
  (Seat C).

## Fixed during the night
`jev-harness/src/executor/loop.mjs:616`: 22b415f (11-30) removed the block strike and its `strike` variable but left
`controlOf(logged, reflex, strike)`, so every game failed on its first tick (`ReferenceError: strike is not defined`).
No game had run since. Now `controlOf(logged, reflex, false)`; an eslint no-undef pass over `src` and the play scripts
finds nothing else. The series restarted on the same servers (a one-off script at jev-harness 1468821, removed with C2); one Henry v Rudolf
attempt is in the journal as failed, then played.

## Departures from the registered protocol (council lf2-s10 round 8, Seat C)
- The night script locked the challenger from the four finished students while the loop student was still training.
  The loop student's later score (69.2) left the pick unchanged.
- `compile_check.py` ran on 400 asks from the sealed data-r8-shown/holdout.jsonl (deleted 12-04) (it compares compiled and plain
  picks, not labels). Next time it uses val inputs.
- Found after (council lf2-s11): no flip family was held out (`--held-out louis_passive_armour`; the family is
  `louis_armour_hp`, so `held_out: {}` in every score); the score's `weakest3` term sat on prior-heavy `run_*` slices
  (most of the gap between plain-shown and the loop student); the series gave every fixture the same arm order in
  both reps; John's force field was good 3 times in train, not 4, and Firen's burning run 1 of 530 Firen good rows
  (`housekeeping-1202.md` C2, E1, E2).
