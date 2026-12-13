# Settled facts (the ones we kept re-deriving from transcripts)

Each entry: the fact, and how to check it. A check is a command, a file:line, or a transcript receipt
(`<session>:<line>`, open with `python "<recall.py>" show <session> --line <line>`, recall.py in the kit:recall skill).
If a check stops holding, fix or delete the entry the same day. Game and harness mechanics from the owner's notes are
in `clashes/open-issues.md`; what happens when two things meet (balls, arrows, fists, the field), each rule with a px.js
check, in `clashes/engine-proofs.md`; the ask rules in "House rules for asks" at the end.

**Order of proof (the owner, 2026-11-26):** the game code and data first, then game logs (they are sampled out of step
with the game's tick, so one-tick details can be off), then transcripts, which can be wrong. An entry that rests only
on a transcript says so.

**Words:** "piercing ball" is state 3006 (Henry's super arrow, John's energy disk); "ball-breaker" is 3005 (Henry's blastpush / Louis's phoenix palm
wind). The owner has used "ball-breaker" for the super arrow (11-25); read it as piercing. Henry's plain arrow and
Rudolf's star are thrown weapons (type 1), not balls (`clashes/engine-proofs.md`, Words).

## The student model (vela3-fast, UltraBERT-380M backbone)

- **24 layers; 16 see only 128 tokens either side, 8 (every third) see the whole ask.** Not "18 of 24".
  Check: `config.json` of any model in `train/models/*/`: `attention_windows` is `[128, 128, None] x 8`; `rope_theta`
  10,000 local, 2,560,000 global. Neon raised it on 11-21 (`archive/docs/neon-review-2026-11-21.md:170`); argon confirmed
  (`archive/argon/argon-pass1-writeup.md:16`); not acted on until 11-25 (31baf90f:926).
- **Options come first, the state last, and each option is scored against one average of the whole state.** Input:
  `[BOS] [Q] instructions [O] option ... [SEP_SCHEMA] [SEG_user] state [EOS]`; readout: cosine of the option's `[O]`
  vector (plus the `[Q]` vector) with the mean over the state's tokens, plus an MLP on `[O]`
  (`train/vela3_encoder.py:128`, `:193`: `cosine(w_o(norm(H[O_i])) + w_q(norm(H[Q])), w_p(norm(mean H over
  [SEG_user] .. state))) / tau + MLP(H[O_i])`). So
  comparing "MP cost 200" in an option with "mp: 165" in the state, hundreds of tokens apart, rests on the 8 global
  layers. This is why sentences that put both numbers inside the option ("MP cost 200. MP you have 165.") help.
- **Inputs are padded to a multiple of 128 tokens only on the compiled server path, which every model uses.** In
  `serve/scripts/vela_server.py`, the `Compiled` wrapper (`--compile`)
  rounds each ask up to a multiple of 128 (`W = -(-w // self.bucket) * self.bucket`). r7Y's 11-25/26 games ran
  uncompiled, at their own length. The padding is masked and doesn't
  change the answer. The model itself pads to 128-token blocks only on its blocked path, for inputs of 4096 tokens or
  more on CUDA (`modeling_ultrabert.py` `BLOCK = 128`, `BLOCKED_FROM = 4096`). (Corrected 11-26 from the code: the
  11-08 transcript, 34f543d3:4747, described the compiled path, which the earlier models used.)
  **What it means (the owner asked, 11-27):** neither good nor bad for the answers, since padding is masked. It is
  only speed. On r7Y, 400 asks one at a time: median 47.4 ms compiled against 58.2 plain, slowest tenth
  57.5 against 71.4, top pick changed on 2 of 400, largest probability change 0.018, warm-up 553 s the first time
  (`results/compile-check-1127.log`; the calc-model path it measured was removed 12-04). Also found: the r7Y games ran
  without `--bf16 --compile` at all (`jev-harness/scratch/comparison-games.sh`, now fixed). The rule for any new model is in
  `C:/LF2-Remastered/CLAUDE.md`.
- **Decision-model design notes (CLEF's head, Jev's backbone, the Decision Index), 11-27:** `archive/docs/decision-models-notes.md`.
  Main point: CLEF never averages the state into one vector; each option attends over every token. Our r4B lookup
  was a much smaller version, so its null result does not rule the design out.
- **The per-option lookup head (round 4) bought nothing and was dropped:** r4A (none) and r4B (lookup) matched on
  counterfactuals 212/89/134 against 208/89/137 and replay 150/456 against 154/456 (council round 4's review, deleted
  12-10 with the owner's yes; the numbers are copied here).
- **The calc head (round 6):** per option, `mp` (MP you have minus cost), `hp` (HP limit minus your HP), `gap`
  (distance minus dead zone), each as sign/zero bits plus tanh scales, added to the `[O]` embedding and the logit
  r6C, r7Y and r8-calc-* have `"calc": true` in `config.json` `decision`. Removed end to end 12-04 (the owner: "i'd
  remove it end to end"); the code is in git history before that day.

## The last run (12-05, Qualia A100s, data-t5)

Both arms, plain and loop-head, scored best at their first checkpoint (step 100) and failed the run's gates (the
`GATES_FAILED` marker in each folder); the owner dropped the gates for the next run. Logs:
`train/models/t5-plain-bf16/log.jsonl`, `train/models/t5-loop-head-bf16/log.jsonl`. Older students' scores and game records
were deleted 12-10 with their models (the owner: "i want stuff to be as if we are doing this from nuclear start").

What the scores showed (each arm's `log.jsonl`; the start model is `vela3-fast`, the step-0 row of `t5-plain-bf16`):
Council lf2-recipe (12-11, `~/.mngr/council/lf2-recipe/report.md`) read the logs and the code that scored them:
- Fact School test top-1 rose from 39% (step 0) to 72% at step 100 and 83% at step 600 (plain), and val_pos from 5% to
  67-78%: the facts and the attack rows were learned.
- Multi-fact probes fell from 13/28 to 5/28 (plain, step 100), about three standard errors: a real drop, not noise. On
  the 809 val rows whose recorded action was a bad one, the model avoided it 84.6% of the time at step 0 and about 70%
  after. The clash rise (31% to 37-43%) is not real: the 12-05 scorer gave an ungraded pick full credit (fixed in
  `61dec71`, `probe_credit` returns None for it; ungraded picks leave the score, 15% gate).
- Why: all 1,513 fight rows are attacks that dealt HP (no wait, block, jump or roll; the R2 ruling below keeps
  defensive-credit rows out), so training pushes every answer toward attacking. 600 steps of 32 asks went over them
  about 13 times.
- The pick dropped step 0 (`train/train.py` `banded_pick`), so a checkpoint worse than the start was exported. The
  looped arm never scored its own step 0 (`--no-step0-eval`).

How Qualia went, 12-04/05 (the owner, 12-11: "start fresh on qualia with recalling context about the last time"; the
next run uses a new workspace):
- Two budgets: GPU credits, and the agent's own AI usage. The AI usage ran out mid-run (dacaaa54:1860) while the GPUs
  kept training; the workspace terminal still works without it, so commands went in by hand through ego lite. Check
  both before launch (12-11: 11.89 credits, AI usage 0%, resetting in 5 days).
- Every GPU needs the owner's approval, and a node keeps charging for up to 15 idle minutes after its job (about
  1.3 credits) unless it is removed from the compute panel (dacaaa54:426). We removed the last A100 by hand
  (dacaaa54:2365). Outputs live in the workspace's shared storage, so removing a GPU loses nothing.
- A temporary download link broke the handoff's timing (a free Instabox stops after 2 hours and pauses after 30 idle
  minutes, dacaaa54:736). Upload the data archive straight into the workspace; the code is cloned from the public repo.
- Qualia's review (dacaaa54:426) found that the pick took the strict best probe score although its standard error is
  about 5 points on 98 probes, and that `--keep-evals` keeps every eval checkpoint (about 1.45 GB each) so the pick
  can be redone here without retraining.

## Game rules we kept working out (px.js offsets: `python -I engine-tools/pxq.py "<quote>"`)

- **John's standing force field:** it sends Firen's fireball back at him, but his flame breath goes through it
  (`clashes/engine-proofs.md` F1, F4). Seen in the game on 12-05 (`jev-harness/scratch/clashrig.mjs`, gap 150, John
  into frame 270, keys at 700 ms; `scratch/clashrig.jsonl`, videos in `scratch/clashrig-video/`): fireball D,F,A cost
  Firen 45 HP and John nothing; flame D,N,J took John 500 to 415 and set him on fire, and the field stayed up. The owner,
  12-05: "the fire ball is fired back at us so good to know".
- **HP cost of a move:** a frame's `mp` above 1000 also costs HP: the last three digits are MP and the thousands are
  tens of HP (`this.qe>10*Math.floor(s/1e3)`), so Firen's explosion (`mp` 4300) costs 300 MP and 40 HP and needs more
  than 40 HP to start. It is the only such frame in the ten fighters' data (65a5618e:6496). The menu prints it as "HP
  cost 40." It is a cast cost, like MP, not a hit, so the hit log does not record it (the owner, 12-11: "that's how
  it's supposed to be").
- **MP:** a frame's positive MP is charged only when a key leads into it (`ug`, around @859354); a negative MP is taken
  as the frame plays, entered by `next` (@861133): with enough it is taken, short it clamps at 0, or the frame's
  `hit_d` is followed if it has one. So a round that runs back into a paid frame by `next` comes free (Dennis's last
  ball 262 → 235; read, not seen in a game).
- **Attack is buffered:** a press up to 4 ticks early counts (`r3 = 5` @866362, a 5-tick counter).
- **Blocking a ball (12-03, neon's log scan of all runs; the owner remembered a fireball knocking a block down):** a
  front ball met in the block pose (state 7) costs a tenth of its damage (Firen's: 4 HP) and never burns or knocks
  down; the blocked branch never reads the hit's `fall` (engine-proofs G6). Firen's ball in the pose from a fresh
  guard: 243 of 243 held. Its 3-ball volley holds twice and breaks the guard on the third, still 4 HP each (check:
  `jev-harness/runs/2026-11-19T02-03-32/ticks.jsonl` ticks 1404, 1415, 1426: HP 29→25, 26→22, 23→19, guard 0→16, 10→26,
  20→36, frame 111, 111, 112). A ball does burn or knock down when defend comes too late (not yet in the pose; 21 of
  80 Firen cases burned for 45), lands on a broken guard (18 of 18), or comes from behind.
- **Fall meter:** each hit adds its `fall`; over 40 dizzies only if the meter already adds up past it, over 60 knocks
  down; it drops 1 a tick (ladder @901932, decay @857806). A dizzy (dance of pain, frames 226-229) sets it to 60.
- **Hitting a falling body:** falling frames 180-183 and 186-189 have a body box; 184-185, 190-191 and lying 230-231
  have none (`build/davis.json`). A hit with fall 40 or less skips a falling (state 12) body, except kinds 10/11
  (@895685); a burning body (state 18, 203-206) has no such gate. Juggles: Firen's three balls (14 three-hit and 31
  two-hit chains in 156 Firen runs), Woody's balls, Deep's dash sword; Davis's, Dennis's, Freeze's and Rudolf's balls
  (fall 20) pass through. Deep's D>A rounds after the first swing under the launched body: 4 hits in 84
  (`jev-harness/scratch/deep-sword-repeats.mjs`, `scratch/juggle-hits.mjs`).
- **Get-up blink** (the owner's term, 12-06): while a fighter's blink counter is non-zero, every hit except kinds 8
  and 14 skips it (`0!=e.Je[s].es&&8!=S.kind&&14!=S.kind`). Getting up from lying (state 14 to frame 219) sets it to
  15 ticks (@860769), thawing out of ice (frame 202) to 20 (`202==this.Ts&&(this.es=20)`). Harness:
  `arena.mjs` `GET_UP_BLINK`/`THAW_BLINK`, `enemyHitWindow`; the state says "rising, hittable in N ticks".
- **Rudolf's invisibility:** frame 257 goes to `next 1280`, which sets the blink counter to -180 and the frame to 0
  (`a.Je[J].es=1100-a.Je[J].Ts`); the counter counts back up to 0. While it is non-zero, hits other than kinds 8 and 14
  skip him (the get-up blink line above) and his MP does not refill (`0<=a.Je[J].es&&(500<(u=a.Je[J].qe)`). Logs: 34
  casts by an enemy Rudolf in 33 games (09-23 to 12-05), 0 HP lost while invisible, including 118 ticks of our attacks
  within 90 on his line (e.g. `2026-12-05T09-10-33` ticks 1497-1502); he is hit again right after (12-06).
- **Frozen fighter:** ice is frame 201 (state 13, wait 90), then 202 and the falling frame 182 (`framechain.py davis
  200`). Any hit on it knocks it down at full damage: the fall meter goes to 80 when the victim's previous frame was
  state 13 (`13!=t.Je[i].e0.f[t.Je[i].ku].state&&12!=T.state`). A freezing hit (effect 3/30) does not freeze it again
  (`3!=d.effect&&30!=d.effect||0!=t.Je[i].e0.type||13==t.Je[i].e0.f[t.Je[i].ku].state||`); Freeze's icicle misses a
  frozen enemy (Fact School `on_frozen`), his whirlwind restarts the ice (S1a).
- **Lane steering:** state 19 (Firen's burning run) and 301 (Deep's dash sword) move along the lanes while Up/Down is
  held, at `running_speedz` (@867045; LF Empire's states page agrees). Firen 1.58 against a walk along the lanes of
  2.5 (Deep 2.3); Dennis's whirlwind kick and Woody's fly crash steer by their frames' `dvz`.
- **The crouch after any jump or flip (215):** Defend rolls (102), Jump dashes (213/214), with no direction too while
  some sideways speed is left (landing divides it by 3, @864078), Up/Down steers; Attack does nothing. In a dash,
  Left/Right turns you, so a dash away can become a dash toward and its dash attack (frame 90; 40/52 with a weapon)
  (@873420-874834). Extra links from files: Woody D→J (fly crash) on 215 and 219, Rudolf D→J mid-flip (108-109),
  Henry Attack in the dash away (81). `research/flip-landing.html`.
- **Follow-up windows:** the first frame along `next` of the move under way whose key links start something else,
  outside standing, walking, running and the block (`jev-harness/src/lf2data/frames.mjs` `nextWindow`); a plain jump
  lands on 215 like a flip, and a block rolled on 155 of 3,376 plain-jump landings (counted over the saved games, 12-0x).
- **HP refills 1 every 12 ticks, 2.5 HP a second** (not 5), only below the dark-red HP; MP refills every 3 ticks
  (`this.Fl=(this.Fl+1)%12`, `this.yl=(this.yl+1)%3`). Check: 135 steps of +1 HP in `runs/2026-11-18T22-56-19`
  averaged 11.95 ticks apart (Neon, 12-04). Between reading the state and a 3-key special landing (7-12 ticks), HP
  gains at most 1 and MP up to 20 at low HP: an edited value must sit at least 5 HP or 25 MP from the line.
- **A blocked hit freezes the blocker 5 ticks, a landed hit 3** (`t.Je[s].s3=3,t.Je[i].s3=-5`), so the guard meter
  stops falling for 5 ticks after each blocked hit. Check: `runs/2026-11-18T22-56-19` ticks 583-607, guard 16 for 5
  ticks, then 15..11, then 11+16 = 27 at tick 593 (Neon, 12-04). `profile.mjs` `BLOCK_FREEZE`, `options.mjs`
  `guardText` and `factschool_gen.py` `guardSequence` use 5 (jev-harness 805b5c4, neon-plan dcf2123); no shown text
  changed for the 10 taught fighters.

## What the training rows have shown the student (council lf2-s7 and 11-30 checks)

- Damage was out of the fight questions from 11-07 to part 2 (the learned copy). Since 12-02 there is one copy, shown:
  each combat option says its damage and MP cost (movement and utility options have none) (`jev-harness/src/state/student.mjs`, `NUMBERS = 'shown'`), after shown beat
  learned in part 2 (`archive/part2-student-scores.md`; the owner: "just switch to our proven shown").
- The MP cost was in every row from rounds 4-7 that offered a paid move (9,266 rows); run F and Fx took it out of half.
- The student's copy (`jev-harness/src/state/student.mjs` `LEARNED`, :20-24) strips only knock-down/stagger verdict sentences. Each hit prints its raw fall from the game files (`src/state/options.mjs:733-734`).

## The outcome scorer's label (council lf2-s8 D3, 12-01)

- `score.mjs` `r`: HP traded with the nearest enemy at the moment the answer applied, in full until another move
  starts, then discounted by 0.93 a tick, up to 45 ticks. No knock-down bonus and no waste term; the old label is `r45`
  and `r30`. On the logs it agrees in sign with `r45` on 92.6% of the moves `r45` scored non-zero
  (part 2's scored summary). Part 2's export cut it at z > +0.107 (`pos`) and z < −0.487 (`unlike`) against the
  training games' stratum mean (part 2's export summary; both summaries were deleted 12-10 with the old receipts).
- **What `pos` meant in part 2 (council lf2-s10 round 8, re-counted by all four seats of lf2-s11):** better than the
  stratum, not a good trade: 1,122 of 3,710 outcome-positive train rows have `r <= 0`, 2,362 have `rClean <= 0`, `wait`
  is the most common positive move (445), and val top-1 is 1,553 `pos` with 1,584 `prior` rows. Nothing ties the HP
  change to the chosen move's contact. The fix is `archive/docs/housekeeping-1202.md` D2.
- **Hit credit goes to the move's starter (12-04, the owner: "go"; data-t5).** Until data-t4, a hit was credited to
  whichever pick was current when the HP dropped, so a pick made while an earlier move was still landing took its hit
  (Deep `jump_up` at `2026-12-02T02-35-10/617` got `special_leap_attack`'s, frames 266-271). Now the scorer walks back
  from the striking frame while each frame follows the one before by `next` (or is held), and credits the pick named
  on the log line of the move's first frame; a reflex there credits nobody. Casts use the same walk from the tick the
  object appears. The tick log's label is used, not `applied`: `applied` comes from the clock and can land 1-2 ticks
  after the keys (Henry's run attack at `2026-10-30T16-11-18/764`: label `shoot` at 771, `applied` 773). Check:
  `data-t5/scored.jsonl` against data-t4's (deleted 12-10): 830 picks lose credit and 913 gain it (of 126,500);
  data-t5 train 1,513 rows (493 of data-t4's 1,926 dropped, 80 added), val `pos` 174 (was 215), 874 of 88,570
  head-train rows lose or change the enemy outcome; flips, facts, split and both D9 probe files are byte-identical.
  Unattributed HP drops 855 (was 249): hits from moves a reflex or a non-row pick started.

## The owner's rulings since 11-27 (receipts in session c20dcd73 unless named)

- No live checks or games until every part 2 student, with its add-ons and variants, is trained: "i won't play live
  checks i'd test after we train all the student models with their addons and their variants" (c20dcd73:6162).
  Done: part 2 trained, then played 80 games on 12-02 (`archive/docs/p2-games-1202.md`).
- Visuals instead of walls of text, demonstrated on one fighter (c20dcd73:7224); pages in `research/`.
- No "N ticks to afford" sentence in the asks: "tbh i think it shoudn't be added again" (c20dcd73:5855).
- Damage and MP: test learned against shown, "testing both theories" (c20dcd73:7363). Settled 12-02: shown only.
- The touch-up run's rulings (12-02: two students, from scratch, no rule rows, can't-work flips only, the head):
  `plan.md` section 1.
- 12-05 (session dacaaa54): the laptop's 100 ms p90 bar is dropped ("i'd drop this rule"); the "no games if none
  passes" rule too ("ignore that rule"); one student served at a time, baked into `jev-harness/scripts/paired-series.mjs`
  (no flag: "i don't wnat a flag for it as i always want it done"); bf16 and compile are `vela_server.py`'s defaults
  ("bake them in as the defaults"); one ask at a time and no request log are fixed, the `--max-batch` and `--record`
  flags removed ("don't make it behind a flag"; every game's `judgements.jsonl` keeps each question with its answer).
  Check: `node scripts/check-paired.mjs` in `jev-harness`; `vela_server.py` argparse.
- `incoming_piercing_vs_our_normal` comes back for the next run (the owner, 12-05: "i think we should bring the first
  because it's what teaches clashes"), rebuilt on foes who own that ball: lf2-s12 dropped it only as built (17 of 340
  pairs had a foe who owns the ball, `~/.mngr/council/lf2-s12/disputes.md`; sol's 12-05 recount of data-t5: 14, all
  John). It is a can't-work pair (a normal shot is wiped out by a piercing one), so lf2-s10 D10's "no winner-action
  flips" allows it. Since 12-05 `build-flips-projectiles.mjs` drops any pair whose injected ball the enemy cannot fire
  (`foe_does_not_own_object`); on data-t5's split that leaves 33 train and 2 dev pairs, all John, so the family needs
  more John material or a rebuilt generator. Check: `BUILD_DIR=<copy> node build-flips-projectiles.mjs --split <split>`.
- Bundle data checks (the owner, 12-05: "i'd want some data checks"): `python -I scripts/check-data.py <build>`, run by
  `build-data.sh` before sealing; data-t5 passes. It also prints that no good-move row credits a grab or a
  defensive move, and that 600 steps at batch 32 show each good-move row about 12.7 times.
- Training rows come from the game engine and the logs, never written by a model (the owner, 12-05: "agreed", on
  sthiti's finding that a model writing its own study questions learned answers tied to the question type, not the
  subject). Check: the builders (`build-flips*.mjs`, `factschool_gen.py`, `build-probes.mjs`) read engine
  tables and run logs only.
- `stay_down` over `flip_up` (99% in the 25 games): no natural training row offers either, and the only pairs that
  touch `flip_up` are the 88 `sonata_lift` pairs, which all push it down. `sonata_lift` leaves the pairs for the next run.
  Check: `flips-train-all.jsonl` `ruled_out`, `train.jsonl` options, data-t5.
- The looped arm trains one random K in {1,2,3} per step and serves K = 2. Check: `train/train.py:316`; data-t5's
  `train/models/t5-loop-head-bf16/log.jsonl` args `"loop_ks": ""`. The stock launcher's `--loop-ks 1,2,3,4` (a mean over four depths, never
  run) was removed from `train/run.sh` on 12-05 so the docs and the launcher agree.
- 12-05 (session dacaaa54, Hypermark): no head from now on ("in essence i won't be training a with head variant
  again"; arms `plain`/`loop` in `train/run.sh`); `louis_armour_hp` and `sonata_lift` leave the pairs, taught by
  Fact School's `louis_transform` and `lift_no_flip` (`train/select_flips.py` KEEP); the dizzy grab is the model's menu
  option, no reflex ("i'd want to remove this automatic reflex"; harness 3e8bb34). Check: those files. The head was
  then removed end to end ("do it"): trainer, encoder, the head-train/val/holdout build (`head-targets.mjs` is now
  `engine-targets.mjs`, kept for the probes); neon-plan f4dd388. Check: `train/test_best_pick.py`.
- Every can't-work pair family has its Fact School fact (12-05 audit of data-t5): `mp_unaffordable_special`: `price`,
  `rule_mp`; `ball_overlap_miss`: `rule_ball_rules`; `flip_air_invulnerable`: `rule_fall`; `unblockable_incoming` and
  `our_guard_broken`: `rule_guard`; `louis_armour_hp`: `louis_transform`; `sonata_lift`: `lift_no_flip`. Three of
  them have only 2 training rows (`lift_no_flip`, `rule_ball_rules`, `louis_transform`). Check: `kind` in
  `data-t5/facts/train.jsonl`.
- The flip's landing: the normal menu plus the crouch's moves, asked mid-air, no landing-only menu (lf2-s7); plain jumps
  the same, "a consistency thing rather than urgency" (c20dcd73:8531).
- Attacks on a falling enemy are not hidden (12-01, Hypermark on
  c20dcd73's report: "remove it"). Superseded 12-10: the falling-enemy hide is deleted entirely, see below.
- Games are the local student's (12-01: "agreed"). Superseded 12-04: the relabeller was removed; no cloud model relabels.
- The scorer's label is Seat C's hybrid (12-01: "agreed"). For the touch-up, a good moment also needs a contact
  receipt (`archive/docs/housekeeping-1202.md` D2).
- r6C's weights deleted (c20dcd73:8844, "agreed we remove it").
- Account for lane steering, ours and the enemy's, "and also see if this could apply to other specials" (c20dcd73:9068).
- Councils quote the owner's original words (3bb7ae7e:5764, 11-27; `C:/LF2-Remastered/CLAUDE.md`).
- `downed_enemy_hittable` stays out of the flips: the live menu removes attacks on a downed enemy
  (`jev-harness/src/state/options.mjs:116-122` `hitBarFor`, `hittableIn`), so the student never sees those options in live play (95fca229, Hypermark 12-03:
  "agreed"); the hide also covers lying and getting-up/thaw arrivals that land before the enemy can be hit.
- No defensive-credit rows (R2): good-move rows stay attacks that dealt HP (95fca229, 12-04: "Leave R2 out"; earlier
  "i'd add them tbh", less what the reflex does anyway: "teaching the model to do smth that the harness does it on it's
  behalf is kind of redundant"). Check: on data-t5 train segment starts (val and sealed runs out), threatened or danger
  on screen, no HP lost and no knockdown over 45 ticks, against the other moves of the same `coarse` stratum, defend's
  951 rows "saved" 26.4 HP, jump back 387 / 40.2, roll 132 / 31.1, wait 86 / 15.3, and the placebos punch 27 / 34.1 and
  dash attack 28 / 28.5: picking by "no HP lost" makes any move look protective (lf2-s12 D1 found the same: placebo
  `wait` +14.3, `punch` +22.5). The real saves, observed block holds (lf2-s12 Seat A, 80), are blocks the reflex makes
  itself (`jev-harness/src/executor/reflex.mjs:320-336`).
- No mirror matches anywhere in future builds: no fighter against itself in games, fight rows, pairs, probes or Fact School examples
  (dacaaa54:3589, 12-05: "all the possible combination we could do except character facing the same character";
  repeated in the quiz dictation, `~/.mngr/codex/briefs/lf2-1205b/quiz-feedback.md` part 3: "remove that please").
  Check, 12-05: data-t5 still holds 5 of 70 clash probes (synthetic John-John `field_counters`), 23 of 2,680 train
  and 4 of 380 dev flips, and 9 of 1,513 good-move rows that are mirrors (sol, quiz review round 1).
- `archetype` is out of the state (harness `5c83ac0`, 12-05); older rows still carry `me.archetype`.
- Special-move names, one rename everywhere before the final training run (836eb6b2:2844, 12-06; names from the
  remaster guide he shared 11-11, session 20f1ef6a, keeping game names that read well). The current names are the ones in
  `jev-harness/src/lf2data/move-names.json`: John energy_blast/energy_shield/energy_disk, Davis/Dennis/Woody energy_ball,
  Deep sword_wave, Dennis chasing_ball, Firen inferno, Henry dragon_palm/five_arrows, Rudolf five_ninja_stars,
  Louis phoenix_palm; `many_foot` survives only as an unrenamed internal name in `build/_profiles.json`; Deep's
  follow-ups were renamed to `sword_wave_2/3`. Applied in Neon
  round 4 (harness `4e01707`): one table, `jev-harness/src/lf2data/move-names.json`, with conversion at read time in `src/lf2data/saved-runs.mjs`. Changes for round 7 (12-06): Henry
  five_arrows and dragon_palm (for blastpush), Firen inferno, Rudolf five_ninja_stars (one pattern with five_arrows:
  both fire five copies, `facing 50`), Louis keeps phoenix_palm;
  by look ("1x energy blast 1x sword wave 3x energy_ball"): John energy_blast, Deep sword_wave, Davis, Dennis and
  Woody energy_ball, Dennis chasing_ball. Each special keeps its one-line description, matched to Fact School's
  `what_it_does` so the two link; where the two differ, the owner picks the wording first and Fact School takes it
  ("i might prefer the special desc over the fact school and then bake it into the fact school"). Picked 12-06 (menu
  wording; Fact School the same with "it"): fire_run "Charge forward on fire, hitting anything in your way and leaving
  fire on the ground behind you."; explosion "Set off a blast around you once: it hits anyone within about N in front
  of you and N behind you." (Fact School: "hitting anyone within its range"); whirlwind "Raise a whirlwind that drifts
  about N forward, pulling in and lifting anyone it touches, then hitting and freezing them."; heal_self "Heals up to
  100 HP over 100 ticks; once started, a hit does not stop it."; shadow_clones "Create copies of yourself that fight
  on your side."; flame "Pour fire out in front of you, reaching about N." (its MP clause waits on the council);
  invisibility and whirlwind_throw keep Fact School's wording; summon_sword waits on the
  council's per-moment numbers. Which other Fact School facts belong in the description instead goes to the council
  ("we shouldn't bloat the fact school with such things that goes with the special desc").
- No bottles or weapon pick-ups for our side (12-06: "i won't do it ... i want to get over with this porject").
- Reach in the menu is the printed reach only (", reaching N", `src/state/options.mjs:682`). The 12-06 wording
  ("<N> short of reach." / "In reach.", "it would be better") was dropped by council lf2-r8 (`3d28564`, 12-08: "No 'N
  short of reach' line"), shown to the owner without objection, and kept out by council lf2-reach (12-12).
- `rush_attack` (walk in and hit) leaves the menu: `close_in` then `punch` does the same, and the model picked it 0
  times in 5,928 answers on 12-05 (`jev-harness/runs/2026-12-05T*/judgements.jsonl`); done at export: `training/export.mjs:106`
  drops `rush_attack` picks and `src/lf2data/saved-runs.mjs` converts the rest. Its "Walking in takes Infinity ticks" text went with it (12-06).
- A homing ball in `danger` says it chases (12-06: "i'd use chases instead of homes since the move is called chasing
  ball").
- Order of work from 12-06: sol reviews its own last work and Neon's rounds 2-6 (medium, reviewer only); then a fresh
  council of Claude, Neon and sol settles the new items; hydrogen workers (agy `gemini-4-hydrogen-high`) build what it
  agrees; Claude and Neon review ("no need for sol review for that").
- MP spent for nothing is taught by a checked pair family, "a free defence beats a paid cancel", where the reflex is
  proven to handle the threat in time (836eb6b2:2844, 12-06: "B"), not by push-down rows or the scorer alone: training
  keeps only positive rows, so pure paid cancels never reach it (`export.mjs` `goodMove`). Superseded: the fixed builder
  (see next entry) replaces the round-5 counts; check `node training/scripts/check-paid-cancel.mjs`.
- Council lf2-r7 (12-06, sol and Neon, three rounds; `~/.mngr/council/lf2-r7/report.md`) settled C1-C14 except two
  the owner picked (Capy thread, 12-06): John's energy_shield reads "casts a force field in front that reflects most
  balls back, stops the rest, and hurts anyone who walks into it (40, knocks down unblocked)", the same in the menu and
  Fact School `what_it_does`; a paid cancel is wasteful only when it meets the ball at or before the incoming hit and
  a proven free defence keeps HP and guard and ends with strictly more MP through the threat window, otherwise it is
  ungraded (no fixed MP or HP cutoffs).
- Paid-cancel family after the fix (owner, Capy thread 12-06: "Keep it thin"): mining every unsealed saved run with the
  fixed builder gives 29 train / 3 dev candidates (22 / 3 selected), all `clear_lane_vs_free_defence`; the old 300/80
  were mostly shots that never meet the ball. `guard_worn_vs_free_block` is retired (a block always costs chip HP, so
  it never proves waste under D8); the probes' wasteful grade is the main signal. Recount: `BUILD_DIR=<abs scratch dir>
  node build-flips-paid-cancel.mjs` (`engine-tools/pc-mine-1206/build.log`).
- 12-09 rulings (Hypermark on session addc8876; built items are built, the rest are ruled, not built yet: "i'd want one more round
  of review before passing building anything"):
  - One repo: neon-plan merges into the harness, public, with the Liquid API key removed from history (built 12-09,
    `ef3523e`; "merge it
    pubic that's fine and you can remove the liquid api key").
  - Pair families never put a ball on an enemy who doesn't own it, nor a Freeze in a game without one ("shouldn't be
    a case to begin with"); the three restored families are rebuilt and engine-checked before they join `KEEP`.
  - The ball miss zone leaves the menu ("agreed remove it"; ruled, not built yet: `src/state/options.mjs:552-554` still prints the miss note); the filter keeps the original fixed rule, with each
    move's own miss distance from the move data (`spawnDeadzone`, computed once) instead of the menu text ("i like
    the original idea").
  - Facts retired from Fact School go back into their move's description, not Fact School ("we won't be teaching
    through fact school but teaching them alongside ... the moves desc"); shadow_clones keeps "2 copies, 10 HP each".
  - No recoverable-HP field in the state ("no i don't want that").
  - One stage-edge field showing only the nearer edge ("having both at the same time redundant"; ruled, not built yet:
    `src/executor/policies.mjs:95-96` still computes both `roomBehind` and `roomAhead`); flip_up next to
    the edge is taught as a bad pick (ruled, not built yet: no flip-up-at-edge teaching found).
  - The fixed `REACH_SLACK` goes ("agreed"; built: no `REACH_SLACK` left under `src/`, checked 12-12).
  - Volley loop line (built: `src/state/options.mjs:567`, checked 12-12): "Pressing Attack again while it fires adds a round: N more shots of X for M MP, taking T ticks."
    No "as long as the MP lasts", no "N more rounds".
  - No paid-cancel-vs-block family: paying MP against a block's chip HP is a trade, not waste ("agreed you are right").
  - Two enemies: no second question; the code targets the nearest enemy (`arena.threats` sorted by range,
    `jev-harness/src/state/arena.mjs` ~167; `targetOf` in `src/executor/steer.mjs`).
  - Training arm: loop only ("loop only"; confirmed 12-11 with the speed-up list: "go"). The final review runs one council round, a second only if a seat says NO-GO. Paired-games opponent: `t5-loop-head` (owner 12-11: "go ahead").
  - Recipe after council lf2-recipe (owner 12-11: "agreed" to B plus C's step-0 baseline; on the learning rate "i'd
    raise it a little"): the landed-attack fight rows train at weight 0 this run, so the run trains Fact School and the
    can't-work pairs; step 0 (the untrained start) is scored and competes in the checkpoint pick, and if a trained
    checkpoint wins, the paired games play it against step 0 (served at the same loop depth) instead of `t5-loop-head`.
    Learning rate 1e-5 (was 8e-6), warmup 20, the 15% ungraded check kept with the other gates off.
  - Neon's plan (owner 12-11: "i like this" on the facts; "I SAID WE FOLLOWING NEON'S PLAN"): this run keeps the
    attack rows out (`run.sh --skip-fight-rows`, so they cost no compute) and trains Fact School, whose fight facts are
    now also asked on real train-split game states with engine answers (51% of rows carry a state, was 13%; arXiv
    2309.14316, 2505.16178), plus the can't-work pairs including the lying/getting-up rows with attacks put back on
    the menu. Checkpoint ties break on the flip families' mean, not val_pos; each flip family logs the mean
    probability left on its ruled-out options. Step 0, lr 1e-5, warmup 20 and the 15% rule stand.
  - This run gets everything (the owner, 12-11, session 440f311b): "we don't want to leave anything that could be done on
    this run to another second run. We need to give this one everything it takes." A later run is only a touch-up for
    an obvious miss: attack rows if the model plays passive, a plain model if the loop fails, a missed case, a bigger
    model. So the flip pairs and juggling go into this run; attack rows stay the touch-up.
  - Rulings 12-11 afternoon (session 440f311b, after council lf2-final-review round 3): 360 steps with evals every 40;
    Seat B's family sizes; drop `paid_cancel_vs_free_defence` (and its half credit in the probes) and
    `burning_enemy_melee`; remove the live `room` hide and the executor's roll refusals, and roll_away from the wall
    pairs; build every reverse case (council D14) and the field cases for piercing balls, ball-breakers and thrown
    weapons; the late grab, capped; flip-up at the edge as two families (edge, not thrown; thrown, mid-stage) on real
    proof; the invisible Rudolf state field; keep the `executor` hide; a scenario eval suite reported every eval.
    Hold teaching stays a fact: "4 punches into a throw is the highest damage you can get out of a dizzy grab", no
    pairs. Juggling a burning enemy: Inferno and ground fire skip a burning body; skip those cases rather than teach
    "don't use them" ("i don't like teaching absentisim").
  - Rulings 12-11 night (session 440f311b, after councils lf2-worker-review round 1 and lf2-final-review round 5):
    thin pair families are filled from real moments first; synthesis means scripted games the real game plays out
    (never a toggled label), harness-rendered, backgrounds from real Crazy games, scripted dev reported apart and kept
    out of the tie-break; the owner chose the easier route first ("go ahead"): three real throw games move from train
    to validation (`split-final.json` `moved_to_val`, Davis, Freeze and Woody vs Louis, Crazy) so `thrown_fall` has
    real dev pairs, and the two flip families are sized to each other. `build-data.sh` reads `split-final.json`.
    Consistency (the owner: "we need to be consistent we can't have moves in x and y and other moves only in y or x"):
    every lesson goes in both Fact School and the pairs, except where a pair's label would rest on our executor
    (attacking while staggered, blocking from behind: rule 4). John's field cast too late is dropped from both
    ("agreed drop it we already teach the not timing sensitive variant and the the one we are dropping is a very
    narrow edge case").
  - Rulings 12-12 (session 440f311b, from the harvest games and Neon's review `scratch/harvest-review/neon-1.md`;
    built on branch `ground-fire`, merged after the harvest games):
    - Enemy ground fire is in the danger list before we stand in it, as where and how long only (distance, side,
      length, line, burns_for_ticks); our own fire is not listed there ("agreed it should be in the danger list";
      "that's the hunch i had"). Check: `scripts/check-invisible.mjs`.
    - The block reflex leaves a ball that passes off our line alone (it blocked Louis's gust after 66 of 119
      sidesteps): "yeah great catch remove it". Check: `scripts/check-dodge.mjs` C15.
    - Summon sword is keyed into full hands like any special; the state's `holding` and teaching decide, not the
      executor or the menu ("executor shouldn't have a say in this so remove it"; "he should have it in it's state
      and if he is holding one by observing the state he shouldn't pick the sword").
    - Our own lasting moves go in the state (our force field, our ground fire, Freeze's column marked as his,
      Rudolf's own invisibility with its rule taught like the enemy's); casting again stays the model's choice
      ("A second field or a second fire run over your own fire can be the right move" — "agreed").
    - The scenario report gets the "John casts the field with nothing coming" scene ("worth doing").
    - The enemy-down hide stays (lying, getting up, both blinks): asked "should the enemy-down hide go entirely", the
      owner: "no". The 12-11 "this stays" holds.
    - A melee pick out of reach is taught by a can't-work pair family plus the Fact School rule, not by a walk-in, a
      hide or a "N short of reach" line ("2. is off the table", "seems like 5. is the fix for that"; council lf2-reach
      round 1, all seats). The label is the game's hit-box miss with the enemy's fastest approach, never our
      executor's refusal (`~/.mngr/council/lf2-reach/report.md`).
    - All of Neon's own-state survey is built, the lower-value items included ("i want all even the lower values one";
      `scratch/harvest-review/neon-own-state.md`).
    - The wall-retreat family (`room_no_room`) is dropped: its honest yield is 0/0 (running away does not clear the
      enemy's strike in the real moments), and the menu keeps "needs N of ground behind you" ("Agreed"). Fact School
      has no wall-retreat fact, so both sides stay consistent. In `select_flips.py` it is listed as dropped by ruling.
    - No second worker-review round; the final council round reviews the finished build ("skip that one i think we've
      done enough").
    - Executor (council lf2-executor round 1, `~/.mngr/council/lf2-executor/round-1/`; owner after it): the executor
      presses what was picked and the game decides. All 15 controls both seats would remove go ("remove all yes let's
      do it"): the reach, line, lift and off-screen holds, the jump-attack line refusal, upper-hand spacing, run and
      dash attack approach and give-up, the dash-to-run swap, run early stops and time cap, run steering and drift,
      close-in backstep and depth lock, the roll lease over reflexes, the mid-air turn, grab pursuit (grab is a
      straight walk into the dizzy enemy: "since it's the model's choice tihs can go as well"), auto depth keys, the
      MP-loop and teleport key monopoly, and `on_screen` follows the camera. A ball from behind: the reflex turns and
      blocks ("you can block a ball coming from behind if you turn and press block (that's it)"). The ground-fire
      step stays ("agreed"); the keyboard's added direction, one reflex priority rule and ask timing stay as they are
      ("ageed"); no defence once every enemy reads 0 HP ("agredd"). A run gains no ground at the stage edge, and that
      is taught by the `run_out_at_edge` pairs plus Fact School ("this needs teaching afaik to the model"). Built on
      branches `exec` and `graders` (briefs `~/.mngr/pi/briefs/lf2-exec-change.md`, `lf2-graders-edge.md`).
    - Checked in the game, 12-12 (`scratch/woody-teleport-check.py woody-1212`, `scratch/exec-check.py exec-1212
      harvest-1211`): Woody's one-tick teleport fired on 61 of 70 picks (median 7 ticks), 0 wrong specials, the 9
      misses all hits or blocks in the forced games; with the new executor a free fighter's pick pressed nothing on
      2.3% of model ticks (harvest games: 19.2%, longest stall 33 ticks vs 4,246) and specials pressed keys on 135 of
      206 picks (harvest 1,347 of 2,513).
    - Build `data-t6` (commit `ff7a01c`): one heal harvest game moved to val (`split-final.json` `moved_to_val`) so
      `heal_full_hp` has dev pairs (13 train / 0 dev otherwise; the throw-games route). Six families have no honest
      train or dev pairs after the 131 harvest games and sit on `NO_HONEST_PAIRS` in `select_flips.py` (piercing vs
      breaker, shot into an ice column, thrown weapon vs a strong ball, thrown weapon into a strike, shot into the
      fire run, reflecting special vs a strong ball); their Fact School facts stay until the owner rules on
      consistency. data-t6 was deleted 12-13 (the owner: data-t6 and data-t7 "are right now redundant"); in
      data-t8 the list is empty after the 12-12 fills below. Check: `training/data-t8/flip-families.json` `no_honest_pairs`.
  - Hit log: also record burn damage, the HP-halving case and heals ("agreed").
  - Hides: the falling-enemy hide goes, restoring the 12-01 ruling that Neon round 3 (`08afc6d`) reversed (built in
    `df4ad87`, which deleted the rule and prints raw fall; "i'd want
    this removed i don't want a filter hiding these"); the lying-enemy hide stays ("this stays"); the out-of-reach
    hide stays removed ("it's crutches for the models"). Getting up and the get-up blink are hidden as an extension
    of lying down; an invisible enemy keeps the menu ("i want these hidden as an extension to the enemy laying down
    invisible = the menu stays", council lf2-r9 D3). Getting up and its blink are one case, and so is the thaw blink
    ("exactly so they should be treated as one, we should use the game codebase as reference"; thaw: "hide it").
    Check: px.js `ZLbB` skips every hit on a victim whose `es` is not 0, except itr kinds 8 and 14; `es` is 15 on
    the get-up frame, 20 on thaw frame 202, and `1100 - next` (negative, counting up to 0) for a `next: 1100+`
    invisibility. So by the game code an invisible fighter can hit but cannot be hit; the owner remembers being hurt
    while invisible. Settled 12-10 by a forced game (`scratch/clashrig.mjs`, Davis v Rudolf, easy, gap 30, 6 punches,
    one run each, `scratch/clashrig.jsonl` labels `rudolf-0 g30` / `rudolf-257 g30`): visible Rudolf 500 -> 461, Rudolf
    put into frame 257 (invisible) 500 -> 500 while he hit Davis 500 -> 465. So he can hit and can't be hit (the 11-11
    note.com guide agrees: "invincible"; the game code says 180 ticks, 6 s). Fixed in `df4ad87`: `src/state/arena.mjs:407`
    is now `blinkLeft = Math.max(0, t.blink)`, so an invisible (negative-blink) fighter no longer hides attacks, against D3's
    "invisible = the menu stays". Settled 12-11 (the owner): "state it as a fact" that every hit passes through him,
    and "The only reason we are hiding options is for when the model is laying down or getting up ... nothing else":
    the menu stays for an invisible Rudolf (built in `df4ad87`: `Math.max(0, t.blink)`). Rolling and
    recovery rolls are not hidden either ("We won't be hiding those").
  - Hides, settled 12-10 (the owner, on the hide-cases page): **the falling-enemy hide is deleted entirely**, both
    reasons ("arrives after the falling enemy lands" and "too weak to hit a falling body") and the boxless falling
    frames counted as lying; the 55-tick arrival bug goes with the rule, unpatched ("The model should work both out on
    its own. Don't fix the 55-tick bug; delete the rule"). So it can: the verdict line "knocks it down / dizzies it /
    only staggers it" (`src/state/options.mjs` `hitOutcome`) becomes each hit's raw `fall` from the game files ("fall
    20"; a multi-hit move lists each hit's); the state keeps "falling, lands in N" and each move keeps its ticks to
    land (built in `df4ad87`: `src/state/options.mjs:733-734` prints raw `Fall N`; `scripts/check-options.mjs:385-394`
    asserts fall-20 balls are offered against falling enemies with no hide). Ruled, not built yet: Fact School keeping
    "a hit needs fall over 40 to touch a falling body" and the per-move "which hits pass", plus "a lying fighter can't be hit";
    a falling-enemy pair family from real saved moments (worse: fall 40 or less,
    or lands after he hits the ground; better: a strong hit that lands in time, e.g. Woody vs Dennis tick 209 on
    hide-cases, punch fall 20 against super punch); showing the owner 3 real falling-enemy questions
    with their full menu. **The lying hide and the get-up / thaw-blink hide stay** ("I want to hide what the model
    cannot make use of ... to help the model ask faster ... the token would be lower"; the earlier measure: the enemy
    was lying in about a fifth of asks).
  - Hides, 12-10 (the owner, correcting a misreading): the lying and get-up / thaw-blink hides stay exactly as they are
    in live play. Ruled, not built yet: a share of rows keeping those attacks on the menu (filter off) with the pick the saved game made, which never spends MP or swings at a
    lying or getting-up fighter, plus the Fact School line "a lying fighter can't be hit". Labels stay engine-graded.
    Earlier notes behind it: 12-05 dacaaa54:3589 ("swap it with some training so a model doesn't [do] needless stuff"),
    12-06 836eb6b2:4048 ("ignore downed enemy ... even if there's no filter hiding it's attacks"). Other filters:
    only these two notes exist; the legality filters (`cannotStart`, `room`) stay as the 12-05 rule above says.
    Getting up and the thaw blink are one case everywhere (hide, filter-off rows, Fact School), as the game code has it.
  - Block rule, 12-10 (the owner: "so we got by the nov 27 consensus that give up early is removed, cleanup the left
    over"): the reflex blocks every hit that is not a pass-through (block cost over 60, or from behind). The guard-meter
    refusal goes from `swingBlockWorks`, and the same test in `guardHolds` (thrown things) and the lane-dodge `worn`
    test (`src/executor/reflex.mjs`) goes with it. A count of HP lost in the 30 ticks after a guard-breaking block
    versus unblocked decides any per-move exception. Built in `142c3d6`: `swingBlockWorks` now returns `bdefend <= UNBLOCKABLE` only
    (`src/executor/reflex.mjs:258-264`); `guardHolds` remains only for punch-back's yield test (`src/executor/reflex.mjs:126-131`), not for any block.
  - Game telemetry, 12-10 (the owner: "its a cheap telemetry we can add it"; idea from markovstudios.com
    clash-royale-bench): each game logs the average MP when a special is cast, the average answer time per ask and the
    total model time per game; paired results also get an Elo-style rating from the games. Not built yet.
  - Data builds, 12-10 (the owner: "agreed" to naming builds by date): one `training/data/<date>/` folder per build, at
    most two kept. Not moved yet (`data-t5` stays until the next build).
  - Data gaps such as the ice sword (2 swings in 72 questions, about 32 rows): the owner, 12-10, "We can synthesize
    data". Rows come from scripted or forced games graded by the engine, never written by a model (12-05 rule above).
  - Final review, 12-10: council `~/.mngr/council/lf2-final-review/` after steps 1-8, before upload; seats Neon high,
    Sol 6.2 high, Grok 4.7 medium (the owner: "both on high effort", "we can also add grok 4.7 on med effort").
  - Council lf2-r9 (Neon and Sol, two rounds, `~/.mngr/council/lf2-r9/report.md`) settled the build list; the owner
    agreed to the key scrub, the merge into `jev-harness/training/` and the path fixes ("yes do it", "agreed").
  - Run length: 360 steps with an eval every 40 (9 snapshots; the owner 12-11, built, `train/run.sh:29`), and a stronger eval suite
    ("check per step instead of per 100").
  - Rulings 12-12 (session 606becb0), filling the empty pair families for data-t8:
    - Consistency over caution: "i want consistency as much as possible if they should get a pair but the circustances
      aren't there we create the circumectances forcefully", and "may rule could've been too cautious if you are sure
      you would do a good job for our purpose then go ahead". Built by placing real game objects (an ice column, a
      breaker ball, a fire run) into real saved boards, each outcome proved by the frame simulation
      (`training/build-flips-reverse-balls.mjs`, `build-flips-reverse-field.mjs`, `build-flips-elements.mjs`).
    - The two thrown-weapon lessons (thrown weapon against a strong ball, thrown weapon into a strike) are dropped from
      the pairs and Fact School: "we can drop that instead of chasing it i agree". The normal-ball arrow fact stays.
    - One pair per moment stays; a borrowed HP or MP number no longer counts as a shared moment, and builders pick an
      unused partner instead of reusing a board ("agreed", `training/train/select_flips.py`).
    - The ball builder starts first in `build-data.sh` ("do 1"); splitting it per family waits until it is proven safe
      ("leave 2 when you are 100% it won't cause problems": its donors are used once across families).
    - Qualia gets the public repo plus the data and frame-table archives; the trimmed `lf2-qualia-context` repo is
      archived ("go wtih your suggestion / make sure the qualia agent have everything it needs and the latest update";
      `plan.md` §4). The owner's go covers push, upload and one A100 once the build's checks pass.
    - The data-t8 run (Qualia A100, 55 min, 3.3 credits) ended START_WON: every trained checkpoint broke the 15%
      ungraded rule. Astra's engine-only regrade (branch `regrade`, `training/data-t8-regrade/`) left step 0 the only
      eligible one; step 40 missed by one clash board (15 of 96, score 0.493 against 0.295), step 160 scored highest
      (0.576) with 42% of clash picks ungraded. Reflex-credited grades were rejected for the pick: always-wait would
      score about 90% on clash. All ten checkpoints (bf16) are on Drive, `gdrive:lf2-models/data-t8-evals/`.
    - Downloads to the laptop are capped at two models ("as long only 2 models gets downloaded on my wifi thats
      fine", "more than that no"). The owner chose steps 40 and 160, compared with each other, over step 40 against
      step 0 ("no we won't do that! i'd go with c").

## The owner's rules on what the ask may say

- No answers handed over: "we shouldn't make it plain obvious in the desc of the attack type as we did before"
  (ef13f71e:11504, 2026-10-31). Neon's line (11-21, `archive/docs/neon-review-2026-11-21.md` Q3, lines 124-135): raw state and game
  rules are fine; advice and worked-out verdicts are not. House rules: the last section below.
- A calculator is welcome: "a calculator in the model hand's is better than working those numbers out from the
  tokens" (31baf90f:928, 2026-11-25); first asked for on 11-03 (65a5618e:2364, the qwenputer link).
- No reflex or fixed rule in place of a model decision except as a last resort (7fc923f6:502, 2026-11-25).

## Where work runs

- **2026-11-26, the owner:** heavy work (data builds, scans of every run, evals) goes to an instabox. The pause on games
  that day was lifted on 11-27 ("remove that rule we can run games"). Use the instabox (`instabox` CLI, signed in; `npx instabox@latest help`). Data builds have run
  there since 11-24. Boxes delete or pause themselves:
  copy results off before the session ends (74038d82:208).
- **r6C's weights deleted 12-01** (the owner: "agreed we remove it"; it was only r7Y's starting point, and r7Y has its
  own full weights).
- **Looped model, compiled (12-02):** plain-shown's weights with `"loop": {9, 17, k 2}` in the config
  (`plain-shown-as-loop`, deleted 12-04; the trained loop's weights are on Drive only), 400 data-r8-shown val
  asks one at a time: compiled against plain bf16, top pick differs on 2 of 400, largest probability change 0.0092;
  median 90.7 ms, slowest tenth 123.3 (`archive/bench-results/compile-check-loop-1202.log`). The plain-shown comparison
  log was deleted in the 12-09 prune; no plain-shown numbers are verifiable from the repo. K=2 costs a third more, as
  its 37 layer passes against 28 predict. First compile about 14 minutes.
- **Model weights on the laptop (12-10):** only `train/models/t5-plain-bf16/` and `train/models/t5-loop-head-bf16/`, the
  12-05 run. Every older model was deleted 12-09/12-10, plain-shown last: it was trained for a harness and menu that
  have since changed, so a game against it no longer measures anything (the owner agreed, 12-10).
- **12-04, the owner: "remove old data folder".** The seven older neon-plan builds went (`data-r4`, `data-r5`,
  `data-r6-calc`, `data-r6-said`, `data-r8`, `data-r8-learned`, `data-r8-shown`; 2.1 GB). `data-t1` and `data-t3`
  followed the same day, and `data-t4` on 12-10 (same `split.json` as data-t5, which every script default now reads).
  Their receipts went with the workspace `archive/` on 12-10. The sealed digests stay in `train/sealed_digests.txt` so
  renamed copies stay blocked.
- Training runs on Qualia first (last run: Qualia A100s; `plan.md` §1 "Where"), Colab as fallback (`colab` CLI). An A100 is often unavailable; the launcher retries and copies to Drive. Models are kept on Drive (`lf2-r7/`, part 2 in `lf2-r8/`) and their reports in `train/models/`. The last Colab launcher with the retry loop is in history (`git show 3a1918e:training/r4/colab_touchup.sh`; round-8 scripts removed 12-04, 2e31fc5).
- The laptop's C: drive had about 2.7 GB free on 11-26, so no game videos were recorded (31baf90f:1991).
- **Capy (capy.ai), checked 12-13 on its billing and usage pages:** Lite plan, $20 a month, renews on the 15th (next
  2026-12-15). Each period gives $20 of model credits, 30,000 machine minutes and 250 review credits, none rolling
  over. A machine minute is 1 CPU / 4 GB for a minute, so the default Large machine (4 CPU / 16 GB) burns 4 a minute,
  about 125 hours a period. On 12-13: $10.12 of credits left, all 30,000 minutes unused. Machines are Linux VMs
  (Ubuntu 24.04), no GPU and no Windows, so no game or training there. Up to 128 GB of awake machines, 8 large at once;
  8 subagents at once per thread tree, nested 3 deep (Settings, Threads). Driving it: the `capy` CLI (`capy dock`)
  only turns a computer into a runner. Threads are started, read and messaged over the HTTP API
  (`https://api.capy.ai/api/v1`: `POST /threads` takes `model` and `machineSize`; `GET /threads/{id}/messages`), with a
  bearer key minted at capy.ai/settings/api (minted 12-13, saved to `~/.config/capy/api-key`, expires 2027-01-12).
  Weave is connected as a personal custom endpoint (12-13, the owner: "agreed that's fine"), serving only its `auto`
  model ("Weave auto"; the Anthropic models its key lists are unticked). Usage: capy.ai/settings/org/usage (web); the API
  lists a usage-balance endpoint, untested. Model `deepseek/deepseek-v4.1-flash-1017` costs $0.30 in and $1.20 out per
  million tokens; its free `-ads` twin runs only in threads started from the app, and only from US, CA, UK, AU, NZ or
  IE addresses. The connected Codex and SuperGrok seats run without credits. Docs: docs.capy.ai `dock`, `machines`,
  `models-and-pricing`, `captains`, `subagents`, `api-reference`.
- **Weave (`weave/auto` through pi, the WeaverOS router):** Weave Max routes to open-source models only, behind one
  `auto` model. Its included use has six-hour, weekly and billing-period limits (12-13: 54%, 59% and 13% used; the
  period resets in 19 days), shown on Weave's usage page.

## House rules for asks (moved from PLAN.md section 1, 12-04)

Still in force, with later rulings: the shown copy prints each combat option's damage and MP cost (12-02), so move
facts come from the menu as well as from Fact School; each hit prints its raw fall, and the menu says which hits land in time (12-10: the falling-enemy hide is deleted entirely). Receipts above, in the owner's rulings; the touch-up's text fixes in
`archive/docs/housekeeping-1202.md` phase 3.

Every sentence or field in an ask must pass these four rules before it is allowed into code:

1. **Raw facts only — never conclusions, verdicts, or waiting hints.**
   - *Allowed:* `hp: "228 of 500"`, `mp: "319 of 500"`, `guard_meter: "18 of 30"`, `guard_state: "none"`, `facing: "left"`, `distance: 107`, `move: "casts a force field"`, `takes_effect_in: 6`, `hittable_in_ticks: 18`, `arrives_in_ticks: 9`, `MP cost 150`, `Normal ball`, `Piercing ball`, `Ball-breaker`.
   - *Forbidden:* `"this is the time to spend MP"`, `"get out of its reach or block first"`, `"this is the hit to use up close"`, `"an attack does more"`, `"hold and fire rather than walking in"`, `"beats blocking the ball"`, `"pick punch from where you stand"`, `"so this would miss now"`, `"picked now, nothing comes out until your MP reaches N, in T ticks"`.
2. **No teacher-only cheat sheets.**
   - Whatever the local model sees in play must be built from the same plain facts as any cloud model. We never slip secret advice into a bigger model's ask just to force its answers into the small model's weights.
3. **Neutral state fields for *what is happening and when*; fighter kit & Fact School for *what each move does*.**
   - Every enemy threat uses the **exact same neutral fields** for every move: `doing`, `move` (works for both specials and basic attacks like `super punch`, `dash attack`, `jump attack`, `run attack`), and `takes_effect_in` (ticks until the hit lands, utility triggers, or spawned projectile/field appears).
   - **Never** add a special `danger` row for one single move (no forming force-field row), **never** add a per-ask `leaves` / "what it produces" field, and **never** add per-ask verdict tags like `"What is coming at you now is a heavy hit"` or `"Your guard is worn"` on `defend`.
   - Standing objects already on the stage (flying projectiles, standing force fields, ground fire) stay as normal `state.danger` entries.
   - *What each move does* (guard cost / breaks block / goes through block, force-field reflection / cancellation / disarming, sonata no-flip, MP refill rate) (12-02: the shown menu now prints each move's own numbers; the rest below as written) lives in the static fighter kit (`enemykit.mjs`) for models without Fact School, and in Fact School for the local model.
   - Guard state, guard meter, fall meter, facing, pose, move, and timing each keep their own field in `state` so one never overwrites another.
4. **Menu filters are for physical legality or proven speed savings only — never to hide "bad" ideas.**
   - Physical legality: moves the game engine literally cannot start on the current frame (`cannotStart` for transforms/Defend combos, `turnedInto`, `cannotEvade`, hold/fall mode locks, `room` against a stage edge, `executor` has no plan).
   - Things that are legal to press even if useless — like unaffordable specials or `defend` while guard is broken — **stay on the menu** and are taught in Fact School and reinforced by outcome scoring.
   - Speed filter: lying, plus arrivals that land before a getting-up enemy can be hit. The live menu hides attacks whose arrival lands before `hittableIn` (`src/state/options.mjs:119-120`), i.e. lying and getting-up/thaw arrivals. `targetDown` stays because it hides ~11.3 options in 25% of asks (saving ~2.8 options per ask overall). Every other judgement filter (`inBand`) is removed. 12-05: only while the enemy lies knocked down (`policies.mjs` `lyingDown`); the jumping-enemy part went ("if it ain't saving much we could remove it": 88 of 5,386 asks in the 25 loop-head games, about 84 ms each; 819 of 30,063 since 12-01; `training/engine-tools/targetdown_effect.py`). Lying down: 19% of asks, about 1,000 tokens and 100 ms each.
   - 12-08 (the owner): the out-of-reach hide that lf2-r7 wave 1 added is removed, the downed-enemy hide stays: "Remove the outOfReach hide and keep the downed-enemy hide. No attack walks in by itself; close_in (diagonal) and line_up are the walk-ins." Check: `jev-harness/scripts/check-options.mjs` (punch offered at gap 200 and dz 79). The state carries no enemy `height` ("i think that's not worth adding"); `lands_in_ticks` stays.
   - No exploiting CPU-specific quirks (no "its computer runs away about half the time").

---
