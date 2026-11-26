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
| keepOut | canShoot and not upperHand: a shooter stays out and does not run in |
| enemyDoing | the foe's state as the harness reads it |
| nearest | x gap to the nearest foe |
| threatened | a foe swing or projectile can reach us within 12 ticks (0.4 s) |
| weaponInbound | a thrown weapon is flying at us |
| targetDown | the foe cannot be hit now (lying, getting up, out of play) |
| runWindow | the foe is in a state with a known end that leaves it open (reeling with a known end, broken guard, caught, frozen, drinking, burning, casting) |

## Rules

| rule | options | withheld when |
|---|---|---|
| targetDown | melee, shots, rush_attack, lift, grab, roll_away, jump_back | speed filter (~11.3 options hidden in 25% of asks): the foe cannot be hit now (leaps stay offered at a foe in a jump; teleport stays offered) |
| executor | any | the executor has no plan to carry it out from here (`executableOptions`, `planAction`) |
| cap | plain melee, plain shots | keeps one plain move per damage and MP tier, at most 4 plain melee and 3 plain shots |
| offScreen | shots | the foe is off the screen |
| needs | utility specials | nothing for its effect to act on (full HP, no ally, already holding a weapon, no prior catch for Rudolf's re-transform) |
| cannotStart | transforms, Defend combos while blocking or guard broken; plain attacks (punch, shot, run, dash and rush attack) while blocking or guard broken and the pose outlasts the answer's lead | physically cannot start on the current frame |
| turnedInto | the copied form's D J A specials | Rudolf is playing a caught fighter, and LF2 maps D J A only to `turn_back` |
| room | run_out, roll_away, jump_back | not enough ground behind before the stage edge |
| cannotEvade | jump_back | physically cannot jump while reeling, blocking, guard-broken, or knocked down |
| atStop | close_distance | already inside the stop distance while `close_in` is offered |

`jump_attack` is not offered. Removed judgement rules: `inBand`, `noThreat`, `keepOut`, `fightBack`, `far`, `close`, `outOfRange`, `runWindow`, `inTime`, `drinking`, `downJump`, `weaponInbound`, `depth`.

MENU_FILTERS_OFF switches rules off by id (comma-separated); `judgement` currently stands for `targetDown` (kept on by default for speed). With `targetDown` off, attacks stay on the menu with plain state facts (`The enemy is lying on the ground and can be hit again in N ticks.`, etc.). `close_in` is offered whenever the enemy is past punching range (including when MP is available for a shot). `dodge_up` and `dodge_down` are not menu options: only the lane dodge and fire step reflexes press them (the user, 2026-11-22: keep them off until those reflexes are handed to the model).
