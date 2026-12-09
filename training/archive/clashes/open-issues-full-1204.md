# Open issues from the owner's game notes (r7Y games, 2026-11-25/26)

One row per cause, with the runs and ticks that show it and a check anyone can rerun. Update the row when a fix lands
or a check fails; delete it when it is closed and committed. Runs are in `jev-harness/runs/<id>/` (`notes.jsonl`,
`judgements.jsonl`, `ticks.jsonl`), all on CRAZY. 30 ticks a second.

Series: `r7Y-1126` (20 games, 13 won, 2026-11-25T22-21 to 22-53), `r7Y-blockworn-1126` (2 Deep v Henry, both lost),
`r7Y-hold-1126` (stopped at game 14 of 20: 9 won, against 8 on the same 14 matchups in `r7Y-1126`).

**How to read a note:** `python -I neon-plan/scratch-r7/note_context.py jev-harness/runs/<id> --before 90` (run from
`jev-harness`) prints every ask in the 90 ticks before each note (state, top 4 choices, withheld options and their rule)
and tick by tick who held the keys (`student` the model, `drex` before 12-04, `reflex`, `idle`), the keys, frame, HP and the foe. Check who
pressed the keys before blaming the model: in the notes below the reflex, not the model, raised two of the blocks.

## Status

| # | Cause | Status |
|---|---|---|
| 1 | Plain attacks offered in the block pose, where none starts | **Reverted 11-27** (`0e914e4`, the owner: no options removed by code). The state now says `pose_ticks_left` (`6c3c77f`); a Fact School fact is for the next build |
| 2 | Chosen attacks cancelled by the next answer before they were pressed | `f5fb099` (setup hold), 14 games; the idle re-ask releases it since `a67bd81` (11-29), and follow-ups are their own answers since `fb3d208` (11-30). No game since |
| 3 | A special chosen in the block held back by each incoming arrow | **Closed** by the one block rule (`ed61c4c`, 11-30): a block keeps the keys only until the model answers an ask sent after the danger came into view, arrows and stars included. `blockWorn` (`ec6d3f1`) is gone with it |
| 4 | A block does not hold off the fire run; a block raised early lapses (12 ticks) | Changed 11-30: the reflex block only in the last 6 ticks before a hit (`d0bf265`), and the model's answer stands after it has seen the danger (`ed61c4c`). The run steers along the lanes at 1.58 (LEDGER, 12-01). Not seen in a game since |
| 5 | Blocking a multi-hit rush whose last hit breaks the guard | Open. The block hands over to the model's answer (`ed61c4c`); the proposal to check the whole rush is not built |
| 6 | Hold: throws after 2 punches; 4 punches then a throw is best | Rule rows retired for the touch-up (the owner, 12-02): the hold is taught as facts (`housekeeping-1202.md` D7, D13); the menu should follow the timer (A11) |
| 7 | Reflecting specials are never described or taught as reflecting | **Text fixed** in jev-harness 4487357 (12-01, `options.mjs:420-425`); kept by the owner, 12-02 |
| 8 | Ice sword in hand: swung in 2 of 72 asks | Data gap, next build |
| 9 | Answers chosen while getting up land after the next arrow | Open. The flip is asked mid-air and timed for the landing (`0181e1f`), plain jumps too (`3fbaa15`); getting up from lying is unchanged |
| 10 | Facts about the fire run not in any option text; which specials counter it, per fighter | Engine rules R1-R6 (11-27); LouisEX added, Woody's knee open; game check missing |
| 11 | Freeze's Down_punch told and treated as a ball-breaker; it is an ice column | **Fixed** 4487357 (`profile.mjs` `clashOf`); the column line still omits piercing and breaker shots (housekeeping A8) |
| 12 | Force field text: "a normal or piercing ball is sent back"; Deep's ball and the super arrow vanish | **Fixed** 4487357 (`enemykit.mjs` field text); Dennis's chaser left (housekeeping A8) |
| 13 | Ice ball against the 7 balls it turns: the text leaves out that it flies on | **Text fixed** in jev-harness 4487357 (12-01); seen in a scripted test 11-27 |
| 14 | Breaker against breaker and piercing against piercing: both vanish; enemy text and Fact School disagree or are silent | **Enemy text fixed** in 4487357; our own shot's one-word tag still has no same-class line (housekeeping A8) |
| 15 | A held weapon's swing sends a normal ball back (ice sword: as ice); never told, timed as a fist | **Partly fixed** in 4487357: the swing's send-back is said (`options.mjs:187-188`); the swing timing and the ice sword's Deep-ball wording are open (housekeeping B5, A8) |
| 16 | Henry's and Louis's wind told as a ball thrown; it is a 15-tick gust, Louis's both ways | **Fixed** 4487357 (`enemykit.mjs`) |
| 17 | A special chosen against an arrow or star never counts as stopping it (`stopsBall` is energy-ball only) | **Moot** since `ed61c4c`: `stopsBall` no longer decides whether the block hands over; any answer after the danger was seen does |
| 18 | Our text says a block does not stop the ground fire; the code blocks it (the burn comes once the guard breaks) | **Fixed** 4487357 (`enemykit.mjs` `groundFireText`; Fact School `ground_fire_block`) |
| 19 | The fire-step reflex cannot move a fighter that is in the block pose | Owner (11-27): "we need this fixed". Cause traced; fix proposed below; **fixed** 12-02 (e98efac; part 3 with #17) (`reflex.mjs` fire_step, around line 517) |
| 20 | A follow-up window hid the link opening right after it (Deep 275 → 276, Dennis 88 → 89, Woody → 219, Davis → 281) | **Fixed** (jev-harness, council lf2-s9): each link has its own start; check-options #20 case |
| 21 | `groundFireUnder` (`arena.mjs`) and `fireUnder` (`reflex.mjs`) check `<= 12` (`Z_TOLERANCE`) instead of `< 16` (`BOT.HIT_Z`, `px.js` default when `itr.zwidth` is unset on `firen_flame` frame 52), missing ground fire at 13–15 off in z | Fixed; merged into main 12-04 for the touch-up run (owner: "i want them merged and going into the next run") |
| 22 | `louisArmour` (`arena.mjs`) omits `'dashing'` (state 5) from `ARMOUR_ON` and returns `null`, while `px.js` grants Louis passive armour in state 5 | Fixed; merged into main 12-04 for the touch-up run (owner: "i want them merged and going into the next run"); 12-04 the owner approved short text: the rule once in his enemy move list, each tick only `on`, `off (attacking)` or `off (guard above 1)` |
| 23 | `arena.mjs` (`aligned`, `lineOf`) and `options.mjs` (`lineText`) treat `<= 13` (`AIM_MAX_Z`) as "on your line", while `actions.mjs` still forces depth steps down to `AIM_MIN_Z` (9) / `ON_LINE_Z` (4) for aimed ranged specials | Fixed; merged into main 12-04 for the touch-up run (owner: "i want them merged and going into the next run") |
| 24 | `comboReady` (`actions.mjs`) waits up to `ARMED_WAIT = 6` idle ticks for `aheadReader` to lapse, while `px.js` `sg..dg` have no timeout at stages 1–2 and reset only on a newer key press (`fg`) | Fixed; merged into main 12-04 for the touch-up run (owner: "i want them merged and going into the next run"); 12-04 replaced (owner: "agreed") by two-beat typing: Defend+direction, then the last key once the frame takes the combo; the leftover detection, extra Defend and give-up are gone. `check-motion.mjs` 1b: 1560/1560 leftover cases fire the intended special (one-tick typing: 1320) |
| 25 | `weaponTip` / `weaponSwing` (`frames.mjs`) take `Math.max` over all weapons, so enemy weapon swings always read `bdefend: 60` (`weapon2`) and `swingBlockWorks` (`reflex.mjs`) refuses to block whenever `guard > 0` | Fixed; merged into main 12-04 for the touch-up run (owner: "i want them merged and going into the next run") |
| 26 | `train_r4.py` final eval reloads `best` backbone (`strict=False`) over last-step `HEAD_PARTS` (`head_mlp`, `head_out`), mixing `best` backbone with last-step head weights in final `eval_head` / `select_score` (served `best/model.safetensors` unaffected) | Fixed on main c23f379 (12-04) |

Engine rules behind 11-17, each with a check: [engine-proofs.md](engine-proofs.md). The owner's 11-25 comments that
raised them: [feedback-1125.md](feedback-1125.md).

## 1. Plain attacks in the block pose (reverted 11-27; a fact instead)

- **11-27:** the owner said "i don't like removing stuff from the menu deterministically" and agreed to teach it.
  `0e914e4` reverts `70cbb7a`. `6c3c77f` adds `pose_ticks_left` beside our stance in the block pose or with the guard
  broken: the ticks until the pose ends, from its frames. On `2026-11-25T23-42-18`'s asks it reads 4 at frame 110,
  wait 9, and 11 at wait 2. r7Y was not trained on this line. Next build: a Fact School fact that only a Defend-combo
  special starts from the block pose, and that a blocked hit starts the pose again. The text below is the history.

- **Mechanic:** the block pose is frame 110 (wait 12, then standing) and a blocked hit holds frame 111 (wait 0, then
  110). Their transitions carry only Defend combos (Firen: D>A, D^J, D>J, DvJ); no plain Attack, run or jump.
  Check: `node -e "import('./src/lf2data/tables.mjs').then(({framesFor})=>{const f=framesFor(7);console.log(f[110],f[111])})"`
  in `jev-harness`. The executor already waits for standing or walking before a plain press (`actions.mjs` `canStart`).
- **Evidence:** Firen v Dennis `2026-11-25T23-29-48` ticks 1044-1050: punch chosen, frame 110 every tick, no key sent,
  guard broken at 1050. Firen v Freeze `23-45-45` ticks 2386-2425, point blank: answers flip between punch (86%) and
  defend; Firen had 500 MP and never chose the explosion, which frame 110 does start (D^J).
- **Count, all 36 r7Y games:** a plain attack was chosen in 152 asks whose pose outlasted the answer's lead; keys went
  in for 53 (35%), a median 11 ticks later; the guard broke within 30 ticks after 73 (48%). With the pose ending before
  the answer landed: 33 asks, 19 pressed a median 3 ticks later, 1 guard broken. Rerun:
  `node scratch/block-plain-asks.mjs r7Y 2026-11-25T2` in `jev-harness`.
- **Fix:** such options are withheld (`cannotStart`, `options.mjs:307`) while the pose outlasts the answer's lead.
  `node scratch/options-diff.mjs r7Y 2026-11-25T2` rebuilds the 9,525 logged asks: only frames 110-111 lose options.
- **To check in games:** fewer guard breaks after a block; specials from the block chosen more.
- **How it is built:** in `buildOptions` (`options.mjs:307-320`), when our fighter is blocking or its guard is broken,
  `ticksToEnd` counts the ticks left in the pose (frame 110 waits 12; 112-114 wait 2 each). If that is more than the
  answer's lead (`answerTicks`), every move whose input is not a Defend combo (punch, shot, run, dash or rush attack)
  is deleted from the menu and logged as withheld (`cannotStart`, "a plain attack does not start in the block pose,
  which lasts N more ticks"). Specials (Defend combos), defend, roll and the rest stay. When the pose ends before the
  answer lands, nothing is withheld.
- **The owner (11-27): "This seems like a harness intervention ... I don't like this idea."** Strictly, the attack is
  not impossible, only late: the executor presses it once the pose ends (35% did, a median 11 ticks later). House rule
  4 (`PLAN.md`) allows physical-legality filters; this one is a timing filter, so it sits on the line. The other way
  is a fact instead of a filter: the state already says `blocking`; add how many ticks the pose has left, and teach
  in Fact School that a plain attack starts only once the block pose ends (12 ticks from the press, G4). Decision for
  the owner: keep `70cbb7a`, or revert it and add the fact.

## 2. Answers cancelling a chosen attack (fixed)

- **Evidence:** in the 20 `r7Y-1126` games the answer changed every 4 ticks (median); a special needs about 5-15 ticks
  from its first key to firing. Deep v Henry `22-34-42`: 5 of 38 chosen attacks pressed.
- **Fix `f5fb099`:** no timed re-ask for up to 15 ticks while a chosen attack is set up; a real change still asks, and
  replaces it only if the attack's probability is under half the new top choice's (`loop.mjs:23`).
- **Result, same 14 matchups:** 9 won against 8; attacks pressed 185 of 405 (46%) against 227 of 527 (43%); answers
  dropped for a newer one 249 against 301. Deep v Henry won for the first time (10 of 40 pressed). Recount from
  `manifest.json` `loop.attacksChosen`, `attacksPressed`, `superseded`, labels `r7Y-1126` and `r7Y-hold-1126`.
- **How long a set-up really takes (11-27, the owner: "the harness doesn't take 15 ticks to set up the attack unless
  it's ... lining up"):** the owner is right. From the tick a chosen attack takes the keys to its first Attack or Defend
  press: median 0 ticks in both series; 387 of 445 pressed within 5 ticks before the hold, 211 of 264 with it; 6-15
  ticks for 43 and 44; over 15 for 15 and 9. The slow ones are the line-ups: 85 and 57 moved first, a median 6-7
  ticks. So the 15-tick hold changes nothing for most attacks and only protects line-ups. Still unexplained: 142 of
  500 attacks (28%, against 274 of 849, 32%) were replaced by another answer before any press. Next step, offline:
  what replaced them (a change that asks at once, or a timed ask after 15 ticks) and whether the hold should end
  with the line-up instead of at a fixed 15. `node scratch/setup-ticks.mjs r7Y-1126 r7Y-hold-1126` in `jev-harness`
  (episodes counted per key take-up, so totals differ from `attacksChosen`).
- **What replaced them (11-27, same script):**

  | | without the hold | with it |
  |---|---|---|
  | another attack | 103 | 39 |
  | wait | 78 | 39 |
  | close in | 35 | 16 |
  | jump back | 29 | 23 |
  | defend | 11 | 16 |
  | other | 18 | 9 |

  The switch came a median 5-6 ticks after the attack took the keys (90th: 17-22). Most switches happened mid
  line-up: 120 of 274, and 57 of 142 with the hold. In all, 205 attacks needed a line-up before the hold and 85 of
  them were pressed; with the hold, 57 of 114. So the line-up is where attacks die. The hold cut swaps to another
  attack (103 to 39) but not swaps to wait or jump back.
  Open question for the owner: should a line-up count as part of the attack (no re-ask until it is pressed or a hit
  is taken), rather than a fixed 15 ticks?

## 3. Special held back in the block by arrows (fixed)

- **Evidence:** Deep v Henry `22-34-42` ticks 681-716: `special_blast` chosen 6 times at 40-48% with 98-122 MP (cost
  75), no key pressed, MP never spent; guard broke at 715.
- **Cause:** the rule that waits out a star or throw before starting a special waited on every arrow (one every ~10
  ticks). **Fix `ec6d3f1`:** it no longer waits when blocking that arrow would break the guard (`blockWorn`,
  `reflex.mjs:250`). Both check games still lost; the bigger cause there was #2.
- **What a ball does to Henry's plain arrow: both are stopped (engine; the owner's reading).** `henry_arrow1` is a
  light weapon (`_res_data/_data.txt:42`, type 1) whose flight frames 40-55 (state 1002) carry a hit box and a body
  (`henry_arrow1-r.txt`, `<f 40 throwing>`); Deep's ball is type 3 (`_data.txt:44`). In px.js `IgUc` (starts at byte
  900219), checked both ways each tick the boxes overlap:
  - arrow's box on the ball: a ball hit by anything but a fighter or a held weapon goes to frame 20, destroyed
    (907323: `(0==t.Je[s].e0.type||t.Je[s].dh<0)&&2!=d.effect...` else `t.Je[i].Ts=20`); the arrow, an attacker in
    state 1002, is knocked out of flight (906497: `1002==t.Je[s].e0.f[t.Je[s].Ts].state&&(t.Je[s].Ts=t.we(238,16)`);
  - ball's box on the arrow: a state-3000 attacker goes to frame 10 and explodes (905319: `...||(t.Je[s].Ts=10`); a
    type-1 victim is knocked out of flight (906497 region: `1==t.Je[i].e0.type&&(t.Je[i].w3=1,t.Je[i].Ts=t.we(239,16)`).
  To refute: read those offsets (`node -e "s=require('fs').readFileSync('px.js','latin1');console.log(s.slice(906300,906900))"`
  in the game's `resources/app`).
- **Withdrawn (2026-11-26):** "they pass through each other in 71 of 103 meetings". That scan (`arrow_vs_ball.py`)
  counted any pair within 40 in x as a meeting, ignoring height and box sizes. The logs carry no boxes and no object
  frames, so they cannot show contact; the finer scan (`arrow_ball_cross.py`) is just as mixed (dy <= 20: 47 ball gone,
  39 both on). A scripted in-game test (Deep's blast fired into one arrow, no model) settles it once games are allowed.

## 4. Blocking the fire run, and how long a block lasts (open)

- **Evidence:** Henry v Firen `23-42-18`: the model chose defend at ticks 1437-1447 (83-88%) with Firen's fire run 210
  to 110 away. The block went up at 1440, the pose ended at 1452 (frame 0, no key), and the run hit at 1453 (burning,
  318 to 274 HP). In this case the block had already lapsed before the run arrived.
- **A block does not save you from the fire run (the owner is right), even when it is up in time.** Logs: in every
  block against the run (34, `python -I neon-plan/scratch-r7/block_vs_firerun.py 40`), the first touch is blocked
  (frame 111) in 30, but our fighter is burning within 40 ticks (1.3 s) in 33 of 34.
- **How, by the code (engine-proofs G1-G3, G5):** each run touch (frames 257-261: bdefend 16, effect 2) is blocked
  and adds 16 to the guard. Firen runs on through the blocker and lays ground fire under them (firen_flame frame 52:
  bdefend 3), which is blocked too and adds 3 a touch. The meter falls only 1 a tick, and not during the hit freeze.
  Two run touches plus a few chips pass 30, the guard breaks into state 8, which every hit lands on, and the ground
  fire or the run then burns. Logs agree tick by tick: `2026-11-18T22-56-19` 583-604 reads 16, then 15 down to 11,
  then 27, 30, 31 (broken, frame 112), then 45 (the value a landed hit sets) and burning. Of the 33 burns, 20 began
  with the guard broken (`python -I neon-plan/scratch-r7/firerun_burn_path.py 40`).
  - (Corrected 11-26: this said the second run touch alone breaks the guard. Two touches reach about 27, so the
    ground-fire chips are what push it over 30.)
- **How long a block lasts, now from the code (engine-proofs G4, T5):** a block raised by a key lasts 12 ticks
  (frame 110, wait 12, entered before the frame update). The next can start 2 ticks after it ends: the cooldown `d3`
  is 3 while in 110, falls 1 a tick, and Defend must be held and freshly pressed within 5 ticks. A blocked hit
  restarts the pose through frame 111, and that pose lasts 13 ticks plus the hit freeze. The logs agree: 12 ticks in
  83 of 108 blocks, and a re-block 2 ticks later in 25 of 36 (`python -I neon-plan/scratch-r7/block_length.py
  2026-11-25T2`). The comment at `actions.mjs:72` ("lasts 13 ticks") is right only for a pose renewed by a hit.
- **Proposal:** add to the defend text: the block lasts 12 ticks from the press, then it can go up again about 2
  ticks later; and for a move that hits again every N ticks, that its repeated hits add up on the guard meter. Facts
  only, no verdict.
- **Holding Defend (the owner, 11-27: "if I kept pressing control, it would eventually go down ... after 12
  ticks?"):** yes. A held key starts one block; when it ends 12 ticks later the fighter stands open until Defend is
  let go and pressed again (engine-proofs G4).
- **Against the run, the counter is a special, not the block (the owner, 11-27), for every fighter:** engine-proofs
  R1-R6 and the per-fighter list there. A hit that lands on Firen ends his run; only piercing balls, ball-breakers and
  John's field are sure to land through the fire.

## 5. Blocking a multi-hit rush (open)

- **Evidence:** Freeze v Louis `23-31-40`. Ticks 870 and 971: the **reflex** (`block_swing`) raised the block when
  Louis's rush kick was 4-5 ticks from hitting (it acts only within 6 ticks, `reflex.mjs:10`), not early. Louis's D>J
  (`1000foot`) kicks on frames 250, 252, 253 and 255 (bdefend 5 each) and ends on frame 257 (bdefend 60, fall 70). The
  guard held through the small kicks and broke at 888-889, then Freeze fell at 897. (The 45 the log shows there is the
  value a landed hit sets, engine-proofs G2, not the meter at the break.) Jump back cannot start
  from frame 110 (no jump transition), so `cannotEvade` there is right.
- **The way out was there:** at tick 997 the model chose the ice column (D>J, which frame 110 starts) from the block,
  and Louis was frozen by 1015.
- **Proposal (not built):** the reflex tests only the next hit against the guard (`swingBlockWorks`). Test the rest of
  the move's hits too, and when they break the guard mark the block worn, so a special or roll the model chose takes
  the keys, as `block_thrown` already does. Removing the block reflex (the owner, 11-26 note at 1047) would leave hits
  under 6 ticks out unanswered: a model answer needs its lead (3-5 ticks) plus the reply.
- **Revised 11-27 (the owner: "be absolutely sure about the stuff that breaks any guard"):** "breaks the guard" does
  not mean the block is wasted. A blocked hit takes a tenth of its damage and knocks nothing down, even the one that
  breaks the guard (engine-proofs G6). Louis's rush kick: blocked 11 HP and a broken guard for about 6 ticks while he
  recovers, unblocked 110 and a knock-down. Which hits break a guard is not a hand list: it is read from each frame's
  bdefend in the data (`reflex.mjs` `bdefendOf`, `profile.mjs` `strikeOf` `breaksBlockAt`), and the rule is the
  game's (over 30 on the meter breaks it, over 60 goes through). The harness does hold back a block when the next hit
  would break the guard (`swingBlockWorks`, and `guardHolds` for thrown things), which on this reading can cost more
  than blocking. The comment there cites one count (Deep's bdefend-60 swings, 2026-09-28: 33.0 HP over 30 ticks with
  the block against 33.9 without). So the proposal to mark the block worn here is withdrawn; first count, offline,
  HP lost in the 30 ticks after blocks that ended in a guard break against hits taken unblocked, per move.

## 6. The neck hold (owner chose 4 punches then a throw; superseded 12-02: facts only, no hold rows, `housekeeping-1202.md` D7, D13)

- Davis v Firen `22-50-26` tick 1251: `punch_held` twice, then `throw_forward` at 84-87%. Damage: 2 punches + throw 60,
  5 punches 75, 4 punches + throw 90 (`options.mjs` hold text). The student's copy cuts the 5th-punch and damage
  sentences (`student.mjs` `LEARNED`, the last two patterns); no punches-left count; training has no 2-punch
  moments and labels throw at 3 in 18 of 20. Details: grab.md.
- **It is every hold, not one game:** in all 36 r7Y games, with 2 punches done the answer was throw 40 of 40, and 12
  of 13 holds ended 2 punches + throw (`node scratch/hold-choices.mjs r7Y 2026-11-25T2` in `jev-harness`).
- **For the next build (owner, 11-25: facts, not move text):** hold rules as Fact School facts; action rows labelled
  punch at 0-3 punches started and throw at 4, which is 4 punches, then the throw; relabel or drop the 18
  throw-at-3 rows. feedback-1125.md 3.1-3.3.
- **From the code (engine-proofs H1-H3, `python -I neon-plan/scratch-r7/hold_timer.py`):** the hold is a 300 timer
  that loses 7 a tick in the idle grip and about 50 a punch, and it ends only on the idle grip. At the harness's
  current key timing (about 1 extra idle tick per punch), every fighter gets 5 punches and can throw after at most the
  4th, so 4 + throw (90) is the best there. With a punch pressed on the grip's first tick, 7 of 10 fighters get 6 and
  can throw after the 5th (105). With 2 extra ticks, the hold ends after the 4th punch with no throw. So the Fact
  School fact should not say the 5th punch always ends the hold. Owner: keep 90 at the current timing, or tighten the
  punch keys first?

The sections below keep their investigation as written; the status in each heading is current (12-02).

## 7. Reflecting specials (text fixed 4487357, 12-01)

- Woody v John `22-48-13` tick 955: `special_cleg` at 63% sent John's ball back and hit for 55. Only the plain punch's
  text says "sends it back"; no special's does. Training has cleg and Deep's dash sword only as the move to avoid
  (strong balls). Catalogue with "In training?" marks: reflect.md. The owner (11-25): teach it as a fact linked to the
  move's description; three-part proposal and a per-fighter table in feedback-1125.md (2.7-2.8, preference order).

## 8. Ice sword barely swung (data gap)

- Freeze v Louis `23-31-40`: 72 asks holding the sword from tick 849; choices defend 25, wait 22, close_distance 12,
  punch 2. Training (data-r6-calc/train.jsonl (deleted 12-04), 11,321 rows): 64 rows hold any weapon, about 32 the ice sword, 10 of
  those labelled punch.

## 9. Answers chosen while getting up (open)

- Deep v Henry `23-37-55` ticks 405-486 and `23-18-08` 905-946: the blast or dash sword chosen while flipping or
  landing; an arrow made Deep dizzy before it started (405, 454, 916, 946). The dash sword used at 507 went through the
  arrows and knocked Henry down. Not analysed further.

## 10. Fire run facts and its counters (engine reading, no game check)

- Engine-proofs R1-R6 (11-27): any hit that lands on Firen ends the run; piercing balls and ball-breakers land whenever their live box touches him (R3)
  through the fire (the fire cannot change them and does not mark them); normal balls and thrown weapons lose when
  the fire touches them first or on the same tick; John's field knocks him down; melee is a trade. Per fighter:
  Henry (super arrow, blastpush close), Louis (blastpush close), John (field, biscuit); the other seven have none.
- **The owner's question (11-27), blastpush or super arrow against the run:** both win by the code. The arrow knocks
  him down wherever it meets him; the wind knocks him down only in its first 4 ticks (close), later it staggers him,
  which still ends the run.
- **The owner (11-27): the collision itself hurts (45, a knock-down and a burn), and the ground fire hurts after a
  side step.** The choice of special should counter the run, for every fighter, not just Henry. Fact School has no
  fact on what ends the run; the fighter kit says only what the run does. Proposal for the next build: the class
  facts as Fact School items ("a piercing ball or ball-breaker passes Firen's fire and hits him"; "any hit that lands
  on Firen ends his run"; "his fire destroys a normal ball it touches"), no per-move advice.
- No logged game has an arrow2 meeting a running Firen (scan of all Henry/Firen runs, 2026-11-26).
- Henry v Firen tick 823 ("could've used the piercing arrow"): Henry had 84 MP; it costs 200.
- **Added 11-27 (the owner):** LouisEX's air_push (100 MP) spawns Henry's wind, so it counters the run up close. So
  does Louis's transform below 150 HP (two winds). Woody's jump into a knee may hit from above the fire's box, but
  that needs a scripted test (engine-proofs, after R6).

## Notes not traced

- Firen v Freeze `23-45-45` tick 1533, "ran the opposite way": our Firen did not run in the 130 ticks before; Freeze
  ran from 408 to 536 away.
- Deep v Henry `23-18-08` tick 1010, "jumped into an attack in the air": the note came after Deep was down; the jump
  is not found.

## 11. Freeze's ice column told as a ball-breaker (fixed 4487357, 12-01)

- **Mechanic:** the 3005 frames are the column mother's (101-103), with no hit or body box; the columns are state 15
  then 3000 and break against any ball (engine-proofs S1; `python -I neon-plan/scratch-r7/framechain.py freeze_column
  100`).
- **Evidence:** our option ends "Ball-breaker." in all 461 training rows that offer `special_Down_punch`
  (data-r6-calc/train.jsonl (deleted 12-04)) and live (`2026-11-25T23-31-40`); `stopsBall` lets it take the keys against any ball.
- **Cause:** `clashOf` (`lf2data/profile.mjs:446`) reads the states of the spawned chain including box-less frames.
  The enemy side (`enemykit.mjs` `ballOf`) already filters to frames with a box and says "a row of ice columns".
- **Proposal:** filter `clashOf` the same way; then the option tag is dropped (or reads "Ice column."). Rebuild the
  options offline (`scratch/options-diff.mjs`) to see what else moves.

## 12. The force field's ball text (fixed 4487357, 12-01; Dennis's chaser left, housekeeping A8)

- `enemykit.mjs:226` and `options.mjs:719`: "a normal or piercing ball is sent back". Engine (F1, B5): Deep's ball and
  Henry's super arrow have no copy at frame 31 and vanish; the biscuit comes back. Proposed: "A ball that flies into
  it is sent back at its thrower, except Deep's ball and Henry's super arrow, which vanish in it; a ball-breaker
  vanishes; a thrown weapon is knocked out of the air and falls harmless." Fact School `field_vs_normal_piercing`
  needs the same split.

## 13. The ice ball flies on (text fixed 4487357, 12-01)

- Engine B6: the 7 listed balls cannot hit an ice ball, and the ice ball is not stopped by turning one, so it flies
  on and theirs comes back as ice. `enemykit.mjs:93` and Fact School `ball_ice_vs_normal_fire` leave out "flies on".
- **Seen 11-27:** a scripted Freeze v Davis test, 4 of 4 clean runs, which the owner watched ("i've seen the freeze ball
  take over"). Rerun: `node scratch/clashrig.mjs --gap 400 --pin-foe --foe-frame 240 --keys D,F,A` in `jev-harness`,
  with a Freeze (human) v Davis match on screen. Next build: add "and flies on" to both texts.

## 14. Same-class meetings (enemy text fixed 4487357, 12-01; our tag left, housekeeping A8)

- Engine B4: two ball-breakers, or two piercing balls, both vanish. `enemykit.mjs:86` says a ball-breaker "carries
  on" past any ball; `enemykit.mjs:87` and Fact School say nothing of piercing against piercing.
- **The owner (11-27):** the code is enough ("running a deterministic check for this would be redundant"), e.g.
  Louis's blastpush against Henry's cancels; teach it correctly.
- **Text for the next build:** breaker line "It wipes out any ball it meets and carries on, except another
  ball-breaker: the two vanish together; ..."; piercing line "It goes through normal balls, wiping them out; a
  ball-breaker stops it, and against another piercing ball both vanish; ...". `factschool_gen.py:648` matches the
  piercing line word for word, so change both together, plus a Fact School item for each same-class pair.

## 15. A held weapon's swing and balls (fixed: 4487357, and the timing in jev-harness b9a11f6, housekeeping B5)

- Engine M2-M3: a swing sends a normal ball back like a fist; the ice sword sends the 7 listed balls back as ice.
  Harness: with a weapon in hand the punch option is "Swing your ...: damage" with no send-back line
  (`options.mjs:157-163`), and `punchBack` (`reflex.mjs`) times the plain punch's frames. Proposal: the swing's own
  frames for the timing, and the same send-back line.

## 16. The wind is a gust (fixed 4487357, 12-01: Henry about 15 ticks, Louis about 19 with startup, one gust each way)

- Engine S4-S5: Henry's wind lives about 15 ticks, 80/55/20/5 by frame; Louis's blastpush sends one each way. The
  enemy line "throws a ball-breaker" reads like a ball. The owner (11-25): "a unique action of it's own like firen's
  explosion". Keep the class facts; describe the shape; add "and one behind it" for Louis.

## 17. Specials against arrows and stars (open)

- **Cause:** `stopsBall` (`reflex.mjs:43`) returns false unless the incoming thing is an energy ball (`ball.energy`,
  type 3), so a special chosen against Henry's arrow or Rudolf's star never takes the keys from the block reflex
  (`block_thrown`, released in `loop.mjs` only by `stopsNow`, `punchTakes`, a worn block or a roll). A second gate
  sits in `actions.mjs` `aimedAttack`: a special holds its first key while a lane danger (star, ball or throw) would
  land before it fires, and its last key while one would land inside the wind-up. Since `ec6d3f1`, both give way only
  when the block is worn (#3). The owner (11-26): "yeah thats a bug on our end".
- **Engine (W4):** a piercing ball or ball-breaker knocks a flying weapon down and goes on; a normal ball and the
  weapon both stop.
- **Proposal:** in `stopsBall`, a flying weapon on our line counts as stopped by a piercing or breaker special, and by
  a normal-ball special when it is a single weapon (not a volley). Count first, offline: specials chosen with an arrow
  or star inbound, by class, and whether the block held them (`scratch/never-started.mjs` labels the gate).
- **What the `aimedAttack` waits cover (11-27, the owner asked whether they make us block a fire run instead of
  firing a counter):** only things flying at us on our line and an enemy about to throw one (`laneLines`,
  `reflex.mjs:175`: airborne hostile items, plus a facing enemy whose next frame spawns an object). A running Firen
  is not on that list, so these waits never hold a special against the run. Against the run, the block comes from
  the swing reflex (`block_swing`, within 6 ticks), and a model answer arriving after it replaces it (`loop.mjs`,
  "everything else steps aside"). The owner's point still stands for flying things: the waits ask only whether the
  block holds, not whether our special beats what is coming (this issue).

## 18. "A block does not stop the ground fire" (fixed: harness 4487357, Fact School neon-plan 9fc991e)

- **Code (engine-proofs G1, G5):** the ground fire's hit (firen_flame frame 52: kind 0, effect 20, dvx -1, bdefend 3)
  is blocked like any hit on a fighter in state 7. Its bdefend is not over 60, and with dvx -1 it never counts as
  from behind. Each blocked touch costs 3 guard.
- **Our text says the opposite:** `enemykit.mjs` `groundFireText` ("a block does not stop it") and Fact School
  `ground_fire_block` ("no: a block does not stop it"). Both trace back to an 11-19 log count, not to code: "8 of 10
  burns began while it held the block", in the comment at `reflex.mjs:285` from `d18e5db`.
- **What the logs show once read by the code (#4):** the burn comes after the guard breaks. The ground fire's chips
  and the run's 16s add up, and the broken guard (state 8) is always hit.
- **Proposal:** "a block takes it, 3 guard a touch, but standing in it while the run hits you breaks the guard"; the
  same change in the Fact School item and its distractors. Keep the fire-step reflex, since standing in the fire still
  ends in a burn.

## 19. The fire step does not move a blocking fighter (fixed 12-02, jev-harness e98efac: proposal parts 1 and 2; part 3 waits with #17)

- **The owner asked to check "a built-in step moves the fighter out of it" before trusting it.** The step exists:
  `reflex.mjs:289-292` (`fire_step`) presses up or down when our fighter stands in ground fire while neutral, walking,
  running or blocking, and `loop.mjs:285` lets a model answer that moves the fighter replace it.
- **Logs (all runs, 26 step episodes):** free (neutral, walking, running), the fighter moved off the line in most and
  burned within 30 ticks in 3 of 19. Blocking: 7 episodes, the depth never changed, and 6 burned within 15 ticks. The
  block pose takes no up or down key (frame 110 has no walking transition), so the step waits for the 12-tick pose
  to end, inside the fire. Rerun: `python -I neon-plan/scratch-r7/firestep.py`.
- **Why the fighter stays in the block (traced 11-27, Henry v Firen `2026-11-25T23-42-18` ticks 735-766, and Deep v
  Firen `2026-11-23T17-51-02` ticks 2230-2259):** the block against the run itself works. In all logged Firen games,
  30 of 34 blocks against the run's hit held (`python -I neon-plan/scratch-r7/block_vs_firerun.py`). But the run lays
  its ground fire where we stand. Each fire touch is a blocked hit, so it sends us to frame 111 and then 110 for
  another 12 ticks. The pose never ends: the guard meter climbs 16, 27, 30 until it breaks (frame 112), and the next
  touch burns us. In the second case the run's block came from the block reflex ("hit from slot 11"); in the first,
  from the arrow block and then the model's own Defend answers (ticks 747-751). The fire step pressed up and down
  inside the pose 10-12 times, and nothing moved.
- **What can leave that pose:** only a Defend-combo special (frame 110's transitions, e.g. Davis `hit_Fa 240`). There
  is no walk, jump or roll from it, so no reflex key can step out.
- **Fix proposed (for the owner's go-ahead):**
  1. Give the facts and leave the choice to the model (house rule 1): the #18 text, and "standing in the ground fire
     in the block pose: each touch starts the pose again until the guard breaks; only a special starts from it". The
     state already has `pose_ticks_left` (`6c3c77f`) and the fire under us.
  2. In code, the fire step only while free (neutral, walking, running), since in the pose its keys do nothing. Then
     a model answer in the pose (a special) is never held up by it.
  3. Optional, a harness choice: the block reflex does not raise a block against a fire-running enemy on our line
     when the model has chosen a special. Today that block wins over the model's counter (the owner, 11-27: pick the
     special that counters the run). This is the same gap as #17.
  Recommendation: 1 and 2 now, and 3 together with the #17 fix.
