# Argon Rebuild Plan: Teaching Facts and Game Results Instead of If-Else Scripts

## 1. House Rules for What May Go in an Ask

Every decision sent to the model (`{ state, questions }`) must obey five plain rules so hand-written tactics never creep back in:

1. **Raw facts only, never advice.** The ask may state positions, distances, depth gaps, HP, MP, guard meters, fall meters, facing directions, what move is playing, and how many ticks are left. It may never tell the model what to pick ("get out of its reach or block first", "this is the hit to use up close", "this is the time to spend MP", "hold and fire rather than walking in").
2. **Each piece of state gets its own field.** Never overwrite one fact with another. A fighter's guard meter (`"22 of 30"`), current stance or move (`doing`), facing (`"left"` / `"right"`), fall meter (`"40 of 60"`), and how many ticks until they can act or be hit again (`open_ticks`) stay in separate fields.
3. **One place for each stage danger.** Projectiles in flight and force fields (both standing and being cast) live in `state.danger` with their class, distance, side, line, and ticks until they hit or appear. Do not copy danger paragraphs into every move option (`inlineDanger`).
4. **No secret notes for the teacher.** The teacher and the student must read the same facts. Never add a hint sentence that only the teacher sees during labelling and strip it from the student later. If a fact is true at that moment in the fight (for example, `"lifted by Henry's flute"`), put it in `state` for every model. Static rules of a move belong in that move's description and in Fact School quizzes.
5. **Filters exist only for physical legality or proven token speed.** An option may be left off the menu only if the game engine physically cannot start it from the current frame (`cannotStart`, `turnedInto`, `cannotEvade`, `room`, `executor`, hold/fall mode locks) or if the filter saves a large chunk of tokens per ask (`targetDown`, which hides about 11.3 options in 25% of asks). Do not hide options to stop the model from making a bad tactical choice (`inBand` is removed for this reason).
6. **Clean branch over a copied project.** About 85% of `jev-harness` is mechanical infrastructure that works well: the Chrome DevTools memory reader, 30-tick frame sync, item flight tracker, `lf2data` frame tables, keyboard driver, and clip tools. The hand-written advice, secret teacher notes, and dead helpers lived in roughly 300 lines across `src/state/options.mjs`, `src/executor/policies.mjs`, `src/state/arena.mjs`, and `src/state/student.mjs`. Cleaning those files in place on a dedicated branch (`argon-rebuild`) keeps one shared harness and avoids maintaining a duplicate repository.

---

## 2. Traps on Neon's Path That Could Waste Your Time

1. **Trap 1: Removing `inlineDanger` without adding `arrives_in_ticks` to `state.danger` and without keeping ball classes visible to the student.**
   - Right now, flying projectiles in `state.danger` (`src/state/arena.mjs:879-884`) only list `what`, `distance`, `line`, and `line_gap`. They do **not** list how many ticks until the projectile hits you (`arrives_in_ticks`), and `src/state/student.mjs:19-21` strips our own moves' ball classes (`"It is a ball-breaker..."`) from the student. If you delete `inlineDanger` without putting `arrives_in_ticks` into `state.danger` and keeping our moves' ball classes, the model has no way to know whether an incoming ball 160 away arrives in 7 ticks (before our 10-tick special comes out) or 18 ticks (after our special comes out).
2. **Trap 2: Turning off fast defensive reflexes (`block_swing`, `block_thrown`, `lane_dodge`) while testing with a 255 ms remote model (`elephant-1`).**
   - At 30 ticks a second (33 ms a tick), an enemy punch lands in 3 to 5 ticks (0.10 to 0.17 s), and a close arrow lands in 2 to 6 ticks. Remote `elephant-1` takes about 255 ms (8 ticks) to reply, and even local `vela3-fast` takes 55 ms (2 ticks) plus up to 1 tick between asks. If you strip `block_swing` and `block_thrown` before gating by reply time (`ticks_until_hit > answer_ticks + startup_ticks`), the fighter will eat every close punch and close arrow while waiting for the model to reply.
3. **Trap 3: Running live-game online training loops ("Stage B: update weights every 50–100 live games").**
   - LF2 Remastered cannot run headless or faster than real time (covering the window stops the frame loop). Playing 50 to 100 live games takes 1.5 to 2.5 hours per single training update. Meanwhile, you already have **1,584 logged games and 283,833 asks** on disk with 30-tick-a-second HP, MP, and guard logs. Scoring those existing logs costs zero game time and runs in minutes.
4. **Trap 4: Scoring logged asks whose move never actually ran.**
   - In the Nov 19 games, only 28% to 42% of chosen attacks actually pressed the Attack key before being replaced by a newer answer or overridden by a reflex (`local-model-bench/results/morning-1119.md:40,88`). If you score every logged ask by the HP traded in the next 1.5 seconds without checking `ticks.jsonl` to confirm that the chosen move's keys were actually pressed, more than half of your outcome scores will credit or blame a move that never happened.

---

## 3. Ordered Rebuild Steps

### Step 1: Add Missing Raw State Facts and Separate Overwritten Fields (`src/state/fields.mjs`, `src/state/arena.mjs`, `src/state/enemykit.mjs`)
- **What changes:**
  1. Add `guard: "${Math.max(0, me.guard ?? 0)} of 30"` to `state.me` and `guard: "${Math.max(0, t.guard ?? 0)} of 30"` to each threat in `state.threats`.
  2. Add `facing: t.facing` (`"left"` or `"right"`) and `fall: "${Math.max(0, fallMeter(t))} of 60"` to each threat in `state.threats`.
  3. Keep `threats[i].doing` for the raw state (`"standing"`, `"walking"`, `"blocking"`, `"broken_guard"`, `"winding_up_attack"`, `"attacking"`, `"shooting"`, `"casting"`, `"knocked_down"`, etc.) and put the specific special move description in its own field `threats[i].move` when `enemyMoveNow(t)` is active (or keep `doing` readable while `guard` and `stance` never overwrite each other).
  4. Include `'knocked_down'` in `OPEN_STATES` so a lying enemy's `open_ticks` (ticks until it stands up and can be hit again, computed by `ticksToEnd`) is in `state.threats[i].open_ticks`.
  5. Read `A3` (`landingLoss`) in `src/state/fields.mjs` (`e.A3 < 0` when lifted by Henry's flute) and also detect a flute lift in recorded arenas when we are falling inside Henry's flute frames; add `lifted: "lifted by Henry's flute"` to `state.me` when lifted, and update `src/state/enemykit.mjs:196` so Henry's flute description states that lifted fighters cannot flip upright before landing and lose 20 HP when they land.
- **How it is checked:**
  - Run `node scripts/check-options.mjs`, `node scripts/check-dodge.mjs`, and `node scripts/check-motion.mjs`.
  - Rebuild logged asks from `jev-harness/runs` and verify `me.guard`, `threats[0].guard`, `threats[0].facing`, `threats[0].open_ticks` on downed enemies, and `me.lifted` on flute-lift pairs are all present and accurate.
- **Biggest risk:**
  - Existing student weights (`Fx`, `FxC`) were trained without `guard` and `facing` in `state`. Keep `elephant-1` for live evaluation until the student is retrained on the new state format.

### Step 2: Add the Force-Field Cast Danger Row and Incoming Projectile Arrival Ticks (`src/state/arena.mjs`, `src/state/enemykit.mjs`)
- **What changes:**
  1. In `src/state/enemykit.mjs:118`, replace `"pushes out at you and leaves a force field where it stands"` with `"casts a force field in front of it"`.
  2. In `src/state/enemykit.mjs:231` and `src/state/arena.mjs:891-892`, use the owner's exact wording for what a force field does: a normal or piercing ball is `"sent back at you"` (or `"cancelled"` if it cannot return), a ball-breaker is `"cancelled"`, and a thrown weapon is `"disarmed"`.
  3. From the first frame of a force-field cast (John's frames 270–277, detected from the frame table by walking `next` to an upcoming `opoint` whose spawned object carries an `itr` with `kind === 9`), add a row to `state.danger` with:
     - `what: "force field"`
     - `appears_in_ticks`: exact ticks until frame 278 spawns the field (`1` to `12` ticks)
     - `distance`: rounded distance from us to the spot where the field will appear (`t.x ± 51` along `t.facing`)
     - `side`: `"front"` or `"behind"` relative to us, plus `appears_on: "${t.facing} side of ${t.name}"`
     - `line` and `line_gap`
     - `does`: mechanical effect using `"sent back at you"`, `"cancelled"`, and `"disarmed"`.
  4. For every airborne hostile projectile in `state.danger`, add `arrives_in_ticks` (computed via `ticksToMeet` / projectile speed) so `state.danger` carries the arrival timing that `inlineDanger` used to hold.
- **How it is checked:**
  - Replay all 32 logged asks in `drex-1111` (and logged asks in `jev-harness/runs`) where John is casting a force field (frames 270–277) and confirm every single one now shows the `force field` row in `state.danger` with `appears_in_ticks`, `distance`, and side.
  - Replay those asks against `elephant-1` on Baseten and verify how much ball-firing into the cast drops compared to the old 68.8% (22 of 32).
- **Biggest risk:**
  - Double-listing a force field on frame 278 when the object has already spawned into `arena.walls`. Guard against this by only adding the casting row when `appears_in_ticks > 0` (frames 270–277) or when no field wall exists yet on frame 278.

### Step 3: Clean Advice, Pre-Solved Verdicts, and Teacher-Only Notes Out of Asks (`src/state/arena.mjs`, `src/state/options.mjs`, `src/executor/policies.mjs`, `src/state/student.mjs`)
- **What changes:**
  1. Remove teacher-only notes: `aheadOf` (`src/executor/policies.mjs:288-289, 310-317`), `stopNotes` (`src/executor/policies.mjs:114, 299-308`), and `teleportUse` (`src/state/options.mjs:477, 1207-1230`).
  2. Remove live advice and redundant text:
     - MP-full waste nudge in `src/state/arena.mjs:744` (`", full, so the refill is being wasted until you spend some"`).
     - CPU runaway hint (`src/executor/policies.mjs:252-253`) and redundant range/MP conclusions (`src/executor/policies.mjs:262-267, 272-273`).
     - `outswung` `"Shots fired this close at a free enemy were hit first about two times in three and almost never landed; get out of its reach or block first."` (`src/state/options.mjs:395-397`).
     - Archer free-melee advice (`src/state/options.mjs:438-440`); replace with the verified raw overlap fact on projectiles that spawn past an overlapping enemy at `distance < 15`.
     - Consolidate `rush_attack` (`src/state/options.mjs:261-275`) and `run_attack` window text into one plain factual sentence giving key delay, walk/run + hit ticks, and how many ticks the enemy is in its current state, fixing the `FREE_DOING` bug (`shooting` / `attacking` / `winding_up_attack`).
     - Remove `"an attack does more"` and `"Once the shot reaches, hold and fire rather than walking in"` from `close_distance` (`src/state/options.mjs:530-542`).
     - Remove `"It covers the ground quicker than walking and, "` from `downJump` (`src/state/options.mjs:625-626`).
     - Remove `"The enemy is close enough to take the full N"` from `reachText` (`src/state/options.mjs:901`).
     - Remove `inlineDanger` (`src/state/options.mjs:730-776`, `src/executor/policies.mjs:113`), keeping each move's own raw `ballClassText` (and stop stripping `ballClassText` in `src/state/student.mjs:19-21`).
     - Replace `DOWN_TEXT` (`"so this would miss now"`, `src/state/options.mjs:41-46`) with plain facts: `"The enemy is lying on the ground and cannot be hit for N more ticks."` / `"The enemy is in the air and lands in N ticks."`
- **How it is checked:**
  - Run `node scripts/check-options.mjs`, `node scripts/check-dodge.mjs`, `node scripts/check-motion.mjs`.
  - Scan all generated option and instruction texts across 500 rebuilt asks to confirm zero occurrences of removed advice strings.
  - Run `node scripts/replay-asks.mjs` on a recorded run (`--n 200`) to verify valid asks and inspect probability shifts.
- **Biggest risk:**
  - Removing `inlineDanger` could increase walks into standing force fields if the model ignores `state.danger`. Measure walk-into-field rate explicitly on the force-field replay set.

### Step 4: Fix `targetDown`, Remove `inBand` and Stop A's `close_in` Lock, Remove the Short-of-MP Punch Fallback, and Log Standing Walls (`src/state/options.mjs`, `src/executor/actions.mjs`, `src/executor/loop.mjs`, `docs/option-rules.md`)
- **What changes:**
  1. In `src/state/options.mjs:259`, gate `rush_attack`'s `targetDown` skip with `filterOn('targetDown')` so it obeys `MENU_FILTERS_OFF=judgement` or `targetDown` like every other melee option, and appends `downNote(targetDown)` when the filter is off.
  2. In `src/state/options.mjs:452-454`, remove `!targetDown` from `teleport_to_enemy` in `needs` (since Woody's teleport physically works on a lying enemy), and move `lift` and `grab`'s `targetDown` check out of `needs` into a `filterOn('targetDown')` check logged under `rule: 'targetDown'`.
  3. Remove the `inBand` judgement filter (`src/state/options.mjs:34, 357-364`) so `targetDown` is the only judgement filter left (`JUDGEMENT = ['targetDown']`). `inBand` hid only 0.18 options per ask (~8 tokens, under 0.5 ms) and prevented the model from deciding whether to fire a distance-falloff shot from its stated damage bands.
  4. Offer `close_in` (walk in until our punch reaches the enemy) alongside `close_distance` whenever we are outside punch reach (`xGap > plainReach`), even when Stop A (`standoffFor`, firing range) is active (`src/state/options.mjs:546-559`). Before this change, Stop A hid `close_in` whenever a fighter had MP for a ranged shot, trapping the fighter at 150 px if it wanted to walk in and punch.
  5. In `src/executor/actions.mjs:283-287`, remove the short-of-MP plain-punch substitution (`if (step === 0 && a.me.mp < mp) return { hold: [] };`).
  6. Delete the dead `inlineDanger`, `clashRank`, `flyingRank`, and `ICE_TAKES` functions from `src/state/options.mjs` and remove the teacher-only enemy-HP comparison from `mpLine` on HP-cost moves.
  7. In `src/executor/loop.mjs:120-160` (`observed`), log `fall`, `vy`, `lifted`, and `holdPunches` on `me`; `fall`, `vy`, and `airTicks` on each threat; and `walls` (standing force fields and ice columns, which previously vanished from `ticks.jsonl` 10 ticks after spawning once `inFlight` turned false).
  8. Update `docs/option-rules.md` to match.
- **How it is checked:**
  - Verify with a test script that with `setMenuFiltersOff(['judgement'])`, `rush_attack`, `special_flute` (`lift`), and `special_grab` (`grab`) remain on the menu when `targetDown` is true, and `special_teleport_Uj` (`teleport_to_enemy`) is offered when `targetDown` is true even with filters on.
  - Verify that `planAction('special_ball1', ...)` at `mp = 0` inside punch reach returns `{ hold: [] }` (no Attack tap).
  - Run `node scripts/check-{options,dodge,motion}.mjs`, `npx knip --no-gitignore`, and `node scripts/replay-asks.mjs` (100 asks on Henry vs Deep `2026-11-19T02-51-06` and 200 asks on Woody vs John `2026-11-19T02-09-04`).
- **Biggest risk:**
  - If a poorly trained student picks an unaffordable special in melee range, it will now wait for MP instead of throwing a free punch. That is intentional: the model must feel the real consequence of picking an unaffordable move, and price training already keeps unaffordable picks below 0.3%.

### Step 5: Smart Sampling (Borrowing Laya's Uncertainty Idea) and Counterfactual Test Suite (`neon-plan/argon/`)
- **What changes:**
  1. Build a sampler (`neon-plan/argon/sample_moments.mjs`) over all 1,584 runs in `jev-harness/runs/` that replaces blind uniform sampling (`drex-1111` had only 32 force-field casts out of 438+ in the logs!) with three buckets:
     - **Rare decisive mechanics bucket (30%):** deliberately pulls every force-field cast (438+ asks), standing force fields, incoming ball clashes where a counter-special is affordable and in time, heavy guard-breaking swings (`bdefend > 30`), ground-fire ticks, drink windows, and flute lifts.
     - **Laya-style student-uncertainty bucket (40%):** runs the current fast local model (`vela3-fast`) over candidate asks and picks moments where its top two moves are close in probability (low confidence / high spread) or where its pick disagrees with the outcome scorer.
     - **Stratified random audit bucket (30%):** balanced across all 10 fighters and 10 opponents, plus a 5% random spot-check of confident asks so the model never forgets ordinary neutral play.
  2. Build an advice-free **Counterfactual Test Suite** (`neon-plan/argon/counterfactual_bench.mjs`, 500 paired asks) where each pair flips **one raw state fact** with zero advice text:
     - Pair Family 1: Enemy John `standing` vs `casts a force field in front of it` (`appears_in_ticks: 4..10` in `state.danger`) -> ball/arrow probability must drop, non-ball/wait/flank must rise.
     - Pair Family 2: Enemy blocking with `guard: "0 of 30"` vs `guard: "22 of 30"` -> move with `bdefend >= 16` rises to break guard.
     - Pair Family 3: Our MP above vs below a special's cost (`mp_pairs`) -> unaffordable special probability must be `< 1%`.
     - Pair Family 4: Incoming `normal ball` vs `piercing ball` vs `ball-breaker` in `state.danger` with `arrives_in_ticks: 8` vs `25` -> beating special rises when `arrives_in_ticks > answer_ticks + startup_ticks` and drops when too late.
     - Pair Family 5: Falling after knock-down vs falling with `me.lifted: "lifted by Henry's flute"` -> `flip_up` drops to near 0 when lifted.
- **How it is checked:**
  - Run `counterfactual_bench.mjs` and score joint pair accuracy (a pair passes only if the model makes a sound choice on *both* halves of the pair).
  - Measure Laya selection value by comparing a student trained on 10,000 Laya-selected + rare-bucket asks against one trained on 10,000 uniformly sampled asks on the Counterfactual Test Suite and in 20 live CRAZY games.
- **Biggest risk:**
  - Over-weighting rare moments can skew the model's base move frequencies in neutral standing states if the 30% random audit bucket is omitted.

### Step 6: Outcome-Based Scoring from Existing Tick Logs (`neon-plan/argon/score_outcomes.mjs`)
- **What changes:**
  1. Build `neon-plan/argon/score_outcomes.mjs` to scan `judgements.jsonl` + `ticks.jsonl` across the logged games:
     - **Filter to executed moves:** keep only asks where the chosen move actually took control (`source === 'drex'`) and pressed its keys (not immediately replaced or overridden by a reflex before any key went in).
     - **Score each move by what happened in the next 45 ticks (1.5 seconds):**
       $$\text{Score} = (\text{enemy HP lost}_{0\to 45} - \text{our HP lost}_{0\to 45}) + 15 \times (\text{enemy dizzy or guard broken}) - 15 \times (\text{our guard broken or dizzy}) - 10 \times (\text{our ball reflected or wasted into force field})$$
     - Compare that score against the average score normally seen from that same situation (same fighters, distance bucket, HP/MP, and danger state).
  2. When an offline teacher is used on the hard/uncertain asks from Step 5, check the teacher's pick against these logged outcome scores: never train the student to copy a teacher pick that consistently loses HP trades in the logs (such as firing balls into a force field or blocking a guard-breaker when a jump-back or fast hit was open).
  3. Train the student on Colab to:
     - Favour moves that beat the average HP trade in the next 1.5 seconds on real executed asks,
     - Match vetted offline teacher probabilities on the Laya-uncertain / counterfactual pairs (with zero teacher-only cheat notes), and
     - Pass Fact School mechanical quizzes (with `matchup_quiz.mjs` converted from a 90%-`defend` oracle into pure factual questions: *"Does your move beat this ball class?"* and *"Does your move come out before `arrives_in_ticks`?"*).
- **How it is checked:**
  - Verify on the existing logs that moves with positive outcome scores correlate with game wins, and that firing a ball during John's force-field cast scores strongly negative.
  - Gate the trained student on the Counterfactual Test Suite (`>= 85%` joint pair pass rate, `< 1%` unaffordable picks) before running live CRAZY games.
- **Biggest risk:**
  - Logged data only shows what happened for the move that was actually played at that tick. Pairing outcome scoring on executed moves with counterfactual pairs on the non-taken options prevents the student from collapsing onto only the most common logged move.

### Step 7: Gradual Reflex Hand-Over and Local Model Timing Check (`neon-plan/argon/time_models.py`)
- **What changes:**
  1. Run `python C:/LF2-Remastered/neon-plan/argon/time_models.py` (when the laptop is free) to time `vela3-fast`, `LiquidAI/LFM2.5-Encoder-350M` with a move-scoring head, and `LiquidAI/d1-2B` (bf16 and 4-bit) on this laptop's RTX 4050 6 GB at 300, 1,000, and 1,500 input tokens (one forward pass, zero written tokens). Keep a candidate only if its median single-pass time is under **80 ms** (~2.5 ticks).
  2. Move the agreed reflexes (`fire_step`, `lane_dodge`, `block_thrown`, `block_swing`, `grab_dizzy`, and the `stopsBall`/`dodgesBall` gate) to the model **with a speed safety gate**:
     - Put the raw facts in `state` (`"in_ground_fire": true` on `me`; `arrives_in_ticks` and `what` on every incoming projectile/throw in `state.danger`; `incoming_swing_ticks` and `incoming_swing_guard_cost` on `threats[0]`; `dodge_up` and `dodge_down` on the action menu when a line danger or ground fire is present).
     - Turn off the reflex override whenever `ticks_until_hit > answerTicks + 2` so the model's choice drives the defence whenever an answer can physically arrive in time; keep the same-tick reflex only for surprise hits inside the model's reply window (`ticks_until_hit <= answerTicks`) until the local model is fast enough to cover them.
     - Keep `grip` and `blockStrike` timing as execution, as decided.
- **How it is checked:**
  - Run `node scripts/check-dodge.mjs` and a 20-game CRAZY batch comparing damage taken from projectiles, ground fire, and heavy swings before and after the reflex hand-over.
- **Biggest risk:**
  - Handing over `lane_dodge` and `block_thrown` without offering `dodge_up` / `dodge_down` on the model's action menu would leave the model with only `roll_away`, `jump_back`, and `defend` (no simple depth step!). Adding `dodge_up` and `dodge_down` (or `step_off_line`) to the menu is required before turning off `lane_dodge` and `fire_step`.

---

## 4. What We Need From Colab, Drive, Video, and Live Notes

1. **Google Colab + Google Drive (when Step 5 and Step 6 run):**
   - Upload three compact files to Drive (~120 MB total):
     - `outcomes_scored.jsonl` from `neon-plan/argon/score_outcomes.mjs` (the 91,368 executed asks from November runs with their 45-tick HP/guard/dizzy trade scores),
     - `laya_uncertain_and_rare.jsonl` from Step 5 (the 10,000 rare-mechanic and high-uncertainty asks relabelled without cheat notes), and
     - the cleaned Fact School + counterfactual pairs (`factschool.py` + `counterfactual_bench.mjs`).
   - Run training on a Colab A100/L4 GPU (~25 minutes per student run instead of heating the laptop's RTX 4050 for hours), and write the trained student weights (~730 MB bf16) back to Drive only if the checkpoint passes `>= 85%` on the 500-pair Counterfactual Test Suite and `< 1%` unaffordable MP picks.
2. **Extra tick logging (already committed on `argon-rebuild` in `1b2aa33`):**
   - `src/executor/loop.mjs` (`observed`) now logs `me.fall`, `me.vy`, `me.lifted`, `me.holdPunches`, `threats[i].fall`, `threats[i].vy`, `threats[i].airTicks`, and `arena.walls` (standing force fields and ice columns).
3. **Video recording and live notes (when live test batches run):**
   - Keep `--video --keep-video` on for the 5-game sanity batch and the 20-game A/B evaluation batch, and use live observer notes during those games to flag any moment where the model's choice looks blind so we can check whether a raw state fact was missing from `state`.
