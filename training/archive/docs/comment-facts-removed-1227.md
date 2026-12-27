# Constants taken out of `training/reference/comment-facts.md` on 12-27: none of them is in the code any more

- **`JUMP_BACK_X = 120`** (`jev-harness/src/state/options.mjs`): melee-hits-taken scan (62 games): 68% of Henry's HP loss occurred within 120.
- **`JUMP_AIR_TICKS = 24`** (`jev-harness/src/state/options.mjs` `leapText`): `scratch/enemy-jumps.mjs` (44 plain jumps since 2026-10-05: 23 Rudolf, 16 Davis, 5 Freeze).
- **`ROLL_DZ = 30`** (`jev-harness/src/executor/actions.mjs`): Steered roll measured z 323 -> 352 and 359 -> 388 (29 units) vs 0 unsteered.
- **`VIEW_HALF = 397`, `ON_SCREEN_MARGIN = 30`** (`jev-harness/src/state/arena.mjs`): `px.js` `GLOBAL_ZOOM_WIDTH=794` (`794 / 2 = 397`); verified against 2026-09-23 off-screen notes (398+ away) and 2026-09-29T17-41-03 tick 233 (edge clamping).
