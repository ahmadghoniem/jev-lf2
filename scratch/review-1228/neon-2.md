model: gemini-4-neon-high (agy) · conversation: 9c7f0e25-253d-4a24-ac0a-a03adefcc850
Waiting a few seconds for the CPU full-depth permutation-invariance verification (`debug_inv2.py`) to finish before writing the Round 2 report.
# Round 2 Review: With History & Architecture Checks

All checks ran in `$env:TEMP\neon-review` (workspace untouched; `~/.mngr/gpu.lock` released). Scripts used: `measure_tokens.py` (300 `val.jsonl` action asks), `test_isolation.py` (60 `val.jsonl` action asks on [t9-step360-bf16](file:///C:/LF2-Remastered/jev-harness/training/train/models/t9-step360-bf16)), `debug_inv2.py` (full-depth fp32 CPU invariance test), and [pick_reason.py](file:///C:/LF2-Remastered/jev-harness/training/train/pick_reason.py) on both `log.jsonl` files.

---

## 1. Options Kept Apart

**Verdict: Do NOT build it for this last training.**

- **Why (PROVEN):** On 60 real `val.jsonl` fight asks on `t9-step360` (`test_isolation.py`), turning on isolated options + shared logical positions caused a **catastrophic zero-shot drop**:
  - Current baseline (`[Q][O][S]`): top-1 **`27/60` (`45.0%`)**, KL **`1.792`**, unpaid blunders **`1/60`**.
  - Isolated `[Q][O][S]`: top-1 **`3/60` (`5.0%`)**, KL **`6.092`**, unpaid **`20/60`**, agrees with baseline on **`6/60` (`10.0%`)**.
  - Isolated `[Q][S][O]` (state moved first): top-1 **`10/60` (`16.7%`)**, KL **`16.151`**, unpaid **`19/60`**, agrees **`13/60` (`21.7%`)**.
  - As arXiv 2612.17970 found (`65.5% -> 56.1% / 31.6%` untrained), the base weights (`vela3-fast`) need full task training to adapt. Our run uses **`--skip-fight-rows`** (0 fight-action rows — only Fact School and flip pairs for 360 steps), so it has no general fight-play objective to heal a 40-point top-1 / 3–9× KL shock.
- **Exact encoder design (for a future full run):**
  - **Token groups (`seg_id`):** `Q` = `[BOS] [Q] instructions` (`0`, fixed 11 tokens), `S` = `[SEP_SCHEMA] [SEG_user] state [EOS]` (`1`, median 220, max 419 tokens), `O_1..O_m` (`2..m+1`, median 41 each, sum median 746, max 864 tokens; `measure_tokens.py`).
  - **Attention rules — how "the question checks all options" without leaking `O_i` into `O_j`:**
    - **Layers `0..22` (16 local + 7 global, and ALL loop passes `9–17`, `K = 1..3`):** `Q -> {Q, S}`, `S -> {Q, S}` (never options, blocking 2-hop `O_1 -> S -> O_2` leaks), and `O_i -> {Q, S, O_i}` (each option reads the question — essential for Fact School — plus state and itself, never `O_j`).
    - **Layer `23` ONLY (global layer, after the loop ends):** `Q -> {Q, S, O_1..O_m}` (checks all options in a permutation-invariant set sum over shared positions), while `S -> {Q, S}` and `O_i -> {Q, S, O_i}` still read layer-22 `Q` (unseen by options). Because layer 23 is the final layer, nothing reads `Q` afterward: **mathematically zero cross-option leak into any `H[O_i]` or `H[S]` at any depth or loop `K`**, while `H[Q]` enters every score through `w_o(norm(H[O_i])) + w_q(norm(H[Q]))`.
  - **Positions & state order:** Local 128-token windows must use **logical** distance `|pos_q - pos_k| <= 128` (not buffer index `tril/triu`). Keeping `[Q][O][S]` (`Q: 0..L_q-1`, each `O_i: L_q..L_q+len(O_i)-1`, `S: L_q+max_len(O)..`) matches pretrained layout better (`KL 6.09` vs `16.15`) but leaves short options slightly farther from `S` than long options; moving `S` first (`[Q][S][O]`, each `O_i` starting at `L_q+L_s`) puts every `[O]` at exact distance 0 from `S` in all 16 local layers, best only for full training.
  - **Costs & `training/serve` changes:**
    - *Latency (PROVEN):* **`+0.3 ms`** eager GPU median (`89.8 ms -> 90.1 ms`, `test_isolation.py`), because asks are `~976` tokens (`< BLOCKED_FROM = 4096`) and UltraBERT already builds dense `[B, 1, L, L]` masks every forward pass.
    - *Code & compile:* ~120 lines across [vela3_encoder.py](file:///C:/LF2-Remastered/jev-harness/training/train/vela3_encoder.py) (`encode` emits `pos, seg`; `_Loop.forward` and `K=1` build the 3 masks), [train.py](file:///C:/LF2-Remastered/jev-harness/training/train/train.py) (`hidden_of` pads `pos, seg`), [vela_server.py](file:///C:/LF2-Remastered/jev-harness/training/serve/scripts/vela_server.py) (`Compiled` accepts/pads `pos, seg` instead of hardcoding `torch.arange(W)`), and [compile_check.py](file:///C:/LF2-Remastered/jev-harness/training/serve/scripts/compile_check.py) + ~14-min cache rebuild.
  - **Pre-GPU proof test (PROVEN in `debug_inv2.py`):** (1) Encode one real ask sorted vs reversed in fp32 on CPU: assert `max |H[S]_diff| == 0.0` (got **`0.0`**), `max |H[O]_diff| < 1e-5` (got **`4.47e-6`**), `max |logit_diff| < 1e-4` (got **`3.05e-5`**). (2) Perturb `O_1`'s text: assert `H[O_2]` and `H[S]` change by `0.0` while `H[Q]` changes at layer 23.
  - **What we lose by skipping it now:** Alphabetical position bias stays in the 16 local layers (`special_*` and `wait` sit next to `state`, while `close_distance`/`defend` sit 600–750 tokens away), and options still attend to each other's text.

---

## 2. Option Order and Shuffling

- **If options-kept-apart IS built:** Order and shuffling no longer matter (`0.0` state diff, `3e-5` fp32 logit diff on reversal).
- **If it is NOT built (this run):** Keep **alphabetical sorting in BOTH training and serve** (no change to [vela3_encoder.py](file:///C:/LF2-Remastered/jev-harness/training/train/vela3_encoder.py); optionally delete the dead `random.shuffle(names)` lines in `train.py` so the code is honest).
  - *Why I revised my Round 1 call:* Shuffling in training alone still left `85/400` (`21%`) picks flipping on reversal (F20). Sorting at serve time already eliminates live order variance (`0%` flips). Re-enabling train-time shuffling while keeping serve-time sorting introduces a train/serve mismatch (`special_*` sits inside `state`'s 128-token local window ~6% of the time in training vs 100% in play) for an **unproven** gain (F67). Same-tail pairs (`175 vs 375`, `325 vs 425`) force reading the hundreds digit even with sorted options.

---

## 3. Learning Rate

**Verdict: Keep `--lr 8e-6` (reversing my Round 1 recommendation).**

- **Why (PROVEN by running today's [pick_reason.py](file:///C:/LF2-Remastered/jev-harness/training/train/pick_reason.py) on [t8-eval160-bf16/log.jsonl](file:///C:/LF2-Remastered/jev-harness/training/train/models/t8-eval160-bf16/log.jsonl)):**
  - **NO — `pick_reason.py` does NOT protect us from the late probe collapse of `1e-5`; it forces us into it.**
  - On `t8` (`1e-5`), step 160 had the best probes (`0.559`) but **failed `passes_blunders`** (`93/3660 = 2.54%` unpaid specials `>= 1%`, `4/445` `transform_150 > 1`). Today's `pick_reason.py` rejected steps 40–280 and exported **step 320 (`probe_mean = 0.407`)** — `0.15` below peak, and `0.07` *below* `t9`'s `8e-6` step 360 (`0.477`, still climbing at the end).
  - Cutting `~450` wasted pairs (`lying_filter_off`, `our_guard_broken`, excess `louis`, excess `then_*`) already increases each remaining MP pair's effective showings and gradient share by ~20% at `8e-6` without risking `1e-5`'s probe collapse.
- **What would change my mind:** Only observing `mp_unaffordable_special` dev `joint_pass < 0.40` at step 160 *after* fixing the data (same-tail pairs + cutting `then_*` and `lying_filter_off`), which would prove `8e-6` itself is too slow to form the comparison circuit.

---

## 4. Reconciling Round 1 Differences (One Clear Position on Each)

| Item | Round 1 Split | Final Position & Reason |
|---|---|---|
| **John's heal (350 MP)** | Neon `14` vs Grok `4` | **`10` train / `4+` dev pairs (same-tail real values across train runs; history E confirms cross-run same-split is allowed).** `4` pairs = only ~10 showings across 360 steps (`2.5×` each) and misses `3xx` boundary (`325/375`) and 2-digit `75/375` (`176/317` live errors). Exact 10: `325->375`, `312->388`, `275->375`, `175->375`, `75->375`, `325->425`, `125->425`, `300->400`, `200->500`, `190->490`. |
| **Louis's transform (<150 HP)** | Neon `16` vs Grok `6` | **`12` train / `8+` dev pairs (down 79% from `draft`'s 57).** Unlike MP (shared by 30+ moves), `<150 HP` is a solo rule; Grok's 6 pairs had `0` bad values above `245` (where `153/177 = 86.4%` of live mistakes occurred, F64) and `0` `1xx` boundary pairs. Exact 12: `145->155`, `120->180`, `145->245`, `145->345`, `145->445`, `125->225`, `125->325`, `100->200`, `100->400`, `100->500`, `75->375`, `85->485`. |
| **Floor pairs (`lying_filter_off`)** | Neon `30` vs Grok `1` | **`15` train / `6` dev pairs + turn off the `0.1` keep-copy term on `lying_filter_off`.** `1 + 1` effectively deletes the lesson (~2.5 showings) and makes dev pure noise; turning off the `0.1` term (confirmed in F67) stops standing-block transfer onto floor boards even for the 15 kept pairs, while cutting 95% of `punch` bloat (`299 -> 15`). |
| **160-step trial run** | Neon `yes` vs Grok `no` | **DROP the separate trial run.** History F is explicit (*"one training only"*). Keeping `8e-6`, sorted options, and current attention removes the architectural risk; instead log a fast MP/HP confidence sweep at every eval step (`40..360`) inside the one run and use it both as an early-stop check and to inspect saved checkpoints inside the tie band. |

---

## 5. Too Many Changes at Once? What to Leave Out

To keep cause and effect readable on our one remaining run, **freeze the entire model, encoder, and optimizer** and **leave out**:
1. **Options kept apart** (block mask + logical positions + `vela_server.py` rewrite) — biggest confound and proven zero-shot shock.
2. **Changing LR to `1e-5`** — confounds with late probe collapse.
3. **Re-enabling train-time option shuffling** — unproven (F67) and adds train/serve mismatch.
4. **Separate 160-step trial run** — conflicts with "one training only".
5. **Any new behaviour-stage families** (second John field, landing replacement, floor waiting) — don't mix new lessons into the repair build.

What stays in is **purely clean data repairs + one targeted 1-line `flip_loss` bugfix** (the `0.1` keep-copy term on `lying_filter_off`) + **read-only eval logging** (MP/HP confidence sweep).

---

## Final Plan (8 Changes, Best First)

1. **Replace 50-unit MP/HP slicing with compact same-tail pairs (using cross-run train-split real values) and cap `then_*` rounds (`97 -> ~25`).**
   - *Details:* John heal = 10 pairs above; Louis transform = 12 pairs above (down from 57); other paid specials = ~8–12 same-tail pairs each (no move left below 8 so low-cost `ice_blast`/`sword_wave` stay clean; explosion `bad_only` when enemy `> 93` px away, and `explosion_low_hp` stops praising far explosions).
   - *Verify:* MP/HP sweep on trained model shows `< 0.03` max `p` below price, flat shelf to `500`, and `unpaid_special < 1%` on `val + val_prior`.
2. **Make `our_guard_broken` `bad_only`, cap it at `45` train / `15` dev, filter off-line danger (`line_gap <= 16`), lower `BLOCK_PERCENT` to `4%` (`~55` `unblockable_incoming`), and make `own_ball` (`~35–40` pairs) 2-way on clean on-line hostile shots.**
   - *Details:* Prevents both `select_flips.py` backfires proven in Round 1 / F67 (`473` uncapped `bad_only` pairs AND `unblockable_incoming` backfilling `50 -> 267` with 0 shot-block pairs). Drops total block-raising from `227 (8.0%)` to `~90 (3.5%)`.
   - *Verify:* `flip-families.json` shows `~90` block-raising (`~3.5%`), `~45` `lowers_block_only`; `block_broken_guard = 0` on val and live play; `block_top_groups <= 2`.
3. **Cut `lying_filter_off` from `299` to `15` train / `6` dev, and skip the `0.1 * (keep_bad - keep_good)^2` term in [train.py](file:///C:/LF2-Remastered/jev-harness/training/train/train.py#L621) on `lying_filter_off` (and `bad_only`) pairs.**
   - *Verify:* Floor blocking in live games drops well below `t9`'s `35%` (`1,890/5,416`); `lying_filter_off` dev `joint_pass >= 0.85`.
4. **Make `ball_overlap_miss` (`259` pairs) `bad_only`.**
   - *Details:* Stops praising point-blank `20–39` px shots (`42` HP lost vs `4` dealt, F65) while still lowering `0–9` px overlap misses.
   - *Verify:* Live `20–40` px shot share drops from `15%` (`226/1,541`) toward `t8`'s `5%`.
5. **Keep `run_out` lowered in `offscreen_no_attack` across open stage (`room_behind >= 60`, ~30 of 61 pairs) alongside all `50` `offscreen_close_in` (`good_only`) pairs.**
   - *Details:* Targets the `97.2%` (`1,484/1,526`) of off-camera retreats away from the wall without double-counting `run_out_at_edge` (`53` pairs).
   - *Verify:* Off-camera `run_out` falls from `29.7%` to `< 5%`; close-range `val` `run_out` stays near `4–7%`.
6. **Drop the `21` `hold_fifth_punch` pairs (move to `DROPPED_BY_RULING` in [select_flips.py](file:///C:/LF2-Remastered/jev-harness/training/train/select_flips.py#L76) and drop its matching hold-timer quiz item; sets aside the 12-23 hold bullet pending owner go).**
   - *Verify:* Clean `check-data.py` build; track 60-tick (2.0 s) HP outcomes on holds in live games.
7. **Rebuild on updated [split-final.json](file:///C:/LF2-Remastered/jev-harness/training/split-final.json) (3 John games in dev) with `8e-6` LR, 360 steps, sorted options, and current attention unchanged.**
   - *Verify:* `own_field_shot` dev `>= 4`, `0` train rows from the 3 dev John games, `check-data.py` and `preflight.py` exit `0`.
8. **Log a read-only MP/HP confidence sweep (heal, explosion, super arrow, Louis transform) at every eval step (`40..360`) in [train.py](file:///C:/LF2-Remastered/jev-harness/training/train/train.py#L1340), and use it to audit the saved checkpoints inside the `0.05` probe tie band.**
   - *Verify:* Exported checkpoint has `< 1%` unpaid specials, `<= 1` `transform_150`, `0` `block_broken_guard`, and flat MP/HP shelves before running the 40+40 live games.

**What would make me stop the run:** At **step 200** (logged mid-run), if `mp_unaffordable_special` dev `joint_pass < 0.70` OR the logged John-heal / explosion sweep still shows max confidence `> 0.08` below the price (or above-price `400–500` sagging below half of `350–375`) OR `block_top_groups >= 10` — stop immediately before spending the rest of the run, because those three signals mean `8e-6` + sorted options did not form a clean comparator even with same-tail pairs.

conversation: 9c7f0e25-253d-4a24-ac0a-a03adefcc850

[exited with code 0]
