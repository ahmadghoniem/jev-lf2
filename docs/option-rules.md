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
| plainInReach | a plain melee move reaches the foe now (gap within reach + 25, and on the line in depth; since 2026-10-19 the gap now, before it was the gap once the answer takes effect); its time to hit is the bar for specials |
| runWindow | the foe is in a state with a known end that leaves it open (reeling with a known end, broken guard, caught, frozen, drinking, burning, casting) |
| levelOnArrival | we will be on the foe's line in depth (within 13) when the answer takes effect |

## Rules

| rule | options | withheld when |
|---|---|---|
| mp | any move | it costs more MP than we have (and is not allowed when short). v1 only: v2 and v3 keep it on the menu and its text says how short the bar is (`mpLine`, `src/state/prompt.mjs`) |
| targetDown | melee, shots, roll_away, jump_back | the foe cannot be hit now (a leap is still offered at a foe in a jump) |
| longLeap | leaping specials (startup 10+ ticks) | always: the bot leaps on its own at a jumping foe |
| leapReach | other leaping specials | the foe, on the ground or in a jump, will be past the leap's reach + 25 once the answer takes effect, or off its line |
| runWindow | rush_attack, run_attack | the foe is not in a run-in window (see the gate) |
| inTime | rush_attack, run_attack | we would arrive after the window ends |
| executor | any | the executor has no plan to carry it out from here (`executableOptions`, `planAction`) |
| cap | melee, plain shots | the menu keeps one move per damage and MP tier, at most 4 plain melee moves and 3 plain shots |
| offScreen | shots | the foe is off the screen |
| outOfRange | shots | the shot does no damage at this gap |
| inBand | short-lived shots | the foe is past 0.6 of the shot's range (or past the stand-off) |
| plainInReach | specials, melee and ranged | a plain attack reaches and hits sooner than the special, its three presses (4 ticks) counted (since 2026-10-19; before, ranged specials only, bursts and streams kept) |
| fan | fan shots | offered only against 2 or more foes |
| chains | homing shots | on the foe's line a straight shot that chains is offered instead |
| needs | utility specials | nothing for its effect to act on (full HP, no ally, ...) |
| cannotStart | transforms | the transform's combo does not start from our frame now (held in a hit, in the air, mid-move) |
| close | run_in | the foe is within 200 |
| keepOut | run_in | the keepOut gate is true. With canShoot false (MP below the cheapest shot) run_in stays on the menu even for a shooter |
| far | run_out, roll_away, jump_back | the foe is too far: run_out past 160, roll_away past 220 with nothing coming, jump_back past 120 |
| room | run_out, roll_away, jump_back | not enough ground behind: 150, 180, and for jump_back the jump's carry (jump_distance over 2 x jump_height / gravity ticks) |
| downJump | run_out | the foe is down close by; jump_back is offered instead |
| noThreat | defend | nothing is coming within 12 ticks |
| weaponInbound | jump_back | a weapon in the air hits a jumping body too |
| cannotEvade | jump_back | we are reeling (staggered, falling, dizzy), blocking, broken guard or knocked down |
| depth | jump_back | depth gap past 20 |
| fightBack | roll_away, jump_back | an attack is on the menu and the foe is outside its own reach |
| drinking | wait, defend, roll_away, jump_back | the foe is drinking and nothing is coming |

dash_attack and jump_attack are never offered and are not logged.
