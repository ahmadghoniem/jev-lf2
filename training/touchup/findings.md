# Verified findings

Each finding: the numbers, the check that reproduces them (run from `jev-harness/`), and a real example. A number that is not below as a
section is in the list at the end: one line, with where its fix or check is. Full text: `training/archive/docs/findings-archived.md`.
Models: 12-05 = `t5-loop-head`; step 160 = 12-12; t9 = 12-19, the one that plays now.

## F4. The block habit comes from training, not the harness (12-13)

- The 12-05 model scored on the 12-12 run's own 1,206 boards (`engine-tools/local-results/rescore-t5loop.json`) picked
  defend 0 times (punch 520, shoot 139). Check: count `picks` in that file.
- The 12-12 run (`train/models/t8-eval160-bf16/log.jsonl`): `our_guard_broken` `mean_p_good` 0.030 at step 0, 0.714 at
  step 40, 0.589 at 160; defend the top pick in 0, 16 and 18 of 40 scenario groups (Neon; the first two checked by
  Claude in the log).
- Cause: `9b40db8` (12-12) ran the two-board contrast on every pair family, so the 756 pairs where block is the move
  that only works on one board push block up on the board where it works; `--skip-fight-rows` left nothing to balance
  it. data-t5 had more block pairs (800 of 1,832) without the contrast, and its model never picked block.

## F20. Answer time by loop count and ask length, offline (12-15)

Step 160 (`training/train/models/t8-eval160-bf16`) on `training/data-t8/val.jsonl`, this laptop's RTX 4050, one ask at a
time. Served (compiled) path, `scratch/speed-compiled.py <model> <val> <k> 200`, the model's own time per ask (median):

| Ask | Tokens (median) | K = 2 | K = 1 |
|---|---|---|---|
| as recorded | 1,144 | 83 ms | 63 ms |
| first 12 options | 890 | 62 ms | 50 ms |
| first 8 options | 739 | 59 ms | 39 ms |
| first 5 options | 535 | 47 ms | 29 ms |

In games the whole answer (median `latencyMs`) was 57 ms at 586 tokens on 11-07, 97 ms at 1,117 tokens for step 160 on
12-12 and 109 ms in the fair test, so about 15-25 ms is outside the model. Same model at K = 1 against K = 2
(`scratch/speed-k.py`, plain bf16, 400 asks): the same top pick on 365 (91.2%); probe score 0.527 against 0.579 (clash
0.540 / 0.566, several facts 0.514 / 0.591; `training/engine-tools/score_picks.py` on
`training/engine-tools/local-results/rescore-t8s160-k{1,2}.json`); scenario picks that work where tested 64 against
58 of 1,044. Order dependence (arXiv 2612.17970): with the options reversed the top pick changed on 85 of 400 (21.2%),
shifted by one place on 69 (17.2%), though training shuffles the order.

Where the in-game 97 ms goes (12-15, game not running, compiled server, 50 rebuilt asks each from
`runs/2026-12-12T18-58-25` and `runs/2026-12-12T19-00-23`, about 1,100 tokens; `scratch/server-split.mjs`,
`scratch/prep-time.mjs`): model 75.6-75.8 ms, text to tokens 3.2-3.3 ms, queue 0.1 ms, network and JSON about 1.5 ms
(round trip 81 ms); the harness's own arena copy, menu and question text under 1 ms together (medians 0.11, 0.50,
0.10 ms). Neither game recorded video, so the remaining ~16 ms in play is the running game sharing the laptop's GPU and
CPU. Judgement rows log the split (`timing`) since 12-15.

## F27. Falls with a shot on our line, and the landing menu after a flip (12-17, corrected 12-18)

**Corrected 12-18 (the owner: "fix it!").** The 12-17 table below read 90 games and required an `inFlight` field that
energy rows stopped carrying, so it skipped every energy ball in newer games; its "with a shot on our line" row also
counted the shot that had just knocked us down. `scratch/fall-shot.mjs` now keys on `hostile` alone. The wide sweep
`node scratch/fall-shot-all.mjs` (2,044 readable of about 2,048 run folders; about 390 September games log no shots)
leaves the knocking shot out: 10,701 falls reached the window, 21% flipped; 84 had a separate shot on our line; 5 of
those arrived late enough to flip and land first (23 to 31 ticks after the window, about 0.8-1.0 s; a flip touches down
at 16 and can act at 17-18), 4 stayed down, the 1 flip took no damage. The case stays open, not "none".

Why far flips lost HP (`node scratch/flip-hit-source.mjs`: the 239 model games with the hit log, since 12-06; hits in
the 2 s after the window, the knocking hit left out): with the nearest enemy 101-350 away, 45 flips lost 55.3 HP each
(47.3 from shots, 38.7 of it more than 10 ticks after touchdown) against 1.0 for 200 stays. Most is Henry's arrows fired
after we stood (3 games give 58% of it). Staying down was safe from shots; standing up put us back on a shooter's line.

The 12-17 table (superseded counts, kept for the landing-pick rows) — `node scratch/fall-shot.mjs` (12-05 baseline 25
games, step 160's 40 on 12-12 `main`, fair test 25; every fall that reaches the air-recovery window; a shot or thrown
weapon "on our line" is hostile, within 12 deep and due within 40 ticks; HP lost over the 60 ticks, 2 s, from the
window):

| | baseline | step 160 | fair test |
|---|---|---|---|
| Falls reaching the window | 106 | 267 | 163 |
| ... with a shot on our line (12-18 rerun, knocking shot included) | 43 (all stayed down) | 27 (1 flip) | 13 (all stayed down) |
| Ordinary falls flipped (nothing due) | 0 of 80 | 8 of 246 (3%) | 7 of 158 (4%) |
| ... HP lost in 2 s: flip / stay down | - / 2.5 | 4.3 / 0.8 | 45.4 / 3.4 |
| ... flips hit in the landing crouch or 10 ticks after | - | 3 of 8 | 3 of 7 |
| Thrown falls flipped | 0 of 5 (stay down lost 25.0) | 15 of 15 (lost 13.2) | none |
| Flips with a landing pick in force on touchdown | - | 1 of 22 | 0 of 6 |

The flip-into-a-shot case never came up: with a shot due, every fall stayed down. Every flip had its landing question out
and answered before touchdown (22 of 22, 6 of 6); the model picked a landing move on 1 of them, and Defend or an attack
special otherwise (during flips in step 160: Defend 19, summon sword 15, ice blast 7, punch 5).

## Note: Rudolf caught a foe in three model games (12-17; missed twice before)

`runs/2026-11-19T03-07-18` (v Henry), `runs/2026-12-02T03-10-22` (v Deep) and `runs/2026-12-12T19-47-28` (v John, caught
at tick 2017): our Rudolf caught the foe and fought as him to the end, never turning back. Find them with
`rg -l '"lastForm":[0-9]' -g judgements.jsonl runs/`, leaving out the 11-05 scripted `rudolf-transform-live` runs. Inside
the caught fighter the state shows `turned_from: Rudolf` and both sides carry the same name; Fact School's turn-back
question is grounded on these moments since `8ad265c`.

## F31. Step 160 reads "reaching N" backwards (12-19, the L31 reach test)

4,276 asks from step 160's 40 games where a melee option's printed reach decides whether it can touch the enemy; each
option's number set once below the enemy's gap and once above it (another real move's reach), all else identical,
plus a reworded control and an arm with every reach number taken out. Asked of `t8-eval160-bf16`, one ask at a time,
no game; stopped at 31,964 of 61,580 answers. Of 15,608 matched pairs, the number above the gap raised the option in
1,742 (11%) and lowered it in 9,858 (63%); punch 88% lowered, 4% raised. Removing every number changed whether the pick
could reach in 5 of 4,276 asks (4 worse with the numbers, 1 better; McNemar p = 0.375). So the printed reach neither
steered picks the right way nor kept the model off moves that cannot reach: it supports dropping "reaching N" (done
on `touchup`) and teaching reach through the out-of-reach pairs (L30). Report: `scratch/reach-test-report-1219.md`;
script `scratch/reach-test.mjs` (branch `ts-reach` `4edb398`, the last commit that prints the numbers).

## F39. The quiz could be answered from its wording (12-22)

In data-t9 the shortest option was right in all 384 falling-body questions, and the option most like the others in 91% of
the dizzy-hit, 75% of the hold and 50% of the landing-dash test questions (chance 17%). A hidden-question test on 12-20 had
the same kinds at 76-100%. Fixed at the source: right and wrong answers are now every combination of one sentence's parts
(`crossed`, `number_window` in `factschool_gen.py`), after Haladyna 2002, the NBME item-writing guide and Balepur 2024
(a choices-only guesser must sit at chance). `check-data.py` now also fails on shortest, most-alike and two right answers.
A guesser that learns only the training options' wording (`scratch/quiz-blind.py`): hold 69% -> 19%, dizzy hits 73% -> 17%.
It still scores high where one answer is simply true nearly every time (a strike turns a ball round; falling body: "every
hit" for two moves in three). Freeze's whirlwind no longer has a knock-down question: it freezes.

## F34. Why it runs away mid-stage (12-22)

Pairs fixed 12-22: they carry `bad_only`, so `train.py` teaches only the wall half. 58 `run_out_at_edge` pairs rule running out at the wall and, since `9b40db8` (12-12), push it up on the roomy board. On the 7
test pairs its chance rose 0.045 -> 0.142 on the roomy board and fell to 0.001 at the wall. Live: 6% of asks with 120 px or
less behind, 13% at 120-400, 11.5% above 400. The same mechanism as the block habit (F4, F10).

## F36. One loop instead of two makes a different player (12-22)

t9 served at K = 1 against K = 2: same pick on 284 of 400 val asks and 276 of 400 live asks; blocks 74 -> 19, walk in
69 -> 109, run away 35 -> 71 on the live ones; 52 ms against 71. Quiz and probe score 0.508 against 0.487, about a tie. K = 2
stays. Scripts `scratch/k1-vs-k2.py`, `scratch/k1-vs-k2-games.py`. Trap: a logged ask leaves out the opening sentence
("Choose what to do next in this fight."); re-asking without it moves a quarter of the picks. With it, 391 of 400 repeat.

## F40. The model does know where a special's price sits (12-23)

No MP pair shows a board within 25 MP of a price, so the owner asked whether 155 of a 150 price reads as "can't". It
doesn't. `scratch/mp-edge-sweep.py` takes 160 t9 asks where it picked a special (price 40+) and changes only our MP: it
still picks that special 0% at 25 short, 9% at 5 short, 22% at 1 short, 80% at the exact price, 84% at 5 over, 89% at 25
over. The option text prints the price. Not settled for Rudolf's transform in a hold: 3 such asks only.

## F46. The `on_screen: false` mark makes the model run away (12-25)

**Built 12-26 (`6f0aabd`):** the mark is back from the real camera, with pairs that lower attacks and running and raise closing in. Not trained yet.
90 games of 12-23: "run away" in 811 of 2,806 asks with the enemy off screen (29%), 1,596 of 20,587 on screen (8%). Asked
again with one thing changed (`scratch/wording-1225.mjs off`, 150 each): mark removed 40 -> 21; mark added to enemies on
screen 250+ away 16 -> 37. Nothing changed yet; removing it changes the state text of the training data too.
Where it comes from (12-25): `run_out_at_edge` and `melee_out_of_reach`, both added 12-12 (`5d05669`, `9741b37`). In data-t9's
training pairs the mark is on one side only in 78: on the side where running away works in 14 of the 16 such wall pairs, and on the
side where the attack fails in all 59 such reach pairs. The model before them never ran away (harvest-1211, 0 of 1,918 off screen);
step 160 did in 13-15% off screen against 8-9% on, t9 in 28-29% against 7% (`scratch/habit-history.mjs`). No pair or quiz says to close in on
an enemy off screen.

## F47. Carry on or stop, and the hold texts, asked of the t9 model (12-25)

- MP-taking moves now offer `carry_on` and one stop. The first text ("Keep this move going") was never picked; saying what
  the move hits gives 27 of 45 with the enemy within 120 in front, 14 of 45 once passed, 0 of 45 on the floor.
- Hold, 405 saved asks before the fourth punch: punch picked 156 today, 221 without "10 ticks each", 162 with the punch
  explaining every other choice, 129 with only the punch saying it keeps the hold, 96 with each choice saying its own.
- Only Firen's fire run and fire breath, Dennis's whirlwind kick and Henry's flute have an exit in the game data. Louis's
  flying kick and Woody's turning kick have none (`scratch/exits.mjs`).

## F48. Attacks at a falling enemy, flips and landings (12-25)

- 169 t9 games (`scratch/leap-outcome.mjs`): jump attack picked at a falling enemy hit 0 of 62, standing 44 of 346, in the
  air 6 of 32. Leap attack: falling 2 of 31, standing 38 of 208, in the air 5 of 25.
- 204 flips got hurt in the 90 games: told of a shot in 12, one in play but not told in 1, none in play in 191; the enemy was
  attacking or shooting in 159 (`scratch/flip-danger.mjs`).
- Landing asks told of a shot due within 12 ticks: 29 of 38 dashed at the enemy, 28 of the 29 were hurt; none rolled.

## F49. The model reads our own live balls like enemy ones (12-25)

**Built 12-26 (`6f0aabd`):** `own_ball` pairs and a quiz question (`75590e7`). Not trained yet.
150 saved asks of the 90 games of 12-23 with a live ball of ours and no danger listed, asked again without the ball
(`scratch/own-balls-1225.mjs`): block 24 -> 6, run away 25 -> 15, walk in 27 -> 49. So F32 (gone balls) only made a
wider problem worse. `own_projectiles` (`08afc6d`, 12-06) uses the same words as `danger`: "a normal ball", distance, side,
line, `arrives_in_ticks`, which here counts to the enemy, not to us. No quiz row says our own balls are harmless, and no pair
teaches it. Saying it in the text did not help the current model ("your own ..., it cannot hurt you": block 29; without the
arrival time: 23; both: 31), so it needs teaching. Habit by model: step 160 (first trained with own balls listed) blocked in
59-62% of asks with one listed against 34-43% without, on 12-12 and 12-13.

## F51. Fixed moves at a falling enemy, and enemies who flip up (12-25)

- 171 t9 games of 12-19 to 12-23 (`scratch/fixed-at-falling.mjs`, counting only moves that start after the answer): a fixed move whose
  first hit was due after he landed hit 2 of 70; a jump or leap attack 3 of 94. Both fixed-move hits, and one of the three others, came
  after he flipped up out of the fall. 38 of 508 falls (7%) end in a flip, and nothing in the ask foretells it.
- So "can't work" is not certain at a falling enemy, as it is at a lying one. The drafts drop a moment when the saved game shows him up
  before the last hit. `falling_enemy_late` (110 pairs in data-t9, all shots) has no such check.
- The owner's Woody clip (`runs/2026-12-23T01-07-32`, ticks 994-1021): the turning kick started with Freeze walking 97 away and hit three
  times for 60, the third time in the fall. No draft pair covers such a start.
- Why our own balls are in the ask at all: the model could not see its shot on the way and fired again, 54 times in Henry's games and 108
  in John's (836eb6b2:3759 note 5, the owner: "we need to add it to the state"; note 6: "i'm not sure why we hid them").
- Raising block on the good side of 40 `own_ball` pairs would have taken block from 7.99% to 8.93% of the pairs (cap 8%), so they only
  lower it (`bad_only`), and `teaches_block` no longer counts them (fixed `6f0aabd`).

## F53. Landing pairs, asked at the live moment; the old model on the same landings (12-26)

- `scratch/landing-moment-test.mjs` + `landing-moment-report.mjs`: each landing asked 3-6 ticks before touchdown and again at 1 tick. Pick changed
  in 33 of 178 trained boards (19%); on the failing side of `landing_dash_into_hit` 11 of 31 (dash at him 12 early, 1 late). Landings of the
  90 games of 12-23: 108 of 432 (25%); where the enemy starts a swing in between (89), dash at him 84 early, 32 late.
- Step 160 (12-12, no landing pairs) on the same 432 landings with today's menu: dash at him 4 (1%), t9 347 (80%). So the menu is not the cause
  of B4; the 12-19 training is. Which part of data-t9 is not separated (the quiz has landing rows too).
- `scratch/landing-outcomes.py`: 179 dashes at a calm enemy: 131 ended past him, 93 hurt within 45 ticks, 23 HP lost and 10 dealt on average. Too
  few waits next to a calm enemy to compare (6).
- Firen's fire breath: with the answer 3 ticks after the ask, the stop name is not found from 6 of 12 positions (offline lookup, no game).
- After a throw (`scratch/after-throw.py`): 9 jump attacks, off the ground 5 ticks after being free, strike with the enemy 145-184 away.
- `scratch/wrong-way.py`: 4 specials typed facing away with the enemy behind, all out of a block (Woody `2026-12-23T00-19-34` 1136; Deep
  `01-22-28` 840, `01-31-39` 1716, `02-03-47` 606). The turn tap was not sent. Cause in F54, fixed `b47883d`.
- `scratch/john-fields-1226.mjs` (13 John games): 38 of 67 fields cast with one up; 16 of them within 40 px of it, 7 of those did something.

## F54. Which landing move works, by distance; specials the wrong way out of a block (12-26)

- `scratch/landing-moves.py`, `-fair.py`: 4,560 landings in 898 saved crazy games since 10-22, all models. HP dealt minus lost in 45 ticks, enemy on his
  feet and calm 5 ticks before, landings hit within 3 ticks left out. Gap under 120: dash at him -2 (244), dash away -2 (138), roll -9 (33), none of these
  -15 (324). 120-400: dash at him -12 (274), dash away +5 (33), roll -10 (129), none +4 (1,036). Attacking when asked, under 120: dash at him -8, none -19;
  120-400: -32 and -15. Observational, different models and harnesses. So flying past him up close is an escape, not a mistake (corrects F53's reading).
- 29 of the 36 `landing_dash_into_hit` failing boards have the enemy under 120, where standing still did worse. Live, t9 dashes at a calm enemy at every
  distance (92 of 98 under 60, 40 of 42 over 220): the pairs separate by what he does, never by distance. Lowering only (the council's fix) would push him to wait.
- The 108 changed picks of F53, by this table: 49 better, 48 worse, 11 unclear.
- Wrong way out of a block: `keyedSpecial` with `fromBlock` (`src/executor/actions.mjs`, from `37d0f54`, 10-17, strike back at an enemy who hit the block)
  never turns; the standing path does. Reproduced on today's code with `scratch/block-turn.mjs`, 4 of 4. A back key held in a block turned him in 131 of 154 ticks. Fixed 12-26 (`b47883d`).
- Waiting answers used inside a drain move: 14 in the 90 games, 1 of them a block. First ticks of a drain move: 155 questions with the full menu.
- `a normal ball` in the state covers fire balls, ice blasts and Woody's and Deep's waves alike; arrows and stars keep their own names.

## F55. What decides a landing: where the dash comes down (12-26)

- `scratch/landing-context.py` + `landing-ends.py`: 4,100 saved crazy landings, net HP (dealt minus lost, 45 ticks), enemy on our line, no shot, on his feet. A dash at him that
  comes down 40+ past him: -8 (546); 40 to 100 in front of him: -21 (17); 100+ short: -28 (13). Doing nothing from those same far places: -1 (118) and +2 (88).
  The count of bad far dashes is small (30). Calm or attacking matters far less than distance: calm 120-200, dash at him -10, nothing +3; 200-400, -25 and +5.
- Attacking at 60-120: dash at him -14 (57), dash away -2 (68), roll -23 (19), nothing -21 (127). A shot on our lane: roll -20 (84), nothing -23 (62), dashes too few.
- `scratch/dash-carry.py` (90 games): a landing dash carries 1.03-1.07 times the menu's number. From more than 20 beyond it he ended past the enemy in 2 of 18, from 60+
  inside it in 143 of 167 (86%).
- Guides agree: after a dash you land without the choice of another dash, and its low arc is easy to hit (the Japanese guide, `20f1ef6a:6`); a flipped fighter is open for 3 frames on landing
  (Little Fighter Wiki, Controls); the computer hardly sees anything off its own row (Bot behavior).
- Draft: `training/build-flips-landing-distance.mjs` (`landing_dash_short`, 20 training pairs, 1 for checking, live moment 4-6 ticks before). The "standing still up close" lesson
  has no proof from the game's rules: only 2 moments in every saved game had the strike already on its way, so there are no pairs for it.
- The old pairs show 1 tick before landing because their builder asks `landingKeys`, which is true only at 1 tick or less.

## F58. Ten games on the 12-25/26 fixes (12-26, label `t9-fixed-1226`, 3 won, 7 lost; they check the fixes, nothing else)

- `scratch/fixes-live-1226.py`: 31 drain moves, "stop" picked in 25, none lost (two were changed back to "carry on" first). 146 specials out of a block: 145 toward the enemy; the other (Woody, `14-45-01`
  tick 454) had the enemy cross over while the keys went in. Blocks and specials picked in a run: 77, no roll. LouisEX never appeared, so his brake is still unplayed.
- **New: he now stops too early.** 16 of 31 drain moves (52%) lasted 8 ticks or less, 25 of 81 (31%) in the 90 games. Many had the enemy close in front. The model never trained on the two-choice menu. The draft
  stop pairs already had a "carry on" side, but none in the first ticks; rebuilt with them (19 pairs, 11 with the carry-on board in the first ticks, `scratch/drain-1226`).
- The five-arrow moments (F56) count an enemy as reached when a path meets him, also when two stand on the same path one behind the other. Before they go in, require different arrows.

## F60. Off-camera picks, short dashes, enemies behind a drain move (12-26, `scratch/notes-1226.py`)

- 100 games with a measured camera, 2,670 picks at an enemy off camera: run away 716, closing in 590, specials 535. The enemy lost HP within 2 s after 121 of 205 shots that fly
  until they hit (energy ball, blast, super arrow, ice blast, fire ball), after 33 of 161 rushes, leaps and five arrows.
- Dash away on landing, by how much of the dash fits before the stage edge: under a quarter, hurt in 16 of 20; a quarter to three quarters, only 11 landings; three quarters to all,
  +5 HP (15). Of the 60 `landing_dash_edge` pairs 20 gain nothing, 32 at most a quarter, 40 at most half.
- Enemy in front at the start, behind (20+) before the end: Dennis's kick 63 of 215 (39 had been hit first), fire run 49 of 252, fire breath 2 of 60. Hit again by the same move once 60 / 80
  behind: kick 1 of 59 / 0 of 52; fire run 11 of 36 / 9 of 32. So "already passed" is no proof for the fire run (its flames stay).
- No quiz row (3,952) and no training pair (2,502) of data-t9 has two enemies. Five-arrow pairs rebuilt (`scratch/fan-1226b`): 28 / 7 from 13 games, none sealed, same move text on both
  sides, enemy MP made up (30 of 35). The 3 checking games are in `val` (`6f0aabd`).

## F61. Shots the model saw, late shots at a falling enemy, waiting answers (12-26)

- `scratch/shots-first-1226.py`, `shots-first-detail-1226.py`, the 100 games of 12-23 and 12-26: our code blocked or stepped for a shot 404 times (345 blocks, 59 steps). A fresh answer (250 ms) asked with the
  shot in the danger list was there in 116; 69 of those were a block anyway, 47 something else. Another 27 were asked with the shot in view and arrived just after our code moved (13 not a block). 31 of
  the 404 began while a special was picked. What the 47 would have done is not known.
- "The one rule for the blocks" (`ed61c4c`, 11-30) went out in `f9e748e` (12-06, council lf2-r7 C1, whose report never names it). On 12-17 the owner agreed to drop an answer from before a reflex
  the moment it starts (council lf2-lastbuild Q3).
- `scratch/falling-shots-1226.py`, 444 games with a hit log: shots picked at a falling enemy that the menu's numbers put after his landing were followed by a shot hit within 2 s in 51 of 229 (22%, 12 blocked;
  10 of 14 when he flipped up, 41 of 215 when not); shots due before it in 6 of 36 (17%). So "late" is no worse in play, which is what `falling_enemy_late` teaches (113 rows in data-t9, both ways).
  Hits by our shots on an already falling enemy: 451 of 5,639 (many from scripted test games). 144 of 2,157 falls ended in a flip; with a shot of ours in flight 18 of 60 were then hit, without 16 of 84.
- Answers that waited out an automatic move and were then used: 320 in the 100 games, waiting 2 to 5 ticks. None was a follow-up, a landing move or a drain answer, so checking `windowClosed` there would have
  dropped none.

## F62. The 47 answers our block or step replaced, and shots at an enemy really off camera (12-26 night, `scratch/audit-1226/`)

- The 47 of F61, each answer replayed from up to 60 real plays of the same move against the shot in flight, with the game's hit boxes (`whatif.mjs`; contact ticks match the log within 1): 4 would have
  beaten the shot (Dennis's whirlwind kick, Deep's sword wave, a punch by John and by Louis), 1 was not going to be hit (John behind his own field), 2 toss-ups, 6 still
  inside a block, 8 asked again before it arrived, 3 could not come out (MP, transform at 395 HP), 23 hit first. Corrected after council lf2-final-data (Seat C): the replay keeps his row fixed, and
  Davis's many punch (2 of them, one moment) first lines up onto the fire ball's row (tick 1482: z 455 to 458), so it leads into the ball. Three of the 4 "beaten" replaced a step, not a block. 12 of the 47 began in a broken guard; our block came out in time in 6 of those.
  Covers only shots already in the air; vertical distance is not tested.
- `2026-12-23T00-57-24` ticks 1474-1489: the step moved Davis (42 HP) up off a fire ball's row, then a `dodge_down` moved him back to 15 from it: hit, dead. Cause: `stepToClear` (`src/executor/reflex.mjs:265`) took one pixel down as enough to clear both balls (22 and -20 off his row, limit 20), but a step moves 2.5 or more. In 152 step spells it is the only
  such case found among 13 hits by a shot in flight (`steps.py`). Fixed `078fca4` (`LEAST_STEP`).
- F60's "121 of 205" was wrong: it used his middle, any HP loss, and counted repeated answers. Whole body (40) outside the measured camera, only our own shot: 142 answers, 47 tries: 10 clean hits,
  11 blocked, 17 missed, 9 never fired. 20 of the 47 in the first 70 ticks. The old line was wrong in 665 of 2,647 questions that had it (`offcam.py`).
- Why he shoots: MP. Share of answers that are such a shot, off camera against on camera 400+ away: 5/5% under 100 MP, 13/14% at 100-199, 46/49% from 200. The same 142 questions re-asked with one fact
  changed still give a shot in: line says on screen 134, no line 137, distance 300 134, 1,200 137, enemy off his row 124, MP 10 6 (`whyshot.mjs`; the options' own "gets there" ticks were not changed).
- One-sided pairs (only the ruled-out option's text differs): 29 train / 5 dev in data-t9, 26 / 4 of them `falling_enemy_late`; the rest `thrown_fall` 2 / 1 and `flip_up_edge` 1.
- Firen's explosion, games since 12-19: 247 picks, 224 with under 300 MP; it came out 16 times and hurt the enemy 5 (`traces.py`).
- Pairs that push Firen's explosion up from far: `explosion_low_hp` 41 of 86 and `mp_unaffordable_special` 7 of 11 have the enemy more than 120 away on the good board (it reaches 93). None is `bad_only`.
- All 110 `falling_enemy_late` rows set the standing enemy at 170 and the falling one at 230; 42 rule out a shot that fires three times or streams. The whole set is out (12-26).

## F63. John's own field, moves picked without the MP, and the pair repairs (12-26 night)

- John's own field between him and a shot, games since 12-19 (`scratch/audit-1226/john.py`): 64 automatic blocks or steps for a shot, 17 of them with his field in the way. Of the first 12 replayed from the log, the field
  turned or ended the shot in 11; once Rudolf's star was blocked (2026-12-23T00-28-01 tick 2662). Fixed in `ownFieldStops` (`src/executor/reflex.mjs`); not played live.
- His own shot into his own field: 20 of 375 (energy blast 19, energy disk 1). It comes back but is still his, so it does not hurt him (F1); it is wasted. No pair in data-t9 taught it either way; `own_field_shot` now lowers it.
- Specials picked without the MP or HP they need, since 12-19 (`unpaid.py`): 1,423 of 12,096. John's heal 317 of 358, Firen's explosion 219 of 247, Freeze's icicle 192 of 427, Deep's sword wave 189 of 1,147, Louis's
  transform 178 of 262. The first three are picked with about 50-100 MP; data-t9's pairs for the heal stood mostly at 275-325 of the 350 it costs. The transform had no pair at all in data-t9 (`6b789dc` put them back).
- With the full walking sentence, `options.close_distance` differs between two enemies, and the audits of three families refused such pairs (`our_piercing_vs_breaker` 32 -> 8 / 0): now allowed like `close_in`.
- The rebuilt camera (`training/camera.mjs`) against the measured one from tick 70: 3 of 34,325 questions wrong (`camcheck.mjs`).
- Draft of all pairs, not a build (`draftcheck.sh`): 2,807 for training and 493 for checking (data-t9: 2,502 and 357). `check-data.py` finds nothing wrong in them; it still fails on the parts of a build a draft lacks.

## F64. Mistakes traced to the pairs, how many pairs a lesson takes, and faults in the 12-26 draft (12-27, `scratch/gaps-1227/`)

**Repaired in the draft the same evening (F65).**
- `lessons.py`, 180 t9 games since 12-19 and 45 of step 160, per question where the move was offered and payable. Learned: block with a broken guard 0 of 1,182, against a run attack 0 of 153, shots into
  John's field 0 of 61, walking into it 0 of 85, weak punch at a falling enemy 3 of 700 (14 pairs). Not taught: block at an enemy on the floor with no danger 1,890 of 5,416 (434 of them with our own ball up), run or
  dash attack from 300+ 410 of 8,986 (4.3% from 100-200 too). Pushed up: landing dash at a calm enemy 120+ away 144 of 149 (step 160: 0 of 82). `flip_up_edge` (8 pairs): 64 of 87 at the edge, 693 of 956 mid-stage.
- `price.py`, `cover.py`: per question that offered it, short of the price: heal 317 of 7,175, icicle 192 of 2,863, explosion 219 of 3,200; every other special under 4%. These three had 11-12 price pairs, the same as most moves at 0%, so the count does not explain it.
- `sweep.py`: 40 saved John questions, only MP changed, nothing of 100 MP or less on the menu: heal picked 0 at 25-45, 1 to 8 of 40 from 65 to 255, 0 at 325, 39 at 360, 14 at 500. t9's losing sides stood at 19 and 275-325, its
  winning sides at 375-419. He learned those points, not "350 or more".
- **So F63's fix is not enough.** Draft heal pairs: losing side none between 50 and 175 MP (176 of the 317 mistakes are at 75-99), winning side 13 of 14 at 375-376. `louis_armour_hp`: 51 of 57 losing sides at 150-199 HP, 153 of 177 mistakes
  at 300+. `run_out_at_edge`: all 53 under 10 of room, mistakes 366 of 4,325 at 20-120. Icicle none at 80-124. `offscreen_no_attack` 60 of 61 at 380-520; about 39% of off-camera questions are farther.
- `howmany.py`, showings until 90% of the checking pairs passed for good (families with 4+ checking pairs, two runs): a new thing in the state mostly 10-80; a comparison of numbers 55-200; the MP family 136 and 405. The next run shows a pair about twice.
- `own_field_shot`: he shoots into his field in 16 of 515 questions, 441 of 2,390 without one. 11 of the 24 pairs have the enemy 20+ off his row (he lines up first, so the shot may pass the field), one more has the enemy at the field; 12 stay.
- **Closed (the owner, 12-27: "okayish"):** two own shots flew on past a field 10-11 off their row (`2026-12-26T14-55-33` tick 2478, `2026-12-23T00-28-01` tick 2593), while 8 others were turned, most with a field within 2. `ownFieldStops` trusts anything under 16 (`fieldrow.py`: too few crossings to say more).
- `contradict.py`, first look, only the 619 draft pairs that name both moments: he really picked the losing move in 76, and the enemy lost over 5 HP within 1.5 s in 26: all 21 of `hold_fifth_punch`, 5 of 32 `offscreen_no_attack`.
- Off camera he runs away in 41 of 378 questions with under 60 behind him, 1,013 of 3,132 with 400+.

## F65. The gap theory tested, what holds the blocks up, John's field in play, landings (12-27 evening, `scratch/gaps-1227/`)

- `sweep2.py`, 40 saved t9 questions, one number changed. Where the pairs were spread he keeps the limit: Henry's super arrow (10 pairs, losing sides 20-175 MP) 4 of 440 below its 200 MP; the explosion's 40 HP
  (86 pairs) 0 of 160 below. Where they left a gap he fails: explosion at 35-130 MP 35 of 280, at 160-275 2 of 160; running away with 0 behind him 0 of 40, 10 1, 19 6, 100 9 (all 58 pairs stood at 0).
  The icicle leaks near its pairs too (85 MP: 6 of 40): 175 `icicle_on_frozen` pairs raise it, always with the MP.
- `nearest.py`, 18 moves he picks in 15% or more of payable questions, picked unpaid by distance to the nearest price pair: under 40 MP 495 of 34,587 (1.4%), 40-99 451 of 6,473 (7.0%), 100 or more 27 of 879 (3.1%).
- **Blocks at an enemy on the floor** (`sweep2.py`, 90 blocks asked again with one fact changed): 69 to 86 stay a block whatever changes, 70 with the enemy called standing. With block off the menu: run away 64,
  close in 21. Every attack is ruled out there (`lying_filter_off`, 295 pairs); 0 of 2,266 natural rows of data-t9 have the enemy on the floor; block is raised by 200 pairs. By model: r8, r7Y and t5 0 of
  11,255, step 160 2,121 of 3,570, t9 1,890 of 5,419. The cause is our reading of these three facts; no training has tested it.
- `johnfield.py`, 94 fields of our John in 14 games, about 166 ticks each: 51 ahead when cast, median 91 away after 30 ticks, 117 after 60, 233 after 120. He shoots into it in 15 of 296 questions with it under 100, 2 of 219 farther.
- `broken.py`: 991 breaks, free after 3 ticks (median), enemy within 100 in 888; within 45 ticks hurt in 86%, 44.8 HP lost, 6.0 dealt.
- `runroom.py`: ground gained in a second by running away: 15 with under 20 behind him, 20 with 20-59, 70 with 60-119, about 100 above. So under 60 it is wasted, above it is not.
- Landing questions (t9): dash toward 795 of 974, nothing 179. From 120+: the dash lost 35 HP and dealt 4 in 45 ticks (296), nothing 42 and 9 (25). A shot at 20-40: lost 42, dealt 4 (47 starts).
- Fifth punch in a hold, 20 games: enemy lost 34 HP in the next 60 ticks (89), after a throw at that point 26 (9).
- **Open, harness (`ghost.py`):** an enemy shot that has ended stays in what we read, because only our own shots are filtered on `logActive` (`src/state/arena.mjs`, F32 fixed one side). t9 games: 11 of 241 automatic blocks for
  a ball were for an ended one, and 36 of 49,458 questions named one as danger. In the ten games of 12-27 it caused all 3 blocks while John's field covered him; shots still in flight were left alone.
- **Ten games on the fixes** (`scratch/fixes-live-1227.py`, 12-27, 3 won 7 lost, the ten of 12-26 the same): no automatic block for a live shot John's field covers; no step back into a shot (3 changes of side, each before a new shot, none hit);
  4 ticks with an old answer in a drain move against 10. With the off-screen line back he ran away in 70 of 131 questions that had it (not a verdict: he never trained on the new pairs). Two more games were not kept (loop too slow, window covered).
- **Draft of 12-27** (heal and transform asked for by the owner: "those should be handled as well"; the rest shown to him, not ruled): price pairs spread in slices of about 50 MP on both sides
  (`build-flips-projectiles.mjs`), from more games, only the tested price keeps the 25 MP margin, `movecount.py` compares each move with data-t9; `louis_armour_hp` spread over 155-500 HP (`build-flips.mjs`); `own_field_shot` 12 pairs, one field 30-100 ahead, enemy on his row behind it (`build-flips-offscreen.mjs`), 0 checking pairs. Draft in `scratch/gaps-1227/draft`.

## F66. He reads the last two digits; the December 12 model drew a price almost perfectly (12-28, `scratch/gaps-1227/`)

**Corrects F64 and F65:** gaps between the example values are not the main cause of picks without the MP.
- `curves.py` (26 priced moves, 21 MP values, 16 saved questions each) and `digits.py` (steps of 5 MP): t9 jumps right at the price (heal 2% sure at 345 MP, 70% at 350), also for moves that had no price pair (flute,
  Davis's many punch). But its confidence repeats every 100 MP: two values 100 apart are alike (0.60 over all moves; heal 0.89, super arrow 0.88), 50 apart not (-0.06). It reads a number digit by digit.
- In the played t9 games (`digitsplay.py`): 327 of 347 heals without the MP came at MP ending in 50-99 (half of the questions did), like 350-399; the icicle 183 of 192 at 50-99, like 150-199. The explosion only partly. With the MP too:
  heal 28 of 29 at 350-374, 1 of 6 at 400-424, 2 of 41 at 500.
- **Step 160 of 12-12 on the same questions:** flat at 1-2% below the price and level above it for the heal, the explosion and the super arrow; weaker on the ice blast (about 20% below 50 MP). It had 15 heal pairs, none below 157 MP, 14 of the 15 good
  sides at 375-382. So neither the gaps nor bunched values spoil it by themselves.
- What differs (not separated): 264 price pairs for 46 moves against 288 for 29; learning rate 8e-6 against 1e-5; options read in name order (`fa6a635`); other families. On the checking pairs 12-12 passed 81% at step 160 and 100% at 200, t9 45%,
  36%, and 79% at 360 (`log.jsonl`, `mp_unaffordable_special`).
- Ways to show the price, t9 as it is (`altmenu.py`, 240 picks without the MP): "you have N" still 182 unpayable, "N MP short" 165, unpayable moves off the menu 0. Off the menu also changed 43 of 240 payable picks. 936 of his 10,211 special picks were unpayable (9%).
- `lying_filter_off`, 299 draft pairs, the biggest family: it pushes attacks down with the enemy on the floor, but the live menu hides them there (punch offered in 0 of 1,755 such questions).
- `our_guard_broken` is 177 of the 227 draft pairs that raise block (145 of 200 in data-t9): it lowers block at a broken guard and raises it on the other board. He makes that mistake 0 of 1,182 times.
- Broken guard: frames 112-114 read no key in any move, so a special "out of a block" exists only while the block holds (frame 110). No pair raises jump attack there. 1,070 breaks: punch 317 (47 HP lost), special 279 (36), jump attack 260 (56).

## F67. Neon and Grok on the repair (12-28, `scratch/review-1228/`: `brief.md`, `neon.md`, `grok.md`)

Checked by Claude:
- **The trainer's option shuffle does nothing since 12-19:** `flip_recs` shuffles the names (`train.py:582`), then `encode` sorts them (`vela3_encoder.py:178`, L18). Whether that hurt is not proven.
- **`train.py` `flip_loss`, the 0.1 term:** on a pair made from one moment it copies the kept moves' confidence from the good board to the bad one. All 299 `lying_filter_off` pairs are such pairs and keep block on the menu,
  so they copy how much he wants to block a standing enemy onto one on the floor. A plausible cause of the floor blocks, not proven.
- **Making `our_guard_broken` lower-only needs its own limits:** it then no longer counts for the 8% block limit, so all 473 built pairs could enter, and `unblockable_incoming` could fill up from 50 toward its 267.
- Only 2 of the 408 draft price pairs have the same last two digits on both sides (24 within 2 MP): both values come from one game. 97 of the 408 are `then_*` rounds (71 of 264 in data-t9, 0 of 288 in data-t8).

Both agree: same-ending pairs; far fewer floor pairs (Grok 1, Neon 25-30); broken guard lower-only; the 21 `hold_fifth_punch` pairs out; running away off camera lowered at any distance (Neon: 1,484 of 1,526 such picks
had 60 or more behind him); `ball_overlap_miss` (259) lower-only. They differ on the learning rate (Neon 1e-5, Grok 8e-6), heal pairs (Neon 14, Grok 4), transform pairs (16, 6), and a 160-step trial (Neon only).

**Round 2, with the history (12-28, `brief-2.md`, `neon-2.md`, `grok-2.md`):**
- **Options kept apart (L18, arXiv 2612.17970) never went in.** The owner approved it on 12-16 ("i care about the question checking all options not that the options check themselves", a08a1195:14); only the fixed name order was built
  (`2a8aacf`), and the messages to the owner did not say the other half was missing. Both reviewers advise against adding it to this run: the base model never read options that way, and the encoder, trainer and server all change.
- Shuffling did work in the 12-05 and 12-12 runs; reversing the menu still changed 21% of the 12-12 model's picks (F20).
- **Learning rate: both now say keep 8e-6** (Neon withdrew 1e-5). It was lowered on 12-19 because the 1e-5 run's probe mean fell from 0.56 at step 160 to 0.32 at 360; today's pick rule would have exported its step 320 (0.41).
- The owner's answer: "do all" (12-28). Options kept apart stays out of this training.
- Both withdrew or rejected the separate trial; Neon wants the MP and HP sweep logged at every eval step instead. Heal pairs: Neon 10, Grok 8; transform 12, 8; floor 15, 30. Shuffling in training: Grok yes, Neon no.

## F68. Behaviour check of the t9 games: two bad habits come from the good half of our own pairs (12-28)

Neon and Grok each read the t9 games (`scratch/review-1228/neon-behaviour.md`, `grok-behaviour.md`); the numbers here are counted again with `scratch/behaviour-1228/` (192 games, first question of a spell, HP over 45 ticks = 1.5 s).

- **Flips up while the enemy attacks:** 559 of 676 (83%), lost 29 HP; staying down lost 7 (over 4 s: 62 and 24). The 12-12 model stayed down in 226 of 228 and lost 3. The same 60 saved questions: t9 flips 81%, 12-12 step 160 0%, step 40 5%.
  Likely cause: every `flip_up_edge` pair praises the flip on its good board, a mid-stage fall with the enemy attacking (7 of 8 in data-t9, 8 of 10 in the draft), while the good board of `thrown_fall` praises staying down there (30 of 31 in data-t8, 4 of 4 in t9, 4 of 5 in the draft).
  `FLIP_EDGE_TO_THROWN_RATIO` in `select_flips.py` cuts `thrown_fall` from 50 built to 5. It fits both trainings; only a training proves it. Neither reviewer saw this; both proposed 30-40 new pairs. Example: `2026-12-20T06-32-30` ticks 676-815, 434 HP to 6, three flips.
- **Jump attack within 80 of an attacking enemy:** 23%, 12-12 model 1%. New in data-t9: 86 `melee_out_of_reach` rows that praise it up close (88 in the draft). It hit in 27 of 166 started. HP lost there is about that of the alternatives (34; punch 37, block 43), so Neon's "second biggest drain" is overstated; with a broken guard 56 against punch 47.
- **A ball due within 20 ticks:** block 457 of 735 (62%), lost 22; punch 31, run attack 66. Nothing in the draft raises block against a shot. All 40 `own_ball` good boards have the guard whole.
- **A second field on the spot:** 87 of 175 questions, 104 of 1,773 with no field up.
- **Explosion with the MP and HP:** 13 of 26 within 93, 6 of 8 at 94-120, 9 of 9 past 120 (3 spells).
- **Landing dash into a ball:** lost 63, waiting 57. 775 of 1,068 landing questions follow a flip.
- The reviewers differ on: run attack from far (Neon harmless, Grok add pairs), `own_ball` (Neon use the 40, Grok build 20 new). Neon's frame count says no fighter reaches a mid-stage thrown enemy before he lands; not checked.
- **After the owner's notes (12-28):**
  - Follow-up answers wait for their link with no new question (`followup.py`): 282 pressed, median 3 ticks, 13 of 10 or more. In 5 the enemy went from falling to lying meanwhile, none hit. Clip 20.1: answer at tick 558, key at 575, enemy on the floor from 566.
  - `airhits.py`, t9 and 12-12 games, enemy up: jump attack hurt him in 63 of 407 (Henry 6 of 18, Firen 12 of 33, John 19 of 182), leap attack 83 of 366, run attack 145 of 355, turning kick 102 of 316. HP lost in 30 ticks, whatever caused it.
  - `airstrict.py`, t9 games, a hit only when the enemy loses HP while the move itself plays (use this, not `airhits.py`): jump attack 30 of 269, leap attack 59 of 302. The three fighters that have both: jump 7 of 33, leap 59 of 302,
    so the leap is not better in general. Rudolf's leap by distance at its start: under 80 4 of 68, 80-200 31 of 51 (no clones out: 20 of 34), over 200 5 of 54. Deep 13 of 44, Davis 5 of 83. Henry's jump attack fires an arrow, which this misses.
  - The leap as a follow-up with the enemy on the floor: offered in 12 questions of the t9 games, picked in 0. `leapfloor.py`, 37 saved questions where he picked it with the enemy up, only the enemy's state changed: 33 of 37 to 5 of 37.
    None of the 300 floor pairs in data-t9 names the leap or any follow-up, so the rule carries over, but not fully. (With the full menu shown he then picks run attack 7 and jump attack 6; live those two are hidden.)
  - Clip 4.2's last jump is a landing dash (tick 1583): Firen 180 away and drinking, the dash carries 210, so he flew past him.
  - Balls by distance (`shotcut.py`): at 60-79 he lost 27 and dealt 17 after a ball, 29 and 14 after anything else; at 40-59 38 and 9 against 35 and 10.
  - Heal pairs sat at nearly the same MP values on 12-12 (15, "no" side 157-325) and 12-19 (12, 19-325), and only 12-12 drew the clean curve. So where the values sit does not explain the price mistakes.
  - `clipfacts.py`: in all 13 clips of groups 1, 4 and 5 the enemy was marked off camera at the question.
  - The three explosions picked past 120: one hit nobody, one hit because the enemy ran in, one was dropped for another move.

## F69. Davis's leap out of the many punch passes through the enemy: a lock, not his height (12-30, `scratch/final-1230/shadow/leapstrike.py`)

- A hit with a `vrest` keeps every later hit of that fighter off that enemy for so many ticks. The game's hit test needs `!(0<e.Je[s].D3[t])`, and a hit sets it
  (`0<d.Ao&&(0!=d.Ao?t.Je[i].D3[s]=d.Ao`). The many punch's last hit (frame 280) has 15; the heavy punch (frame 38) has none on the enemy.
- The leap strikes 8-14 ticks after the punch. With the enemy in the same place at the strike: out of the heavy punch 105 of 107 hit, out of the many punch 1 of 18. In all, 30 leaps out
  of the many punch struck and 2 hit, both 15-16 ticks after it. In 38 more he never struck, and when the lock was over the enemy was out of that place in all 38.
- What we said before was wrong: the enemy's height ("24-57 up" against "15 up"). The follow-up text that named the height is gone (12-30).

## F70. Training 1 on data-t12 collapsed into waiting: the pair loss pushed every score down together (12-30, `scratch/final-1230/collapse/`)

- Stopped itself at step 200: `wait` on 979 of 1,108 exam questions (668 before training), every two-sided family at 0%. He didn't learn to like waiting: the menu went flat. In the saved step 200 the mean score was -115
  (untrained -2, step 40 -47), the spread 0.08 (untrained 0.61), and `wait` led by 0.13 (Fable 5.2 on Qualia, 16 boards, `work/collapse/`). The 12-19 run slid too (-17 at step 40, -82 at 200) and stayed alive.
- Two causes, found apart by Neon and Fable. (1) `push` and the lower-only rule of `047a099` held the other moves still, so lowering every score at once looked like progress. (2) A one-sided pair chased
  the board it doesn't teach, which sank along, so its push never ended; 43% of data-t12's pairs only lower, none of data-t9's.
- Ruled out: the shuffled menu (`now_sorted`: 0 of 60 two-sided pairs through step 80).
- Small copies on a Colab T4 (all 24 layers, 80 steps, pairs only; 60 two-sided and 30 lower-only checking pairs; `out-colab.txt`, `out-colab2.txt`). "Closer" counts walk closer, close in and run in on their 90 good boards:

  | Pair loss | Two-sided right | Waits of 90 | Closer of 90 | Mean score |
  |---|---|---|---|---|
  | untrained | 1 | 58 | 3 | -3.0 |
  | as in training 1, sorted menu | 0 | 56 | 21 or more | not logged |
  | both causes fixed (`joint`) | 58 | 3 | 35 or more | -5.5 |
  | the same, untaught boards held (`hold`, in the trainer now) | 54 | 0 | 13 | -1.5 |
  | the model that plays now (t9, step 360) | 51 | not in its top 9 picks | 5 | -89 (Fable, 16 boards) |

- "Walk closer" came from the 50 `offscreen_close_in` pairs, which only raise it; no pair lowers `close_distance`. So `hold_loss`: on the board a one-sided pair doesn't teach, a raised move may not rise above the untrained model's level and
  a lowered one may not fall below. Not tried to the end: stopping the raise once the move leads (`hinge`, stopped before step 20).
- The log of a run now shows `menu_mean` and `menu_std` every 25 steps; the failed run was 45 below its start with half the spread at step 40.

## F71. The 12-30 model on the habit exam, and what that exam can't see (12-30, `training/train/models/t12-step200-bf16/log.jsonl`, event `habit_exam`)

- Step 200 was kept: exam 0.8639 (t9 0.7688), the only step past every gate; 96% of the 388 checking pairs right. All steps are on Qualia in `work/save/data-t12-d7c72ff0/run`.
- Mistakes, t9 -> new: flips up mid-stage 46 -> 2 of 60, beside a wall 26 -> 1 of 35, late jump attack at a falling enemy 14 -> 1 of 60, block at a floored enemy 27 -> 9 of 60, explosion from too far
  26 -> 5 of 40, special out of reach 12 -> 0 of 60, second field on the same spot 27 -> 0 of 38. About the same: a shot he should block 23 -> 25 of 60, landing dash into a hit 25 -> 23 of 53.
- **Worse:** John runs away with his own field up 0 -> 20 of 40 (0, 2, 25, 5, 20, 25, 20, 17, 10 at steps 40 to 360), running from an open enemy 0 -> 9 of 60, no strike at an open enemy in reach 5 -> 11 of 30.
  Not proven: with his field up the pairs mostly lower moves (18 second field, 11 own shots) and only 2 lower running, so running fills the gap.
- **The exam's score can be fooled:** a player that always punches scores 0.813, one that always walks closer 0.769, a random one 0.709. Only the stop rule's critical cells catch them. Read the picks next to the score.
  No cell asks about walking closer where it isn't useful.

## F72. The 12-30 model in games: he runs into the wall; and the same 12-05 model lost ground when the code changed (12-31)

- Seven CRAZY games, label `t12-1230`, all lost (`scratch/final-1230/t12-games.py`): runs away on 1,206 of 3,199 answers (38%; t9 in the same matchups 8%), a special on 5% (18%). 675 of the 1,206 had under 20 of room
  behind him; he stood within 60 of an edge on 6,959 of 15,554 ticks (45%; t9 in 90 games 11%) (`wall.py`).
- The exam showed it and was misread: step 200 picked `run_out` 129 times and `special_explosion` 17 times as its only special among the top 15; only 408 of the 908 menus with `run_out` count it as a mistake.
- **The lessons turned against attacking** (`lesson-map.py`, boards with `run_out` on the menu): data-t9 raises an attack or special 2,309 times and lowers one 2,309 times; data-t12 raises 841, lowers 1,454. No lesson raises
  `run_out`; 97 lower it, 35 of them at the wall. That the empty place went to running is likely, not proven.
- **Wins fell with the code too.** The 12-05 model (same weights, CRAZY): 19 of 28 on the code of 12-05, 48 of 91 on the first builds of the night of 12-12, 14 of 56 on the later ones; in the nine matchups both 12-12 stretches
  share 13 of 17 against 4 of 12. So the table 46% (12-05), 17% (12-12), 22% (12-19), 0% (12-30) mixes model and code (`models-table.py`).

## F73. The running away came from one sentence, and games can be played undrawn (12-31, `scratch/headless-1231/`)

- **One sentence.** 120 saved questions of 12-23 where t9 ran away, asked again (`wording.mjs`): as saved 120 of 120; only `run_in`'s line changed to 12-30's 3; `run_in` off the menu 1; only `run_out`'s line changed 57. On 120
  questions where he didn't run, the new line made none run. `422d557` (12-12 04:28) had made the two lines near twins ("Double-tap toward the enemy and run straight ahead" / "Double-tap away from the enemy and run
  straight"); in the 12-05 games they were clearly different and that model never ran. So the wall and off-camera pairs weren't needed against it. The 12-30 model had the new line and still ran (F72): that came from its training.
- **Test a wording before writing pairs.** First tries on the same model (`wording2.mjs`, 90 questions each): the flip out of a fall 65 -> 37 without "N of them without a body"; block at a floored enemy 42 -> 22 with a plainer line. Not checked: what
  they do where the flip or the block is right.
- **Undrawn games** (`undrawn.mjs`, no file in `src/` changed): the game is stepped by hand and all harness timers run on game time; answers get delays drawn from live ones. Same 30 matchups, t9: live 12-23 won 5, dealt 352, took 596;
  undrawn on today's code won 5, dealt 342, took 592 (95% range of the differences -99 to 77 and -44 to 42). Not the same code, so no exact proof; step 3 of `recipe.md` (tick by tick) is not done. 30 games take about 11 minutes.
- **Running less did not win more:** 8.8% -> 0.7% of the answers in those 30 matchups, 5 wins both times.

## F76. Source check of what was said 12-30 and 12-31 (12-31; rules and quotes in `training/clashes/engine-proofs.md`)

- **Holds in the source:** when Attack becomes the super punch, and that it costs no MP; the grab only on a dizzy enemy; a flip has no body box in any of its frames, for all ten (so "N of them without a body" says nothing new); only Davis has specials on his
  running frames, Defend rolls for the rest; the many punch's last hit locks its victim for 15 ticks and the heavy punch does not; Louis's transform needs HP under 150; John's heal runs 100 ticks and no hit ends it; all dice in the fight rules come from one table, and no
  fight rule reads the clock; the camera function also holds fighters inside the stage.
- **Was wrong:** "three punches make him dizzy" (two for Deep and Dennis); "no super punch of Woody's on record" (his flip kick is that move); so F74's 62 of 156 left out his: by the game's frames it is 91 of 156 (58%) for the 12-05 model and 3 of 173 (2%)
  for t9 (`super-recount.py`); G6's "about 6 ticks" for a broken guard (9 plus the freeze).
- **Menu faults found, not fixed:** (1) the ordinary punch's damage at an enemy the super punch would hit (F74), broken guard included; (2) "For 15 ticks after you get up, nothing can hit you" comes after a get-up count that already holds the crouch: it is 3 ticks too long;
  (3) "The stage edge and walls stop the run": his movement stops, but he goes on running in place until a key ends it.

## F75. Text changes tested on saved moments (12-31, t9, `scratch/headless-1231/cuts.mjs`, results in `cuts-1.txt`, `cuts-2.txt`, `cuts-block.txt`, `cuts-block2.txt`, `cuts-small.txt`)

- **Nothing here is in the game yet**; the owner sees every change first. The score is the habit exam's (F71: it can be fooled), so read the single mistakes too.
- **Passes:** the flip without "N of them without a body" (flips into an attack mid-stage 45 -> 19 of 60, at a wall 25 -> 10 of 35, right flips unharmed). "Run away from the enemy." for the double-tap line (missed blocks 22 -> 17 of 60).
- **Every shorter block line tried misses more shots he should block** (22 of 60 today): the owner's "Block. Stops thrown weapons and swings." 33, "from the front" kept 30, meter kept 28, "coming at you" 25 (floored enemy 27 -> 15).
- **"After you choose it" for "after the keys" makes t9 worse** (half exam: missed blocks 12 -> 17 of 30, out of reach 7 -> 12 of 30): only together with a training, as agreed.
- **About neutral on the half exam:** said-twice and shorter-number cuts. Not run: `wait`, `stay at the stop distance`, all cuts together.

## F74. The punch chain stops before the super punch (12-31, `scratch/headless-1231/`)

- **Plain Attack at a dizzy enemy in reach is the super punch** (`training/reference/comment-facts.md`, frame 70). After a punch at a staggered enemy one landed within 3 s in 62 of 156 cases for the 12-05 model, 2 of 107 for t9 (`chain.py`).
- **When Attack gives the super punch** (`super-range.py`, both sides, saved games since 11, enemy open 3 ticks before, depth within 14): within 60 in front of a dizzy enemy 473 of 473, of a guard-broken one 1,869 of 1,947 (96%); at a
  staggered one 132 of 3,222 (4%). Past about 80 it is the ordinary attack. Game data: only frames 112-114 (broken guard) and 226-229 (dizzy) carry the box that allows it. The menu treats neither right (`pain` covers the dizzy fall only).
- **What it earns** (`dizzy.py`, 624 dizzy spells on crazy since 11, both sides): HP the dizzy fighter lost in 4 s: super punch 79 (ours, 90 times) and 89 (the computer's, 149); grab 52 (ours, 92). Not the same moments, so no exact comparison.
- **t9 grabs in 86 of 86 saved dizzy moments with punch on the menu**, whatever the text said, the true damage included (`chain-text.mjs`). `data-t9` has 70 `grab_after_recovery` pairs (intentional, the owner 12-31) and none that raise punch there.
- **The menu's number is wrong there:** `moveFacts` takes the fall from the super punch (`asHit`) but the damage from the plain punch, so it reads 20 to 35 where the hits do 35 to 70 (`dizzy-menu.py`). Henry and Rudolf get no `punch` at all: their
    Attack shows as `shoot` with the arrow's or star's damage. Not fixed yet.
  Checked moment by moment (`dizzy-check.py`): of 129 hits that landed on a still dizzy enemy within 15 ticks of picking `punch` or `shoot`, none was a plain punch; 93 were logged as the super punch and Woody's 15 as `flip_kick`.
- **Staggered enemy, 110 moments:** without the jump attack's damage number punches go 57 -> 72 and jump attacks 18 -> 4; telling him that punches chain made it worse (34, and 11 when written as a combo).

## Archived findings, one line each

| # | What it taught | Where the fix or check is |
|---|---|---|
| F1 | Guard breaks rose from 0.5 to 9.5 a game and over half the HP lost followed one: step 160 stood in front of far more volleys. | `rulings.md` "Move away from constant blocking"; count again with `touchup/tools/guard-breaks.mjs` |
| F2 | A pending answer was thrown away after every reflex, so he stood idle while the next hits landed. | fixed `97e805f`: only a reflex's start or a knockdown drops it (`createInvalidationCounter` in `src/executor/loop.mjs`, `scripts/check-menu-dispatch.mjs`) |
| F3 | Block went from 0% to 45% of picks, two thirds with nothing being swung. | cause in F4 and F65; `behaviour-stage.md` section 4 |
| F5 | A quarter of attack attempts were cancelled by a newer answer before they started. | `SETUP_HOLD_TICKS` in `src/executor/loop.mjs`; `loop.attackReceipts` in each manifest |
| F6 | The old refusal to block a guard-breaking hit almost never fired (2 moments in 25 games), so it is not what the 12-05 model did better. | `rulings.md` "The automatic block" |
| F7 | The reflex answered an enemy gust within 0-3 ticks. A delay was added and taken out again. | no delay: `a787a07`, `scripts/check-dodge.mjs` C14, C17, C18 |
| F8 | A block that breaks the guard costs 39-50 HP over 30 ticks, the same move unblocked 56-60. So blocking it is still right. | `rulings.md` "The automatic block"; engine-proofs G6; `touchup/tools/guardbreak/q3-summary.mjs` |
| Runs of 12-05 and 12-12 | 12-05: attack rows were copied moves seen 13 times, best at step 100. More loops when serving (K 1-4) bought nothing. 88 one-sided flute pairs made him stay down 99% of the time. | no attack rows, 360 steps (`training/train/run.sh`, `rulings.md` "Recipe"); `training/AGENTS.md` rule 5 |
| F9 | With the pending answer kept and the old guard check back: guard breaks 12.1 to 4.4 a game, idle 12.3% to 7.8%; five games. | the answer part is F2's fix |
| F10 | Running backwards for no reason, jump attacks from far, shots at an empty line, unwanted rolls. | line hold `34f7d1f`, `a21380b`; rolls `e34a8b7`, `5afd8e5`, `9c7b213`; running away: F34, F46 |
| F11 | Woody cast "teleport to an ally" with no ally there. | fixed `f41b21a` (`ALLY_ONLY` in `src/state/options.mjs`) |
| F12 | Henry played the flute the moment he had 350 MP, also far out of its reach. | `rulings.md` "Henry's flute"; no flute in MP pairs (`3ad77ba`) |
| F13 | 23% of shots were picked with the enemy off our row, and flew past. | fixed `34f7d1f`, `a21380b`: he lines up first (`src/executor/actions.mjs`) |
| F14 | MP pairs taught ally moves with no ally and the flute out of reach, and skipped each fighter's cheapest special. | fixed `3ad77ba`, `bddbbc1`, `f41b21a`, `0166777` |
| F15 | In the 12-12 training later steps blocked less and picked fewer unpaid specials, but walked in more and failed more probes. No step was best at everything. | `training/train/pick_reason.py`; `rulings.md` "Recipe" |
| F16 | Quiz questions could be answered from their wording (longest option, a price printed in the question), and on scenario groups always waiting scored 60%. | fixed `3261ca9`, `f5460f2`, `9880766`; "untested" in `training/train/train.py`; F39 |
| F17 | Nothing ruled out walking into a hazard, and jump attacks were left out of the reach and invisibility lessons. | pairs built `6a09212` (`field_punishes_walk_in`, `invisible_filter_off`, `melee_out_of_reach`) |
| F18 | The landing "second jump" was a dash the wrong way. | fixed `e11fdb3`; F26 |
| F19 | Questions doubled in length since November: more options on the menu and more facts in the state. | measure with `scratch/ask-size.mjs`; times in F20 |
| F21 | He picked a special without the MP mostly where a move had no MP pairs (Freeze's ice blast, Firen's fire ball). | pairs added `0166777`, `51de1bd`; now F63-F65 |
| F22 | Picks 1-5 MP short are partly harmless: the MP grows back before the press. No pair sits within 25 MP of a price. | `MP_MARGIN` in `training/pair-margins.mjs` |
| F23 | Keeping a block answer through an automatic block would save 0.3 HP a game. | `rulings.md` "Decided not to build" |
| F24 | Of plain stars and arrows, 10% reach us within 2 ticks of showing and 53% within 5, so any delay on the reflex costs hits. | no delay: `a787a07`; `rulings.md` "No artificial reaction delay" |
| F25 | The offline graders saw every ball as brand new while the reflex had a delay. | gone with the delay, `a787a07`; `training/scripts/check-paid-cancel.mjs` 4c |
| F26 | A landing dash goes along the leftover drift unless the direction is held until it starts. | fixed `e11fdb3`; engine quote in the full text |
| F28 | Firen's and Dennis's drain moves ran on while they could not hit, in 14-18% of their time. | taught, not automatic: `rulings.md` "Drain moves"; `drain_stop` pairs |
| F29 | Two run steerings of 12-08 covered moments that hardly happen (3 of 873 run-aways, none hit). | `rulings.md` "Decided not to build" |
| F30 | A lying fighter has no body box, so no hit box, a drain move's included, can touch him. | engine-proofs "Hitting a falling body" |
| F32 | Balls of ours that were gone were still told to the model, and he blocked them. | fixed: `readArena`, `dropGone` in `training/history.mjs`, `scripts/check-fight-screen.mjs`, `check-data.py` |
| F33 | A recorded game started late, after the enemy's first hits. Recorded and unrecorded games before 12-23 don't compare. | fixed `9845656`: 0 of 90 since |
| F35 | He read Louis's HP limit for the transform only weakly. | pairs back `6b789dc`, spread over 155-500 HP (F65, draft) |
| F41 | Which fighters have a special out of a hold, and that nothing taught them. | `followUpOptions` in `src/state/options.mjs`; `hold_special_mp` pairs |
| F42 | Harness faults seen in the t9 games: hold prices missing, a false hold, late recordings, the block facing the wrong way. | fixed `f863980`, `94f643e`, `2adf2ca`, `9845656`, `ca249cc`; checked again in 90 games with `scratch/fix-check.mjs` |
| F43 | The "same-fighter" pairs in data-t9 are Rudolf turned into the enemy he caught, which is allowed. | `rulings.md` "No mirror matches"; `check_mirror` in `check-data.py` |
| F44 | He never picked "stop" in a drain move (0 of 821), but block ended it 34 times. | two-choice menu `3da1412`; `drain_stop` pairs |
| F45 | The brake before a move was held back 6.5 ticks by our own double-tap guard. | fixed `4d9ad63` |
| F50 | LouisEX's run read as an attack and his air push repeated for 100 MP; 42 of 551 answers in a drain move came after it ended. | fixed `f60ad32`, `e8a3af0` |
| F52 | The landing pairs of data-t9 show 1 tick before landing, while live questions come 4-5 ticks before. The 90 games of 12-23 are in the data on purpose since 12-26. | repaired `6f0aabd`; `rulings.md` "The 90 games of 12-23" |
| F56 | 32 saved games have several living enemies, not 3: older games are rebuilt from their ticks. | `training/multi-enemy-games.json`, `training/build-flips-count.mjs` |
| F57 | A drain move's first ticks had the full menu, and a special out of a block with the enemy behind went the wrong way. | fixed `f711030`, `b47883d`, `e8a3af0` |
| F59 | The game's camera can be rebuilt from the ticks of any game. | `training/camera.mjs` |
