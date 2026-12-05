agy `follow-up-take-the-owner-s-full-feedback-i5mf`

### 1. What Changed After Reading the Full `owner-comments-round2.md` Line by Line

Reading `C:/LF2-Remastered/neon-plan/owner-comments-round2.md` line by line surfaced seven items and decisions that my first pass had either only proposed in writing or had not yet covered in full:

1. **Removing the `inBand` filter in code, not just on paper (`owner-comments-round2.md:49-50`, `src/state/options.mjs:34, 357-364`):**
   - In Pass 1, I measured `inBand` (it fires in 7.3% of asks and hides 0.18 options per ask, saving about 8 tokens or under 0.5 ms) and recommended removing it. I have now removed `inBand` from `src/state/options.mjs` and `docs/option-rules.md`, leaving `targetDown` as the only judgement filter (`JUDGEMENT = ['targetDown']`).
2. **Re-examining `closeStopAt` Stops A and C in code (`owner-comments-round2.md:56`, `src/state/options.mjs:546-559`, `src/executor/actions.mjs:733-734, 1414-1418`):**
   - In `actions.mjs:1417-1418`, `reachStopAt` returned `null` whenever Stop A (`standoffFor(profile, me.mp)`) was active (any fighter with MP for a ranged shot). Because `options.mjs:561` gated `close_in` (walk into our own punch reach) on `reachStop != null`, a fighter with MP for a shot was never offered `close_in` and was forced by Stop A to stop walking at 150 px (or 270 px for Henry).
   - `planAction('close_in')` (`actions.mjs:733-734`) already walks all the way to `attackReach(profile, t)`. I updated `options.mjs:546-559` so `close_in` is offered alongside `close_distance` whenever we are outside punch reach (`xGap > plainReach`), even when Stop A is active. Now the model can choose between stopping at firing range (`close_distance`) and walking all the way into punch reach (`close_in`).
3. **Pruning dead code, unused exports, and a remaining teacher-only HP comparison (`owner-comments-round2.md:13, 40`, `src/state/options.mjs:703-789`):**
   - Running `npx knip --no-gitignore` in `argon-worktree` showed that `inlineDanger` (`options.mjs:743-789`) and its helper functions (`clashRank`, `flyingRank`, `ICE_TAKES` at `options.mjs:721-731`) were dead code after Pass 1 stopped calling `inlineDanger`, alongside unused exports (`JUMP_AIR_TICKS`, `HOLD_PUNCHES_BEFORE_TURN`, `HOLD_LAST_PUNCH` in `options.mjs`, `openTicks` in `arena.mjs`, and `SHOT_REACH_SHARE` in `bot.mjs`).
   - Also, `mpLine` (`options.mjs:717`) still appended `"HP you have X; the enemy has Y."` on HP-cost moves (Firen's explosion), which `student.mjs:22` then stripped from the student—another teacher-only HP-gap hint violating `owner-comments-round2.md:40` ("the model should work out the HP gap from the two HP fields"). I removed that teacher-only sentence and deleted the dead functions and unused exports.
4. **Adding extra tick logging (`owner-comments-round2.md:12, 90`, `src/executor/loop.mjs:120-160`):**
   - `observed(arena)` in `src/executor/loop.mjs:120-157` did not record `fall`, `vy`, `lifted`, or `holdPunches` on `me`; did not record `fall`, `vy`, or `airTicks` on `threats`; and did not record `arena.walls` at all—because `energy` is filtered by `i.inFlight` (`loop.mjs:152`), standing force fields and ice columns disappeared from `ticks.jsonl` 10 ticks after spawning once they stopped moving. I updated `observed(arena)` to log all of those fields and `walls`.
5. **Branch vs. whole new project copy (`owner-comments-round2.md:14, 81, 87`):**
   - Added the explicit comparison and recommendation for working on a clean branch rather than copying the repository.
6. **Ready-to-run laptop model timing script at 300, 1,000, and 1,500 tokens (`owner-comments-round2.md:22, 76, 95`):**
   - Created `C:/LF2-Remastered/neon-plan/argon/time_models.py` (without running it or downloading weights tonight, per the light-load rule) to time single-pass forward calls on the RTX 4050 at 300, 1,000, and 1,500 tokens.
7. **Full Laya breakdown and resource/Colab/Drive schedule (`owner-comments-round2.md:12, 65, 77, 90`):**
   - Expanded the Laya analysis to cover all three parts of Laya and added Section 4 of `C:/LF2-Remastered/neon-plan/argon/PLAN.md` detailing what we need from Google Colab, Google Drive, video recording, extra logging, and live observer notes.

---

### 2. Answers Added for the Newly Handled Items

#### A. Branch (`argon-rebuild`) vs. Whole New Project Copy (`owner-comments-round2.md:14, 81, 87`)
- **Recommendation: Use a clean branch (`argon-rebuild`), not a new copied project.**
- **Why:** About 85% of `jev-harness` is mechanical plumbing that works well and has nothing to do with spoon-feeding: the Chrome DevTools memory reader (`src/cdp/`), the 30-tick frame clock (`src/executor/loop.mjs`), the item and projectile flight tracker (`src/state/arena.mjs:116-269`), the `px.js` frame and move parser (`src/lf2data/`), the keyboard combo driver (`src/executor/actions.mjs`), and the video/clip tools (`src/capture/`). The hand-written advice, secret teacher notes, and judgemen [... omitted end of long line]

#### B. Full Assessment of Laya (`C:/Laya/laya`, `owner-comments-round2.md:65`) and How to Measure That It Helps
- **What Laya has across its three parts:**
  1. **Live runtime escalation (`Escalator` in `C:/Laya/laya/escalator.py`):** At play time, a fast local model answers when its confidence is high and calls a slow cloud teacher when its confidence is low. **Do not use this during live LF2 play:** a cloud teacher call takes 250–600 ms (8 to 18 game ticks), which freezes the fighter right at the hardest moments of a match.
  2. **Per-question linear head over a frozen 0.8B reader (`OnlineBinaryHead` in `C:/Laya/laya/head.py`):** Laya fits a tiny per-question Yes/No head every 50 answers because all of Laya's questions share a fixed `{Yes, No}` answer space. In LF2, the action menu changes every tick (from 2 options in a fall up to 14 options in neutral, with different option text each tick), so a fixed binary Yes/No head cannot score dynamic move descriptions on its own.
  3. **Uncertainty-based ask selection + 5% random spot-check (`Escalator.should_query_teacher` in `C:/Laya/laya/escalator.py:72-99`):** Laya picks moments where the local model's top choices are close in probability (high uncertainty) plus a 5% random audit of confident picks. **This part is directly useful for offline sampling.**
- **Why we need it:** Uniform random sampling across games starved the `drex-1111` training set of rare mechanics—it included only **32** asks during John's force-field cast out of **438+** in `jev-harness/runs/` (and only 14 standing force-field asks).
- **How to measure that it helps (A/B check):**
  - Build two 10,000-ask training sets from `jev-harness/runs/` with the exact same new state format and zero cheat notes:
    - **Set A (Uniform):** 10,000 asks sampled uniformly across runs (the old way).
    - **Set B (Laya + Rare Mechanics):** 4,000 asks where `vela3-fast` has the smallest gap between its top two move probabilities, 3,000 asks from the rare-mechanics bucket (every force-field cast, standing field, incoming ball clash, guard-break swing, ground fire, drink window, and flute lift), and 3,000 stratified random audit asks.
  - Train the same student architecture on Colab on Set A vs. Set B for the same number of steps, and compare them on:
    1. **The 500-pair Counterfactual Test Suite** (joint pair pass rate on force-field casts, guard breaks, ball clashes, MP shortage, and flute lifts), and
    2. **A 20-game CRAZY batch** (win rate, average HP traded per ask, and rate of balls fired into John's force field).
  - Keep the Laya sampler only if Set B beats Set A on both the counterfactual pairs and the 20-game batch.

#### C. Model Timing Script for 300, 1,000, and 1,500 Tokens (`owner-comments-round2.md:22, 76, 95`)
- I wrote `C:/LF2-Remastered/neon-plan/argon/time_models.py` (not run tonight to keep laptop load light). When your laptop is free, you can run:
  - `python C:/LF2-Remastered/neon-plan/argon/time_models.py --model C:/LF2-Remastered/local-model-bench/models/drex-student-Fx-bf16`
  - `python C:/LF2-Remastered/neon-plan/argon/time_models.py --model LiquidAI/LFM2.5-Encoder-350M`
  - `python C:/LF2-Remastered/neon-plan/argon/time_models.py --model LiquidAI/d1-2B --load-in-4bit`
- It prints the VRAM used and the median and 90th-percentile single-pass time in milliseconds and 30 Hz game ticks at **300, 1,000, and 1,500 tokens**.

#### D. What We Need From Colab, Drive, Video Recording, Extra Logging, and Live Notes (`owner-comments-round2.md:12, 77, 90`)
- **Extra tick logging:** Done and committed in `1b2aa33` (`src/executor/loop.mjs:120-160` now logs `fall`, `vy`, `lifted`, `holdPunches`, `airTicks`, and `walls`).
- **Google Colab + Google Drive:** Needed when we run Step 5 and Step 6 training. We will upload ~120 MB to Drive (`outcomes_scored.jsonl` from `score_outcomes.mjs`, the 10,000 Laya-selected + rare-mechanic asks, and the cleaned Fact School + counterfactual pairs), run training on a Colab GPU (~25 minutes per run), and save the ~730 MB bf16 checkpoint back to Drive once it passes the counterfactual gate.
- **Video recording (`--video --keep-video`) and live observer notes:** Needed during the 5-game sanity batch and 20-game evaluation batch so any bad decision can be inspected frame-by-frame to check whether a raw fact was missing from `state`.

---

### 3. New Commit on `argon-rebuild` and How It Was Checked

- **Commit `1b2aa33`:** `Options & logs: remove inBand filter, offer close_in under Stop A, log walls/fall/vy/lifted, prune dead code`
  - **Checks run:**
    1. `node scripts/check-options.mjs`, `node scripts/check-dodge.mjs`, and `node scripts/check-motion.mjs`: all passed.
    2. `npx knip --no-gitignore`: verified zero dead code or unused exports remain in `src/state/options.mjs`, `src/state/arena.mjs`, or `src/state/bot.mjs` (only 3 intentional external entry exports remain across the repository: `setMenuFiltersOff`, `TAUGHT`, and `studentText`).
    3. **Baseten `elephant-1` replay on Henry vs. Deep (`2026-11-19T02-51-06`, 100 asks):**
       - `env -u BASETEN_API_KEY DREX_PROVIDER=baseten node --env-file=.env scripts/replay-asks.mjs C:/LF2-Remastered/jev-harness/runs/2026-11-19T02-51-06 --n 100`
       - Offering `close_in` alongside `close_distance` under Stop A added `close_in` on **62 of 100 asks** and moved **8 passive `wait` picks to `close_in`**.
       - Removing the `inBand` judgement filter restored `shoot` (31 asks), `special_5_arrow` (31 asks), and `special_blastpush` (17 asks) with their full distance-band damage facts so the model chooses for itself.

*(All three commits on `argon-rebuild` are `f9eaa5d`, `c99b1a2`, and `1b2aa33`. `C:/LF2-Remastered/jev-harness` on `main` is untouched.)*

---

### 4. Anything Still Open

1. **Running `C:/LF2-Remastered/neon-plan/argon/time_models.py` on the laptop RTX 4050:** Not run tonight because of the light-load and no-download rules. Run it when the laptop is free to get the exact 300 / 1,000 / 1,500 token millisecond numbers for `vela3-fast`, `LFM2.5-Encoder-350M`, and `d1-2B`.
2. **Adding `dodge_up` and `dodge_down` to the action menu before turning off `lane_dodge` and `fire_step` (Step 7 of `PLAN.md`):** Right now, `dodge_up` and `dodge_down` exist inside the reflex executor (`src/executor/reflex.mjs`), not as named options on the model's main action menu (`buildOptions`). Before turning off `lane_dodge` and `fire_step`, `dodge_up` and `dodge_down` need to be added to `buildOptions` whenever a line danger or ground fire is present, gated by `ticks_until_hit > answer [... omitted end of long line]
3. **Training the rebuilt student on Colab (Steps 5 and 6 of `PLAN.md`):** Once you compare Neon's pass and mine, the next step is running the Laya + rare-mechanic sampler and outcome scorer to produce the training file for Colab.

⚠ agy compacted its context 1 time during this run; check the diff against the brief


[exited with code 0]
