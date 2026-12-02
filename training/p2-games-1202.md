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
(`node scripts/paired-report.mjs --label p2-final`), analysis `python -I scratch/p2-analyze.py p2-final`.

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
- **Specials:** 29% of plain-shown's picks against 21% of r7Y's. Davis's many punch 51 against 10, Louis's transform
  18 against 7, Woody's cleg 24 against 5.
- **Pressure:** run attack 152 against 53, dash attack 121; jump back 244 against 449, jump up rarely (r7Y 206).
- **MP:** full MP on 6% of alive ticks against 10%.

## Where both are weak (the touch-up list)
- **Fixtures both lose every time:** Firen v Henry, Firen v John, Freeze v Henry, Woody v Deep, Deep v Davis,
  Dennis v Freeze.
- **Specials never or almost never picked, by either student:**
  - Firen's burning run and explosion (Firen: ball 78, flame 1);
  - Henry's super arrow and 5-arrow volley (only the blastpush, 20);
  - John's force field (1) and biscuit (2);
  - Rudolf's disappear and transform;
  - Freeze's whirlwind (1).
- **Most HP is lost to plain melee** (punch combos, frames 60-73): about 56-61% of HP lost for both students came
  while the enemy was attacking. That is the melee-against-melee meeting the data does not teach
  (`clashes/coverage-1202.md`).

## Fixed during the night
`jev-harness/src/executor/loop.mjs:1035`: 22b415f (11-30) removed the block strike and its `strike` variable but left
`controlOf(logged, reflex, strike)`, so every game failed on its first tick (`ReferenceError: strike is not defined`).
No game had run since. Now `controlOf(logged, reflex, false)`; an eslint no-undef pass over `src` and the play scripts
finds nothing else. The series restarted on the same servers (`scripts/p2-series-only.sh`); one Henry v Rudolf
attempt is in the journal as failed, then played.
