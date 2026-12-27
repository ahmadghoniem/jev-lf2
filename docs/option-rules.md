# Option rules

Each model ask is offered a menu of options built by `buildOptions` (`src/state/options.mjs`)
and filtered by `offer` (`src/executor/policies.mjs`). Each option left off is written on the
judgement row as `withheld: [{option, rule, because}]`, and the tests behind the menu as `gates`.
`scripts/review-clips.mjs` prints both under each ask. This file explains the rule ids.

Distances are game pixels; `nearest` is the x gap to the nearest foe. 30 ticks a second.

## Gates

| gate | meaning |
|---|---|
| mp | our MP at the ask |
| cheapestRangedMp | MP cost of our cheapest ranged move (null: none) |
| canShoot | we can hit from range now: our plain attack is ranged, or mp >= cheapestRangedMp (`canShoot`, `src/executor/reflex.mjs`) |
| upperHand | the foe is reeling, dizzy, falling or helpless (`upperHand`, `reflex.mjs`) |
| enemyDoing | the foe's state as the harness reads it |
| air | we are off the ground, and which menu that gives: `jump`, `jump_landing` (touchdown is near) or `flip` |
| nearest | x gap to the nearest foe |
| threatened | a foe swing or projectile can reach us within 12 ticks (0.4 s) |
| weaponInbound | a thrown weapon is flying at us |
| targetDown | the foe cannot be hit now (lying, getting up, out of play) |
| runWindow | the foe is in a state with a known end that leaves it open (reeling with a known end, broken guard, caught, frozen, drinking, burning, casting) |

## Rules

| rule | options | withheld when |
|---|---|---|
| targetDown | melee, shots, lift, grab | speed filter (about 10 options hidden in 19% of asks): the foe lies knocked down, or the attack arrives before `hittable_in_ticks` during get-up/thaw blink (`src/state/options.mjs:112-119`; since 12-05 not for a foe in a jump; teleport stays offered) |
| executor | any | the executor has no plan to carry it out from here (`executableOptions`, `planAction`) |
| oneVsOne | a move that acts only on a teammate (Woody's teleport to an ally, as a special or a follow-up; John's heal orb, 12-15) | always: games are one-on-one only (the owner, 12-14: "i'd drop the ally related matters"); `ALLY_ONLY` in `src/state/options.mjs` |

`jump_attack` is offered for every fighter under that one name (Henry's is his air arrow, a shot), at an enemy in the air too. Only `targetDown`, `executor` and `oneVsOne` withhold options (all older judgement/legality rules, including `room`, were removed; retreats stay on the menu with their room need in the text).

Some moments have a menu of their own, with no `withheld` row for what is missing: a drain move (carry on or stop only), a hold, a fall, a flip, a jump
and its landing (`offer`, `src/executor/policies.mjs`). While we are held or frozen nothing is asked at all.

The plain run toward an enemy stays on the menu at close range and at the stage edge (12-12). The stage edge and walls
stop travel. The executor types the chosen attack at any reach (including when the enemy is off camera), and steps onto the enemy's line first when a punch, shot, ranged jump attack or non-homing/non-charge/non-shield special is picked off-line (`src/executor/actions.mjs`, `34f7d1f`, `a21380b`).

MENU_FILTERS_OFF switches rules off by id (comma-separated); `judgement` currently stands for `targetDown` (kept on by default for speed). With `targetDown` off, attacks stay on the menu with no note: the state says the enemy is down and when it can be hit (`hittable_in_ticks`; the owner, 12-17, F16: the note alone told the training pairs apart). `close_in` is offered whenever the enemy is past punching range (including when MP is available for a shot). `dodge_up` and `dodge_down` are not menu options: only the lane dodge and fire step reflexes press them (the user, 2026-11-22: keep them off until those reflexes are handed to the model).
