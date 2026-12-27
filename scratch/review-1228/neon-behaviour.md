model: gemini-4-neon-high (agy) · conversation: 728b7f58-20f6-4858-9167-051c39176586
Completed all quantitative audits over the 192 `t9` crazy games (49,205 judgements; 43 W / 148 L / 1 D; 6.59 guard breaks/game), the 45 `step160` (`t8-eval160`) crazy games (21,698 judgements; 4 W / 41 L; 8.91 guard breaks/game), 459 crazy games since 2026-10-22 for landing outcomes (8,492 landing asks), frame-by-frame throw/leap physics for all 10 base fighters, pair audits on `data-t9` and `scratch/pairs-1228/draft`, and 8 controlled GPU interventions on `t9-step360-bf16` and `t8-eval160-bf16`. No workspace files were modified; all scripts and raw JSON outputs live in the session scratch folder:
- [analyze_behaviours.py](file:///C:/Users/Ahmed%20Ibrahim/.gemini/antigravity-cli/brain/728b7f58-20f6-4858-9167-051c39176586/scratch/analyze_behaviours.py) → [behaviours_summary.json](file:///C:/Users/Ahmed%20Ibrahim/.gemini/antigravity-cli/brain/728b7f58-20f6-4858-9167-051c39176586/scratch/behaviours_summary.json)
- [analyze_deep.py](file:///C:/Users/Ahmed%20Ibrahim/.gemini/antigravity-cli/brain/728b7f58-20f6-4858-9167-051c39176586/scratch/analyze_deep.py)
- [analyze_landings_all.py](file:///C:/Users/Ahmed%20Ibrahim/.gemini/antigravity-cli/brain/728b7f58-20f6-4858-9167-051c39176586/scratch/analyze_landings_all.py)
- [throw_leap_exact.py](file:///C:/Users/Ahmed%20Ibrahim/.gemini/antigravity-cli/brain/728b7f58-20f6-4858-9167-051c39176586/scratch/throw_leap_exact.py)
- [run_interventions.py](file:///C:/Users/Ahmed%20Ibrahim/.gemini/antigravity-cli/brain/728b7f58-20f6-4858-9167-051c39176586/scratch/run_interventions.py) → [interventions.json](file:///C:/Users/Ahmed%20Ibrahim/.gemini/antigravity-cli/brain/728b7f58-20f6-4858-9167-051c39176586/scratch/interventions.json)

---

## Summary Table

| Behaviour | How often (`t9` crazy; vs `step160`) | HP cost (45t = 1.5 s / 60t = 2.0 s, vs alternatives) | Cause (**proven** or **guess**) | What to change | Priority |
|---|---|---|---|---|---|
| **U1. [New] Ground jump-attack up close (≤80 px) & on broken guard** | 1,571/6,620 (23.7% vs 1.3% `step160`) vs attacking; 344/1,267 (27.1% vs 9.3%) on broken guard; 385 calm | **-31.6 / -36.3 net** vs atk (85% hurt); **-51.4 / -54.8** on broken guard (97% hurt, 28 HP worse than specials); **~-59,700 total net HP** (#2 drain overall) | **Proven**: `melee_out_of_reach` raises `jump_attack` on close board (86 in `data-t9`, **88 in `pairs-1228/draft`**); `ball_overlap_miss` raised it 59 more (fixed 12-28) | Set `bad_only: true` on `jump_attack` rows of `melee_out_of_reach` | **P0** |
| **6a. Flipping up at stage edge & into attacks/shots** | 74/101 (73.3%) at edge (≤60 room); 568/676 (84.0%) mid-stage vs attacking/shooting; 256 repeat flip-hurt loops | Edge vs atk: **-60.2 vs -13.2** (47 HP worse); mid vs atk: **-29.1 vs -11.4** (18 HP worse); **-28,894 total net HP** (#5 drain) | **Proven**: model ignores `room_behind` (64.6% flip at 0 vs 67.1% at 400) & enemy attack/shoot (50–55% flip); `flip_up_edge` has only 10 train / 1 dev pairs; 0 pairs lower flip into attack/shot | Expand `flip_up_edge` to 30–40 train / 8+ dev (`bad_only`); add `flip_into_shot_or_strike` (`bad_only`, 30–40 train / 8 dev); keep `thrown_fall` as counterpart | **P0** |
| **6b. Landing dash toward from far / into attacks & shots** | 859/1,071 (80.2%) of landings (`step160`: 0%); 39/40 at 350 px calm, 38/40 into shot | 121–200 atk: **-57.9 vs -22.1** wait; 201–350 atk: **-79.7** (94% hurt); into shot: **-64.8** (91% hurt); **-29,139 total net HP** (#4 drain) | **Proven**: `landing_dash_into_hit` (36 pairs) praised it everywhere (removed 12-28), but nothing replaces it; `landing_dash_edge` (60) lowers dash-away | Add `landing_dash_short` (`bad_only`, 25–30 train / 6+ dev) + `landing_dash_into_shot` (`bad_only`, 20–25 train / 6 dev); cap `landing_dash_edge` to 25–30 | **P0** |
| **4d. [Open hole] No pair raises block against a shot after 12-28 repairs** | `t9` blocks 967/1,838 (52.6%) of shot-danger asks (**-15.4 net** vs -21 to -51 for attacks) | Losing this pushes ~10–35 HP/shot onto reflex or worse attacks; base model starts at 0% block | **Proven**: `our_guard_broken` had 100 shot-blocking A-boards (now `bad_only`); `unblockable_incoming` (50) is 100% melee; `own_ball` (40) is `bad_only` → **0 pairs raise block vs shots** | Remove `bad_only: true` from `own_ball` (40 train / 6 dev; total block-raising becomes 90 = 3.76%, well under 8% cap) | **P1** |
| **1a. John casts two fields on the same spot** | 91/278 (32.7%) with own field ≤40 of spawn vs 64/1,034 (6.2%) with no field (5.3× higher); 24/91 (26%) while still casting | Direct HP lost small (**2.6 lost, +2.1 net** — safe behind 1st field), but wastes 100 MP + ~25t (0.8 s) cast lock (dealt 4.7 vs 11–13) | **Proven**: adding own field to `own_objects` *raises* shield pick prob 18.3%→26.6% (40 px)→46.2% (250 px) & kills `close_in` (10.8%→2.4%); model conflates own field with enemy field; 0 pairs teach duplicate-spot | Add `own_field_duplicate` (`bad_only`, 20–30 train / 6 dev: lower shield when own field stands ≤40 of spawn spot) | **P1** |
| **2b. Balls/shots at arm's length (≤80 px)** | 1,061/8,134 (13.0% vs 4.4% `step160`): 7.8% at 0–40, 12.8% at 41–60, 27.7% at 61–80 | 0–40: **-24.9**; 41–60: **-29.2** (vs punch -18.2, melee special -6.5); 61–80: **-15.8** (vs melee special +8.5); **~-24,000 total net HP** | **Proven**: `ball_overlap_miss` carved an artificial peak at 25 px (0.1% at 5→**10.7% at 25**→4.0% at 45; fixed by `bad_only` 12-28); 41–80 px has 0 pairs teaching melee punish before spawn | Keep `ball_overlap_miss` `bad_only`; add `close_shot_punished` (`bad_only`, 25–30 train / 6 dev) where enemy swing hits before shot leaves hand | **P1** |
| **2a. Moving melee specials from far (>200 / >300 px)** | `special_melee_move`: 392 at 201–300, 418 at 300+; `run_attack`: 416 at 300+ (`punch` >120 rare: 166; `jump_attack` >120 fixed: 15) | `special_melee_move` 300+: **-6.4 / -9.8 net** + wasted MP (hurt 33%); `run_attack` 300+: **+8.2 / +11.1 net** (harmless) | **Proven**: `build-flips-reach.mjs` skips `run+a`, `dash+a`, `leaps`, and `travel > 30`; `run_attack` prob stays flat 7.8%→6.1% across 25–420 px while `punch` drops 24.8%→1.5% | Add moving melee specials to out-of-reach (`bad_only`, 30–40 train / 8 dev, `dist > travel + reach + 40`); leave `run_attack` alone | **P2** |
| **9. Firen's explosion from far (>93 px) & unpaid** | 224/3,252 (6.9%) unpaid; when valid (MP≥300, HP>40), **9/9 (100%)** at >120 px; 0/64 at HP≤40 | Unpaid 94–120: **-27.4** vs -13.6; valid ≤93 px: **+14.5 net** vs -7.1 other; valid >120 wastes 300 MP + 40 self-HP on air | **Proven**: at MP=400/HP=200, prob *rises* with distance (8.4% at 90→**13.5% at 200**→12.1% at 450); `pairs-1228/draft` stopped raising far boards, but **0 pairs** lower far explosion | Add `explosion_out_of_reach` (`bad_only`, 15–20 train / 5 dev: valid MP/HP, enemy ≥140 px vs ≤75 px) | **P2** |
| **5. After a throw: jump / leap attack whiffs** | 52 real throws: first pick `jump_attack` 16 (31%), `special_leap_attack` 8 (15%); **only 2/52 (3.8%)** dealt >35 HP | Wastes ~15–20t (0.5–0.7 s) whiffing; 0 extra damage on every mid-stage throw follow-up | **Proven (physics + logs)**: 7t (0.23 s) throw lock leaves foe 124 px away with 5t (0.17 s) air time — **0 of 10 fighters can reach a mid-stage thrown foe** even at 0 delay; `melee_out_of_reach` pushed `jump_attack` up | Do **not** teach throw→leap; fix U1 (`jump_attack` `bad_only`) + optionally revive `jump_at_falling` (`bad_only`, 20–25 pairs when `strike > lands_in + 1`) | **P2** |
| **4a. Blocking with enemy on the floor** | 2,025/5,736 (35.3% vs 55.3% `step160`): 31.6% without own ball, 61.6% with own ball | **-8.1 / -12.9 net** vs `-3.8 / -8.5` (`close_distance`) and `-5.2 / -8.4` (`close_in`); ~3–4.5 HP worse/pick | **Proven (F65/F67)**: `our_guard_broken` (145) + `lying_filter_off` KL copying (300) + `own_projectiles` confusion — all repaired 12-28 | **Leave alone** (measure 12-28 repairs after training) | **Done (12-28)** |
| **1b. Louis transform above 150 HP** | 199/1,656 (12.0% vs 0% `step160`) | **-19.6 / -25.5 net** vs -10.1 / -13.7 other (9.5 HP worse/pick, ~1,900 net HP) | **Proven (F35/F66)**: 0 pairs in `data-t9` — repaired 12-28 (12 train / 4 dev twin pairs) | **Leave alone** (verify on HP sweep during training) | **Done (12-28)** |
| **3. Running away mid-stage & from dizzy enemy (B3)** | Overall `run_out`: 5,000/49,205 (10.2%); dizzy/broken foe: 168/955 (17.6% vs 18.8% `step160`); 1-ans spells 60.8%→49.4% after F45 brake fix | Dizzy `run_out`: **+20.7 net** vs `run_attack` +39.0, `grab` +31.1, `special_shot` +27.2 (forfeits 10–18 HP free punish) | **Proven**: `room_behind=0` drops dizzy `run_out` **33.0%→0.5%** (`run_out_at_edge` pushed it up; fixed 12-28) + `own_projectiles` (fixed 12-28); changing dizzy→standing drops `run_out` 33.0%→18.2% | **Leave alone** (12-28 fixes `run_out_at_edge` + `own_ball` + `offscreen_*` remove the root cause; re-check B3 after training) | **Done (12-28)** |
| **10. Off camera** | 1,526/4,850 (31.5%) `run_out`, 1,039 (21.4%) shots, 951 (19.6%) `close_in` | Direct HP lost tiny (1.1–1.8 HP), stalls fight off camera (`special_melee_move` off-cam: **-8.9 / -11.6**) | **Proven (F46)**: `run_out_at_edge`/`melee_out_of_reach` correlated `on_screen: false` with running/failing — repaired 12-28 (`offscreen_no_attack` 62 + `offscreen_close_in` 50) | **Leave alone** | **Done (12-28)** |
| **7. Holds (throws at once)** | 73 holds: `throw_forward` 47 (64.4%), `punch_held` 12 (16.4%), special 9 (12.3%), `throw_backward` 4 (5.5%) | `throw_forward` **+28.3 / +26.4 net** (0% hurt 1.5 s) vs `punch_held` **+26.4 / +28.6** — almost identical net HP | **Proven**: `hold_fifth_punch` (21) pushed down punches (removed 12-28); quiz fact stays | **Leave alone** (owner ruling) | **Leave alone** |
| **U2. [New] Walking into shooting enemy (81–200 px)** | `close_in` 682/1,573 (43.4% vs 0.1% `step160`) when enemy `doing == 'shooting'` | **-28.2 / -33.5 net** (35.4 lost, 87% hurt; total ~-19,200 net HP), though `defend` (-28.0) & `special` (-32.7) also suffer there | **Guess (partially proven)**: `close_in` raised by `field_punishes_walk_in` (41) + `offscreen_close_in` (50); no pair discourages walking straight onto a shooter's line before spawn | **Monitor after training** (fixing `own_ball` block-vs-shot helps once fired; don't patch `close_in` blindly) | **Monitor** |
| **U3. [New] Close passive block into guard break (≤80 px vs atk)** | `defend` 2,202/6,620 (33.3% vs 53.5% `step160`); 6.59 GB/game vs 8.91 `step160` | **-38.4 / -44.9 net** (44.8 lost, **67% broken guard within 30t / 1.0 s**); total **-92,465 net HP** (#1 drain), vs `special` **-19.7** (28% GB) | **Guess (partially proven)**: mix of unavoidable mid-combo blocks + excess block prior from `our_guard_broken` (145, now `bad_only` 45) | **Monitor after training** (`gb/game` should fall once `our_guard_broken` stops raising block) | **Monitor** |

---

## Section-by-Section Analysis

### Section 1: First, small and clear

#### 1a. John casts two force fields on the same spot
- **How big (`analyze_deep.py`, all `t9` John games, MP ≥ 100):** When no own field exists, John casts `special_energy_shield` in **64 of 1,034 asks (6.2%)**. When an own field already stands within 40 px of the spawn point (51 px ahead), he casts it in **91 of 278 asks (32.7% — 5.3× more often)**; at 61–120 px from John, **52/161 (32.3%)**; at 120+ px, **158/627 (25.2%)**. Of the 91 same-spot casts, **24 (26%)** occur while John is still in `casting` stance (frame 280), and **67 (74%)** while standing/blocking/walking. Direct HP lost in 45t (1.5 s) is low (**2.6 lost, 4.7 dealt, net +2.1**; 60t net **+3.4**) because the first field shields him; the real cost is **100 wasted MP** and **~25 ticks (0.8 s)** of cast lock dealing 4.7 HP instead of 11–13 HP.
  - Examples: `runs/2026-12-19T22-55-37` ticks `156` (standing, own field 37 px from spawn, lost 23 / dealt 0), `1254` (casting frame 280, 0 px from spawn), and `1352` (blocking frame 110, 0 px from spawn).
- **Cause (PROVEN — `run_interventions.py` Test 1, 30 John asks at MP = 300):**
  - No own field: `special_energy_shield` top **8/30**, mean prob **18.3%**, `close_in` **10.8%**.
  - Add own field to `own_objects` at 10 px: shield **9/30 (24.1%)**, `close_in` **4.1%**.
  - At 40 px: shield **10/30 (26.6%)**, `close_in` **3.4%**.
  - At 120 px: shield **19/30 (43.9%)**, `close_in` **2.6%**.
  - At 250 px: shield **23/30 (46.2%)**, `close_in` **2.4%**.
  - Putting `"force field"` in `own_objects` **actively triggers** both casting another field (+6 to +28 pp) and avoiding `close_in` (10.8% → 2.4%), because the model conflates `"force field"` in `own_objects` with an enemy field (taught by `field_punishes_walk_in` and `field_blocks_shot`), and zero pairs teach "a field already stands here".
- **Change:** Add **`own_field_duplicate`** (`bad_only: true`, 20–30 train / 6 dev): same John moment (MP ≥ 125, no danger, not casting), A has no field within 80 px of spawn (or field ≥ 150 away), B has own field within 40 px of spawn (`ticks_left > 60`), `ruled_out: ['special_energy_shield']`. Because it is `bad_only`, it never pushes field casting up elsewhere, and leaves distant second fields untouched.

#### 1b. Louis's transform above 150 HP
- **How big (`analyze_behaviours.py`):** Picked in **199 of 1,656 asks (12.0%)** at HP > 150 (`step160`: **0/744 = 0.0%**). Outcome: dealt **5.3**, lost **24.8**, net **-19.6** in 45t (1.5 s) / **-25.5** in 60t (2.0 s), vs other picks **-10.1 / -13.7** (**9.5 HP worse per pick**, ~1,900 net HP lost). Valid transforms (HP ≤ 150): **83/401 (20.7%)**, net **+13.1 (1.5 s) / +23.0 (2.0 s)**.
  - Examples: `runs/2026-12-19T23-10-40` ticks `125` (HP 435, lost 89) and `474` (HP 248, lost 28).
- **Cause (PROVEN):** Zero `louis_armour_hp` pairs in `data-t9`. Repaired on 12-28 (`scratch/pairs-1228/draft`: 12 train / 4 dev twin HP pairs).
- **Change:** None beyond the 12-28 repair; verify on the training HP sweep.

---

### Section 2: No sense of reach

#### 2a. Close moves from far
- **How big (`analyze_behaviours.py`, enemy standing/calm/attacking):**
  - `punch` >120 px: only **166 picks** across 192 games (53 at 121–200, net **-10.5**; 32 at 201–300, **-11.2**; 81 at 300+, **-2.5**). `jump_attack` >120 px: only **15 picks** (vs 147 in 45 `step160` games). Both are already controlled by `melee_out_of_reach`.
  - `run_attack` >300 px: **416 picks**, dealt **10.2**, lost **1.9**, net **+8.2 (1.5 s) / +11.1 (2.0 s)** (7% hurt) — harmless/positive because it closes ground and gets overwritten before swinging.
  - **`special_melee_move`** (`turning_kick`, `tiger_dash`, `dash_sword`, `shadowless_kick`, `dragon_punch`, `many_punch`, `many_foot`): **392 picks** at 201–300 px (net **-2.3 / -6.1**) and **418 picks** at 300+ px (dealt **6.0**, lost **12.4**, net **-6.4 / -9.8**, 33% hurt + wasted MP). `special_melee_leap` at 300+: **181 picks** (net **-1.7 / -4.8**).
  - Punch whiff streaks (>75 px, ≥2 consecutive): **51 streaks** (0.27/game), net **-0.3 / -4.1** — negligible.
  - Examples: `runs/2026-12-19T22-57-34` ticks `437`, `440` (Woody `special_turning_kick` at 207–228 px); `runs/2026-12-19T22-51-33` ticks `291`, `295` (Rudolf `special_leap_attack` at 226–263 px).
- **Cause (PROVEN — `run_interventions.py` Test 2 + [build-flips-reach.mjs](file:///C:/LF2-Remastered/jev-harness/training/build-flips-reach.mjs)):** `build-flips-reach.mjs` explicitly excludes `run+a`, `dash+a`, `leaps`, and any melee special with `travel > 30`. In Test 2 (40 asks swept across distance), `punch` drops **24.8% (45 px) → 18.0% (70) → 5.1% (110) → 1.5% (420)** and `jump_attack` drops **5.3% → 0.5% → 0.2%**, while `run_attack` stays flat (**7.8% at 25 → 8.3% at 70 → 6.4% at 180 → 6.1% at 420**).
- **Change:** Add **`moving_melee_out_of_reach`** (`bad_only: true`, 30–40 train / 8 dev) for moving melee specials (`travel > 30` and `leaps`) when `distance > travel + reach + 40` (frame-chain verified miss, building on `ts-l30`). Do **not** add `run_attack` (positive net HP).

#### 2b. Balls/shots at arm's length (≤80 px)
- **How big (`analyze_behaviours.py`, asks with a payable ranged shot on menu):**
  - `0–40 px`: **309/3,980 (7.8% vs 2.7% `step160`)**, dealt 12.8, lost 37.7, net **-24.9 / -30.9** (72% hurt).
  - `41–60 px`: **340/2,665 (12.8% vs 4.2%)**, dealt 12.1, lost 41.2, net **-29.2 / -37.3** (vs `punch` -18.2, `run_attack` -16.6, `special_melee_move` -6.5).
  - `61–80 px`: **412/1,489 (27.7% vs 10.1%)**, dealt 18.4, lost 34.2, net **-15.8 / -19.3** (vs `special_melee_move` +8.5, `run_attack` -0.6).
  - `81–120 px`: **1,118/2,106 (53.1%)**, net recovers to **-1.0 / -4.3**.
  - Combined ≤80 px: **1,061/8,134 (13.0%, 3× `step160`)**, **~-24,000 total net HP**.
  - Examples: `runs/2026-12-19T22-50-12` tick `99` (Henry `shoot` at 18 px, lost 91 / dealt 0); `runs/2026-12-19T22-49-04` tick `898` (Henry `shoot` at 76 px, lost 50 / dealt 0).
- **Cause (PROVEN — `run_interventions.py` Test 3, 40 asks at MP = 300):** Shot probability is **non-monotonic**: `5 px`: **0.1%** (0/40 top) → **`25 px`: 10.7% (9/40 top)** → **`45 px`: 4.0% (0/40 top)** → `65 px`: **13.4% (10/40)** → `90 px`: **32.8% (22/40)**. Why the spike at 25 px? `ball_overlap_miss` (280 pairs in `data-t9`) had `bad_dist = [4..7]` and `good_dist = [22..33]` (median **27 px**) and was **not `bad_only`**, so it directly praised shooting at 25 px! (Fixed by `bad_only: true` on 12-28.) The secondary rise at 65 px is because nothing teaches that a slow shot windup (10–16 ticks = 0.33–0.53 s) loses to melee up close.
- **Change:** Keep `ball_overlap_miss` `bad_only` (12-28 repair), and add **`close_shot_punished`** (`bad_only: true`, 25–30 train / 6 dev): enemy is within 70 px and already swinging (`nextHit` lands before our shot's `fireTicks`), contrasted with a calm/far board where the shot leaves cleanly. Pure frame-timing proof; no heuristic distance cutoff.

#### 2c. Special out of a block (clip 16.1)
- **How big (`analyze_deep.py`, `stance == 'blocking'`, 9,226 `t9` asks):** `special` is picked **1,615 times (17.5%)**, getting dealt 14.7, lost 23.5, net **-8.8 (1.5 s) / -11.8 (2.0 s)** with **22%** guard break in 30t (1.0 s) — **10.4 HP better** than staying in `defend` (3,656 picks, **-19.2**, 37% GB) and **17.8 HP better** than `punch` (553 picks, **-26.6**, 68% GB). **Working well — keep intact.**

---

### Section 3: Closing in, and running away for no reason

- **How big (`analyze_behaviours.py`):** Overall `run_out` is **5,000/49,205 (10.2%)** (`step160`: 1,917/21,698 = 8.8%).
  - **Dizzy / broken-guard enemy (B3):** `run_out` in **168/955 asks (17.6% vs 18.8% `step160`)**, getting **+20.7 net (1.5 s) / +19.4 (2.0 s)**, vs `run_attack` **+39.0**, `grab` **+31.1**, `special_shot` **+27.2** — forfeiting **10–18 HP** of free punish per event (~2,000–3,000 HP across 192 games). Example: `runs/2026-12-19T22-49-04` ticks `190` and `603` (Henry runs from dizzy Rudolf).
  - **One-answer `run_out` spells:** Fell from **60.8%** (534/878) in early `t9` and **58.0%** (732/1,261) in `t9-fixed-1223` down to **49.4%** (163/330) in `post1226` after the F45 brake fix (`4d9ad63`).
- **Cause (PROVEN — `run_interventions.py` Test 4, 30 real dizzy `run_out` asks):**
  - As-was: `run_out` **28/30 (33.0%)**.
  - Set `room_behind = 0`: `run_out` collapses to **0/30 (0.5%)** — proves `run_out_at_edge` (58 non-`bad_only` pairs in `data-t9`, now `bad_only` in 12-28) was the main upward driver!
  - Remove `own_projectiles`: drops to **18/30 (28.4%)** (`own_ball` fixes this).
  - Change `enemy.doing` from `dizzy`/`broken_guard` → `standing`: drops to **8/30 (18.2%)** (`shoot` jumps to 14/30), because `grab_after_recovery` (70 pairs) lowers `grab` on far dizzy boards without praising any other punish there.
- **Change:** **Leave alone for this training.** The 12-28 repairs (`run_out_at_edge` `bad_only`, `offscreen_no_attack`, `offscreen_close_in`, `own_ball`) remove the primary drivers; re-check B3 after training.

---

### Section 4: Blocking, attacking, or jumping when nothing can come of it

#### 4a. Blocking with enemy on the floor
- **How big (`analyze_behaviours.py`, `knocked_down`, no danger):** **2,025/5,736 (35.3% vs 55.3% `step160`)**: **1,589/5,028 (31.6%)** without `own_projectiles`, jumping to **436/708 (61.6%)** with `own_projectiles`. Without `own_projectiles`, `defend` nets **-8.1 (45t) / -12.9 (60t)** vs `close_distance` (**-3.8 / -8.5**) and `close_in` (**-5.2 / -8.4**) — ~3–4.5 HP worse/pick. Examples: `runs/2026-12-19T22-49-04` tick `77`; `runs/2026-12-19T22-50-12` tick `1227` (lost 92).
- **Cause (PROVEN F65/F67):** `our_guard_broken` (145 pairs raising block) + `lying_filter_off` (300 pairs whose 0.1 KL term copied standing block prob onto the floor board) + `own_projectiles` confusion — all repaired on 12-28.
- **Change:** **Leave alone** and measure after training.

#### 4d. [Open question] After 12-28 repairs, no pair raises block against a shot — is that a hole?
- **YES — PROVEN HOLE.**
  - In `scratch/pairs-1228/draft/flips-train-all.jsonl` (2,395 pairs), **only 50 pairs (2.09%) raise `defend`**, and **all 50 are `unblockable_incoming` (0 of 50 have a shot in `danger`; all 50 are melee swings)**. Meanwhile, `our_guard_broken` (45) and `own_ball` (40) are both `bad_only`, giving **85 pairs lowering `defend` on ball/shot states and 0 raising it**.
  - Why did `t9` still block incoming shots? In `data-t9`, **`our_guard_broken` had 100 shot-blocking A-boards**! In `run_interventions.py` Test 8 (40 real shot-danger asks), `t9` picks `defend` **30/40 (50.5%)** with the shot vs **7/40 (17.0%)** with the shot removed (vs `step160`: 35/40 = 54.9% with shot vs 31/40 = 42.5% without). And in live `t9` games (`analyze_behaviours.py`, 1,838 shot-danger asks), `defend` (967 picks, 52.6%) gets **-15.4 / -17.7 net**, beating `special_shot` (-21.0), `punch` (-22.2), `special_melee_move` (-28.9), `run_attack` (-32.2), and `special_charge` (-50.7).
  - Because every training starts from the base model (which picks `defend` on **0 of 40** scenario groups at step 0, F4), training with 0 shot-block-raising pairs will starve shot blocking and push the job back onto the automatic reflex.
- **Change:** **Remove `bad_only: true` from `own_ball`** (40 train / 6 dev in [build-flips-timing.mjs](file:///C:/LF2-Remastered/jev-harness/training/build-flips-timing.mjs)). Its A-board is already engine-verified ("enemy ball incoming, block frame 111 took it without losing ≥20 HP"; add a `!brokenGuard` check on A to guarantee it never rewards a guard-breaking block). It was only made `bad_only` on 12-26 to stay under the 8% block cap when `our_guard_broken` took 177 slots (F51). Removing `bad_only` puts total block-raising pairs at **90/2,395 (3.76%)** — well under half the 8% cap, cleanly balanced as **50 melee swings + 40 hostile shots**.

#### 4e–4f. Idle jumps & drain moves
- Plain idle jumps (`jump_up`/`jump_over`/`jump_back` with no danger, enemy calm) are virtually nonexistent (**3 `jump_up`** in 49,205 asks); almost all "idle jumps" are either close `jump_attack` (see U1) or unpaid Louis transforms (1b).
- Post-12-26 two-choice drain menu (`analyze_behaviours.py`): at close range (≤120 px), `t9` stops early **67/153 (43.8%)** (net +9.1 vs `carry_on` +17.8); with enemy down, carries on **15/23 (65.2%)**. Cause: `t9` never trained on the two-choice menu; `drain_stop` (24 train / 3 dev) covers it in `pairs-1228/draft` (worth bumping dev from 3 → ≥5 if moments allow).

---

### Section 5: After a throw or a launch: leap attack, not jump attack

- **Frame count & reachability (PROVEN — `throw_leap_exact.py` over `build/*.json` for all 10 base fighters):**
  - Every fighter's throw (`f232`) launches at `vx = 13 px/tick`, `vy = -7` (`-9` Henry), locking the thrower for **7 ticks (0.23 s)** (`8 ticks = 0.27 s` Henry).
  - The thrown enemy lands at **12 ticks (0.40 s)** (`14 ticks = 0.47 s` Henry) at **189 px** (`215 px` Henry, `196 px` Louis).
  - At the **very first tick** our fighter can act (tick 7), the thrown enemy is already **124 px away** (`137 px` Henry) with only **5 ticks (0.17 s)** of air time remaining (`6 ticks = 0.20 s` Henry).
  - **Who can reach a mid-stage thrown enemy before touchdown?** **0 of 10 base fighters**, even at **0 ticks** of reaction delay:
    - Rudolf `leap_attack` (`D→J`, first hit 7t = 0.23 s): misses by 2+ ticks.
    - Deep `leap_attack` (`D↑J→A`, first hit 15t = 0.50 s): misses by 10+ ticks.
    - Davis `leap_attack` (`D↑J→A`, first hit 21t = 0.70 s): misses by 16+ ticks.
    - `jump_attack` (`J+A`, 5t takeoff + 2–6t swing, 0 horizontal travel, 33–62 px reach): misses in both time and distance.
  - (Exceptions: throwing into a **stage wall** that clamps the enemy's X, an **uppercut/lift launch** with low `vx`, or catching an enemy who **flips upright**. John has no `leap_attack` — clip 6.4 was a `dash_attack` / air strike on a reachable target.)
- **How big in live games (`analyze_deep.py`, 52 real throws in 192 `t9` games):** First pick after throw: `jump_attack` **16 (31%)**, `run_attack` **15 (29%)**, `special_leap_attack` **8 (15%)**, `special_fire_run` **5 (10%)**. Only **2 of 52 (3.8%)** dealt >35 HP in 45t (1.5 s); **0** mid-stage `jump_attack` or `special_leap_attack` follow-ups added damage beyond the 30 HP throw landing.
  - Examples: `runs/2026-12-19T22-53-23` tick `1028` (Rudolf throw → +7t `special_leap_attack` at dist 37, lands in 12t → 30 HP only); `runs/2026-12-19T22-58-36` tick `275` (Woody throw → +8t `jump_attack` at dist 58 → 30 HP only).
- **Cause (PROVEN):** Mid-stage throw→leap is physically impossible; `jump_attack` is picked at +6–8t because the enemy is still 37–58 px away and `melee_out_of_reach` praised `jump_attack` up close, while no pair lowers `jump_attack`/`special_leap_attack` when `strike_tick > lands_in_ticks + 1`.
- **Change:** Do **not** teach throw→leap. Fix U1 (`jump_attack` `bad_only` in `melee_out_of_reach`), and optionally revive **`jump_at_falling` (`bad_only: true`, 20–25 train / 6 dev)** from [build-flips-timing.mjs](file:///C:/LF2-Remastered/jev-harness/training/build-flips-timing.mjs) (making it `bad_only` avoids the faulty A-board hit-credit bug from F53).

---

### Section 6: Falls and landings

#### 6a. Flips up beside the stage edge & getting up into the same arrow/attack
- **How big (`analyze_behaviours.py`, `analyze_deep.py`):** `flip_up` totals **905 picks**, dealt 4.5, lost **32.0 (1.5 s) / 41.2 (2.0 s)**, net **-27.5 / -31.9**, total **-28,894 net HP** (#5 drain in the entire game):
  - **Edge (`room_behind ≤ 60`, non-thrown):** flips **74/101 (73.3%)**. Vs enemy attacking/shooting: `flip_up` (n=59) **-60.2 net** (67.4 lost, 76% hurt) vs `stay_down` (n=10) **-13.2** (**47 HP worse**). Vs calm: `flip_up` (n=15) **-27.8** vs `stay_down` (n=17) **+2.3** (**30 HP worse**).
  - **Open stage (`room_behind ≥ 200`, non-thrown):** vs enemy attacking/shooting, flips **568/676 (84.0%)**, **-29.1 net** vs `stay_down` (n=108) **-11.4** (**18 HP worse × 568 = ~-10,000 HP**). Vs calm: flips **119/253 (47.0%)**, **-30.8** vs **-1.1**. Vs shot in `danger`: flips **9/39 (23.1%)**, **-58.1** vs **-0.8**.
  - **Getting up into the same arrow/attack (10.5, 11.3, 11.5):** **256 repeated flip-hurt loops** (≤150t = 5.0 s apart), led by Louis (53), Henry (48), Freeze (44), Woody (33). At the exact ask tick of the ~590 hurt flips, the enemy was **already `attacking` (271), `shooting` (113), or `winding_up_attack`/`casting` (57)** = **441/590 (75%)**, while only **9** had a shot already in `danger`. So **the model WAS told in time** via `threats[0].doing`.
  - Examples: `runs/2026-12-19T22-53-23` ticks `602` & `630` (Rudolf vs Deep, edge `room=0`, lost 107); `runs/2026-12-19T22-54-53` ticks `290`, `367`, `436`, `500` (4 consecutive flip-hurt loop vs Woody shooting); `runs/2026-12-19T23-13-13` tick `35` (Firen flips into Henry arrow in `danger`, lost 120).
- **Cause (PROVEN — `run_interventions.py` Test 5 + [build-flips-falls-report.json](file:///C:/LF2-Remastered/jev-harness/scratch/pairs-1228/draft/build-flips-falls-report.json)):**
  - In Test 5 (40 non-thrown falls), `flip_up` prob is **flat across `room_behind`**: `room=0` **64.6%** (35/40), `room=40` **65.0%** (35/40), `room=400` **67.1%** (38/40). Against attacking/shooting enemies it stays **50.1–55.6%** (27–31/40); even with a shot due in 25t it flips **29/40 (55.7%)** (only dropping to 13/40 = 40.6% at 15t).
  - Why? `flip_up_edge` had only **8 train pairs in `data-t9`** and still only **10 train / 1 dev in `pairs-1228/draft`** (way below the 30–50 pairs needed for a numeric threshold, F64) because [build-flips-falls.mjs](file:///C:/LF2-Remastered/jev-harness/training/build-flips-falls.mjs) only accepts hits inside the 3-tick crouch (throwing away 173+ edge hits right after crouch) and capped `maxPerRun: 2` (dropping 11 of 21 valid crouch hits), which also forced `select_flips.py` to chop `thrown_fall` from 50 → 5! And **0 pairs** lower `flip_up` when the enemy is shooting/attacking or a shot is due.
- **Change:**
  1. **Expand `flip_up_edge`** to **30–40 train / 8+ dev** (`bad_only: true`, keeping `thrown_fall` at ~15–20 train / 6 dev so `flip_up` stays alive on throws): raise `maxPerRun` 2→5 and accept proven edge hits through touchdown + 10t (0.33 s), where `stay_down` is still lying bodyless (~41t = 1.4 s).
  2. **Add `flip_into_shot_or_strike` (`bad_only: true`, 30–40 train / 8 dev):** non-thrown fall where a shot is due in `danger` (14–30t) OR the enemy is `shooting`/`attacking` and the saved tick log proves the flip took damage within 25t (0.83 s) while `stay_down` stays bodyless; contrasted with safe calm falls; `ruled_out: ['flip_up']`.

#### 6b. [Open question] Landing moves: what is good, by distance and enemy action?
- **How big (`analyze_behaviours.py`):** `t9` picks `land_dash_toward` in **859/1,071 (80.2%)** of landings (`step160`: 0%), costing **35.1 HP lost (1.5 s) / 45.4 (2.0 s)**, net **-28.3 / -33.9**, total **-29,139 net HP** (#4 drain overall).
  - Examples: `runs/2026-12-19T22-51-33` tick `516` (Rudolf dashes toward John attacking at 282 px, lost 55); `runs/2026-12-19T22-55-37` tick `2158` (John dashes toward Davis at 223 px, lost 115).
- **Cause (PROVEN — `run_interventions.py` Test 6, 40 landings):** `t9` is locked onto `land_dash_toward` across every condition: `d40 calm` **39/40 (84.1%)**, `d220 calm` **39/40 (78.0%)**, `d350 calm` **39/40 (78.3%)**, `d220 atk` **36/40 (48.1%)**, `d220 shot 6t/12t` **38/40 (64.7–66.7%)**. Cause: `landing_dash_into_hit` (36 pairs) praised `land_dash_toward` everywhere (removed 12-28) while `landing_dash_edge` (60) lowered `land_dash_away`.
- **Data-backed landing matrix (`analyze_landings_all.py`: 459 crazy runs, 8,492 landings; cross-checked with F54/F55's 4,100–4,560 controlled flip landings):** *(Note: 499 of the `land_roll` picks in `analyze_landings_all.py` came from 12-12/12-13 `step160` plain jumps in neutral, not contested flips, so flip-roll outcomes rely on F54/F55.)*
  - **Close (`0–120 px`, inside dash carry ~180–210 px), no shot:** Standing still (`wait`) is **worst** (**-38.5 to -46.0 net** in `analyze_landings_all.py`; F54 **-15 to -21**) because the 3-tick (0.10 s) crouch leaves you in melee reach. **`land_dash_away`** (when room behind > 1/4 dash; F55 at 60–120 atk: **-2** vs dash-toward **-14** vs wait **-21**) or **`land_dash_toward`** (flies over/past the enemy, especially when cornered at `room_behind ≤ 60`: **-27.6** vs wait **-38.5**) are the good escapes.
  - **Mid-to-far (`121–350+ px`, lands short in front of enemy), no shot:** **`land_dash_toward` is worst** because dash-landing crouch `frame 219` cannot dash again: 121–200 atk **-57.9** (90% hurt) vs wait **-22.1**; 201–350 atk **-79.7** (94% hurt); F54/F55 calm 120–400: **`wait` (+3 to +5)** and **`land_dash_away` (+5)** beat **`land_dash_toward` (-10 to -25)**.
  - **Shot on our line (`danger`):** **`land_dash_toward` is catastrophic** (**-64.8 net**, 91% hurt, 64 cases) — flies body-first into the shot. **`land_roll`** clears shots arriving inside its ~10–12t bodyless window; **`wait`** (then block) or **`land_dash_away`** when the shot arrives later.
- **Change (leaves the good choice standing without spoon-feeding):**
  1. Keep `landing_dash_into_hit` **out**.
  2. Add **`landing_dash_short`** (`bad_only: true`, 25–30 train / 6+ dev) from existing [build-flips-landing-distance.mjs](file:///C:/LF2-Remastered/jev-harness/training/build-flips-landing-distance.mjs) — lowers `land_dash_toward` when `distance ≥ carry + 40`.
  3. Add **`landing_dash_into_shot`** (`bad_only: true`, 20–25 train / 6 dev) — lowers `land_dash_toward` when a hostile shot in `danger` overlaps dash frames `213/214`.
  4. Cap `landing_dash_edge` from 60 → **25–30 train** so lowering `land_dash_away` at the wall doesn't suppress `land_dash_away` mid-stage.

---

### Section 7: Holds

- **How big (`analyze_behaviours.py`, 73 first-hold asks in `t9`):** `throw_forward` **47 (64.4%, +28.3 / +26.4 net, 0% hurt in 1.5 s)**, `punch_held` **12 (16.4%, +26.4 / +28.6 net)**, `then_followup` special **9 (12.3%, +42.7 / +39.9 net)**, `throw_backward` **4 (5.5%, +29.8)**, `turn_into_held` **1 (+57.0)**. Example: `runs/2026-12-19T22-50-12` tick `1185` (Henry `throw_forward`, +30 / 0 lost).
- **Cause:** `hold_fifth_punch` (21 pairs) lowered punches — already removed on 12-28. Immediate throws are safe and net +26 to +28 HP.
- **Change:** **Leave alone** (owner ruling; keep quiz fact + `hold_special_mp`).

---

### Section 9: Firen's explosion

- **How big (`analyze_behaviours.py`, Firen asks offering `special_explosion`):**
  - Unpaid (MP < 300, HP > 40): **224/3,252 (6.9%)** — 163 at >120 px, 17 at 94–120 (net **-27.4** vs -13.6 other), 44 at ≤93 px.
  - Low HP (HP ≤ 40, MP ≥ 300): **0/64 (0.0%)** — obeyed perfectly.
  - Valid (MP ≥ 300, HP > 40): ≤93 px **13/26 (50%, +14.5 net** vs -7.1 other); 94–120 px **6/8 (75%, +5.5)**; **>120 px: 9/9 (100%!)** picked explosion out of reach (e.g., `runs/2026-12-20T06-28-16` tick `1444` at 136 px, lost 40 self-HP, dealt 0; `runs/2026-12-23T01-25-13` tick `661` at 134 px).
- **Cause (PROVEN — `run_interventions.py` Test 7, 30 Firen asks at MP = 400, HP = 200):** Explosion mean prob **increases** outside its 93 px reach: `40 px` 10.0% → `90 px` 8.4% → `140 px` 10.5% → **`200 px` 13.5% (2 top)** → `450 px` 12.1% (1 top). `pairs-1228/draft` fixed the `data-t9` bug (0 far explosion pairs raise it now; all 24 far boards are `bad_only`), **but 0 pairs lower explosion when out of reach**.
- **Change:** Add **`explosion_out_of_reach`** (`bad_only: true`, 15–20 train / 5 dev): MP ≥ 325, HP > 60, A enemy ≤75 px vs B enemy ≥140 px, `ruled_out: ['special_explosion']`.

---

### Section 10: Off camera

- **How big (`analyze_behaviours.py`, 4,850 `on_screen: false` asks):** `run_out` **1,526 (31.5%)**, `special_shot` **1,039 (21.4%)**, `close_in` **951 (19.6%)**, `defend` **494 (10.2%)**, `run_attack` **248 (5.1%)**, `special_melee_move` **206 (4.2%, -8.9 / -11.6 net)**. Compare on-screen 380+: `run_out` **12.5%**, `close_in` **30.3%**. Direct HP lost off camera is tiny (1.1–1.8 HP), but stalls fights off screen.
- **Cause (PROVEN F46):** `run_out_at_edge` & `melee_out_of_reach` correlated `on_screen: false` with running/failing. Already repaired on 12-28 (`offscreen_no_attack` 62 train / 8 dev + `offscreen_close_in` 50 train / 5 dev).
- **Change:** **Leave alone.**

---

### Uncatalogued High-Cost Findings (Not in `behaviour-stage.md`)

1. **U1. Ground `jump_attack` at close range (≤80 px) & on broken guard — #2 biggest net HP drain in the entire game (-59,727 net HP total):**
   - `analyze_deep.py`: against attacking enemies ≤80 px, `t9` picks `jump_attack` **1,571/6,620 (23.7% vs 1.3% in `step160` — an 18× regression)**, losing **39.8 HP (net -31.6 / -36.3, 85% hurt)**; against calm enemies ≤80 px, **385 picks** (**-12.5 / -16.9**); in `broken_guard`, **344/1,267 (27.1% vs 9.3% `step160`)**, losing **55.4 HP (net -51.4 / -54.8, 97% hurt — 28 HP worse than specials!)**. Only **72** of ~2,000 close `jump_attack` picks were in the air; 396 were from `blocking`, 343 `broken_guard`, 293 `staggered`, 282 `standing`. Every fighter does it (Woody 339, Deep 239, John 234, Freeze 195, Rudolf 185, Davis 116).
   - Examples: `runs/2026-12-19T22-50-12` tick `92` (Henry `jump_attack` at 20 px, lost 91 / dealt 0); `runs/2026-12-19T22-51-33` tick `1627` (Rudolf `jump_attack` at 55 px, lost 50 / dealt 0).
   - **Cause (PROVEN):** `melee_out_of_reach` added 86 `jump_attack` pairs for `t9` (still **88 in `pairs-1228/draft`**, the #6 most-raised move in the entire dataset!) **without `bad_only: true`**, actively praising slow 7–11t `jump_attack` from the ground at close range.
   - **Fix (P0, zero new data):** Set `bad_only: true` on `jump_attack` rows in [build-flips-reach.mjs](file:///C:/LF2-Remastered/jev-harness/training/build-flips-reach.mjs).
2. **U2. Walking straight into a shooting enemy (`close_in` at 81–200 px while `enemy.doing == 'shooting'`):** **682/1,573 (43.4% vs 0.1% `step160`)**, losing **35.4 HP (net -28.2 / -33.5, 87% hurt)** (e.g., `runs/2026-12-19T22-51-33` tick `1182`, Rudolf `close_in` at 183 px, lost 55). Likely lifted by `close_in`-raising pairs (`field_punishes_walk_in` 41 + `offscreen_close_in` 50); monitor after fixing `own_ball` block-vs-shot.
3. **U3. Close passive blocking into guard breaks (`defend` ≤80 px vs attacking):** **2,202/6,620 (33.3% vs 53.5% `step160`)**, **-38.4 / -44.9 net** (**67% broken guard within 30t / 1.0 s**; total **-92,465 net HP**, #1 overall drain; e.g., `runs/2026-12-19T22-50-12` tick `96`, lost 91). Already improved over `step160` (6.59 vs 8.91 GB/game) and expected to drop further once `our_guard_broken` stops raising block; monitor after training.

---

## What Must Not Break (Strengths & Checks)

1. **Overall fight strength & lower guard breaks:** `t9` wins **43/191 (22.5%)** vs `step160` **4/45 (8.9%)**, with **6.59** vs **8.91** guard breaks/game.
   - *Check:* 40-game crazy eval batch (`touchup/tools/guard-breaks.mjs` + win/HP table); guard breaks should stay ≤6.5/game.
2. **Never blocking with a broken guard:** **0 of 1,267** (`broken_guard` asks).
   - *Check:* `eval_flips` `our_guard_broken` `top_ruled_out == 0` and live count `defend` at `stance == 'broken_guard'` == 0%.
3. **Specials out of a block (clip 16.1):** **17.5%** (1,615/9,226) from `blocking`, saving **+10.4 HP** over staying in `defend`.
   - *Check:* Live `stance == 'blocking'` special pick rate ≥15% with lower 30t GB rate than `defend`.
4. **Blocking live hostile shots (when guard holds):** **52.6%** live; **50.5% with shot vs 17.0% without** in Test 8.
   - *Check:* `own_ball` A-board `mean_p_good` ≥0.40 and Test 8 shot-vs-no-shot contrast gap ≥+25 pp (why P1 removes `bad_only` from `own_ball`).
5. **Respecting Firen's 40 HP explosion floor:** **0/64 (0.0%)** live; **0/160** in F65 sweep.
   - *Check:* `price_sweep.py` HP curve at eval steps (≤2% below 40 HP, ≥50% above when close & MP≥300).
6. **Respecting punch/jump_attack out-of-reach & weak-hit-at-falling rules:** `punch` drops **24.8%→1.5%** across 45–420 px; `jump_attack` >120 px fell to **15** picks in 192 games; weak punch at falling **6/1,708 (0.35%)**.
   - *Check:* `melee_out_of_reach` dev `top_ruled_out ≤ 5%` (especially after setting `bad_only` on `jump_attack`!) and `juggle_weak_hit` dev pass ≥90%.
7. **Not walking or shooting into John's field & punishing dizzy with grabs/run-attacks:** `grab` on dizzy/broken enemy **252/955 (26.4%, +31.1 net)**; `run_attack` **+39.0 net**.
   - *Check:* `field_punishes_walk_in`, `own_field_shot`, and `grab_after_recovery` dev pass ≥90%, plus live dizzy `grab` rate ≥20%.
8. **Valid Louis transforms below 150 HP:** **83/401 (20.7%, +23.0 net in 2.0 s)** — don't suppress valid transforms while fixing >150 HP.
   - *Check:* `price_sweep.py` Louis HP curve (high below 150 HP, near 0% above 150 HP).

---

## Final Ranked Changes for This Training (8 Changes, Best First)

1. **Set `bad_only: true` on `jump_attack` rows in `melee_out_of_reach` (88 train / ~18 dev, already built)** — eliminates the #2 net HP drain (-59,700 HP: 23.7% close `jump_attack` vs atk, 27.1% on broken guard) without touching `punch` reach or needing new pairs. *Risk:* `jump_attack` might drop slightly in the air too; *check:* air `jump_attack` rate & `melee_out_of_reach` dev `top_ruled_out`.
2. **Expand `flip_up_edge` to 30–40 train / 8+ dev (`bad_only: true`, keeping `thrown_fall` at ~15–20 train / 6 dev)** — fixes the 73% edge-flip rate (-47 HP/flip vs staying down) and stops `select_flips.py` from starving `thrown_fall`. *Risk:* could lower mid-stage thrown flips if `thrown_fall` is too small; *check:* `thrown_fall` dev pass ≥90% & Test 5 `room=0` vs `room=400` gap.
3. **Add `flip_into_shot_or_strike` (`bad_only: true`, 30–40 train / 8 dev)** — directly targets the 256 repeat flip-hurt loops and 568 mid-stage flips into attacking/shooting enemies (-10,000+ net HP). *Risk:* over-staying down on safe falls; *check:* Test 5 calm mid-stage flip rate stays ≥30% and thrown falls stay ≥85%.
4. **Add `landing_dash_short` (25–30 train / 6+ dev, `bad_only: true`) + `landing_dash_into_shot` (20–25 train / 6 dev, `bad_only: true`), and cap `landing_dash_edge` to 25–30** — replaces the removed `landing_dash_into_hit` pairs without spoon-feeding one landing move, cutting the #4 HP drain (-29,139 HP). *Risk:* too few `land_dash_toward` escapes up close; *check:* Test 6 `d40_calm` keeps `land_dash_toward`/`land_dash_away` high while `d220+` and `shot` drop `land_dash_toward` below 20%.
5. **Remove `bad_only: true` from `own_ball` (40 train / 6 dev; add `!brokenGuard` guard on A-board)** — plugs the shot-blocking hole left after 12-28 repairs (total block-raising pairs 50→90 = 3.76%, well under 8% cap, balanced 50 melee + 40 shots). *Risk:* slight lift in idle blocking; *check:* Test 8 shot-vs-no-shot gap ≥+25 pp and floor-block rate stays low (<10%).
6. **Add `own_field_duplicate` (`bad_only: true`, 20–30 train / 6 dev)** — stops John casting a second field within 40 px of an existing field's spawn spot (currently 32.7%, 5.3× higher than with no field). *Risk:* suppressing first field casts; *check:* Test 1 `no_field` & `field_dist_250` stay active while `field_dist_10`/`40` drop below 5%.
7. **Add `close_shot_punished` (`bad_only: true`, 25–30 train / 6 dev)** — complements 12-28's `ball_overlap_miss` `bad_only` fix by covering the 41–70 px zone where enemy swings hit before the shot leaves the hand (frame-timing proven). *Risk:* hurting medium-range shooting (90–120 px); *check:* Test 3 shot prob low at ≤65 px, ≥30% at 90–240 px.
8. **Add `moving_melee_out_of_reach` (`bad_only: true`, 30–40 train / 8 dev, `dist > travel + reach + 40`) + `explosion_out_of_reach` (`bad_only: true`, 15–20 train / 5 dev, enemy ≥140 px vs ≤75 px)** — gives moving melee specials and Firen's explosion real distance sense (and stops 9/9 out-of-reach valid explosions). *Risk:* reducing close explosions; *check:* Test 7 explosion prob stays ≥15% at 40–70 px and drops <2% at ≥140 px. *(Note: if keeping strictly to 8 distinct builder edits, `explosion_out_of_reach` is the smaller/easier half to fold into `build-flips-reach.mjs` alongside moving melee specials.)*

### What to Leave Alone
- **1b (Louis transform), 3 (run away / dizzy B3), 4a (floor blocks), 10 (off camera):** Already addressed by 12-28 repairs (`louis_armour_hp`, `run_out_at_edge` `bad_only`, `lying_filter_off` 30 + no KL copy, `our_guard_broken` `bad_only`, `own_ball`, `offscreen_*`) — measure after training before adding more.
- **7 (Holds — immediate throws):** Safe and +26–28 net HP; `hold_fifth_punch` is already out; owner says don't force punches.
- **5 (Throw → leap attack):** Physically impossible mid-stage for all 10 fighters; do not teach it (U1's `jump_attack` fix already cleans up most throw whiffs; optionally revive `jump_at_falling` `bad_only` only if budget allows).
- **`run_attack` from far (>300 px) & punch whiff streaks:** `run_attack` at 300+ is net +8.2 HP; whiff streaks are rare (0.27/game, -0.3 net).
- **U2 (mid-range `close_in` into shooter) & U3 (close `defend` → guard break):** Monitor after training rather than patching `close_in` or `defend` prematurely.

---

## Open Questions
1. For **change 2 (`flip_up_edge`)**, does the owner approve relaxing the edge-hit receipt from strictly inside the 3-tick (0.10 s) crouch frame `215` to up to 10 ticks (0.33 s) after touchdown (still strictly inside `stay_down`'s ~41-tick / 1.4 s bodyless lying window) so `flip_up_edge` can reach 30–40 train / 8+ dev pairs?
2. For **change 5 (`own_ball`)**, removing `bad_only: true` restores shot-blocking coverage (90 block-raising pairs total = 3.76% of train); should `own_ball`'s A-board also include arrows and throwing stars blocked on frame 111, or stay balls-only as currently built?
3. For **change 1 (`melee_out_of_reach`)**, should `bad_only: true` apply only to `jump_attack` (88 pairs, keeping `punch` raised up close) or to the whole `melee_out_of_reach` family? (Recommendation: `jump_attack` only, since `punch` is fast and healthy at close range.)

conversation: 728b7f58-20f6-4858-9167-051c39176586

[exited with code 0]
