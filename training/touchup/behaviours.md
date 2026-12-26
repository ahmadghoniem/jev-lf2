# Odd behaviours of the t9 model (step 360), counted over its 79 CRAZY games

Runs `2026-12-19T2[23]*` and `2026-12-20*` whose manifest label starts with `t9`. Opened 12-22 on the owner's
"correct" to growing the list (daaa290f:2593). **Nothing here is ruled for training yet**: the owner reviews the list
before any training data changes. Counts: `scratch/behaviours-1222.mjs`, `-1222b`, `-1222c`, history per model
`scratch/behaviours-history.mjs`; eight games watched picture by picture are in `scratch/video-1222/`.
"Dealt/lost" is over the 1.5 s (45 ticks) after the pick starts; it shows what followed, not what the pick caused.

## A. Our side feeds the model something wrong (fix first: part of the habits below may shrink)

| # | What happens | Count | Cause and check |
|---|---|---|---|
| A1 | Balls of ours that are gone are still told to the model as standing on the stage | 2,550 asks (15% of 16,876); 3,415 of 5,836 own balls listed (59%). Taking them out changes 148 of 450 picks (33%): block 133 -> 63, run away 72 -> 46, walk in 56 -> 140 | F32. In 243 of 2,266 training rows and 331 of 2,717 pairs too |
| A2 | Recorded games start late: the enemy hits us before the program plays | 30 of 51 recorded games (1,415 HP), 0 of 28 unrecorded | F33 |
| A3 | The automatic block turns to the side the enemy stands on, not against the way he faces; when they overlap the hit comes from behind | 29 hits, 853 HP, 20 games (enemy within 80 px facing the same way as us) | engine-proofs G1; e.g. `2026-12-20T00-23-08` t867-869, -85 |
| A4 | LouisEX's air push reads as "holding the enemy", his run as "attacking" | 8 false hold asks | `2026-12-19T23-41-58` t964-1126, 1193-1228 |
| A5 | Louis's transform above 150 HP comes out as a plain jump | 47 of 430 asks above 150 HP (11%) | the option says "below 150 HP"; F35 |
| A6 | A special pressed away from the enemy because he crossed over after the ask | 28 of 923 directional specials (3%) | counted 12-22 from the pressed keys; also `2026-12-20T00-25-15` t424-468 |

## B. The model's own habits

| # | What happens | Count | Earlier models | Likely cause |
|---|---|---|---|---|
| B1 | Blocks while the enemy lies on the floor | 803 of 2,056 such asks (39%); 780 with nothing dangerous listed | 12-02 r7Y 1 of 1,955; step 160 2,205 of 3,701 (60%) | block pairs lift block on the good board (F4); 276 of the 803 had a gone ball listed (A1) |
| B2 | Runs away mid-stage | 1,700 of 16,625 (10%); with 400+ px behind 1,108 of 9,628 | 12-05 model 0; r7Y 12 of 13,234 | the 58 stage-edge pairs lift running on the roomy board (F34); A1 |
| B3 | Runs from a dizzy or guard-broken enemy | 90 of 414 (22%), 24 games, Henry 59 | r7Y 7 of 203 (3%), step 160 127 of 734 (17%) | same as B2, not separated |
| B4 | On landing, dashes at the enemy | 347 of 417 (83%); lost 33, dealt 6 each | 12-05: 149 of 497 (30%); step 160: 0 of 1,702 | not traced; 106 landing pairs are new in t9 |
| B5 | Flips up from a fall at once | 376 of 500 (75%); over 2 s lost 38 against 9 when he stayed down (different moments, not a test) | r7Y 52%, step 160 5% | not traced; 200 pairs rule it out only for the flute |
| B6 | Throws at once in a hold | first answer in 12 of 15 real holds (80%); a throw does 30, four punches and a throw about 90 | - | only a quiz fact teaches it, no pairs; check the punches connect first |
| B7 | Attacks a falling or lying enemy | 266 of 3,076 attacks started (9%); 28 and 2 of them hit | - | the menu removes attacks on a lying enemy, not on a falling one |
| B8 | Throws a ball at arm's length (80 px or less) | 230 of 3,030 asks (8%); the 137 started: hurt in 55%, lost 27, dealt 21 | r7Y no such option key; step 160 3% | no pairs |
| B9 | Hovers: walks in and out without attacking | 56 stretches (John 21, Deep 11) | - | not traced |
| B10 | John casts a second field while one is up | 11 of 25 casts (44%) | - | nothing teaches it; the second does the same as the first (owner), to be checked in the game code |
| B11 | Deep rolls out of a fall into an attack facing nobody | seen by the owner; rate not counted | - | - |
| B12 | Ice blast at an enemy who is already frozen | 27 of 231 frozen asks (12%), 3 Freeze games | - | not judged: a hit on a frozen enemy may still pay; some missed off his line (`2026-12-19T23-38-49` t2275-2323) |

Watch list: walk-stop quiz questions (keep, remove if they become a nuisance, owner 12-22).

## The same habits in the 90 overnight games (12-23, `t9-fixed-1223`, CRAZY)

Same model on the fixed harness; the matchup mix differs, so this shows no cause. Clips for the owner to judge:
`scratch/pages-1223/behaviour-problems.html` (nothing is ruled for training until then).

- B1 1,002 of 3,172 (32%). B2 9% of asks. B3 71 of 474 (15%). B4 386 of 499 (77%). B5 400 of 593 (67%). B6 all 33 first
  answers a throw (29) or a special (4); punching gets 4% on average (`scratch/hold-first.mjs`; an earlier count of 14
  holds left out the short ones). B8 7% of asks within 80 px. B10 28 second fields in 9 games.
- A5 again: 29 of 36 transform picks from the ground above 150 HP came out as a plain jump. That is a wrong pick, not a
  jump habit; keep it out of any jump count.

## The owner's dictation on the clips (12-26), kept for the behaviour stage

Clip numbers are those of `scratch/pages-1223/behaviour-problems.html`. Not ruled for training.
- No sense of reach: close moves from far, balls at arm's length (6.2, 15.2). He should walk in first, then punch.
- 3.6 Rudolf blocks with nothing in play and the enemy down; he should wait. 7.3 jumps on the spot for no reason.
- 7.2 the reaction may be late: Freeze reacted to Rudolf's first jump, not the second.
- Leap attack, not jump attack, as the follow-up to a throw or an enemy in the air (12.1-12.5, 20); John does it to us in 6.4.
- 10.6 dashing at him is not good every time; dashing away may give time against a shot, but do not spoon-feed it.
- 10.5, 11.3, 11.5 stay down when something is coming; he gets up into the same arrow again and again.
- 13.1, 13.4, 13.5 keeps a drain move going with the enemy down; in 13.4 he hits the boulder.
- 14 two fields on the same spot is bad practice; the owner would start here.
- 16.1 a special straight out of a block worked for Freeze; check where that lesson stands.
- 17 Louis's transform pairs: yes. 18 Rudolf keeps his distance with a roll; we strike from the same place, like 15.2.
- Woody's sweeping leg move (6.2) as a follow-up to his special, in place of a jump attack.
- Close in on a far enemy, walking or running, taught from the distance (the owner's idea for the off-screen mark).
