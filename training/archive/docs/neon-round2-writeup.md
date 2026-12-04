## 1. Branch vs. Fresh Project — My Call

**I went with a new branch (`neon/clean-vision`) inside `jev-harness`, plus a fresh folder (`C:/LF2-Remastered/neon-plan/`) for the plan and all new training/scoring/testing scripts.** `main` is completely untouched as your working baseline, nothing was pushed, and no files in `local-model-bench` were edited in place.

**Why:** Most of `jev-harness` is solid, hard-won game plumbing that has nothing to do with spoon-feeding — reading game memory, parsing every fighter's frame data and hitboxes, pressing timed combos, fixing stuck keys, walking the menus, recording video, and logging every tick. Rebuilding that from scratch would waste time and risk breaking game controls that already work across 1,604 games. All the spoon-feeding lived in just a handful of prompt and rule files, so cleaning them on a branch was faster, cleaner (we cut 130 net lines of code while adding the missing facts), and let us run an exact side-by-side match test against `main` tonight.

---

## 2. The Big Question: Which Model, Trained How?

### Do we need to train a big 27B teacher and copy it into a small model?
**No.** That is the exact trap we are leaving behind.

- **Why "big untrained teacher → small student" failed:** A big cloud model that has never played LF2 (whether 27B or 9B) does not know LF2's exact timings, hitboxes, or force-field traps, and it never feels the pain of losing HP. That is why Drex Max fired balls straight into John's forming force field 69% of the time and picked specials it couldn't afford 394 times — and why the old pipeline started slipping secret cheat-sheets into the teacher's ask just to get the right answers.
- **If we trained a 27B teacher and copied it into a small model**, you would spend huge Google Colab time training two models instead of one, and the small model would still be guessing what the big model *would* do rather than learning from what actually wins fights.

### Can a small model on your laptop (380M to 2B) actually reason from facts on its own?
**Yes — when it learns directly from game results (what deals HP, breaks guards, avoids damage, and wins matches) alongside pure game-rule facts.**

Think of chess again: a tiny chess model (smaller than your current 380M model) easily beats a giant general-purpose AI that only reads chess rules, because the small model learned from real board outcomes. The same happened in real-time fighting games recently (a 10M–75M Melee bot beat strong bots in under 9 ms per move by learning from match outcomes).

Where your current 380M model (`vela3-fast`) *does* struggle is its wiring: 16 of its 24 layers only look 128 words left and right, so connecting a move at the top of the ask to John's force field and your MP buried near the bottom is harder for it than for newer small models.

### Recommended local models for your RTX 4050 (6 GB)
For a 30-ticks-per-second game (33 ms per tick), the bot must read the fight and score all 8–12 moves **in one single pass without writing out text**. Text-writing models (even fast ones like Qwen, Gemma, or PrismML's Bonsai) burn too many milliseconds writing words one by one, and Bonsai's 1-bit/ternary weights are built for compressed playback rather than easy Colab training.

1. **First pick to test: Liquid AI `d1-2B`** (1.92B parameters, released Oct 2026). It is built specifically as a one-pass decision model (fight state + named moves in → probabilities out, zero text writing) and is much better at juggling 4–5 facts at once than a 380M model. Compressed to 8-bit or 4-bit numbers, it fits comfortably in 6 GB. **Main unknown:** its exact millisecond speed on an RTX 4050 at 1,000 tokens has not been measured yet (estimated 80–180 ms; keeping asks lean around 400–800 tokens helps).
2. **Safest fast backup: Liquid AI `LFM2.5-Encoder-350M`** (355M, released Jul 2026). Same size and ~55 ms speed class as your current 380M model, with newer hybrid layers that stay fast as asks grow.
3. **Fallback option: Liquid AI `d1-omni-600M`** (587M, one-pass decision model). Only if `d1-2B` is too slow — Liquid's own public decision test scores it much lower than `d1-2B` (18.3 vs 51.1).
4. **Baseline to keep while we test:** Your current `vela3-fast` (380M, proven ~55 ms).

I wrote a ready-to-run laptop speed test script (`C:/LF2-Remastered/neon-plan/bench-models.py`) that times **one forward pass** at **300, 1,000, and 1,500 tokens** (5 warmups + 50 timed passes, reporting median ms, slowest 10% ms, and peak GPU memory). Per your light-load rule, I did **not** download or run it tonight.

---

## 3. Plain-English Answers to Every Question You Asked

- **Was the enemy's missing facing why the teacher fired into John's force field 69% of the time?**
  Mostly **no**. I checked all 438 logged moments where John was mid-cast before the field appeared (and all 32 in the old training file): John was facing us in **100% of them (438 of 438)**. Missing facing was a real blind spot, but the bigger causes were: (1) there was no danger row until the field finished spawning, (2) secret advice like *"you are well ahead, spend MP on a special"* pushed the teacher to shoot, and (3) even when the field *was* already standing in the danger list, Drex Max still fired balls into it **36% of the time (198 of 546)**.
- **Do point-blank overlapping attacks really miss (plain and MP)?**
  **Half true — and a great catch.** Checked against every fighter's hitbox data and 60 live games:
  - **Plain melee punches DO hit when overlapping:** their attack boxes overlap a standing opponent at distance 0, and punches landed **48% of the time (27 of 56)** at distance 0–10 in live games.
  - **Henry's arrows and most energy balls DO miss when overlapping:** Henry's arrows spawn 56–60 pixels ahead, so their hitting box starts 35–39 pixels in front — completely past an overlapping body (about 20 pixels wide). In live games, Henry's shots landed **0 of 7 (0%)** at distance 0–10. The same point-blank deadzone affects Davis's, Dennis's, Freeze's, John's, Woody's, and Deep's regular balls. Exceptions that still hit when overlapping: Henry's wind (`blastpush`), Rudolf's stars, Firen's fireball, and John's homing biscuit.
  - **What I did:** Dropped the archer melee advice and added a short, data-calculated fact directly to shots that spawn ahead (e.g., *"Misses if overlapping (under about 15 away)."*).
- **My independent judgement on removing `inlineDanger` vs. keeping ball clash facts:**
  I weighed three choices: (A) keep pre-computed clash sentences inside every option, (B) remove everything and force pure memorization, or (C) remove `inlineDanger` completely, put every incoming threat cleanly in the `danger` list (including ball class and ticks until arrival), and keep a tiny 2-word fact tag (**"Normal ball."**, **"Piercing ball."**, **"Ball-breaker."**) on each of our own ball moves while teaching clash rules in Fact School.
  **I chose (C).** Option A spoon-feeds verdicts and bloats every option (and didn't even cover Firen's fire run). Option B leaves cloud models like Elephant blind to which of their specials is a ball-breaker. Option C gives zero verdicts, works identically for cloud and local models, costs only 2 words per move, and gives the model everything it needs to decide whether a ball-breaker stops Firen's fire run or beats a normal ball.
- **Did `"so this would miss now"` cause the bot to pick `wait` when an enemy is down?**
  **No.** Across **2,937** times the students picked `wait` on a knocked-down, falling, or airborne enemy on Nov 19, `"so this would miss now"` appeared **0 times** (0 of 2,937). The enemy-down filter already hid attacks in live play, and the student copy stripped that sentence anyway. The bot picked `wait` simply because hiding all attacks left a 5-move menu of movement and waiting. Still, I replaced that verdict with plain facts (`"The enemy is lying on the ground."` + a `hittable_in_ticks` countdown in the state).
- **Should we tell the model about automatic reflexes outside its control?**
  Only as a single plain fact *if* a reflex is actively taking over keys — never as advice — and the real fix is moving those reflexes to the model (Step 4 in `PLAN.md`) so the bot owns its own defense and movement.
- **Filters — which to remove, and what each saves in speed (measured on 19,044 asks from Nov 19):**
  - **Enemy down (`targetDown`):** fires in 25.1% of asks, hides **11.3 options** each time (**2.83 options saved per ask overall**). Worth keeping for speed.
  - **Long-shot range band (`inBand`):** fires in 7.3% of asks, hides only **0.18 options per ask overall** (<1 ms difference). **Removed.**
  - **Off-screen shots (`offScreen`):** hides **0.10 options/ask**; kept for now as a clean boundary, easy to test lifting later.
  - **Physical legality rules (kept):** stage-edge room (`0.22`/ask, agreed), cannot jump while reeling/down (`0.12`/ask, agreed), move cannot start on this frame (`0.10`/ask), Rudolf transformed D+J+A (`0.00`/ask), deduplicating identical plain moves (`0.12`/ask), no-ally/full-HP/weapon-in-hand (`0.34`/ask), executor cannot run move (`0.85`/ask).
  - **Fixed the enemy-down filter bugs:** `rush_attack`, Henry's flute (`lift`), and Louis's `grab` now follow the exact same `targetDown` switch as other attacks, and **Woody's teleport is no longer hidden when the enemy is down** (since teleporting to reposition works on a lying enemy).
- **Why does `turnedInto` hide moves when Rudolf transforms?**
  In LF2's game engine, once Rudolf transforms into a fighter he grabbed, pressing D+J+A *only* turns him back into Rudolf — the game refuses to run the copied fighter's D+J+A special (like Henry's 5 arrows). Hiding that move and showing `turn_back` instead is a strict game-engine rule.
- **Mode lock while holding an enemy:**
  Confirmed, with one correction: it is **Rudolf** (not Henry) who gets the extra transform option in a neck hold alongside punch and throw forward/back. Everything else is physically impossible in that pose.
- **Why did Elephant pick `defend` against guard-breaking heavy hits 74% of the time? Was it stuck in block-stun?**
  I checked all **127** of Elephant's Nov 19 `defend` picks against heavy hits in the tick logs. Your guess was only a small slice of it:
  - **61% (77 of 127)** had **not blocked at all** in the previous 10 ticks (0.3 s).
  - **31.5% (40 of 127)** already had a **broken guard** — where blocking literally does nothing, yet `defend` was still offered!
  - **17.3% (22 of 127)** were standing or walking free; **15.0% (19)** were staggered/dizzy; only **7.1% (9)** were actively blocking.
  - **Fix applied tonight:** `defend` is now hidden as a legal-move rule when your guard is already broken, and `guard_meter` + `guard_state` + the heavy/unblockable facts are shown plainly. In tonight's 8 clean games, broken-guard defend blunders dropped from **11 (on `main`) to 0 (on `neon/clean-vision`)**.
- **Sampling audit & Laya's idea:**
  The old training sampler picked asks uniformly per fighter, so common walking ticks drowned out rare tactical moments: out of **438** pre-spawn John force-field casts across **85 games**, only **32** made it into the 29,283-row training set (**0.11%**).
  **On Laya:** Skip Laya's code (calling a 27B model live inside a 33 ms game tick is too slow, and refitting a small head from a big teacher repeats the same teacher-copying trap). **Borrow its smart picking idea**, paired with real game results: pull moments where the small model's top two choices are nearly tied, plus rare decisive tags (forming/active force field, worn guard, incoming ball, drinking, holds, low MP), plus a **5% random spot check** of confident moves.
  I already built and dry-ran `neon-plan/score-outcomes.mjs` on 30 Nov 19 games (9,320 decisions): **72.1% (6,718)** ran cleanly without reflex override or replacement, and **forming force fields** immediately jumped out as both the **worst HP trade (-35.7 HP on average)** and the **highest model uncertainty (0.95 — top two moves almost dead tied)**! That confirms borrowing the uncertainty trigger works right out of the box.

---

## 4. What I Changed, How Each Change Was Checked, and Tonight's Results

### Plan & scripts created (all under `C:/LF2-Remastered/neon-plan/`)
- `PLAN.md` — full plain-English roadmap (Steps 1–5) plus the **4 House Rules for Asks** so spoon-feeding never creeps back. No combo learning in the next run.
- `score-outcomes.mjs` — reads game tick logs, skips reflex-overridden or unpressed asks, grades every executed move by HP traded over the next 45 ticks (about 1.5 s) + guard breaks/dizzies + win/loss, and tags rare & uncertain moments.
- `build-counterfactuals.mjs` + generated `counterfactuals.jsonl` — **200 real-game paired tests** (40 each across 5 families: John casting force field vs. standing, enemy guard meter 0 vs. 22, enemy low vs. high MP, our MP below vs. above special cost, and normal fall vs. Henry's flute lift).
- `bench-models.py` — ready-to-run RTX 4050 speed benchmark for Liquid `d1-2B`, `LFM2.5-Encoder-350M`, and `d1-omni-600M` (not run tonight).

### Code changes committed on `neon/clean-vision` (`07b1a85` in `jev-harness`; `main` untouched at `5a58ab3`)
1. **Added raw facts, each in its own field (nothing overwrites anything):** `guard_meter` and `guard_state` for us and every enemy; enemy `facing`, `fall_meter`, `hittable_in_ticks` (when lying down), and separate `doing` vs. `move`; `lifted_by` on us when lifted by Henry's flute; Henry's flute move description updated to include *"cannot flip upright before landing"*; `eta_ticks` on flying dangers; ground fire row in `danger`.
2. **Early force-field danger row from frame 270:** as soon as John starts casting, `danger` shows `"force field"`, `status: "forming"`, exact `appears_in_ticks`, distance, which side of John it forms on (using his facing), and your wording (*"sent back at you; a ball-breaker is cancelled; a thrown weapon is disarmed"*). Replaced John's messy cast phrase with *"casts a force field"*.
3. **Removed spoon-feeding & redundant text:** deleted `inlineDanger`, well-ahead spend command, automatic-block ball commands, teleport playbook, enemy-low-MP calculation, CPU-runs-away hint, `outswung` ("2 in 3; get out or block"), archer free-melee advice, full-MP waste nudge, redundant range/full-damage/attack-does-more lines, and `"It covers the ground quicker than walking"` (kept the rest of your praised jump-back text). Condensed `rush_attack` to one plain sentence and fixed the self-contradicting `run_attack` timing note. Kept compact 2-word ball-class tags on ball moves and added the point-blank deadzone fact for projectiles that spawn ahead.
4. **Fixed filters & removed silent MP punch fallback:** removed `inBand`, fixed `targetDown` on `rush_attack`/flute/grab, stopped hiding Woody's teleport on a downed enemy, hid `defend` when guard is already broken, updated `docs/option-rules.md`, and removed the silent punch when short of MP.

### Verification results
1. **All 3 offline harness tests (`check-options`, `check-dodge`, `check-motion`):** passed.
2. **All 438 logged pre-spawn John force-field casts across 85 games:** **438 of 438 (100%)** now emit the `forming` force-field danger row, enemy facing, and both guard meters.
3. **Offline Elephant replay (120 general asks + 30 John cast asks, 0 failures):**
   - Removing advice meaningfully shifted picks (55% same pick; `defend` down, `wait` shifted to closing/running in, long-range shots unlocked, broken-guard defend gone).
   - On 30 pre-spawn John casts, Elephant's regular `special_ball1` picks dropped from **6 to 0** and total ball/shot picks dropped from **13 to 10** (showing the danger row helps immediately, while an untrained cloud model still needs outcome learning to stop firing the remaining shots).
4. **16 paired CRAZY games tonight (Elephant on Baseten, exact same 8 matchups alternating `neon/clean-vision` vs. `main`, all 16 recorded with `game.mkv`, 0 crashes, 0 blind spots):**

| Arm (8 CRAZY games each) | Wins | HP Dealt | HP Taken | Net HP | Avg Tokens/Ask | Median Reply | Broken-Guard Defend Picks | Forming Force-Field Rows |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| **`neon/clean-vision` (clean facts, no advice)** | **4 of 8 (50%)** | **3,135** | **2,950** | **+185** | **1,456** | **253 ms** | **0** | **7** |
| **`main` (baseline with all old advice/filters)** | **4 of 8 (50%)** | 3,101 | 2,957 | +144 | 1,552 | 262 ms | 11 | 0 |

Per-matchup breakdown (`neon` vs. `main`, all CRAZY):
- Davis v Firen: won (500–99) vs. won (500–156)
- Firen v Freeze: **won** (500–276) vs. lost (394–500)
- Dennis v Woody: **won** (500–202) vs. lost (332–500)
- Deep v Henry: won (500–373) vs. won (500–335)
- Woody v John: lost (**416** dealt, 7 forming-field rows) vs. lost (129 dealt)
- Louis v Rudolf: lost (329–500) vs. lost (246–500)
- Henry v John: lost (224–500) vs. **won** (500–17)
- John v Dennis: lost (166–500) vs. **won** (500–449)

Takeaway: ripping out all the spoon-feeding **did not hurt Elephant's play at all** — it tied on wins (4–4), edged ahead by **+41 net HP**, cut **96 tokens per ask**, ran **9 ms faster**, and cut broken-guard defend blunders from **11 to 0**.

### Planned in `PLAN.md`, NOT run yet
- Step 3: Laptop speed timing of `d1-2B`, `LFM2.5-Encoder-350M`, and `d1-omni-600M` (`neon-plan/bench-models.py`).
- Step 4: Moving tactical reflexes (`fire_step`, `grab_dizzy`, `lane_dodge`, `block_thrown`, `block_swing`, and `stopsBall`/`dodgesBall` gate) to the model, and revisiting automatic `close_distance` Stops A & C.
- Step 5: Colab outcome-based training of the chosen local model (no training started before your sign-off).

---

## 5. Resources I Would Like From You (and What Each Buys)

1. **15 minutes on your laptop to run `neon-plan/bench-models.py` (Step 3):** Tells us with real RTX 4050 numbers whether Liquid AI's `d1-2B` fits under 80–100 ms on our cleaned asks, or whether we should build on `LFM2.5-Encoder-350M` / `vela3-fast`. Saves us from training a model that turns out too slow to play live.
2. **Google Colab GPU + Drive storage (Step 5, only after Step 3 & your go-ahead):** Lets us train the chosen small model directly on outcome-scored real games + clean Fact School in ~30–60 minutes per round and save checkpoints safely.
3. **One tiny extra memory-field check in `lf2.exe` (optional, quick):** Right now we detect Henry's flute lift while Henry is actively playing the flute frames. Reading the game's own "landing damage owed" field from memory would also flag the final few falling ticks if Henry gets hit and stops playing early.
4. **Occasional recorded games (`--video`) + your live in-game notes only on weird spots:** Tick logs already let us score and audit 1,600+ games in seconds for free; video recording is most valuable on a few targeted matchups (like John force fields and reflex handoffs) where we want to visually double-check what happened on screen.

---

## 6. Things Unsure About, Skipped, or Found Broken (Not Fixed Yet)

- **Pre-existing bug in `scripts/check-options.mjs` (line 58):** The test uses enemy frame 91 to test the swing-block reflex, which is a heavy hit (guard cost > 30), so the reflex correctly refuses to block it and prints `reflex blocks over 30 ticks: 0` (same on `main` and on our branch). Worth updating that test fixture to a normal punch frame later.
- **Post-flute falling ticks:** If Henry starts his flute, lifts us, and then gets interrupted before we hit the ground, `lifted_by` clears once Henry leaves his flute frames; catching those leftover ticks requires reading the game's landing-injury field in `fields.mjs`.
- **8 games per arm is a stability check, not a final strength proof:** Win rates on 8 CRAZY games carry normal luck swing (we'll use 20+ games per arm when grading trained local models).
- **Clean shutdown confirmed:** All 16 games finished by 04:06, `lf2.exe` and all harness processes are stopped, `jev-harness` is cleanly on `neon/clean-vision` (`07b1a85`), and `main` is untouched (`5a58ab3`).
