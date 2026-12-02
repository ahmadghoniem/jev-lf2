# LF2 Decision-Model Rebuild Plan

Owner's goal: build a lean, fast fighting-game decision model that receives raw game facts and rules, makes decisions on its own, and improves from actual fight results — never by memorizing spoon-fed answers or secret teacher hints.

No combo learning in the next training run (saved for a later round).

**Where this plan stands (2026-12-02):** part 2 (step 5 below) is done: five students trained, plain-shown won the
80-game test (`p2-games-1202.md`). The next run is the touch-up, two students: `touchup-plan.md` (order, recipes,
bar) and `housekeeping-1202.md` (every fix and its check). Section 1's house rules stay in force; the rest of this file
is the plan as written on 11-21/22 and updated through 12-01, kept as history.

**Where it stood on 2026-11-27:**
- Step 1 (clean asks) done on `neon/clean-vision`. Step 2 done for round 4: outcome-scored rows (`score-r4.mjs`,
  `export-r4.mjs`, `data-r4/`) and the flipped-fact pairs (`build-flips*.mjs`). Step 3 dropped. Step 5 ran as rounds
  4-7 (r4A-D, r5E, r6C/r6S, r7Y; results in `LEDGER.md`), not as one run.
- The "Architectural check" below was tried in round 4 as a small per-option lookup (r4B) and bought nothing
  (`LEDGER.md`). A fuller design (CLEF's evidence routing) is in `decision-models-notes.md`.
- Step 4 (reflexes to the model) is still open; the reflexes in play and their known problems are in
  `clashes/open-issues.md` (#4, #5, #17, #19).
- Games may run again (11-27); heavy work on an instabox (`LEDGER.md`, Where work runs).

---

## 0. Branch vs. Fresh Project

**Decision: work on a new branch (`neon/clean-vision`) inside `jev-harness`, and put all new training, sampling, scoring, and testing scripts under `C:/LF2-Remastered/neon-plan/`.**

Why:
- `jev-harness` already has working, battle-tested plumbing that has nothing to do with spoon-feeding: connecting to the game, reading memory fields, parsing every fighter's frame data and hitboxes, pressing timed key combos, recovering stuck keys, navigating menus, recording video, and logging every tick and decision across 1,604 games. Rebuilding that from scratch risks breaking low-level LF2 mechanics that already work.
- The spoon-feeding lives in just five files (`arena.mjs`, `enemykit.mjs`, `options.mjs`, `policies.mjs`, `student.mjs`) plus small spots in `actions.mjs` and `reflex.mjs`. Cleaning those on a new branch is faster, safer, and lets us run fair before/after game comparisons against `main` (which stays untouched as our working baseline).
- `local-model-bench` is not under git and holds the old teacher-copying pipeline. Keeping all new scripts in `neon-plan/` gives us a clean slate for the training side without touching old files in place.

---

## 1. House Rules for Asks (So Spoon-Feeding Never Creeps Back)

Still in force, with later rulings: the shown copy prints each combat option's damage and MP cost (12-02), so move
facts come from the menu as well as from Fact School; attacks on a falling enemy stay on the menu, with the facts on
which hits can touch it (12-01). Receipts in `LEDGER.md`, the owner's rulings; the touch-up's text fixes in
`housekeeping-1202.md` phase 3.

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
   - *What each move does* (guard cost / breaks block / goes through block, force-field reflection / cancellation / disarming, flute no-flip, MP refill rate) (12-02: the shown menu now prints each move's own numbers; the rest below as written) lives in the static fighter kit (`enemykit.mjs`) for models without Fact School, and in Fact School for the local model.
   - Guard state, guard meter, fall meter, facing, pose, move, and timing each keep their own field in `state` so one never overwrites another.
4. **Menu filters are for physical legality or proven speed savings only — never to hide "bad" ideas.**
   - Physical legality: moves the game engine literally cannot start on the current frame (`cannotStart` for transforms/Defend combos, `turnedInto`, `cannotEvade`, hold/fall mode locks, `room` against a stage edge, `executor` has no plan).
   - Things that are legal to press even if useless — like unaffordable specials or `defend` while guard is broken — **stay on the menu** and are taught in Fact School and reinforced by outcome scoring.
   - Speed filter (superseded 12-01: attacks on a falling enemy stay on the menu with the falling-body facts; LEDGER): `targetDown` stays because it hides ~11.3 options in 25% of asks (saving ~2.8 options per ask overall). Every other judgement filter (`inBand`) is removed.
   - No exploiting CPU-specific quirks (no "its computer runs away about half the time").

---

## 2. Ordered Plan (With Concrete Checks at Every Step)

### Step 1 — Clean the Harness Asks, Unify Neutral State Fields & Fix Bugs *(Done on `neon/clean-vision`)*
- **State & fighter kit (`src/state/fields.mjs`, `src/state/arena.mjs`, `src/state/enemykit.mjs`):**
  - Add `guard_meter` (`"X of 30"`), `guard_state` (`blocking` / `broken` / `none`), `facing`, and `fall_meter` (`"X of 70"`), each in its own field so nothing overwrites anything else.
  - Add universal `move` (covering both special moves, including follow-ups like Davis's jump-hit, and basic attacks like `super punch`, `dash attack`, `jump attack`, `run attack`) and universal `takes_effect_in` (ticks until a move's hit lands, utility triggers, or spawned projectile/field appears) on every enemy threat. **No** special forming force-field row in `state.danger` and **no** `leaves` field.
  - Standing force fields remain normal `state.danger` entries with `"sent back at you; a ball-breaker is cancelled; a thrown weapon is disarmed"`. Flying threats carry `arrives_in_ticks`. Ground fire under us stays a normal `state.danger` entry.
  - Add `hittable_in_ticks` when an enemy is lying down, paired with `"The enemy is lying on the ground and can be hit again in N ticks."` when `targetDown` is off.
  - Read `landingLoss: 'A3'` in `fields.mjs` so `lifted_by` still detects Henry's flute on the falling ticks after Henry stops playing. Add `"cannot flip upright before landing"` to Henry's flute kit line.
  - Fix `enemykit.mjs` so moves with guard cost over 60 (like Julian's explosion) actually say `"A block does not stop it."`, and include a single data-driven kit line per fighter listing which basic attacks break or go through a block.
  - Port extra tick logging in `loop.mjs` (`fall`, `vy`, `lifted`, `holdPunches`, `airTicks`, `walls`).
  - Remove `"full, so the refill is being wasted until you spend some"` from `me.mp`.
- **Advice, verdict & menu fixes (`src/state/options.mjs`, `src/executor/policies.mjs`, `src/state/student.mjs`, `src/executor/actions.mjs`):**
  - Remove `inlineDanger()` completely; keep compact ball-class tags (`Normal ball.`, `Piercing ball.`, `Ball-breaker.`) visible to both cloud and local models.
  - Remove all spoon-fed advice (`aheadOf`, `stopNotes`, `teleportUse`, `enemyDry`, CPU-runs-away hint, `outswung`, archer free-melee hint, etc.) and remove per-ask `defend` verdicts (`blockBreaks` heavy/unblockable tag, `guardWorn` tag).
  - Keep `defend` on the menu while guard is broken (no filter; Fact School addition in `neon-plan/factschool-additions.jsonl` teaches that blocking does nothing with a broken guard).
  - Drop `"MP arrives in T ticks"` and the enemy-HP clause from `mpLine` (unaffected specials stay on the menu with `MP cost N.` / `HP cost N.`).
  - Offer `close_in` alongside `close_distance` whenever the enemy is past punching range (including under Stop A when MP is available for a shot).
  - `dodge_up` / `dodge_down` were added as menu options in round 3, then taken back off (the owner, 2026-11-22: "remove them yes"): on their own they only step off a line or out of ground fire, which the reflexes still do. They come back in Step 4, together with the lane dodge / fire step handover. Danger entries also dropped their per-entry "does" text (standing force field, ground fire): what a field or ground fire does lives in John's and Firen's move lists (commit `fb83064`).
  - Remove `inBand` filter; fix `targetDown` on `rush_attack`/`lift`/`grab` while keeping `teleport_to_enemy` offered on downed enemies; remove the short-of-MP silent punch fallback (`actions.mjs`).
  - Prune dead exports (`npx knip --no-gitignore` clean) and fix all 4 broken assertions in `scripts/check-{options,dodge,motion}.mjs` (plus a real `createItemMotion` bug on stationary/recycled items) so all three check scripts fail loudly if broken.
- **How Step 1 is checked:**
  1. `node scripts/check-options.mjs`, `check-dodge.mjs`, `check-motion.mjs` all exit 0 with strict assertions, and `npx knip --no-gitignore` reports zero dead exports in `src/`.
  2. All 447 logged pre-spawn John casts emit `move: "casts a force field"` + `takes_effect_in` (1–11 ticks) with zero special forming-field rows in `danger`.
  3. Three offline Elephant replays (John force-field casts, enemy-down asks, heavy-hit asks) verify before/after behavior with zero per-ask tags.
  4. Owner-approved confirmation games on CRAZY to verify live stability before training.

---

### Step 2 — Outcome Scoring, Smart Sampling & Counterfactual Test Suite *(Planned; scripts in `neon-plan/`)*
- **Outcome scoring on logged games (starting with our 1,604 games / 283,707 decisions on disk + new clean games):**
  - Match each logged decision at tick `t` with the next 15, 30, and 45 ticks (0.5 s, 1.0 s, 1.5 s) in `ticks.jsonl`.
  - Ignore ticks where the chosen move was overridden by a reflex or replaced before a key was pressed, so moves are only graded when they actually ran.
  - Score each executed move by what actually happened: enemy HP lost minus our HP lost over the next 1.5 s, plus bonuses for breaking guard / landing a dizzy or knockdown, minus penalties for a reflected ball or wasted MP, plus the match win/loss outcome.
  - Compare each move's score against the average score from similar game states so good moves in hard spots get positive credit and bad moves in easy spots get penalized.
- **Smart sampling (fixing the `drex-1111` blind spot + borrowing Laya's uncertainty idea):**
  - Audit showed uniform per-fighter sampling left only 32 pre-spawn John force-field casts in `drex-1111` out of 438 in `runs/` (0.11%).
  - New sampler reserves deliberate quotas for rare, decisive situations: force-field casts & active fields, guard breaks & heavy incoming hits, incoming balls of each class, drinking enemies, holds, low-MP dilemmas, and cornered falls.
  - **Borrowing Laya's idea (without Laya's code):** score logged asks with the current small model and pull the moments where its top two choices are closest together (most uncertain), plus a **5% random spot check** of confident asks to catch blind spots.
  - *How we check it helps:* compare win rate, HP traded on rare/uncertain spots, and counterfactual pass rate against uniform sampling on the same training budget.
- **Offline counterfactual reasoning test suite (`neon-plan/counterfactuals.jsonl`):**
  - 500–1,000 paired asks with zero advice, where each pair changes **one single raw fact** in `state` and checks that the model flips its choice in the mechanically right direction on **both** halves of the pair:
    1. John standing vs. John casting force field (`appears_in_ticks: 4`, facing us) with two specials available.
    2. Enemy blocking with fresh `guard_meter: 0` vs. worn `guard_meter: 22` (and heavy vs. light specials).
    3. Enemy low MP (cannot cast) vs. high MP (can cast).
    4. Incoming normal ball vs. piercing ball vs. ball-breaker at close vs. far range.
    5. Our MP below vs. above special cost; Louis HP above vs. below 150; enemy frozen vs. standing; lifted by flute vs. normal knockdown.
  - Every counterfactual rule is verified against actual LF2 engine behavior, never against Drex Max's guesses.

---

### Step 3 — DROPPED (the owner, 2026-11-22): keep vela3-fast; no LFM2.5-Encoder-350M or d1 trial. The text below is kept for the record only.
Before training a new student on Colab, run a short local timing script on the laptop's RTX 4050 (6 GB) measuring **one forward pass (no text writing)** at **300**, **1,000**, and **1,500** input tokens (5 warmup runs + 50 timed runs, reporting median ms, 90th-percentile ms, and peak GPU memory):
1. `vela3-fast` (380M, current baseline — ~55 ms reference).
2. **Liquid AI `d1-2B`** (1.92B native System One decision model, 8-bit and 4-bit; plus bf16 if it fits).
3. **Liquid AI `LFM2.5-Encoder-350M`** (355M hybrid encoder, bf16 — same speed class as `vela3-fast` with better long-range layers).
4. **Liquid AI `d1-omni-600M`** (587M decision model, only if `d1-2B` misses the ~100 ms bar).

Decision rule: pick the strongest native decision model that stays comfortably under **80–100 ms** on real cleaned asks (~400–800 tokens) and leaves safe GPU headroom on the 6 GB card.

### Architectural Check for the Local Model — Stop Blurring the Game State
- **Problem found in `vela3-fast` (`neon-plan/r4/vela3_encoder.py` (lines 98-104 of the copy in local-model-bench/scripts when written)):** right now the small model squeezes the entire game state into **one single averaged summary** before comparing it to each move option. When 15 separate facts (our MP, our guard meter, enemy move, `takes_effect_in`, enemy facing, incoming ball distance, standing force field) are blended into one average, fine-grained two-fact combinations get blurred out (for example, noticing that John's `move` is `"casts a force field"` at the same time as checking whether our option is a `Normal ball` vs. a melee rush).
- **Planned fix:** instead of averaging the whole state into one summary first, let **each move option look directly at the individual parts of the game state** when computing its score (so a ball option can focus straight on the enemy's current move and `danger` list, while `defend` can focus straight on `guard_meter`, `guard_state`, and incoming `takes_effect_in`).
- **How we test whether it helps:** train both versions (single state summary vs. per-option direct state lookup) on the exact same clean data and Fact School, then compare:
  1. **Counterfactual pair-flip score** (`neon-plan/counterfactuals.jsonl`, especially two-fact dilemmas like force-field cast + ball choice and heavy incoming move + guard meter).
  2. **Laptop reply speed** on the RTX 4050 (must stay comfortably under 80–100 ms per ask).
  3. **20-game CRAZY head-to-head** on the same matchups (win rate, net HP, and blunder count).

---

### Step 4 — Move Reflexes to the Model & Revisit Auto Movement Stops *(Planned)*
- Keep execution-timing helpers (`grip` hold punch timing, `blockStrike` frame-exact release).
- Move tactical reflexes into plain state facts + model choices, one by one with live A/B checks:
  1. `fire_step` (ground fire is already in `state.danger` from Step 1).
  2. `grab_dizzy` (expose `can_grab` / distance + `dizzy` state; let model choose walk-in grab vs. special/attack).
  3. `lane_dodge` (`arrives_in_ticks` and line are already in the state; add `dodge_up` / `dodge_down` to the menu at this point, then test with the reflex switched off).
  4. `block_thrown` & `block_swing` and remove the `stopsBall`/`dodgesBall` gate — *with a strict speed check*: any threat arriving in fewer ticks than the model's measured reply time (2–3 ticks for local, 8 ticks for cloud) may need an emergency safety block until the model is fast enough, measured cleanly in live games.
- Revisit `closeStopAt` Stops A (auto firing-range stop) and C (auto minimum-gap stop) so walking options do one clear thing instead of silently changing distance by rule.

---

### Step 5 — Outcome-Based Training on Google Colab *(Planned; wait for owner go-ahead)*
- **What we will NOT do:** we will NOT train a giant 27B teacher just to copy it, and we will NOT train on teacher-advised labels.
- **How the small laptop model learns directly:**
  1. **Foundation (Fact School — pure rules, no optimal-move prescriptions):** two kinds of facts, nothing hand-picked per move (the owner, 2026-11-22: naming the force field, the flute and the ground fire "is biased towards our old runs"; "we should include Rudolf being hidden in one of his specials as a fact, or any other special"):
     - **Every special of every fighter, the same way:** questions generated from that move's line in the fighter's move list (`enemykit.mjs`), so John's field, Henry's flute, Firen's ground fire, Rudolf's invisibility, clones, Louis's armour and the rest are covered by one rule. Retire the hand-written per-move quizzes in `factschool.py` (the `FEW` topics: force field, flute, burning run…) and the per-move topics in `factschool-additions.jsonl` (`john_force_field`, `henry_flute`) once the generated ones cover them.
     - **Game-wide rules** that belong to no single move: guard break over 30, through-the-block over 60, a broken guard cannot block, fall thresholds, MP refill, what a heavy basic attack does to a block.
     Plus the state-reading quizzes (MP payability, enemy move recall).
  2. **One training round (the owner, 2026-11-22: "I don't want to keep retraining; one more training round, so we can play as many games as possible and video record them"):** train vela3-fast once on the outcome-scored, smart-sampled real games plus Fact School, with the per-option scoring part, on Colab.
  3. **Then play, record and analyse instead of retraining:** as many games as possible with video, the clip review (`review-clips.mjs`, with video analysis where the logs can't answer) and the owner's live notes, to find what to fix in the harness and the asks. New games add to the logged data for a later round, if the owner asks for one.
- **Label check before training (the user, 2026-11-30; from rasbt's reasoning-from-scratch ch08, whose teacher was
  90.6% right and whose 1,129 wrong answers were trained on anyway, filtered by length only):** run each rule that
  labels part 2's rows (dizzy: the most damage you can pay for among moves that land before the dizzy ends; the jump
  attack; the plain grab) over the 82 games' logs, and drop the rows whose labelled move wouldn't have landed or
  couldn't be paid for, before anything goes to Colab. Same chapter: one epoch on the better teacher's data beat three
  on the worse (45.0 against 33.6), and a falling validation loss went with a flat score, so the effort goes into row
  quality, calc and plain Vela train on identical data and step counts, and checkpoints are picked by score.
- **Damage and MP: learned against shown (the user, 2026-11-30: "it's better however ... testing both theories").**
  Settled 12-02: shown won; one copy, shown (`LEDGER.md`).
  Two variants on identical rows and steps, judged on the same matched games:
  - *Learned:* the MP cost leaves the fight questions as damage already has (run F took it out of half; r4-r7 kept it
    in all 9,266 rows that offered a paid move), and both are taught only by Fact School (198 damage, 252 MP-cost and
    160 price rows in r6/r7).
  - *Shown:* each option's damage and MP cost stay in the question (or in the state), as numbers the model reads
    rather than recalls.
- **No live checks or games until the part 2 students are trained (the user, 2026-11-30; done 12-02):** every student, with its
  add-ons and variants (`research/vela-addons.md`), then the games judge them and the part 1 harness changes together.
- **The offline test, made thorough (council lf2-s8 F; the user, 2026-12-01: "make the test more thorough so we can
  see where the model ain't performing well"):**
  - Split by whole games: train, val (picks the checkpoint) and a sealed test (`make-split.mjs` `sealed`,
    `export-r4.mjs` writes it to holdout.jsonl). Until now holdout.jsonl was a copy of val.jsonl and had no Deep or
    Rudolf rows (LEDGER).
  - Report every slice with its count and a 95% range (Wilson), slices of at least 40 rows for rare ones and 100 for
    core ones: fighter, matchup, situation (dizzy or held enemy, ball incoming, short of MP, enemy falling or down,
    follow-up window, landing, blocking, stage edge), and the option offered or labelled.
  - For each slice: what the model picks instead when wrong (top confusions), hard blunders (a move that cannot work:
    unpaid, out of reach, into a falling body it cannot touch), calibration, and whether the pick holds when the
    options are listed in another order.
  - A one-fact family for every fact part 2 teaches: follow-up windows, landings, juggles and falling bodies, lane
    steering, the hit outcome on the fall meter.
  - The checkpoint is picked so a model cannot win while failing a whole slice: blunder floors and the worst slices in
    the score, not only the averages.
  - One plain report per model, weakest slices first.
  - Where the logs allow, an outcome view per slice: how often the labelled move landed in the logged game.
- **The training run, planned up front (council lf2-s8 H; the user, 2026-12-01: "instead of me pooking around it with
  a stick"):** every part 2 student from base Vela on one shared schedule, about 1,150-1,250 steps (r5E, r6C and r6S
  were still climbing at step 708; r7Y's continuation dipped at its restart and its Fact School KL rose); cosine
  learning rate 8e-6 to 8e-7; Fact School's weight 0.75, falling to 0.35 after step 700; evaluation every 150 steps;
  a stop and extension rule written down before the run; the checkpoint picked by the report above. The 2x2 core first
  (plain or calc, damage and MP learned or shown), add-ons after (ran 12-01; the touch-up is two students, the owner,
  12-02: "iwant 2"). Label quality comes before more steps (rasbt ch08: the better teacher gained 14 points, extra
  epochs 0-3).
- **The outcome label** is the hybrid of council lf2-s8 D3 (`score-r4.mjs`, LEDGER); part 2's cut-offs and what its
  `pos` turned out to mean are in LEDGER.
- **Checks before any checkpoint replaces the live bot:**
  - Counterfactual suite pass rate (target ≥85% joint pass across all fact flips, including force-field cast).
  - Unpayable special top picks < 1%.
  - The game test after training: 60-80 paired CRAZY games per student on a matchup list where each fighter plays
    twice, judged on net HP and damage per 1,000 ticks with paired ranges (council lf2-s8, round 2; 20 games give
    about ±21 points on a 65% win rate).
