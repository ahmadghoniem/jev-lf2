agy `argon-the-second-pass-on-the-lf2-p437`

## 1. Checking Neon’s 10 Most Important Claims

| # | Neon’s Claim | Verdict | Evidence (code and data counts) |
|---|---|---|---|
| **1** | **"Nothing in training reads game outcomes, even though 1,604 games and 283,707 judgements with tick-by-tick HP, MP and guard logs sit on disk."** | **Holds** (counts slightly off) | `local-model-bench/scripts/train_vela.py:334-340, 483` trains only on matching Drex Max’s probability list and Fact School quiz answers. Neither `relabel_drex.mjs`, `fx_bundle.py`, nor `train_vela.py` ever reads `manifest.json` outcomes or `ticks.jsonl` HP changes. On disk in `jev-harness/runs/` there are  [... omitted end of long line]
| **2** | **"In 22 of 32 force-field casts (68.8%) Drex Max fires a ball/shot; even when the field is already standing, it fires a ball/shot in 198 of 546 asks (36.3%)."** | **Overstated** (lumps fast arrows and post-spawn recovery with reflected energy balls) | The raw counts in `drex-1111` (deduplicated across the 8 training files) match: 32 rows have `doing: "pushes out at you..."` and `danger: []`, and 22 of those 32 top-pick `special_ball1` (8), `special_blastpush` (7), or `shoot` (7). **Tw [... omitted end of long line]
| **3** | **"Across 29,283 training rows in `drex-1111`, Drex Max’s top pick is an unaffordable special in 394 rows (1.35%), including row 0 of `train.jsonl`."** | **Overstated** (count is exact, but misses *why* the teacher picked them) | Across the 8 training files in `local-model-bench/data/drex-1111/` (29,283 rows; 30,472 including the 4 test files), Drex Max’s top pick is in `blocked` in **394 rows (1.35%)** (404 across all 12 files), including row 0 of `train.jsonl` (`2026-11-04T20-13-05/9 [... omitted end of long line]
| **4** | **"Key raw facts (`me.guard`, `threat.guard`, `threat.facing`, `threat.fall`) are read by `fields.mjs` and logged in `ticks.jsonl`, but omitted from `semanticState`, and the force-field cast overwrites `doing` = `'blocking'`/`'broken_guard'`."** | **Holds** (with one technical correction) | `jev-harness/src/state/fields.mjs:83,87,88` reads `facing`, `guard` (`h3`), and `fall` (`Xo`), and `src/executor/loop.mjs:124,135-137` logs them every tick, yet `semanticState` (`src/state/arena.mjs [... omitted end of long line]
| **5** | **"`rush_attack` is unconditionally skipped on `targetDown` (`options.mjs:259`) without checking `filterOn('targetDown')`, and `teleport_to_enemy`, `lift`, and `grab` bypass `filterOn('targetDown')` under `needs` (`options.mjs:452-454`)."** | **Holds** | Confirmed at `jev-harness/src/state/options.mjs:259-260` and `452-454, 465`. Even with `MENU_FILTERS_OFF=judgement` during teacher labelling (`relabel_drex.mjs:251`), `rush_attack`, `teleport_to_enemy`, `lift`, and `grab` were hidden w [... omitted end of long line]
| **6** | **"Teacher-only commands (`aheadOf`, `stopNotes`, `teleportUse`, `COMBO`, `FLUTE_NOTE`) are injected into Drex Max’s prompt and stripped from the student (`student.mjs:15-41`, `train_vela.py:121-157`)."** | **Holds** | Confirmed in code and across all 30,472 rows of `drex-1111`: `aheadOf` (`policies.mjs:288-289`, 637 rows total / 588 training), `stopNotes` (`policies.mjs:299-308`, 204 rows / 199 training), `teleportUse` (`options.mjs:1209-1230`, 265 rows), `COMBO` (`relabel_drex.mjs:16 [... omitted end of long line]
| **7** | **"On the Nov 19 live games, `elephant` agrees with the students on only 51–55% of live asks (68–69% excluding unseen `dash_attack`), students pick `wait` 30–43% vs `elephant`'s 14–16%, stay down 53–73% vs `elephant`'s 0%, and win 7/20 (Fx) and 8/20 (FxC) vs `elephant`'s 11/20."** | **Holds** | Confirmed in `local-model-bench/results/morning-1119.md:9-26` and our scan of all 18,987 asks across the 60 games of `2026-11-19` (`wait` share across all asks: `elephant` 1,067/6,978 = 15.3%, ` [... omitted end of long line]
| **8** | **"A boosted decision tree on regex-extracted features hits 71.5% / 74.9% top-1 (`rules-vs-student-1119.txt`)—only 7–8 points behind the 380M student—and a 16-leaf tree splits on `text_len > 441.5`, proving the signal is surface prompt cues."** | **Overstated** (missed that the tree script read the *teacher’s* unstripped cheat text) | In `local-model-bench/scripts/rules_vs_student.py:40-52, 79-81`, the trees were given features extracted from `q["options"]`—the **teacher’s unstripped o [... omitted end of long line]
| **9** | **"`matchup_quiz.mjs:38-49` uses `stopsBall()` + a hand-ranked `tier()` to hard-code a single `1.0` answer (90% `defend`)."** | **Holds** | Confirmed in `local-model-bench/scripts/matchup_quiz.mjs:38-49, 108` and `taught-ledger.md:84`: 684 of 756 rows (90.5%) have `defend: 1.0` as the single hard answer because most logged balls were within 200 px. |
| **10** | **"`vela3-fast` (380M encoder, 16 of 24 layers restricted to a 128-token local sliding window) has a structural bottleneck for multi-hop fact composition."** | **Holds** (and Neon missed the even tighter readout bottleneck) | `local-model-bench/models/drex-student-Fx-bf16/config.json:7-32` confirms 24 layers where 16 use a 128-token window and only 8 (every 3rd layer) use full attention. |

### What Neon Missed

1. **The readout bottleneck in `vela3-fast` (`vela3_encoder.py:12-15, 83-105`):**
   - `vela3-fast` formats the input as `[BOS] [Q] instructions [O] option_1 ... [O] option_N [SEP_SCHEMA] [SEG_user] state [EOS]`. The options sit at tokens 20–700, while `state` sits at the end (tokens 700–1,000).
   - To score each option, `vela3_encoder.py:98-104` averages the entire `state` into **one single vector** (`mean H over [SEG_user] .. state`) and compares it with each option’s `[O]` token, plus a small layer on `[O]` alone. Any comparison between a specific option’s cost or timing and a specific number in `state` (`me.mp`, `threats[0].guard`, `danger[0].appears_in_ticks`) has to jump 500+ tokens across the 8 global layers into a single `[O]` token.
2. **Deleting `inlineDanger` without adding `arrives_in_ticks` to `state.danger` blinds the model to projectile timing:**
   - Neon recommended deleting `inlineDanger` (`options.mjs:730-776`), which is right in principle, but missed that `state.danger` (`arena.mjs:879-884`) only listed `{ what, distance, line, line_gap }` for flying balls—**not how many ticks until the ball hits us (`arrives_in_ticks`)**! Because enemy ball speeds (9 to 22 px/tick) are not in the ask, removing `inlineDanger` without adding `arrives_in_ticks` to `state.danger` (and without keeping our moves’ ball classes in `student.mjs:19-21`) make [... omitted end of long line]
3. **Existing bugs in the repo’s own offline check scripts (`scripts/check-{options,dodge,motion}.mjs`):**
   - `check-options.mjs:56-65`: `swing.me.id` is omitted, so `doing(me)` returns `'unknown'` and the reflex blocks `0` times instead of testing the finite block budget.
   - `check-options.mjs:130-134`: `ball` has no `id` or `frame`, so `ballSpent(ball)` filters it out of `danger`, and the output only has 1 item (`force field`) even though the test comment says `(expect the ball at 120 on your line, one force field at 159...)`.
   - `check-dodge.mjs:29-31`: `at(400)` twice in a row outputs `-. -c F. F. F.` (marking a stationary arrow at 400 as closing `c` on the second read) right above `(expect F from the reappearance and never c after it)`.
   - `check-motion.mjs:229-235`: `teleport` on standing frame `2` outputs `wait press press` right above `(expect wait wait press)` because `comboReady` (`actions.mjs:629-632`) taps a depth step on frame `2`.

---

## 2. Independent Answers to Your Open Questions

### A. What Model to Use, and the Teacher Question

1. **Can a small model (350M–2B) reason on your laptop in 55 ms, or is it just a copy of a teacher?**
   - In 55 ms (less than 2 game ticks), a model cannot write out a paragraph of step-by-step thoughts ("Enemy has 22 guard, my blastpush adds 60 guard cost, but John is casting a force field that appears in 6 ticks..."). Writing even 15 words of text on an RTX 4050 takes 80–200+ ms.
   - **However, a fast one-pass model does not need to be a dumb copy of a teacher.** Think of how modern chess engines work: their fast move-scoring network does one instant pass over the board without writing text, yet it makes smart tactical choices because it was **trained on whether moves actually won or lost material in real games**, not on hand-written advice sentences.
   - When you train a small one-pass model on (1) **Fact School rules** (so it knows every fighter’s moves, costs, guard break, and ball clashes by heart), (2) **paired what-if situations** (the exact same fight state with one fact flipped, like John standing vs John casting a force field), and (3) **actual HP and guard trades from the next 1.5 seconds (45 ticks) of your 1,584 logged games**, its one-pass weights learn to combine those facts directly.

2. **Do we need a teacher at all, and if so, how should it be used?**
   - **Never train a 27B teacher**, and **never let an unverified teacher’s raw guess be the final training target.** Drex Max was answering on the spot with no knowledge of LF2, which is why it fired balls into John’s force field 69% of the time and only looked smart when someone slipped the answer into its prompt.
   - **Use a hybrid of Game-Outcome Scoring + Vetted Offline Teacher on Hard Moments:**
     1. **For moves that actually ran in your 1,584 logged games (zero API cost):** score them directly from `ticks.jsonl` by the HP and guard traded over the next 45 ticks (1.5 s) compared to the average score for that situation.
     2. **For non-taken options and paired what-if moments (where the logs only show what happened for the move that was played):** use a strong offline reasoning model (where speed does not matter—it can think for 5 seconds offline on Colab or API) **only on the rare or uncertain moments** (picked by the Laya uncertainty rule below), with **zero teacher-only cheat notes**, and **reject any teacher pick that contradicts the game engine’s math or loses HP in the logs**.

3. **Which local model to run on your RTX 4050 (6 GB VRAM, 15.6 GB RAM)?**
   - **Keep `vela3-fast` (380M, ~55 ms measured on your laptop) as your live baseline right now** until we run a 10-minute timing script on your RTX 4050 for the two best November 2026 candidates from Liquid AI:
     1. **`LiquidAI/d1-2B` (1.92B parameters):** Built specifically for `{ state, questions }` choice menus—it reads the state and named options and outputs a probability for each in **one pass with zero written tokens**. In 8-bit or 4-bit (~1.2–2.2 GB VRAM) it fits comfortably in 6 GB and has much stronger multi-fact attention than `vela3-fast`’s 128-token sliding window. Its only question mark is speed at ~800–1,000 tokens on the RTX 4050 (estimated 70–160 ms).
     2. **`LiquidAI/LFM2.5-Encoder-350M` (354M parameters):** Same ~55 ms speed class as `vela3-fast`, fits in <1 GB in 16-bit (`bf16`), and uses Liquid’s hybrid convolution + attention layers instead of a 128-token local window on 16/24 layers. If we attach a cross-attention option head (where each option `[O]` attends directly to all `state` tokens instead of squashing `state` into one average vector as `vela3_encoder.py:100` does), it fixes `vela3-fast`’s biggest architectural blind spot at t [... omitted end of long line]
   - **Skip PrismML Ternary Bonsai 2 (2B/4B/27B) for training:** ternary (`{-1, 0, +1}`) weights are great for tiny file downloads, but standard LoRA/fine-tuning on Colab and custom one-pass probability heads require full-precision or standard 16-bit weights first.
   - **How to time `d1-2B` and `LFM2.5-Encoder-350M` on your laptop (when the game is not running):**
     Run a single-script benchmark that loads 50 real fight asks padded/trimmed to **300, 1,000, and 1,500 tokens**, runs 10 warmup passes with `torch.compile(..., mode="reduce-overhead")` in `bfloat16` (and 8-bit/4-bit for `d1-2B`), then measures median and 90th-percentile time for **one forward pass returning option probabilities** over 100 asks. Our speed bar is **under 80 ms (~2.5 ticks) at 1,000 tokens**.

---

### B. Did the Enemy’s Missing Facing Cause the Teacher to Fire into John’s Force Field 69% of the Time?

**No.** I checked the logged `arena` in `jev-harness/runs/<id>/judgements.jsonl` for every single one of the **32 rows** in `drex-1111` where John was casting his force field with no field on stage yet:
- In **32 out of 32 rows (100%)**, John was **facing us** (`johnFacingUs: 32, johnFacingAway: 0`).
- Even if Drex Max had assumed John always faced us, firing a ball was still wrong in all 32 rows.
- Why did Drex Max fire a ball or shot in 22 of those 32 rows? Because during the cast (frames `270–277`, before frame `278` spawns the field), `state.danger` was completely empty (`[]`), `threats[0].doing` only said `"pushes out at you and leaves a force field where it stands"` with no tick countdown, and `policies.mjs:262-263, 288-289` injected *"You are level with the enemy and inside your firing range, so the shot reaches from where you stand"* and *"You are well ahead... this is the time to [... omitted end of long line]
- **Why enemy `facing` still matters and was added:** `px.js:930553` spawns the force field **51 px in front of the direction John faces** (`opoint.x 78 - centerx 27 = 51`). To compute the new `state.danger` row during John’s cast—its exact `distance` from us and whether it appears between John and us or behind John’s back—we need John’s `facing`.
- **Measured result after our fix:** When we added the `force field` danger row during John’s cast (`appears_in_ticks`, `distance`, `appears_on`, and `does`) and stripped the *"spend MP when ahead"* command—with **zero advice added to the ball options**—replaying those 31 pre-spawn cast asks on `elephant-1` cut ball/shot picks from **22/31 (71.0%) down to 10/31 (32.3%)**, and reflected normal/piercing ball picks dropped to **3/31 (9.7%)**!

---

### C. The Clash Facts and Removing `inlineDanger`

**My independent judgement:** Remove `inlineDanger` (`src/state/options.mjs:730-776`), **keep raw ball classes on both the danger row and our move options**, and **add `arrives_in_ticks` to every flying projectile in `state.danger`**.

Here is why, weighing the alternatives:
1. **Why `inlineDanger` had to go:** `inlineDanger` copied the danger row into every single ball, walk, and rush option and pre-solved the outcome (*"so it hits you before this is out"*, *"is wiped out by this one"*). That is an if-else script written in English. Worse, `inlineDanger` (`options.mjs:734`) only checked flying objects in states `3000`, `3005`, and `3006`, so it **never even triggered on Firen’s fire run (`burn_run`)**, which is a fighter body animation (frames `255–260`, state `3`) [... omitted end of long line]
2. **Why the main assistant’s proposal was incomplete on its own:**
   - First, `state.danger` (`arena.mjs:879-884`) previously gave `{ what, distance, line, line_gap }` for an incoming ball, **with no arrival time (`arrives_in_ticks`) and no speed**. Since enemy balls fly at different speeds (Freeze’s ice ball 9 px/tick, Davis’s ball 16–18 px/tick, Henry’s arrow 22 px/tick), a model looking only at `distance: 160` cannot know if the ball lands in 7 ticks or 18 ticks. I added `arrives_in_ticks` (computed by `ticksToMeet` in `enemykit.mjs:338`) directly to each p [... omitted end of long line]
   - Second, `src/state/student.mjs:19-21` was stripping our own moves’ ball class sentences (`"It is a ball-breaker..."`, `"It is a piercing ball..."`, `"It is a normal ball..."`) from the student’s copy. I removed those three strips from `student.mjs` so both models see each move’s class alongside `state.danger`.

---

### D. Should We Tell the Model About Automatic Actions ("Your block goes up by itself")?

**Yes, while an automatic reflex is still active in code; then remove the note the moment that reflex is handed over to the model.**
- If the harness is going to seize the keyboard and hold `Defend` until an incoming ball passes (`block_thrown` in `reflex.mjs:538-564`), hiding that fact lies to the model about how the world works: the model thinks picking a 10-tick punch will fire now, when in reality `loop.mjs:596-622` holds the punch back until after the block finishes.
- However, the old note in `policies.mjs:278-279` added a teacher-only clause (*"...unless its option says it stops the ball"*) paired with `stopNotes` (*"...so it beats blocking the ball"*), and `student.mjs:25-27` stripped all of it from the student!
- **What I did:** I deleted `stopNotes` (`"so it beats blocking the ball"` / `"block the coming ball instead"`), kept the pure mechanical fact `"Your block goes up by itself against what is coming at you on your line: what you pick starts only once it has passed"` in `policies.mjs:270-271`, and stopped stripping it from `student.mjs` so teacher and student see the exact same rule until `block_thrown` is handed over to the model in Step 7.

---

### E. Does the Would-Miss Verdict ("so this would miss now") Make the Bot Pick `wait` When the Enemy Is Down?

**Yes—indirectly through the training labels! Your instinct was right, and the logs prove how it happened:**
1. **In the Nov 19 live games (`18,987` asks across 60 games):**
   - When the enemy is **on its feet** (`targetDown === false`), the models pick `wait` only **5.5%** (`elephant`, 304/5,570), **10.4%** (`Fx`, 465/4,455), and **11.7%** (`FxC`, 488/4,160) of the time.
   - When the enemy is **down or unhittable** (`targetDown === true`, 25.2% of all asks), `wait` jumps to **54.2%** (`elephant`, 763/1,408), **84.5%** (`Fx`, 1,488/1,761), and **84.8%** (`FxC`, 1,385/1,633)! **Over 75% of the students’ total `wait` picks happen when `targetDown` is true.**
2. **How `"so this would miss now"` caused it:**
   - During teacher labelling (`relabel_drex.mjs:251`), `targetDown` filtering was turned **off**, so every attack stayed on Drex Max’s menu with `DOWN_TEXT` (`options.mjs:41-46`): *"The enemy is lying on the ground and cannot be hit until it stands up, so this would miss now"*, plus `policies.mjs:272-273`: *"nothing you fire can connect until it is back on its feet."*
   - Even when the enemy was 300 px away—where walking in with a melee move or firing a slow shot would arrive *after* the enemy stood up—`DOWN_TEXT` blindly told Drex Max `"so this would miss now"`. And when already at stopping range (823 of 3,169 downed-enemy asks in `train.jsonl`), `close_distance` said *"it does not bring you closer"* and `defend` said *"Nothing is coming"*.
   - As a result, in `drex-1111/train.jsonl`, Drex Max picked **`wait` in 2,164 of 3,169 downed-enemy asks (68.3%)** (vs 9.9% when the enemy was up), and the distilled students (`Fx`/`FxC`) amplified that 68.3% teacher habit into **84.5–84.8% `wait`**!
3. **What I changed:**
   - Added `'knocked_down'` to `OPEN_STATES` in `src/state/arena.mjs:766`, so `threats[0].open_ticks` now gives the exact ticks until a lying enemy stands up (`ticksToEnd` on frames `230/231` -> `219`, `1` to `34` ticks).
   - Replaced `DOWN_TEXT` (`"so this would miss now"`, `src/state/options.mjs:41-52`) with plain timing facts (`"The enemy is lying on the ground and can be hit again in N ticks"`, `"The enemy is in the air and lands in N ticks"`), and removed the blanket `"nothing you fire can connect"` sentence from `src/executor/policies.mjs:272-273`.
   - Fixed the `teleport_to_enemy` filter bug so Woody can teleport to a downed enemy. In our 200-ask Baseten replay (`Woody vs John` and `Dennis vs John`), **27 passive `wait` picks immediately moved to `close_distance` (12), `special_teleport_Uj` (9), and `run_in` (6)**!

---

### F. Why Did `elephant` Pick `defend` Against Guard-Breaking Heavy Hits 74% of the Time? (Checking Your Block-Stun Thesis)

I checked all **172 asks** in the Nov 19 night games where an enemy swing due within 12 ticks had `bdefend > 30` (heavy hit that breaks even a fresh guard) and `elephant` was offered `defend` (picking `defend` in **127 of 172 = 73.8%**):

1. **Testing your block-stun thesis against `ticks.jsonl`:**
   - Our fighter was in block-stun (`frame === 111`) at or within 10 ticks (0.33 s) before the ask in only **13 of the 172 asks (7.6%)** (picking `defend` in 6 of 13), and had blocked (`frame 110` or `111`) within 10 ticks in **69 of 172 asks (40.1%)** (picking `defend` in 50 of 69 = 72.5%).
   - In the remaining **103 of 172 asks (59.9%)**, our fighter had **not blocked at all in the previous 10 ticks**, yet `elephant` **still picked `defend` in 77 of those 103 asks (74.8%)**—including **20 of 23 asks (87.0%)** where our fighter was standing completely free (`neutral`)!
   - Even more surprising: at the moment of the ask, our fighter was in `broken_guard` (frames `112–114`) in **51 of 172 asks** (and `staggered` in **23 asks**), because `loop.mjs:695-705` sends the next ask ~8 ticks before recovery ends so the answer arrives as the fighter recovers.
2. **The real reason `elephant` picked `defend` 74% of the time:**
   - In the Nov 19 night games (which ran *before* commit `5a58ab3`), **nothing in the ask told `elephant` that the incoming swing was a heavy hit (`bdefend > 30`)!**
   - Instead, `policies.mjs:282-283` said *"An enemy swing is already coming at you and lands in N ticks"*, and `options.mjs:572-573` advertised `defend` as: ***`"Block what is coming. It goes up at once, so it is the answer to something about to land, and it stops thrown stars, arrows and most swings from the front..."`***
   - When commit `5a58ab3` added the factual warning to `defend` (*"What is coming at you now is a heavy hit: blocked, it breaks even a fresh guard..."*), `jev-harness/scratch/unify/heavy-replay.mjs` (`INDEX.md:121`) re-asked `elephant` on 48 of those heavy-hit asks and `defend` picks dropped from **24 of 48 (50%) down to 8 of 48 (17%)**!
3. **What we can do in that window besides blocking:**
   - When the heavy hit is `6+` ticks away, `jump_back` becomes airborne 5–6 ticks after the keys (`options.mjs:603`) so melee swings miss, or a fast 4-tick punch interrupts an enemy winding up a slower heavy special, or `roll_away` goes invulnerable at 9 ticks (`options.mjs:614`).

---

### G. Do Point-Blank Attacks (Both Fighters Overlapping on the Same Spot) Land, Plain or MP?

I checked both the hitbox geometry (`itr` vs `bdy` in `framesFor`) across all 10 fighters and the actual hit rates in `ticks.jsonl` across all November runs when two fighters are on the same line (`|dz| <= 16`) at overlapping distance (`gap 0..5 px` and `gap 6..15 px`):

1. **Ranged shots and projectile specials (`shoot`, `5_arrow`, `super_arrow`, `ball1`, `chase_ball`, `DA_action`) DO NOT LAND when overlapping (`gap <= 15 px`):**
   - **In the game’s frame data (`px.js:930553`):** a projectile spawns at `opoint.x - frame.centerx` in front of the caster, and its hitbox (`itr`) sits in front of that. Meanwhile, a standing enemy’s hurtbox (`bdy`) at `dx = 0` only extends `-21` to `+27 px` from its center:
     - **Henry’s plain arrow (`shoot`)**: hitbox starts at **`+35..+75 px`** (past the enemy’s `+20..+27 px` body!).
     - **Henry’s `super_arrow` (`+36..+87 px`) and `5_arrow` (`+39..+79 px`)**: spawn past the enemy’s body!
     - **Davis’s `ball1` (`+30..+75 px`), Woody’s `ball1` (`+30..+87 px`), Dennis’s `chase_ball` (`+40..+67 px`), John’s `DA_action` disc (`+46..+101 px`)**: all spawn past an overlapping enemy at `dx = 0`!
   - **In the November tick logs:** when started at `gap 0..5 px`, `shoot` landed **0 of 8 (0%)**, `chase_ball` **0 of 4 (0%)**, `blastpush` **0 of 3 (0%)**, and `ball1` **1 of 7 (14%)** (at `gap 6..15 px`, `shoot` landed **1 of 12 = 8.3%** and `ball1` **1 of 10 = 10.0%**).
   - **What I changed in code:** I removed the archer free-melee advice (`options.mjs:438-440`) and added `spawnsPastOverlap(move)` (`src/state/options.mjs:391-410`), which states the raw geometry fact on any projectile whose spawn hitbox starts past an overlapping enemy (`gap <= 15`): *"At this distance (N), this shot spawns past the enemy's body and misses."*
2. **Plain melee punches (`punch`, `super_punch`) and melee specials (`many_punch`, `c_foot`, `1000foot`, `jump_sword_Da`):**
   - **In the game’s frame data:** for all 9 melee fighters (everyone except Henry, whose basic `a` key is his bow shot), the punch hitbox starts behind or at the fighter’s center (`-23..+18 px` out to `+36..+67 px`), which **does** overlap the enemy’s hurtbox (`-20..+25 px`) at `dx = 0` **if you are facing the enemy**. In the November logs at `gap 0..5 px`, `punch` landed **49 of 76 (64.5%)** and `super_punch` landed **10 of 13 (76.9%)**.
   - **Why melee attacks still fail in live games when fighters overlap:**
     1. At `dx` near `0` (`-4` to `+4 px`), a 1-tick step by either fighter flips which side the enemy is on (`infront` becomes `false`), so a forward swing whiffs into empty air while the enemy is 2 px behind your center.
     2. In `jev-harness/src/executor/actions.mjs:79-106, 218, 722`, `keepApart()` (`MIN_GAP = 20`) intercepts any attack when `gap < 20` and `!t.infront` (and intercepts `close_distance` whenever `gap < 20`) and forces the fighter to walk away for up to 10 ticks instead of pressing Attack!

---

### H. Filters: Which to Keep, Which to Remove, Speed Cost, and Your Specific Questions

I measured every filter rule in `src/state/options.mjs` across all **18,987 asks** of the Nov 19 night games (`judgements.jsonl` `withheld` arrays):

| Filter Rule | Asks Where It Fired | Options Hidden per Fire | Avg Options Hidden per Ask | Avg Tokens Saved per Ask | Speed Cost to Remove on RTX 4050 | Recommendation |
|---|---|---|---|---|---|---|
| **`targetDown`** | **4,776 (25.2%)** | **11.28** | **2.84** | **~125 tokens** | **~6–8 ms avg (~25 ms when enemy is down)** | **Keep** (only filter with a real speed payoff; fixed the bypass bugs on `rush_attack`, `teleport_to_enemy`, `lift`, `grab`). |
| **`executor`** | 12,611 (66.4%) | 1.28 | 0.85 | ~35 tokens | Physical legality (`planAction === null`) | **Keep** (cannot execute). |
| **`needs`** | 5,867 (30.9%) | 1.11 | 0.34 | ~14 tokens | < 1 ms | **Keep** for `heal_self` at full HP, `weapon` when holding one, `last_caught` before catch, `ally` moves in 1v1; **removed `!targetDown` from `teleport_to_enemy`, `lift`, `grab`**. |
| **`room`** | 1,730 (9.1%) | 2.36 | 0.22 | ~10 tokens | < 0.6 ms | **Keep** (agreed: prevents running/jumping into stage corner). |
| **`inBand`** | **1,385 (7.3%)** | **2.49** | **0.18** | **~8 tokens** | **< 0.5 ms** | **Remove.** It is a pure tactical judgement filter (hiding short-lived shots past 60% of their range even though `reachText` already states the exact damage bands) and saves less than 0.5 ms per ask. |
| **`cannotEvade`** | 2,331 (12.3%) | 1.00 | 0.12 | ~5 tokens | < 0.3 ms | **Keep** (agreed: legal-move rule while reeling/blocking/down). |
| **`cap` (`dedupe`)** | 2,230 (11.7%) | 1.00 | 0.12 | ~5 tokens | < 0.3 ms | **Keep** (collapses duplicate frame entries of the same basic punch/shot). |
| **`offScreen`** | 566 (3.0%) | 3.47 | 0.10 | ~4 tokens | < 0.3 ms | **Remove or keep:** saves only 0.10 options/ask (< 0.3 ms); `situationNotes` and `reachText` already say when the enemy is off-screen. |
| **`cannotStart`** | 986 (5.2%) | 1.94 | 0.10 | ~4 tokens | < 0.3 ms | **Keep** (engine ignores combo keys on those frames). |
| **`atStop`** | **603 (3.2%)** | **1.00** | **0.03** | **~1.5 tokens** | **< 0.1 ms** | **Remove** if you simplify `closeStopAt` Stops A & C; otherwise keep so `close_distance` doesn’t offer a 0-step walk beside `close_in`. |
| **`turnedInto`** | 71 (0.4%) | 1.00 | 0.004 | < 0.2 tokens | ~0 ms | **Keep** (engine rule in `px.js`, explained below). |

**Answers to your specific filter & execution questions:**
- **Why does `turnedInto` (`src/state/options.mjs:191-196`) exist?**
  When Rudolf grabs an enemy and presses `D J A` (`turn_into_held`), `px.js:920699` swaps Rudolf’s move table (`e0`) to the caught enemy’s fighter data and sets `Mu` (`turnedFrom`) to Rudolf’s original ID (`5`). While `Mu >= 0`, `px.js` intercepts `D J A` on the ground to **turn Rudolf back into Rudolf** (`turn_back`, frame `245`, `Mu = -1`) instead of running the caught fighter’s `D J A` special (such as Henry’s 5 arrows or Firen’s explosion). So while Rudolf is transformed into Henry, pressing [... omitted end of long line]
- **`cannotEvade` (`src/state/options.mjs:86, 638`):**
  Kept as a legal-move rule, as you decided. In `px.js`, pressing Jump while `staggered`, `dizzy`, `falling`, `blocking`, `broken_guard`, or `knocked_down` does not start a jump; keeping it as a legal-move rule avoids offering an impossible option.
- **Mode lock while holding an enemy (`src/executor/policies.mjs:52-57`, `src/state/options.mjs:1415-1475`):**
  Confirmed: while in `holding_enemy` (frames `120–123`), `px.js` accepts only Attack (`punch_held`), Forward/Back + Attack (`throw_forward` / `throw_backward` on frame `121`), and—for **Rudolf** only (`holdTransform` in `frames.mjs:330`, not Henry)—`D J A` (`turn_into_held` on frame `121`). All other moves are locked out by the game engine until the hold ends.
- **`closeStopAt` Stops A and C (`src/executor/actions.mjs:58-70, 79-106, 738-746, 1420-1425`):**
  - **Stop A (firing standoff, `150 px` for ranged fighters when `mp >= cheapestRangedMp`):** Currently, `close_distance` automatically stops walking at `150 px` if you have MP for a shot, and only walks into melee if your MP is below your cheapest shot (`standoffFor`). That is a tactical judgement baked into `close_distance`. We should offer both `close_to_firing_range` (stops at 150) and `close_in` (walks to punch reach) whenever a fighter has ranged moves, so the model itself chooses whether  [... omitted end of long line]
  - **Stop C (`MIN_GAP = 20 px`, `keepApart` in `actions.mjs:79-106`):** As shown in Section 2G above, when two fighters overlap (`gap < 15 px`), projectiles spawn past the enemy’s body and a 1-px step flips facing. Keeping `MIN_GAP = 20` inside `close_distance` prevents walking right on top of the enemy’s center, **but** we should inspect `keepApart` inside `aimedAttack` (`actions.mjs:217-218`) so it turns in place (`tap` toward the enemy) instead of walking away for 10 ticks when `gap` is `10. [... omitted end of long line]

---

### I. Audit of `drex-1111` Sampling, and How to Measure That Laya-Style Selection Helps

1. **Why `drex-1111` had so few force-field casts (`31` pre-spawn casts vs `438` in `jev-harness/runs/`):**
   - I audited `local-model-bench/scripts/relabel_drex.mjs:191-238`.
   - `relabel_drex.mjs` builds `train.jsonl` by dumping *every* ask from `v4`/`v5` runs into `pool[character]`, `v6` student runs into `studentPool[character]`, and `v7` runs into `newPool[character]`, and then calls `balanced(byFighter, N)` (`lines 223-234`), which **uniformly shuffles all asks for each of OUR fighters (`character`)** and draws 600 + 200 + 200 per fighter!
   - It **never stratifies by who the opponent (`threats[0].name`) is or what is happening on screen** (except separate files for `holds.jsonl`, `drinking.jsonl`, `fall_pairs.jsonl`, and `combo.jsonl`). Because John’s force-field cast (`frames 270–277`) lasts only 12 ticks (0.4 s) per cast—about 438 asks out of 283,833 total asks (0.15%)—uniformly sampling ~10,000 asks pulls only ~15–32 force-field casts by pure chance!
2. **How to use Laya’s idea (`neon-plan/argon/PLAN.md` Step 5 & `score_outcomes.mjs`):**
   - Instead of uniform random sampling, split the training budget into three buckets:
     - **30% Rare Decisive Mechanics Bucket:** deliberately pull every logged force-field cast (`438` asks in all runs, `259` in Nov runs), standing force fields (`2,647` in Nov), incoming ball clashes (`7,042`), ground-fire ticks (`2,232`), heavy guard-breaking swings (`bdefend > 30`), drink windows (`1,006`), and flute lifts.
     - **40% Laya Uncertainty Bucket:** run the local student over the remaining logged asks and pick the moments where the student is most unsure (where its top move and second-best move are within `0.15` probability of each other—`25,083` asks in the Nov runs—or where its pick lost an HP trade in `score_outcomes.mjs`).
     - **30% Stratified Random Audit Bucket:** balanced across all `10 x 9` fighter-vs-opponent matchups so ordinary neutral play stays sharp.
3. **How to measure that Laya-style selection actually helps (concrete A/B test):**
   - Hold total training rows constant (say **10,000 asks**) and train two checkpoints of the exact same student model on Colab for the exact same number of steps:
     - **Arm U (Uniform):** 10,000 asks drawn with `relabel_drex.mjs`’s old uniform per-fighter shuffle.
     - **Arm L (Laya + Rare):** 10,000 asks drawn with the 30% Rare / 40% Laya-Uncertainty / 30% Stratified Random split.
   - Compare **Arm U vs Arm L** on two benchmarks that do not depend on teacher imitation:
     1. **The 500-pair Counterfactual Test Suite (`PLAN.md` Step 5):** joint pair pass rate on force-field casts, guard breaks (`guard: 0` vs `22`), ball clashes (`arrives_in_ticks: 8` vs `25`), MP thresholds, and flute lifts.
     2. **A 20-game CRAZY batch per arm** across the same 10 matchups (including vs John, Firen, Freeze, Henry, and Deep): compare win rate, HP dealt minus HP taken per 1,000 ticks, balls fired into John’s force field, and guard breaks suffered.

---

## 3. What I Built, Committed, and Checked (and What Was Planned Only)

### Built and Committed on `argon-rebuild` (`C:/LF2-Remastered/argon-worktree`) and `C:/LF2-Remastered/neon-plan/argon/`

1. **Ordered Rebuild Plan (`C:/LF2-Remastered/neon-plan/argon/PLAN.md`):**
   - Complete 7-step plan in plain English, with the 5 house rules for asks, 4 traps on Neon’s likely path, and each step’s verification check and biggest risk.
2. **Commit `f9eaa5d` — Raw State Facts and Force-Field Cast Danger Row (`src/state/fields.mjs`, `src/state/arena.mjs`, `src/state/enemykit.mjs`):**
   - Added `me.guard` (`"N of 30"`) and `threats[i].guard` (`"N of 30"`), `threats[i].facing` (`"left"` / `"right"`), and separated `threats[i].doing` (raw stance) from `threats[i].move` (active special move description) so they never overwrite each other (`src/state/arena.mjs:898-928`).
   - Added `'knocked_down'` to `OPEN_STATES` (`src/state/arena.mjs:765`) so lying enemies show `open_ticks` (ticks until they stand up and can be hit again).
   - Added `landingLoss: 'A3'` (`src/state/fields.mjs:43,97`) and `liftedByFlute` (`src/state/arena.mjs:838-845`) to put `lifted: "lifted by Henry's flute"` in `state.me`, and updated Henry’s flute description in `src/state/enemykit.mjs:196` to state that lifted fighters cannot flip upright before landing and lose 20 HP when they land.
   - Replaced `"pushes out at you and leaves a force field where it stands"` with `"casts a force field in front of it"` (`src/state/enemykit.mjs:118`), updated force-field effects to `"sent back at you"`, `"cancelled"`, and `"disarmed"` for a thrown weapon (`src/state/enemykit.mjs:231`, `src/state/arena.mjs:847-849`), added `castingField()` (`src/state/arena.mjs:852-887`) to emit a `force field` row in `state.danger` from the first frame of John’s cast (`270–277`), and added `arrives_in_ticks`  [... omitted end of long line]
3. **Commit `c99b1a2` — Ask Cleanup, `targetDown` Filter Bug Fix, and MP Fallback Removal (`src/state/options.mjs`, `src/executor/policies.mjs`, `src/state/student.mjs`, `src/executor/actions.mjs`, `docs/option-rules.md`):**
   - Removed teacher-only notes (`aheadOf`, `stopNotes`, `teleportUse`) and live advice (`mana` full-MP waste nudge, CPU runs-away hint, redundant free-melee note, `outswung` *"hit first about two times in three... get out of its reach or block first"*, archer free-melee advice, `close_distance` *"an attack does more"* / *"hold and fire"*, `downJump` *"covers the ground quicker than walking"*, `reachText` *"close enough to take the full N"*, `inlineDanger`, and `DOWN_TEXT` *"so this would miss n [... omitted end of long line]
   - Added the verified point-blank overlap fact (`spawnsPastOverlap`, `src/state/options.mjs:391-410`) for projectiles whose hitbox spawns past an overlapping enemy (`gap <= 15 px`).
   - Consolidated `rush_attack` (`src/state/options.mjs:256-271`) into one factual sentence and fixed the `FREE_DOING` bug (`src/state/options.mjs:93`).
   - Fixed the `targetDown` filter bypass on `rush_attack` (`src/state/options.mjs:256`) and on `teleport_to_enemy`, `lift`, and `grab` (`src/state/options.mjs:442-468`), and updated `docs/option-rules.md`.
   - Removed the short-of-MP plain punch substitution in `src/executor/actions.mjs:279-281`.
4. **Offline Outcome Scorer & Rare/Uncertain Moment Sampler (`C:/LF2-Remastered/neon-plan/argon/score_outcomes.mjs`):**
   - Joins `judgements.jsonl` and `ticks.jsonl`, filters out unexecuted/superseded picks, scores executed moves over the next 45 ticks (1.5 s), and counts rare mechanics + Laya low-confidence asks.

### Checks Run and Results

1. **Offline check suite (`node scripts/check-{options,dodge,motion}.mjs`):**
   - Ran after Commit 1 and Commit 2: all three scripts exited `0` with all expected behaviors preserved and `rush_attack` printing its new single factual sentence.
2. **Banned-advice & filter-mode scan (120 logged arenas rebuilt in both filter-on and filter-off modes, 240 asks total):**
   - Confirmed **0 occurrences** of all 12 removed advice/teacher-only phrases.
   - Confirmed that when `targetDown === true`, `special_teleport_Uj` (`teleport_to_enemy`) is now offered in both filter modes, while `rush_attack` and `special_flute` (`lift`) are withheld when `targetDown` filter is on and offered with `"The enemy is lying on the ground and can be hit again in 25 ticks."` when `MENU_FILTERS_OFF=judgement`.
   - Confirmed that `planAction("special_ball1", ...)` at `10 MP` and `35 px` distance now returns `{ hold: [] }` instead of tapping Attack.
3. **Force-field cast rebuild & Baseten `elephant-1` replay (32 logged cast rows from `drex-1111`):**
   - All **31 of 31 actual pre-spawn cast rows (100%, frames `270–277`)** now show the `force field` row in `state.danger` with `appears_in_ticks` (`1` to `12`), `distance`, `side`, `appears_on`, and `does` (the 32nd row was frame `279` post-spawn recovery).
   - Replaying those 31 pre-spawn cast asks on Baseten `elephant-1`: ball/shot picks dropped from **22 of 31 (71.0%)** down to **10 of 31 (32.3%)**, and reflected normal/piercing balls dropped to **3 of 31 (9.7%)**.
4. **General 200-ask Baseten `elephant-1` replay (`node scripts/replay-asks.mjs` on `2026-11-19T01-43-07` Woody vs John and `2026-11-19T02-09-04` Dennis vs John, `--n 200`):**
   - `200 asks of 569 recorded; 0 failed; same pick in 132 of 200 (66%)`.
   - Offering `special_teleport_Uj` on downed enemies and replacing `"so this would miss now"` with `open_ticks` shifted **27 passive `wait` picks** into active moves (`12 -> close_distance`, `9 -> special_teleport_Uj`, `6 -> run_in`).
5. **Outcome scorer check (`node C:/LF2-Remastered/neon-plan/argon/score_outcomes.mjs --prefix 2026-11-`):**
   - Processed **135,196 November asks** in 12 seconds: **91,368 (67.6%)** executed their chosen action, while **43,828 (32.4%)** were superseded or overridden before an attack frame started; flagged **259** force-field casts, **2,647** standing-field asks, **7,042** incoming-ball asks, **2,232** ground-fire asks, **1,006** drinking asks, and **25,083** Laya-uncertain asks.

### Planned in `neon-plan/argon/PLAN.md` but Not Run Tonight (Per Laptop & Game Window Limits)
- **Step 5 & Step 6 full training run:** Building the 500-pair Counterfactual Test Suite dataset and running outcome-weighted student training on Colab.
- **Step 7 reflex hand-over and local GPU timing:** Timing `LiquidAI/d1-2B` and `LFM2.5-Encoder-350M` on the RTX 4050 and moving `fire_step`, `lane_dodge`, `block_thrown`, `block_swing`, `grab_dizzy`, and `stopsBall`/`dodgesBall` to the model behind an `answerTicks` safety gate (requires live game testing, and Neon has the single game window tonight).

---

## 4. Where I Disagree With Neon and With the Main Assistant

1. **Against Neon’s "Stage B: online live-game training every 50–100 games" (`neon-review-2026-11-21.md:208-210`):**
   - Because LF2 Remastered stops its frame loop if the window is covered and runs in real time at 30 ticks/s, 50 to 100 live games take **1.5 to 2.5 hours per single training step**. Doing online live-game training right now would stall progress for days when **1,584 logged games (283,833 asks)** are already sitting on disk ready for offline outcome scoring + paired counterfactual testing in minutes.
2. **Against Neon’s interpretation of the 394 unaffordable teacher picks and the decision-tree test (`neon-review-2026-11-21.md:112, 120`):**
   - Neon treated all 394 unaffordable picks in `drex-1111` as teacher stupidity, missing that in **64.2% (253/394)** of them the teacher’s text explicitly said MP would refill in **15 ticks (0.5 s) or less**, or during walk-in (`47` rows, including row 0 of `train.jsonl`).
   - Neon also cited `rules_vs_student.py` (71.5% / 74.9% GBDT vs 79.8% / 82.3% student) without noticing that `rules_vs_student.py:40-52` extracted regex features from the **teacher’s unstripped cheat text** (`You are N short`, `Damage is N`, `would miss`, `stops the coming ball`) that the student never sees at test time.
3. **Against the main assistant’s claim that removing `inlineDanger` needs no new fields on incoming balls:**
   - The main assistant proposed simply deleting `inlineDanger` and keeping raw ball classes. As shown in Section 2C, `state.danger` (`arena.mjs:879-884`) did **not** include the incoming ball’s arrival time (`arrives_in_ticks`) or speed, and `student.mjs:19-21` stripped our own moves’ ball classes. Without adding `arrives_in_ticks` to `state.danger` and un-stripping `ballClassText` in `student.mjs`, the model cannot tell whether a ball arrives before or after our move’s startup.
4. **Against handing over fast defensive reflexes (`block_swing`, `block_thrown`, `lane_dodge`) without a reply-time gate and without menu options for depth-stepping:**
   - First, `dodge_up` and `dodge_down` are currently reflex-only actions (`actions.mjs:847-850`) and are **not offered on `buildOptions`’s action menu**! If you turn off `lane_dodge` and `fire_step` without adding `dodge_up` / `dodge_down` to `buildOptions`, the model literally has no option key to step off a star’s line or out of ground fire.
   - Second, an enemy punch lands in 3–5 ticks (0.10–0.17 s), while remote `elephant-1` takes ~8 ticks (255 ms) to answer. Handing over `block_swing` and `block_thrown` must be gated by `ticks_until_hit > answerTicks + 2` (and `dodge_up`/`dodge_down` added to the menu) so the bot does not eat every fast punch while waiting for a reply.

---

## 5. What I Was Unsure About, Skipped, or Found Broken and Left Unfixed

1. **Four broken assertions in `scripts/check-{options,dodge,motion}.mjs` on `main` (found, not edited so baseline scripts stay comparable):**
   - `scripts/check-options.mjs:56-65`: `swing.me.id` is missing (`me` has no `id` or `frame`), so `doing(me)` is `'unknown'` and `reflex blocks over 30 ticks` prints `0` instead of a finite block run.
   - `scripts/check-options.mjs:130-134`: `ball` has no `id` or `frame`, so `ballSpent(ball)` drops it from `state.danger` and only the force field prints.
   - `scripts/check-dodge.mjs:29-31`: `at(400)` twice in a row prints `-c` on the second read because `createItemMotion` (`src/state/arena.mjs:221`) treats `ownRange === wasRange && lastMove >= 0` (`0 >= 0`) as `closing: true`.
   - `scripts/check-motion.mjs:229-235`: `teleport` on standing frame `2` prints `wait press press` against `(expect wait wait press)` because `comboReady` (`src/executor/actions.mjs:629-632`) taps a depth key on frame `2` to step onto frame `0`.
2. **Remaining 7 `special_blastpush` picks during John’s force-field cast replay:**
   - While our force-field cast danger row cut `elephant-1`’s reflected normal/piercing ball picks down to 3/31 (9.7%), `elephant-1` still picked `special_blastpush` (a 150-MP ball-breaker that is cancelled by the field rather than reflected) in 7 of 31 asks when John was 56–110 px away and the field was 6–10 ticks from appearing. Teaching the student via outcome scoring (`score_outcomes.mjs`, where `blastpush` into a cast/field loses 6.0 net HP and wastes 107.4 MP) and counterfactual pairs (`PL [... omitted end of long line]
3. **Skipped per hard limits:**
   - Did not start the game window, run local training, download new models (`d1-2B`, `LFM2.5-Encoder-350M`), or edit `local-model-bench` files in place.

⚠ 1 tool call failed during the run — reported, not judged:
  read_file: file does not exist


[exited with code 0]
