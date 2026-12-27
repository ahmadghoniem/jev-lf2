model: gemini-4-neon-high (agy) · conversation: 9c7f0e25-253d-4a24-ac0a-a03adefcc850
Waiting for the GPU sweep of the 12-12 (`t8-eval160-bf16`) and 12-19 (`t9-step360-bf16`) models to finish before completing Step 1 of the analysis.
Running the 45-second GPU probe on `t8-eval160-bf16` and `t9-step360-bf16` (MP/HP curves, confidence margins, option-order invariance, and off-camera room_behind sweep). Will continue as soon as it finishes.
# Review: How to Repair This Training Without Starting Over

All analysis scripts were written and run in `$env:TEMP\neon-review` (leaving `C:/LF2-Remastered/jev-harness` untouched). Step 1 was completed and saved to `step1-own-analysis.md` before reading `F64–F66`, [gaps.body.html](file:///C:/LF2-Remastered/jev-harness/scratch/pages-1227/gaps.body.html), or `scratch/gaps-1227/*.json`.

---

## Part 1: Independent Analysis (Questions 1–6 + Open Items)

### Q1. Why did the 12-12 training (`t8`) draw a price almost perfectly and the 12-19 one (`t9`) not?

**What we proved directly on the two models** (command: `gpu_probe_laser.py` on [t8-eval160-bf16](file:///C:/LF2-Remastered/jev-harness/training/train/models/t8-eval160-bf16) and [t9-step360-bf16](file:///C:/LF2-Remastered/jev-harness/training/train/models/t9-step360-bf16), 2 calm real boards per move across 16–24 MP/HP points):

- **PROVEN — `t8` learned a general comparison (`MP >= price`); `t9` learned narrow peaks plus last-two-digit shortcuts:**
  - **Firen's explosion (300 MP, 0 pairs in `data-t8` vs 11 pairs in `data-t9`):** `t8` generalized **zero-shot** with zero explosion MP pairs — `0/2` picks and mean probability `0.005–0.042` (margin `-4.69` to `-2.43`) from `0–295` MP, jumping at `305` MP (`p = 0.396`, margin `+0.28`) and staying flat through `425` (`p = 0.439`). By contrast, `t9` (despite having 11 pairs, 7 with good MP `325`) showed hidden probability bumps below 300 at `125` (`p = 0.131`, margin `-1.19`) and `225` (`p = 0.100`, margin `-1.47`) — matching the `25` tail of `325` — while dipping at `275` (`p = 0.030`, near its bad examples `273–274`).
  - **Henry's super arrow (200 MP):** `t8` jumped at `195 -> 205` (`p: 0.015 -> 0.170`) and stayed flat (`0.22–0.33`) through `475`. `t9` peaked at `205–225` (`0.251–0.241`), then fell steadily (`250: 0.121`, `275: 0.097`, bump at `325: 0.149` matching `25`, `400: 0.092`, `475: 0.057`).
  - **John's heal (350 MP):** `t8` stayed flat `0.007–0.019` below 350, jumped at `355` (`0.142`), and stayed level (`0.11–0.18`) through `475`. `t9` peaked at `355–376` (`0.473–0.528`, matching its 11 good boards at `375–376`), then collapsed to `0.118` at `425` before rebounding to `0.163` at `475` (matching `75`).
- **PROVEN — Tokenization is why last-two-digit shortcuts exist** (command: `analyze_3.py` on `t9` tokenizer): UltraBERT splits every integer `0..500` **digit by digit** (`75 -> ['7','5']`, `175 -> ['1','7','5']`, `375 -> ['3','7','5']`; 10 one-digit, 90 two-digit, 401 three-digit). Comparing `MP` in the state against `MP cost` hundreds of tokens away across 8 global layers is a multi-token comparison; when training pairs cluster on `324/325` vs `375/376`, matching the last two digits is an easier shortcut than reading the hundreds digit first.

**Assessment of the 5 candidate causes** (commands: `analyze_1.py`, `analyze_3.py`, `analyze_q1.py`, `git diff harness-1212 d1a240a -- training/train/`):

| Candidate | Status | Proven / Guess | Can it be tested without a training? |
|---|---|---|---|
| **1. Learning rate `8e-6` vs `1e-5`** | **Strongest log signal.** In `t8` (`1e-5`), `mp_unaffordable_special` dev `joint_pass` broke out early (`0.270` at step 40, `0.919` at 80, `1.000` at 120) while LR was still high (`9.3e-6 -> 8.2e-6`). In `t9` (`8e-6`), it stayed stuck at **`0.000` through step 120**, only started moving at step 160 (`0.515`), and didn't reach `1.000` until step 280 — when cosine decay had already cut LR to `1.72e-6` (21% of peak). Even at step 360, `t9`'s flip loss (`0.381`) had barely reached `t8`'s step 160 (`0.398`). | Timing in logs **PROVEN**; causal share vs other changes **GUESS** | **Needs a training** (a short 160-step run is enough). |
| **2. Fewer pairs per move & `then_*` dilution** | Total MP share was the same (`288/2705 = 10.6%` in `t8` vs `264/2502 = 10.6%` in `t9`), **but** `t9` spent **71 of 264 pairs (27.0%)** on `then_*` follow-up rounds (short 2–4 option menus, low prices 50–100), cutting standing `special_*` pairs by **33%** (`288 -> 193`). High-price mentions fell sharply: price 150 (`198 -> 76`), price 200 (`66 -> 22`, 3× fewer), price 350 (`93 -> 36`, 2.6× fewer); `special_super_arrow` dropped `43 -> 10`. Pairs sharing the same last two digits (which force reading the hundreds digit) dropped `5 -> 1`. | Data counts **PROVEN**; causal share **GUESS** | **Needs a training.** |
| **3. Options read in alphabetical order (`vela3_encoder.py:185`)** | **Split into two effects:** (a) *At inference time:* **PROVEN NOT THE CAUSE** — evaluating `t8-eval160` with sorted options made John's heal curve even cleaner (`0.0026–0.0045` below 350; `0.102–0.151` above). (b) *At training time:* **PROVEN CODE BUG** — `opts = sorted(...)` inside [vela3_encoder.py](file:///C:/LF2-Remastered/jev-harness/training/train/vela3_encoder.py#L179-L185) silently defeated `random.shuffle(names)` in [train.py](file:///C:/LF2-Remastered/jev-harness/training/train/train.py#L406) and `flip_recs`, pinning every `special_*` to the same late slot on every single training step and removing position shuffling. | Inference effect **PROVEN negative**; training-time effect **GUESS** | Inference: **tested now (done)**. Training effect: **needs a training.** |
| **4. Other families** | `t9` grew from 28 to 33 families (adding `invisible_filter_off` 147, `landing_dash_edge` 60, `field_punishes_walk_in` 39, `landing_dash_into_hit` 36, `landing_roll_shot` 10). `t9`'s flip loss stayed `0.15–0.45` higher through steps 40–200 (`0.76–0.87` vs `0.40–0.71`), competing for gradient budget during the high-LR window. (Note: `t9` Fact School also moved from 4 to 6 options, explaining its lower step-0 `facts_test` top-1: `0.2745` vs `0.4266`.) | Data & loss diff **PROVEN**; causal share **GUESS** | **Needs a training.** |
| **5. Step taken (160 vs 360)** | **PROVEN NOT THE CAUSE** from [log.jsonl](file:///C:/LF2-Remastered/jev-harness/training/train/models/t9-step360-bf16/log.jsonl): `t8` already passed 100% `joint_pass` by step 120 and improved unpaid blunders steadily from `93/3660` (step 160) down to `25/3660` (step 360). `t9` oscillated wildly (`667/3257` at 120, `90` at 200, **`764/3257` at 280**, `93` at 360). | **PROVEN** from logs (individual intermediate `t9` checkpoints are not on disk to sweep) | **Already testable from logs** (and full sweep if checkpoints were kept). |

**What to set for the next run:**
1. Restore `--lr 1e-5` (warmup `20`, cosine `min_lr_ratio 0.1`, `360` steps) — the proven LR that formed the arithmetic comparator before step 120.
2. **Fix the option-shuffle bug:** shuffle options during training (`train=True`) while keeping deterministic alphabetical sorting at eval and serve (`train=False`). Because we just proved `t8` (trained shuffled) is *even cleaner* when evaluated sorted, this gives both training-time regularization and serve-time order-invariance with zero server change.
3. Keep `then_*` follow-up MP pairs capped separately (e.g., ~25–30 total instead of 97 in `draft`) so standing `special_*` pairs aren't diluted.

---

### Q2. Exact pair values for one price (John's heal 350 MP, Louis's transform < 150 HP) & using confidence

**Why the draft's 50-MP slicing (`build-flips-projectiles.mjs`) is still "drawing a line by dots":**
In [scratch/gaps-1227/draft](file:///C:/LF2-Remastered/jev-harness/scratch/gaps-1227/draft), `louis_armour_hp` uses **57 training pairs** (14 of them stacked at `bad_hp = 500`), and `mp_unaffordable_special` balloons to **408 pairs** (including `97` `then_*` pairs). Worse, slicing independently on the low and high sides still lets `bad` and `good` have different last two digits (`draft` John heal has only 1 pair where `bad % 100 == good % 100`, `analyze_2.py`).

**The structural design (few dots, maximum information):**
Because numbers are read digit by digit, a threshold like `350` or `150` needs only three kinds of pairs:
1. **Tight same-hundreds boundary pairs** (same first digit, opposite sides of the tens digit — teaches tens-digit comparison when hundreds match).
2. **Same-last-two-digits hundreds contrasts** (`bad % 100 == good % 100`, e.g., `175` vs `375`, `325` vs `425` — makes any last-two-digit shortcut get **0% accuracy** and forces the model to read the hundreds digit and token length).
3. **High-plateau and 1-digit anchors** (`x00` vs `400`/`500`, 1-digit vs 3-digit — keeps the curve flat up to 500 and flat down to 0).

*(Constraint check — [training/AGENTS.md](file:///C:/LF2-Remastered/jev-harness/training/AGENTS.md) rule 2: every value must come from real games and sit at least 25 MP / 5 HP from the limit. Where an exact same-tail value wasn't observed in the same run, either match within `±2` of the target tail or draw the partner value from another train-split game of the same fighter.)*

#### Exact pair list: John's heal (`350` MP; margin 25 MP -> bad `<= 325`, good `>= 375`) — **14 pairs**

| # | Bad MP -> Good MP | Role / Reason |
|---|---|---|
| 1 | `325 -> 375` | Tightest legal boundary (`±25` from 350), same hundreds digit (`3`); teaches `32x < 350 < 37x`. |
| 2 | `312 -> 388` | Second same-hundreds (`3xx`) boundary with non-`25/75` digits so it doesn't memorize `25/75`. |
| 3 | `275 -> 375` | Same tail `75`, hundreds `2 < 3`: directly kills the `x75 = good` shortcut. |
| 4 | `175 -> 375` | Same tail `75`, hundreds `1 < 3`: directly targets `175`. |
| 5 | `75 -> 375` | Same tail `75`, **2-digit vs 3-digit**: directly kills the `75` leak (176 of 317 live mistakes were in 75–99). |
| 6 | `325 -> 425` | Same tail `25`, hundreds `3 < 4`: proves `x25` *is* affordable at `425`, fixing the `400–425` plateau drop. |
| 7 | `225 -> 425` | Same tail `25`, hundreds `2 < 4`. |
| 8 | `125 -> 425` | Same tail `25`, hundreds `1 < 4`. |
| 9 | `25 -> 425` | Same tail `25`, **2-digit vs 3-digit**. |
| 10 | `190 -> 490` | Same tail `90` (non-25/75) + high-end `490` plateau anchor. |
| 11 | `260 -> 460` | Same tail `60` (non-25/75) + `460` plateau anchor. |
| 12 | `8 -> 408` | **1-digit vs 3-digit**, same ones digit `8`: prevents a 1-digit blind spot at `0–9` MP. |
| 13 | `200 -> 400` | Same tail `00`: teaches round hundreds (`200 < 350 < 400`) and lifts the `400` dip (`p = 0.12` in `t9`). |
| 14 | `300 -> 500` | Same tail `00`: anchors full MP bar `500` (where `t9` dropped to `p = 0.14`, 2/41 heals in play). |

*(Wait: 14 pairs — **1 fewer** than the draft's 15, yet every hundreds digit `0/1/2/3` below and `3/4/5` above is covered and 12 of 14 pairs share exact last two digits!)*

#### Exact pair list: Louis's transform (`< 150` HP; margin 5 HP -> good `<= 145`, bad `>= 155`) — **16 pairs** (down from 57 in `draft`!)

*(Note: direction is reversed — **low HP works**, **high HP fails**.)*

| # | Good HP -> Bad HP | Role / Reason |
|---|---|---|
| 1 | `145 -> 155` | Tightest legal boundary (`±5` from 150), same hundreds digit (`1`); sets the exact cutoff. |
| 2 | `140 -> 160` | Round-tens same-hundreds (`1xx`) boundary. |
| 3 | `120 -> 180` | Mid-`1xx` tens contrast (`2 < 5 < 8`). |
| 4 | `105 -> 195` | Wide `1xx` tens contrast (`0 < 5 < 9`). |
| 5 | `145 -> 245` | Same tail `45`, hundreds `1` vs `2` (kills last-two-digit shortcut). |
| 6 | `145 -> 345` | Same tail `45`, hundreds `1` vs `3`. |
| 7 | `145 -> 445` | Same tail `45`, hundreds `1` vs `4`. |
| 8 | `125 -> 225` | Same tail `25`, hundreds `1` vs `2`. |
| 9 | `125 -> 325` | Same tail `25`, hundreds `1` vs `3`. |
| 10 | `125 -> 425` | Same tail `25`, hundreds `1` vs `4`. |
| 11 | `100 -> 200` | Same tail `00`, hundreds `1` vs `2`. |
| 12 | `100 -> 300` | Same tail `00`, hundreds `1` vs `3`. |
| 13 | `100 -> 400` | Same tail `00`, hundreds `1` vs `4`. |
| 14 | `100 -> 500` | Same tail `00`, anchors full HP `500` (where Louis starts every round!). |
| 15 | `75 -> 275` | **2-digit vs 3-digit**, same tail `75` (covers realistic low-HP Louis `< 100` vs `2xx`). |
| 16 | `85 -> 385` | **2-digit vs 3-digit**, same tail `85` (covers `< 100` vs `3xx`; optionally add `65 -> 465` and `90 -> 190` for 18 pairs). |

*(Why 16–18 pairs instead of 57? `t8` drew a clean price step with 15 pairs; Louis's HP limit is the same 3-digit comparison, and with `16–18` structurally matched pairs + 8–12 dev pairs we cut 40 redundant pairs while covering every hundreds digit `0/1` good and `1/2/3/4/5` bad.)*

#### Can his confidence tell us where a pair is needed?
- **PROVEN YES as a diagnostic meter:** In `gpu_probe_laser.py`, argmax (top pick) said `0/2` everywhere below 300 MP on `t9` Firen explosion — looking "clean" — while probability and logit margin (how close the move's raw score is to the winning move's score) immediately exposed hidden bumps at `125` (`p = 0.131`, margin `-1.19`) and `225` (`p = 0.100`, margin `-1.47`) vs `25` (`p = 0.002`, margin `-5.58`). Confidence catches near-misses before they become blunders in live play.
- **PROVEN NO as a way to omit pairs in a fresh training run (survivorship bias):** Every run starts fresh from base `vela3-fast`, not from `t9`. Dropping pairs where `t9` happened to look confident leaves holes for the new model (confirmed by `rulings.md` 12-27).
- **Right way to use confidence:** (1) Place training pairs *structurally* (boundary + same-tail hundreds + extremes, as above); (2) log an MP/HP **confidence + margin sweep** at every eval step (`40, 80, 120, ...`) during training so we can watch the step function form and pick the cleanest checkpoint; (3) use `t9`'s worst confidence bumps as mandatory checking points in dev.

---

### Q3. Enemy on the floor: `lying_filter_off` (299 pairs) — cut, keep, or change?

**What we proved:**
- **Zero live menu exposure** (`analyze_runs2.py`, 208 live `t9` runs since 12-19): in `6,722` enemy-on-floor asks with no danger, basic attacks appeared on the menu **0 times** (`targetDown` in [src/state/options.mjs](file:///C:/LF2-Remastered/jev-harness/src/state/options.mjs#L107-L111) hides all melee and ranged attacks that arrive before `hittable_in_ticks`).
- **Hidden distortion inside [train.py](file:///C:/LF2-Remastered/jev-harness/training/train/train.py#L618-L621):** Because all `299/299` `lying_filter_off` pairs are same-board edits (`boards.A == boards.B`), `flip_loss` applies `0.1 * ((log_softmax(bad[keep]) - log_softmax(good[keep]).detach()) ** 2).mean()`. On board A (enemy **standing** `0–90` px away, median `43` px), `defend` sits high among the kept options (`keep`). That term literally trains the model to copy standing-at-43-px `defend` probabilities onto a knocked-down enemy!
- **Menu/pressure imbalance (`analyze_6.py`):** `lying_filter_off` is `299/2839` (**10.5%**) of the entire draft training set, accounts for **`202/359` (56.3%)** of all pairs that raise `punch`, and doesn't even rule out `dash_attack`, `run_attack`, or `jump_attack` (all kept in `299/299` pairs).

**Recommendation: Cut sharply (`299 -> 25–30` train / `10` dev) AND turn off the `keep` distribution transfer term on `lying_filter_off` (or make it `bad_only` without `keep` transfer).**
- **Why not 0?** `rulings.md` requires *"every lesson in Fact School and in the pairs"* (Fact School has `lying_unhittable`, `rising_unhittable`, `loop_hit_lying`), and the owner specifically said *"I'm not looking to drop attack out. I'm looking to de-emphasize it."*
- **Why ~25–30 (1% of train) + no `keep` transfer?** Cutting 270 pairs eliminates the massive `punch`/floor distortion while keeping a light signal (~1% of training) that de-emphasizes attacking a downed enemy if `targetDown` ever leaves a slow move on the menu — and removing the `keep` transfer stops standing-at-43-px block probabilities from leaking onto floor boards. *(Fix for `train.py`: add an explicit `skip_keep_kl` flag or skip the `0.1 * (keep_bad - keep_good)^2` term whenever `bad_only` is set or `family == "lying_filter_off"`.)*

---

### Q4. Broken guard: `our_guard_broken` (177 kept / 473 built) — make lower-only?

**PROVEN TRAP in [select_flips.py](file:///C:/LF2-Remastered/jev-harness/training/train/select_flips.py#L139-L220) (`analyze_6.py`):**
Right now in `draft`, only **two** families raise `defend`: `our_guard_broken` (`473` built -> `177` kept) and `unblockable_incoming` (`267` built -> `50` kept), totaling `227/2839` (`8.0%`, capped by `BLOCK_PERCENT = 8`).
If you naively flip `our_guard_broken` to `bad_only: true` without changing caps:
1. `our_guard_broken` stops counting toward `teaches_block`, so **all `473` pairs enter train**! `lowers_block_only` explodes from `40` (`own_ball`) to **`513`** (`40 + 473` = **15.3%** of train pushing `defend` down with no positive side!), risking crushing useful blocks.
2. `non_block` grows from `2,612` to `3,085`, raising the `8%` block-raising limit from `227` to **`268`** — so **all `267` `unblockable_incoming` pairs** now flood in! Total block-raising pairs would **INCREASE from `227` to `267`**, and **100%** of them would be melee swings (`unblockable_incoming` has **`0/50` incoming shots**, `analyze_5.py`), leaving **ZERO** pairs in the entire training set that raise `defend` against an incoming blockable shot!

**SECOND PROVEN FAULT (`analyze_6.py`):** On `our_guard_broken`'s current good boards (`n = 177`), **`20` pairs (`11.3%`)** only have an **off-line** ball in `danger` (`line_gap > 16`, cannot hit us; e.g., `2026-11-14T21-04-19/108` has `line_gap: 21`), and `9` more have no `danger` and enemy `dist > 120`.

**Recommendation: YES, make `our_guard_broken` `bad_only`, WITH three coordinated fixes:**
1. **Cap `our_guard_broken` at `40–50` train / `15` dev** (not 473!) and filter out off-line danger (`line_gap <= 16`). `guard_state: "broken"` is a single state tag; `t9` already has `0/1,434` live errors (`analyze_runs2.py`) and `0/74` val errors, and a single tag takes ~15–40 pairs.
2. **Lower `BLOCK_PERCENT` from `8%` to `3.5–4%`** (or cap `unblockable_incoming` at `50–60` train pairs) so `unblockable_incoming` does not backfill from `50` to `267`.
3. **Preserve useful shot-blocking:** Either keep **`own_ball`'s clean hostile-shot good board 2-way** (~30–40 pairs where the good board has a real hostile on-line ball arriving, `analyze_5.py`), OR keep ~25 clean on-line-shot `our_guard_broken` pairs 2-way. With `~55` melee-block (`unblockable_incoming`) + `~35` shot-block (`own_ball` 2-way), total block-raising drops by **60%** (`227 -> ~90`, `~3.5%` of train) while keeping both melee and projectile blocking alive, and `lowers_block_only` stays modest (`~45` instead of `513`).

---

### Q5. Off camera: lower `run_out` at any distance (`room_behind`), or only near the wall?

**PROVEN from 208 live `t9` games (`analyze_runs2.py`, `5,142` off-camera asks):**
- Overall off-camera (`on_screen: false`): `run_out` = **`1,526/5,142` (`29.7%`)**, attacks = `1,898` (`36.9%`), close in = `1,040` (`20.2%`), defend = `592` (`11.5%`).
- By `room_behind` (space behind the fighter):
  - Near the wall (`0–59`): **`42/387` (`10.9%`)** — only **2.8%** of all off-camera `run_out` picks!
  - Open stage (`60–199`): `159/509` (`31.2%`)
  - Mid stage (`200–499`): `434/1,233` (`35.2%`)
  - Wide open (`500+`): `891/3,013` (`29.6%`)
  - Combined `room_behind >= 60`: **`1,484/4,755` (`31.2%`)** — **97.2%** of all off-camera `run_out` picks!
- Notice also (`analyze_6.py`): in `draft`, `run_out` is lowered **114 times** (`61` `offscreen_no_attack` + `53` `run_out_at_edge`) and raised **0 times** anywhere!

**Recommendation:**
- **Lower `run_out` when `on_screen: false` (and no danger) across ALL `room_behind` values — NOT only near the wall.** Restricting it to near the wall leaves 97.2% of off-camera retreating untouched (`run_out_at_edge` already teaches the wall). Because [build-flips-offscreen.mjs](file:///C:/LF2-Remastered/jev-harness/training/build-flips-offscreen.mjs#L91) already excludes boards with `state.danger`, running away from a calm enemy who is already off-screen serves no tactical purpose and hurts watchability.
- **Guard against over-suppressing `run_out` globally:** Because `offscreen_close_in` (`50` `good_only` pairs) *already* pulls the model toward `close_in`/`close_distance`/`run_in` off-camera, include `run_out` in only ~30 of the 61 `offscreen_no_attack` pairs (all with `room_behind >= 60`, so we don't overlap `run_out_at_edge`), keeping total `run_out`-lowering pairs around ~80 instead of 114 and monitoring close-range `run_out` share on `val`.

---

### Open Item: `hold_fifth_punch` (21 pairs)

- **PROVEN in 208 live `t9` games (`analyze_holds.py`):** `t9` reached `punches_this_hold = 4` only **6 times total** (`3` throws, `2` `punch_held`, `1` `turn_into_held`), because at `punches = 0` he already throws immediately in `51/76` (`67.1%`) of holds.
- **Outcome data ([behaviour-stage.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/behaviour-stage.md#L112-L115)):** in 20 games, a 5th punch left the enemy losing **34 HP** in the next 60 ticks (about 2.0 s, 89 cases) vs **26 HP** after a throw (9 cases).
- **Recommendation: Take out the 21 `hold_fifth_punch` pairs.** *(Ruling note: this updates the 12-23 hold bullet in [rulings.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L110-L114), which the owner explicitly opened for our view; drop its matching hold-timer quiz question too to keep Fact School/pair parity.)*

---

### Q6. Expert Alternative Approach (With One Training Left)

With one real training left and active rulings ("Loop arm only, no head", "Patching only, no new add-ons", "Keep v7", "One training only"), the highest-leverage expert approach is **not** rewriting the model or prompt — it is **eliminating the blind leap** on the final run:

1. **Recommended Expert Approach — One 160-step diagnostic trial + in-training MP/HP margin sweeps (before the final 360-step run):**
   - **What it is:** Add a ~5-second MP/HP **confidence & margin sweep** (for John heal 350, Firen explosion 300, Henry super arrow 200, Louis transform 150 HP) inside `eval_all()` in `train.py` so every 40 steps logs the exact step-function curve (max `p` below price, min `p` above price, lag-100 correlation). Run **one 160-step trial on Qualia** (~15–20 min, no games, no download) testing `lr=1e-5` + train-time option shuffle + same-tail MP/HP pairs. Because `t8` reached `mp joint_pass = 1.000` by step 120, 160 steps proves *before* the final run whether the clean step function is restored!
   - **Cost:** ~15–20 min Qualia compute, ~40 lines of eval code in `train.py`.
   - **What we keep:** 100% of `vela3-fast`, loop `9,17,2`, prompt v7, Fact School, and existing builders.
   - **Risk / Ruling note:** Bends the **"One training only"** ruling ([rulings.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L137)) — needs the owner's go, though it produces no downloaded model and no games; it is a diagnostic pre-check that protects the one real training from failing the same way `t9` did.

2. **Alternative if the 160-step trial STILL shows digit-tail leaks (higher change, only as fallback):**
   - **Zero-padded 3-digit numbers (`075 of 500`, `040 of 500`)** so every hundreds/tens/ones digit sits at a fixed token offset, **OR** a **raw arithmetic calculator fact** (consistent with the 11-25 ruling *"a calculator in the model hand's is better than working those numbers out from the tokens"*, e.g., printing the numeric difference `mp_after` without verdicts).
   - **Why NOT do this first:** It changes the text format that `vela3-fast` was pretrained on and risks unknown regressions on the last run. Only touch number formatting if the 160-step trial with `lr=1e-5` + train-shuffle + same-tail pairs fails to reproduce `t8`'s clean curve.

---

## Part 2: Point-by-Point Comparison with F64–F66 and `gaps.body.html`

Commands run to verify F64–F66: `verify_f66.py`, `verify_f66_2.py`, `check_counts.py`, `analyze_6.py`, `analyze_runs2.py`.

### What I Confirm (independently verified)
1. **Last-two-digits reading in `t9` (F66):** **CONFIRMED.** Above the price in [digits-t9.json](file:///C:/LF2-Remastered/jev-harness/scratch/gaps-1227/digits-t9.json), lag-100 correlation is `+0.888` (`0.89`) for `special_heal_self` (with lag-50 `-0.830` — literal 100-MP sawtooth!) and `+0.876` (`0.88`) for `special_super_arrow` (`225: 0.29 -> 275: 0.07 -> 325: 0.21 -> 375: 0.06 -> 425: 0.19 -> 475: 0.04`). Across all 26 moves in [curves-t9.json](file:///C:/LF2-Remastered/jev-harness/scratch/gaps-1227/curves-t9.json), above-price mean lag-100 is `+0.646`, lag-50 `-0.086` (matches F66's `0.60 / -0.06` closely).
2. **`t8` drew high prices cleanly with ~15 bunched pairs (F66 corrects F64/F65):** **CONFIRMED.** Both my GPU sweep and [digits-t8b.json](file:///C:/LF2-Remastered/jev-harness/scratch/gaps-1227/digits-t8b.json) show `t8-eval160` flat at `0.01–0.02` below 350 (heal), 300 (explosion, **0 pairs!**), and 200 (super arrow), and level above them. Gaps between values were **not** the primary cause.
3. **Checking-pair pass rates in `log.jsonl` (F66):** **CONFIRMED (with metric clarification).** F66's `81% @ 160, 100% @ 200` (`t8`, `n=37`) and `45% @ 160, 36% @ 200, 79% @ 360` (`t9`, `n=33`) match the `pass` metric (`drop > 0.05`) in `log.jsonl` (`verify_f66.py`). *(Note: `joint_pass` was `1.000` for `t8` from step 120 onward, and `0.515 -> 0.849 -> 0.970` for `t9`.)*
4. **Off-camera `run_out` is worst away from the wall (F64, `gaps.body.html` §7):** **CONFIRMED.** My count across 208 `t9` runs gives `10.9%` (`42/387`) at `room_behind < 60` vs `31.2%` (`1,484/4,755`) at `>= 60` — virtually identical to `gaps.body.html`'s `11%` vs `30–34%`.
5. **Broken guard: no pair teaches jump attack; frames 112–114 read no keys (F66, `gaps.body.html` §10):** **CONFIRMED.** Also confirmed `our_guard_broken` is `177/227` draft block-raising pairs (`145/200` in `data-t9`).
6. **`hold_fifth_punch` (F64, F65, `gaps.body.html` §11):** **CONFIRMED.** Agree with removing the 21 pairs.
7. **Survivorship bias — keep covering where he already behaves (`gaps.body.html` §4):** **CONFIRMED.**

### What I Doubt or Correct
1. **F66 overstates `t8`'s perfection on low-price moves:** Checking [digits-t8.json](file:///C:/LF2-Remastered/jev-harness/scratch/gaps-1227/digits-t8.json) shows `t8` was **NOT** flat below price for low-cost moves: `special_ice_blast` (100 MP, 14 multi-move pairs) hit **`0.224` at 0 MP** and `0.18` at 25 MP; **`special_sword_wave` (75 MP, only 2 pairs in `data-t8`) hit `0.144` at 0 MP and `0.176` at 10 MP** (not mentioned in F66). On both of those moves, `t9` (`0.00–0.01` below price) was much cleaner because `data-t9` gave `sword_wave` 12 pairs instead of 2. **Lesson:** every priced move still needs a minimal floor of pairs (~10–14); zero-shot generalization worked for high-price `explosion` (300) because 150/200/350 had heavy coverage, not for `sword_wave` (75) with only 2 pairs.
2. **F66 / `gaps.body.html` §11 misses the `select_flips.py` backfire on making `our_guard_broken` lower-only:** Recommending *"2. Broken-guard pairs: stop praising block? I recommend yes"* without also capping `our_guard_broken` and lowering `BLOCK_PERCENT` causes `our_guard_broken` to balloon from `177 -> 473` `bad_only` pairs (`lowers_block_only` `40 -> 513`) AND causes `unblockable_incoming` to backfill from `50 -> 267`, **increasing** block-raising pairs from `227` to `267` while dropping projectile-block raising to **0**.
3. **F65's floor-block sweep (`sweep2.py`) has a confound, and F65 missed the `train.py` loss mechanism:**
   - In [sweep2.py](file:///C:/LF2-Remastered/jev-harness/scratch/gaps-1227/sweep2.py#L58), changing `doing='standing'` left the **attack-stripped floor menu** intact (`o` unchanged), so the model saw a standing enemy with no attacks on the menu — making blocking `70/90` partly a menu artifact rather than proving "nothing triggers it."
   - F65 says *"Every attack is ruled out there (`lying_filter_off`, 295 pairs)"* — inaccurate: `dash_attack`, `run_attack`, and `jump_attack` are kept on all `299/299` draft pairs.
   - More importantly, F65 missed [train.py:621](file:///C:/LF2-Remastered/jev-harness/training/train/train.py#L621): `0.1 * ((keep_bad - keep_good)**2).mean()` explicitly copies standing-at-43-px `defend` preference onto `knocked_down` boards across 299 pairs.
4. **F66 missed that `vela3_encoder.py`'s alphabetical sort silently killed training-time option shuffling:** F66 listed *"options are now read in alphabetical order"* as an undifferentiated candidate. We separated it: inference-time sorting is harmless (`t8` sorted is even cleaner), whereas **training-time sorting defeated `random.shuffle(names)`** in `train.py`.
5. **Minor count note in F66:** `data-t9` `mp_unaffordable_special` covers **45** distinct `ruled_out` move names (not 46; `check_counts.py`), and `draft` `own_field_shot` currently has `12 train / 0 dev` (which will be fixed when rebuilt on the updated `training/split-final.json` with 3 John games moved to dev).

### What I Would Do Differently from F64–F66
1. **Replace 50-MP slicing (`MP_SLICE = 50`) with same-tail structural pair placement** (14 pairs for heal, 16–18 for Louis instead of 57, and ~10–14 per move for other specials) — directly implementing the owner's "few well-placed dots" instead of slicing every 50 MP/HP.
2. **Fix the two trainer bugs we found** (`vela3_encoder.py` killing train-time option shuffle; `train.py:621` copying `keep` probabilities on `bad_only` and `lying_filter_off`).
3. **Coordinate `our_guard_broken` `bad_only` with `select_flips.py` caps + projectile-block retention** (see Q4 above).
4. **Run one 160-step Qualia diagnostic trial with live MP/HP margin sweeps** before launching the one real 360-step run and 80 games.

---

## Part 3: Draft Plan (10 Changes, Best First)

| # | Change | Expected Effect | Risk | How We See It Worked |
|---|---|---|---|---|
| **1** | **Restore `--lr 1e-5` in [run.sh](file:///C:/LF2-Remastered/jev-harness/training/train/run.sh#L89)** (keep warmup 20, cosine `min_lr_ratio 0.1`, 360 steps). | Restores `t8`'s early circuit formation (`mp` breaking out by step 80–120 while LR is still high) instead of stalling until step 160–280. | Slightly higher variance on probes/val early; checkpoint selection (`pick_reason.py`) + `--keep-evals` mitigates it. | `mp_unaffordable_special` dev `joint_pass >= 0.90` and `pass >= 0.70` by step 120–160 (vs `0.00`/`0.03` in `t9`). |
| **2** | **Shuffle options at train time, sort alphabetically at eval/serve** (`encode(..., sort_opts=not train)` in [vela3_encoder.py](file:///C:/LF2-Remastered/jev-harness/training/train/vela3_encoder.py#L185) / [train.py](file:///C:/LF2-Remastered/jev-harness/training/train/train.py#L406)). | Restores `t8`'s positional regularization during training while keeping 100% order-invariance in live play (zero server change). | Very low: we already proved `t8` (trained shuffled) is cleaner when evaluated sorted. | Order-invariance stays `100.0%` on `slice-report.md`; faster drop in `flip` train loss across steps 40–160. |
| **3** | **Replace 50-unit MP/HP slicing with same-tail structural pair placement** in [build-flips-projectiles.mjs](file:///C:/LF2-Remastered/jev-harness/training/build-flips-projectiles.mjs#L712-L717) and [build-flips.mjs](file:///C:/LF2-Remastered/jev-harness/training/build-flips.mjs#L1593-L1615): ~14 pairs for John heal (table in Q2), 16–18 for Louis transform (down from 57), ~10–14 per other special, and cap `then_*` follow-ups to ~25–30 total (down from 97). | Kills last-two-digit shortcuts (`r100` drops near 0), restores flat plateau up to 500 MP/HP, cuts ~110 redundant pairs (`louis_armour_hp` -40, `then_*` -70), and prevents low-cost moves (`ice_blast`, `sword_wave`) from being starved. | Harder to find exact same-tail observed values inside one single run; allow `±2` tail tolerance or cross-run train-split donor values (still 100% real-game values). | `digits` sweep on trained model: max `p < 0.03` everywhere below price, above-price lag-100 `|r100| < 0.25`, plateau at 400–500 within ~30% of peak; unpaid specials `< 1%` on `val + val_prior` and `< 2%` in live games. |
| **4** | **Make `our_guard_broken` `bad_only`, cap at `45` train / `15` dev, filter `line_gap <= 16`, lower `BLOCK_PERCENT` to `4%`, and keep `own_ball` (~35–40 pairs) 2-way on clean on-line hostile shots.** | Cuts block-raising from `227 (8.0%)` to `~90–100 (3.5%)`, avoids the `473`-pair `lowers_block_only` explosion and `267`-pair `unblockable_incoming` backfill, removes `11%` off-line-danger noise, and preserves both melee and shot blocking. | Changing `own_ball` to 2-way slightly raises blocking against real incoming shots (intended); monitor `block_top_groups` in scenario eval. | `our_guard_broken` stays `0` mistakes on val and live play; `block_top_groups` stays low (`<= 2`); floor-blocking drops well below `t9`'s `35%`; live block rate against real incoming shots holds. |
| **5** | **Cut `lying_filter_off` from `299` to `30` train / `10` dev, and disable the `0.1 * (keep_bad - keep_good)^2` term in [train.py](file:///C:/LF2-Remastered/jev-harness/training/train/train.py#L621) on `lying_filter_off` and `bad_only` pairs.** | Reclaims 269 training slots (9.5% of train), stops copying standing-at-43-px block probabilities onto floor boards, cuts excess `punch` raising (`202 -> ~20`), while keeping light attack de-emphasis + Fact School parity. | Slight chance of attacking a downed enemy if `targetDown` ever lets a slow move through; 30 pairs + Fact School still cover it. | Enemy-on-floor blocking drops sharply below `35%` (`1,890/5,416` in `t9`); `lying_filter_off` dev `joint_pass >= 0.85`. |
| **6** | **Add an in-training MP/HP confidence & margin sweep to `eval_all()` in [train.py](file:///C:/LF2-Remastered/jev-harness/training/train/train.py#L1340) + run ONE 160-step Qualia diagnostic trial** (pending owner go — bends "one training only"). | Proves within ~15–20 min (before spending the final 360-step run and 80 games) that Changes 1–3 restore `t8`'s clean step function on heal, explosion, super arrow, and Louis transform. | ~15–20 min Qualia credits; requires owner approval to run a pre-check trial. | Logged step-120/160 sweep shows sharp step at price, `< 0.03` max `p` below price, and flat plateau through 500 before committing the full 360-step run. |
| **7** | **Keep `run_out` lowered in `offscreen_no_attack` across open-stage `room_behind >= 60` (~30 of 61 pairs) while keeping all 50 `offscreen_close_in` (`good_only`) pairs.** | Directly fixes the 97.2% of off-camera retreating that happens away from the wall without double-counting `run_out_at_edge` or over-suppressing `run_out` globally (`~83` total lowering pairs vs `114`). | Could still slightly reduce close-range `run_out` if `run_out` has 0 raising pairs; check close-range `val` share. | Live off-camera `run_out` drops from `29.7%` (`1,526/5,142`) to `< 5%`; close-range `run_out` on `val` (`0–199` px) stays near `4–7%`. |
| **8** | **Remove `hold_fifth_punch` (21 pairs) from `KEEP` in [select_flips.py](file:///C:/LF2-Remastered/jev-harness/training/train/select_flips.py#L76)** (move to `DROPPED_BY_RULING`, and retire its matching Fact School hold-timer item). | Removes 21 pairs whose "wrong" move outperformed the alternative (`34` vs `26` HP in 60 ticks / 2.0 s) and occurred only 6 times in 208 games. | Updates the 12-23 hold-timer ruling (needs owner go). | Clean build passing `check-data.py`; no regression in hold outcomes in live games. |
| **9** | **Fix `ball_overlap_miss` (`259` pairs in `draft`) to `bad_only` (or cut its count)** — *bonus draft cleanup spotted in `analyze_6.py` & `behaviour-stage.md`*. | `ball_overlap_miss` is currently the #1 source of raising `special_energy_ball` (`115/367`), `shoot` (`85/151`), and `special_sword_wave` (`53/158`) at point-blank `20–39` px — where `t9` shot 15% of the time and lost 42 HP vs 4 dealt (`F65`). Making it `bad_only` stops praising point-blank shots. | Check that shots at safe range (`120+`) don't drop; `normal_ball_into_reflecting_strike`, `our_piercing_vs_breaker`, and `mp_unaffordable_special` still raise shots at range. | Live shots at `20–40` px drop from `15%` (`226/1,541`) back toward `t8`'s `5%`; mid-range shot rate stays healthy. |
| **10** | **Rebuild on updated [split-final.json](file:///C:/LF2-Remastered/jev-harness/training/split-final.json) (with 3 John games in dev) and verify `own_field_shot` has dev pairs (`>= 4`) + `check-data.py` passes with 0 errors.** | Fixes `own_field_shot` having `0` dev pairs in the pre-split `draft` (`12/0`), which would otherwise fail rule 8. | Low — already agreed by the owner. | `select_flips.py` and `check-data.py` exit 0 with `own_field_shot` dev `>= 4` and all `KEEP` families non-empty in train and dev. |

---

## Open Questions (for the Owner)

1. **160-step diagnostic trial on Qualia (Change 6):** Are you okay bending the "one training only" rule for a single ~15–20 minute 160-step pre-check (no download, no games — just reading the logged MP/HP step curves on Qualia) so we *prove* `lr=1e-5` + train-shuffle + same-tail pairs fix the graph before committing the final 360-step run?
2. **Useful projectile blocks when `our_guard_broken` becomes `bad_only` (Change 4):** Do you approve keeping `own_ball`'s clean hostile-shot good board 2-way (~35–40 pairs) alongside `~55` `unblockable_incoming` pairs (`~3.5%` total block-raising, down from `8%`), so useful shot-blocking isn't left at 0 pairs?
3. **Cross-run real-game MP/HP values for exact same-tail matching (Change 3):** Where a single game doesn't contain *both* `175` and `375` MP (or `145` and `345` HP), is it okay to pull the partner's real observed value from another training-split game of the same fighter (still 100% real-game values with receipts, never invented), or do you prefer staying strictly within the same run and matching the tail within `±5`?
4. **Making `ball_overlap_miss` `bad_only` (Change 9):** Since `ball_overlap_miss` (259 pairs) is raising point-blank shots at `20–39` px (`behaviour-stage.md` §2), should we fold that `bad_only` flip into this same build?

conversation: 9c7f0e25-253d-4a24-ac0a-a03adefcc850

[exited with code 0]
