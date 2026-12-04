agy `review-does-our-lf2-decision-model-b8ms`

## Bottom Line

**No — the current pipeline does not match what the owner asked for, and the owner’s instinct ("it's as if we are spoon-feeding it a bunch of optimal solutions") is dead right.** What you built is not a decision model that learns game facts and reasons from them to win; it is a **rule compiler disguised as knowledge distillation**. Every time the student failed at a tactic (spending MP when ahead, beating incoming balls, teleporting at range/drinkers, chaining combos, not flipping out of Henry’s flute), the pipeline added a **teacher-only script/advice sentence** telling Drex Max what move to pick, relabeled game states so Drex Max obeyed the script, stripped that script from the student’s copy, and distilled Drex Max’s probabilities into a 380M encoder via KL divergence. Zero loss terms anywhere use actual game outcomes (damage dealt/taken, guard breaks, wins), even though 1,604 games and 283,707 judgements with tick-by-tick HP/MP/guard logs sit on disk. The result is a local model capped below an untrained 27B teacher (35–40% CRAZY win rate vs. elephant’s 55%) that memorizes pre-solved habits instead of composing raw facts — and cannot solve the owner’s force-field example both because key state facts are missing and because the teacher itself fires balls straight into John’s force-field cast 69% of the time.

---

## Q1. Inventory of What the Model Is Given

Every live ask is `{ state, questions }` built by `jev-harness/src/state/arena.mjs`, `options.mjs`, and `executor/policies.mjs`. The hosted teacher (`drex-max` / `elephant`) sees the full text; the local student (`vela3-fast`) sees the output of `studentCopy()` (`jev-harness/src/state/student.mjs:95-103`), which mirrors `train_vela.py` (`local-model-bench/scripts/train_vela.py:121-208`).

### (a) Facts About the State or the Rules

**1. Live state JSON (`jev-harness/src/state/arena.mjs:840-901`)**
- `me`: `archetype`, `hp` (`"N of 500"`), `mp` (`"N of 500"` — note: appends advice when full, see (b)), `holding`, `stance`, `punches_this_hold` (when holding), `facing` (`arena.mjs:843-851`). For the student only, `me.name` and `threats[i].name` are prepended (`student.mjs:82,86`; `train_vela.py:197,201`).
- `threats[0..2]`: `id` (if >1 foe), `distance` (`Math.round(gap)`), `side` (`front`/`behind`), `line` (`on your line`/`above you`/`below you`), `line_gap`, `doing` (raw state or `enemyMoveNow(t)` from `enemykit.mjs:279`), `vulnerable`, `open_ticks` (when in `OPEN_STATES`, `arena.mjs:766-775`), `bottle` (`milk`/`beer`, `arena.mjs:777-781`), `hp`, `mp` (`arena.mjs:856-869`).
- `threats[i].special_moves`: full move-list dump for each unique enemy (`enemykit.mjs:222-276`, `arena.mjs:868`). **Stripped from the student** for all 10 taught fighters (`student.mjs:58,87`; `train_vela.py:79,202-203`).
- `danger`: up to 2 hostile airborne projectiles (`what` by ball class via `ballNow`, `distance`, `line`, `line_gap`, `arena.mjs:878-884`) plus active enemy force fields (`what: 'force field'`, `distance`, `side`, `line`, `line_gap`, and mechanical `does`, `arena.mjs:885-893`).
- `phase`: `enemies_left`, `allies`, `ally_status` (`arena.mjs:895-899`).
- *(Missing raw facts actually read into `arena` by `fields.mjs:72-94` and logged in `ticks.jsonl` by `loop.mjs:120-157`, but omitted from `semanticState`: `me.guard`, `threat.guard`, `threat.facing`, `threat.fall`, `me.darkHp`, and stage-edge distances.)*

**2. Mechanical facts in option text & instructions**
- **MP/HP costs**: `MP cost N.`, `HP cost N.`, `Costs no MP.`, `It still works when MP runs out.` (`options.mjs:691-706, 1146-1150`). `MP you have N.` and `HP you have N` are stripped from the student (`student.mjs:29-30`, `train_vela.py:145-146`); `MP cost N.` is dropped on 50% of training rows (`--price-out 0.5`, `train_vela.py:76,159,182-183`) but **still kept in live student play** (`student.mjs:10`).
- **Move startup, speed, reach, damage, hits, volley, falloff, knock-down, freeze/fire, guard break, ball class**: `moveFacts()` (`options.mjs:804-830`), `fireText()` (`849-854`), `ballClassText()` (`862-871`), `reachText()` (`879-905`), `FORM_TEXT` (`949-954`), `guardText()` (`1046-1059`), `volleyText()` (`1093-1115`), `effects()` (`1125-1137`), `describeMelee()` (`1335-1365`), `UTILITY_TEXT` (`1232-1286`), `formText()` (`1161-1179`), `frozenNote()` (`1292-1297`), `firstTicks()` (`836-841`).
  - *Stripped from student always*: ball classes (`student.mjs:19-21`), `Damage is N` (`student.mjs:22`), Louis's `"It only works below 150 HP."` (`student.mjs:28`).
  - *Stripped from student in lean/play mode* (`LEARNED`, `student.mjs:44-52`, `train_vela.py:162-170`): knock-down/stagger lines, `, reaching about N`, melee move opening description before `It hits N ticks after the keys` (re-injected for `dash_attack` at `student.mjs:74`), and hold punch/stand-up timings.
- **Exact dynamic timings**: `keysIn()` answer wait (`options.mjs:135`), `leapText()` jump ticks & landing ticks (`1189-1193`), `runText()` MP-loop duration & travel (`920-942`), `lineText()` depth offset (`1031-1034`), `dashDepthText()` (`793-802`), `jumpBackFacts()` takeoff & carry (`603-608`), `roll_away` 9-tick startup & carry (`612-616`), `fallOptions()`/`fallFacts()` crouch vulnerability & stage-edge bound (`1531-1577`), `gripOptions()` punch damage, throw damage/distance/stand-up ticks (`1415-1475`).
- **Factual situation notes (`policies.mjs:249-290`)**: enemy off-screen (`254-255`), enemy drinking mechanics (`256-257`), enemy helpless (`258-259`), back to stage edge (`268-269`), holding a block (`270-271`), enemy down/in-air (`272-273`), ball/weapon closing (`274-276`), guard worn (`280-281`), enemy swing landing in N ticks (`282-283`), falling (`231-233`).

**3. Offline Fact School & Recall/Price quizzes (`local-model-bench/scripts/factschool.py`, `train_vela.py`)**
- 42 specials across 10 fighters: keys, MP/HP cost, damage, distance bands, hits, reach, first-hit ticks, knock-down, block interaction, in-air trigger, volley repeats, ball clash, steering, blocked hits, ball-return ticks, invulnerability windows, reverse lookup (`which move`), plus 16 global engine rules (fall thresholds 20/40/60, dizzy 28 ticks, guard break >30, unblockable >60, MP cap/regen, throw 30 HP, 30 Hz) and Round E/F/Fx mechanics (Louis armour, blocking from behind, floor/lying, hold timings, ball meets punch/fire/force-field/ice-ball, super punch per fighter, drinking milk/beer rates, flute no-flip/20 HP, frozen interaction, burning, leaps, specials from guard, Dennis chase-ball 65/40) (`factschool.py:117-387`).
- Dynamic recall rows (`train_vela.py:267-278`) and MP-payability rows on real fight states (`train_vela.py:293-311`).

---

### (b) Conclusions, Derived Judgements, and Advice the Harness Gives It

Critically, this splits into **(b1) advice/conclusions left in the live ask (seen by both teacher and student)** and **(b2) "teacher-only" prescriptions given to Drex Max during relabeling and stripped from the student — baking the harness's preferred decision directly into the student's weights.**

**b1. Live ask (teacher AND student see these):**
- **MP-full waste nudge**: `", full, so the refill is being wasted until you spend some"` (`arena.mjs:744`).
- **Pre-computed `about_to_land` fall-meter arithmetic**: calculates exact fall-meter decay, predicts `"knocks down / dizzies / staggers, unless blocked"` (`arena.mjs:807-839`).
- **Derived enemy-dry tactical conclusion**: `"The enemy has only N MP, less than its cheapest special move (M), so for about T ticks it has only its plain attacks."` (`policies.mjs:216-223, 250-251`).
- **CPU AI behavior hint**: `"This enemy fights from range: when you come within about 100, its computer runs away about half the time."` (`policies.mjs:252-253`).
- **Pre-derived range/reach/MP conclusions in instructions**: `"You are level with the enemy and inside your firing range, so the shot reaches from where you stand."` (`policies.mjs:262-263`); `"The enemy is inside punching range."` (`264-265`); `"The enemy is close enough for your free melee attacks, which cost no MP; an arrow or a special spends MP even at this range."` (`266-267`).
- **Direct tactical advice inside ranged/melee/movement options**:
  - `outswung` warning (`options.mjs:377-379, 395-397`, in **2,943** `drex-1111` rows): `"...so it hits you first. Shots fired this close at a free enemy were hit first about two times in three and almost never landed; get out of its reach or block first."`
  - Archer free-melee prescription (`options.mjs:438-440`, in **4,587** `drex-1111` rows): `"Your ordinary attack and your specials spend MP even point blank, so this is the hit to use up close[, especially now that MP is short], and it saves MP for the specials."`
  - `rush_attack` imperative/verdict (`options.mjs:264-275`): `"Run in and hit it; the first hit also stops the drink."`, `"Close in and hit it before it recovers."`, `"so it recovers before you arrive."`, `"not reeling, so it can move, block and hit back as you come."` (Same arrival/non-reeling verdicts on `run_attack` at `options.mjs:428-430`, plus a bug where `timing()` at `254` says `"The enemy can't act for 9 more ticks"` right before `430` says `"The enemy is shooting, not reeling, so it can move, block and hit back"`.)
  - `painText()` arrival & knock-down calculation (`options.mjs:1011-1021`): pre-computes `arrive > pain.left` and `hit.fall > pain.gone + arrive`.
  - `shotInTime()` & `window`: `"The enemy is helpless right now, so this cannot be answered or blocked."` (`options.mjs:382-385, 394, 424`).
  - `close_distance` imperatives (`options.mjs:530-542`): `"Walk toward it until it is back on screen, then shoot from there."`, `"an attack does more."`, `"Once the shot reaches, hold and fire rather than walking in."`
  - `defend` framing (`options.mjs:571-574`): `"Block what is coming. It goes up at once, so it is the answer to something about to land..."` vs. `"Nothing is coming at you right now."`
  - `downJump` framing (`options.mjs:623-627`): `"The enemy is down. Jump back out of its reach before it gets up... It covers the ground quicker than walking and, unlike a run, you land turned toward it and ready."`
  - `inlineDanger()` pre-computed clash/arrival/field verdict (`options.mjs:730-776`): computes `eta <= out` (`"so it hits you before this is out"`), computes `clashRank` comparison (`"is wiped out by this one"`, `"goes through this one"`), and explicitly tells each ball/walk option what an active force field does to it (`764-774`).
  - `moveFacts()` melee reach verdict (`options.mjs:416-420`, `883-884`, `901-903`): `"The enemy is already inside its reach."` / `"The enemy is close enough to take the full N."`
  - `fallFacts()` (`options.mjs:1568`): `", inside punching range"`.

**b2. Teacher-only prescriptions (sent to Drex Max, stripped from student by `student.mjs:15-41` and `train_vela.py:121-157`):**
- **MP-short consequence** (`options.mjs:698`, `1471`): `"You are N short, and a special does not start without its MP: picked now, nothing comes out until your MP reaches M, in T ticks."` (stripped: `train_vela.py:121`).
- **Well-ahead spending command** (`policies.mjs:288-289`, **588** rows in `drex-1111`): `"You are well ahead, X HP to the enemy's Y: this is the time to spend MP, or HP on a move that costs it, on a special that lands, since a hit or two more ends the fight."` (stripped: `train_vela.py:138`).
- **Automatic-block + ball-counter command** (`policies.mjs:278-279, 299-308`, **199** rows with `stopNotes`): `"Your block goes up by itself..."`, `"It stops the coming ball before it reaches you, ahead of your automatic block, so it beats blocking the ball."`, `"Short of its MP it does not start: block the coming ball instead."` (stripped: `train_vela.py:139-141`).
- **Teleport-use playbook** (`options.mjs:1209-1230`, **265** rows): when `nearest > 340` or drinking `> 150` and ball can't hit, injects why ball fails, walk-vs-teleport tick comparison, and `"You land 120 from it: close enough to rush in and hit it, or a few steps from punching it."` (stripped: `train_vela.py:153-156`).
- **Hard-coded per-fighter combo script** (`relabel_drex.mjs:168-186`, **2,506** rows in `combo.jsonl`, oversampled **3x** in FxC at `colab_Fx.sh:81`): `"Combo for <Fighter>: the enemy is staggered... pick punch from where you stand... Once it is in the dance of pain, finish it with <exact option keys and damages>. That is the combo."` (stripped: `train_vela.py:150`).
- **Henry’s flute command** (`relabel_drex.mjs:310`, **391** rows): `"Henry's flute has lifted you: you cannot flip upright before you land, as pressing Jump does nothing, and you lose 20 HP when you land."` (stripped: `train_vela.py:148`).
- **Would-miss verdict** (`options.mjs:41-46, 304`): `"The enemy is lying on the ground... so this would miss now."` (stripped: `train_vela.py:137`).
- **2026-11-19 teacher-only notes (not yet in any student training)**: ground fire (`policies.mjs:285-286`, stripped `student.mjs:38`) and heavy/unblockable defend warnings (`options.mjs:579-580`, stripped `student.mjs:40`).
- **Matchup quiz "optimal answer" oracle** (`matchup_quiz.mjs:38-49`): computes a single hard target (`1.0`) using `stopsBall()` + a hand-ranked `tier()` + lowest MP, or `defend` (90% of rows are `defend`, `taught-ledger.md:84`).

---

### (c) Options Withheld by Filters (and Control Overridden by Code)

**1. Live menu filters in `jev-harness/src/state/options.mjs`**
- **Active `JUDGEMENT` filters (`options.mjs:34`)** (on in live play, off during `relabel_drex.mjs` via `MENU_FILTERS_OFF=judgement`):
  - `targetDown`: hides melee attacks (`options.mjs:302,306`, except leaps vs. `in_the_air`), ranged attacks (`360`), `roll_away` when unthreatened (`610`), `jump_back` unless `downJump` (`628,637`).
  - `inBand`: hides short-lived/falloff shots beyond `max(0.6 * range, min(standoff, range))` (`options.mjs:355-356, 362`).
  - **Bug/leak**: `rush_attack` is unconditionally skipped on `targetDown` (`options.mjs:259-260`) **without checking `filterOn('targetDown')`**, so even `MENU_FILTERS_OFF=judgement` leaves it hidden. Similarly, `teleport_to_enemy`, `lift`, and `grab` are hidden on `targetDown` under the `needs` rule (`options.mjs:452-454, 465`), even though teleport works on a lying enemy (`taught-ledger.md:119`).
- **Always-on menu exclusions / caps**:
  - `jump_attack`: permanently excluded from every menu (`options.mjs:320`).
  - `cap` (`dedupe`): collapses plain melee to ≤4 and plain ranged to ≤3 by `(damageTier, mpTier)` (`options.mjs:330-334, 367-369, 1314-1326`).
  - `offScreen`: hides ranged attacks when `!targetOnScreen` (`options.mjs:361`).
  - `needs`: hides utility moves when code judges nothing to act on (full HP, no allies, holding weapon, no `lastForm`, or `targetDown` above) (`options.mjs:448-465`).
  - `cannotStart`: hides transforms and Defend-combos whose input cannot start from `myFrame` (`options.mjs:470-472, 661-668`).
  - `turnedInto`: hides `ja` specials while Rudolf is transformed (`options.mjs:191-196`).
  - `room`: hides `run_out` (`<150`), `roll_away` (`<180`), `jump_back` (`<carry`) near stage edge (`options.mjs:518-522, 609-620, 628-640`).
  - `cannotEvade`: hides `jump_back` while reeling/blocking/guard-broken/down (`options.mjs:86, 629, 638`).
  - `atStop`: hides `close_distance` when inside `reachStop` while offering `close_in` (`options.mjs:553-556`).
  - `landingOptions` gating: only offers `roll` if a projectile is aligned, `dash_away` if enemy attack reaches now and dash clears it, `dash_toward` if enemy is `vulnerable` (`options.mjs:1602-1633`).
  - `if_blocked` gating: only asked when `blockStrikeMoves` has >1 move and enemy is within 110 (`policies.mjs:36-37, 370-381`); when 1 move, `drexPolicy` fills it in automatically (`policies.mjs:185-187`).
  - `executor`: drops any option where `planAction()` returns `null` (`policies.mjs:115-117`, `actions.mjs:655-974, 1658-1664`).
  - Mode lock: holding an enemy forces `gripOptions` only (`policies.mjs:52-57`); falling in flip window forces `fallOptions` only (`policies.mjs:59-63`).

**2. Reflex & executor decisions that override or narrow the model's choice (`reflex.mjs`, `loop.mjs`, `actions.mjs`)**
- `createReflex()` (`reflex.mjs:412-584`) takes the keys ahead of the model for: `grip` (`444-448`), `fire_step` (`454-462`), `lane_dodge` (`470-529`), `block_thrown` (`538-564`), `block_swing` (`566-575`), and `grab_dizzy` (`582, 715-724`).
- Model specials can only override `block_thrown` if `stopsBall()` or `dodgesBall()` approves them in code (`loop.mjs:530-536, 599-600`; `reflex.mjs:104-136`).
- `blockStrike()` decides *when* to strike from block (`reflex.mjs:694-700`, `loop.mjs:658-666`).
- Automatic `closeStopAt` Stops A (firing standoff) & C (minimum gap) remain hardcoded (`actions.mjs:737-753`, `closing-distance-redesign.md:44`).
- Short-of-MP melee fallback: if the model picks an unaffordable special within plain punch reach, the executor silently substitutes a plain punch (`taught-ledger.md:248`).

---

## Q2. Is the Training Signal Pure Imitation of an Advised Teacher? What Ceiling Does That Impose?

**Yes — 100% of the training signal is supervised imitation of Drex Max plus deterministic rule-table quizzes. Zero part of the pipeline learns from game outcomes.**

- **Loss function (`train_vela.py:334-340, 483`)**: soft cross-entropy (`-(t * log_softmax(lg)).sum()`) against Drex Max's probability vector `target` (`relabel_drex.mjs:402-403`), mixed with hard cross-entropy (`1.0` targets) on `factschool.py`, `matchup_quiz.mjs`, `recall_row`, and `price_row`.
- **No outcome signal anywhere**: Neither `relabel_drex.mjs`, `export_train.mjs`, `fx_bundle.py`, nor `train_vela.py` ever reads `manifest.loop.outcome`, HP dealt, HP taken, or `ticks.jsonl` post-ask deltas. Outcomes are only used manually after the fact to diagnose losses and write *more* teacher-only prompt instructions (which are then relabeled and distilled).
- **The teacher itself is advised — and flawed**:
  - Drex Max was never trained on LF2; without state/advice, it scored **19.7–51.5%** on the move-facts quiz (`taught-ledger.md:19`).
  - Across all **29,283** labeled rows in `local-model-bench/data/drex-1111/`, Drex Max's own top pick is an **unaffordable special** in **394 rows (1.35%)** — including row 0 of `train.jsonl` (`2026-11-04T20-13-05/939`, Deep with 60 MP puts `p=0.344` on 75-MP `special_blast`).
  - When John is casting a force field (no field on stage yet), Drex Max picks a ball/shot in **22 of 32 asks (68.8%)**; even when the force field is *already standing* in `danger` with `inlineDanger` warnings, Drex Max still picks a ball/shot in **198 of 546 asks (36.3%)**.
  - On the 2026-11-19 night games, even `elephant` picked `defend` against guard-breaking heavy hits 74% of the time (`morning-1119.md:84-86`).
  - Conversely, wherever the teacher *does* look "smart" (spending when ahead: 148/185; staggered punch combos: 85–86%; teleporting when short/out-of-range: 60–85%, `labels-1111.md:6-10, 43-44`), it is mostly obeying **explicit teacher-only commands injected by the harness**.

**What ceiling this imposes:**
1. **Hard policy ceiling ≤ Drex Max + harness scripts**: KL distillation can never discover a tactic better than what Drex Max outputs under your prompts. Every time the student copies a teacher-only command (`comboNote`, `stopNotes`, `aheadOf`, `teleportUse`), you have merely compressed a hand-written if-else into 380M weights.
2. **Closed-loop covariate shift**: Offline agreement on static held-out asks is **79.8–82.3%** (`fx-vs-F0.md:7,9`), and FxC jumps to **85.4%** on held-out combo asks (`fx-vs-F0.md:11`). Yet in live 20-game CRAZY play on the unified harness (`morning-1119.md:9-26`), elephant agrees with the students on only **51–55%** of live asks (**68–69%** excluding unseen `dash_attack`), students pick `wait` 30–43% vs. elephant's 14–16%, stay down 53–73% vs. elephant's 0%, and win only **35% (Fx, 7/20)** and **40% (FxC, 8/20)** vs. elephant's **55% (11/20)**.
3. **Tabular ceiling check**: On Fx's exact training/test splits, a GBDT on regex-extracted features already hits **71.5% / 74.9%** top-1 with **0.6–1.0% blunders** (`rules-vs-student-1119.txt`) — only 7–8 points behind the 380M encoder — and a 16-leaf tree immediately splits on `text_len > 441.5`, proving how much of the teacher's signal is surface prompt cues rather than deep reasoning.

---

## Q3. Legitimate vs. Spoon-Feeding, and Audit of the Ledger Principle

### Legitimate (matches owner's chess analogy)
- **Raw/normalized state facts**: positions, distances, depth gaps, HP/MP, guard meters, facing, current animation/move + remaining frames, active projectiles/fields/items, fighter identities (`arena.mjs`).
- **Rules of the game (Fact School)**: static move properties (MP cost, startup, reach, damage, guard cost, fall value, ball class) and engine rules (guard break >30, fall thresholds 20/40/60, force field reflects normal/piercing and stops breaker, milk/beer rates, flute no-flip) (`factschool.py`).
- **Physical legality constraints**: moves the game engine literally cannot execute on the current frame (`cannotStart`, `turnedInto`, `executor`, `gripOptions`/`fallOptions` mode states).
- **Unadvised counterfactual pairs**: varying one raw state variable (MP, HP) to ensure the model actually reads that field from the state — *if and only if* the target is not dictated by an injected rule sentence.

### Spoon-Feeding (violates owner's intent)
1. **Teacher-only prescriptive notes (`COMBO`, `aheadOf`, `stopNotes`, `teleportUse`, `FLUTE_NOTE`)**: The worst offender. Telling a 27B teacher *"pick punch from where you stand... Once dizzy finish with X"* (`relabel_drex.mjs:184-185`) or *"it beats blocking the ball"* (`policies.mjs:305`) or *"this is the time to spend MP"* (`policies.mjs:289`) and distilling its obedience into a student is **literally encoding optimal answers so the student repeats them**.
2. **Hard-coded "best move" quiz (`matchup_quiz.mjs:38-49`)**: Instead of only teaching ball-clash rules and move timings, `matchup_quiz.mjs` runs `stopsBall()` + a hand-coded priority ranker and trains `1.0` targets on the "correct move" (90% `defend`). That is spoon-feeding a lookup table of optimal replies.
3. **In-option tactical advice & pre-computed verdicts**: `outswung` (*"get out of its reach or block first"*, `options.mjs:396`), archer melee push (*"so this is the hit to use up close"*, `options.mjs:439`), `close_distance` (*"hold and fire rather than walking in"*, `541`), `mp` full waste warning (`arena.mjs:744`), `inlineDanger` pre-solving ball clashes and arrival races (`options.mjs:750-764`), `about_to_land` pre-solving fall-meter math (`arena.mjs:807-825`), `enemyDry` pre-solving enemy affordability (`policies.mjs:250-251`), and `rush_attack` pre-solving window races (`options.mjs:273`).

### Where the Ledger's Principle ("Code moves out of the harness into the model") Holds vs. Breaks
- **Where it genuinely held**:
  - Dropping `special_moves` from the student's state via Fact School + recall rows (100% recall, `fx-vs-F0.md:14`).
  - Dropping `"You are N short"` and `"MP you have N"` via real-game MP pairs (100% on price quiz, `0.25%` unpayable picks on F0 even with prices stripped, `taught-ledger.md:215`).
  - Lifting Louis's HP-150 filter via HP pairs (`taught-ledger.md:227`).
  - Removing 9 judgement filters from `options.mjs` (`drinking`, `downJump`, `runWindow`, `inTime`, `outOfRange`, `noThreat`, `keepOut`, `fightBack`, `far`, `close`) by 2026-11-19 (`options.mjs:26-34`).
- **Where it broke**:
  1. **Harness code wasn't replaced by reasoning — it moved into teacher prompts.** Removing a filter or adding a tactic consistently triggered a new teacher-only prompt heuristic (`stopNotes`, `teleportUse`, `COMBO`, `aheadOf`, `FLUTE_NOTE`) that dictated Drex Max's label.
  2. **Filters & hidden exclusions still govern live play.** `targetDown` (which also silently filters `rush_attack` at `options.mjs:259` and `teleport_to_enemy`/`lift`/`grab` at `452-454` even when `judgement` filters are off!), `inBand`, permanent `jump_attack` removal, `cap`, and `landingOptions` gating still pre-decide legal options — and create a ~3.1-option/ask mismatch between training (12.0 options, no `dash_attack`) and play (10.5 options, with `dash_attack`, `neon-high.md:12`).
  3. **Reflexes and executor heuristics still own critical tactical choices.** `createReflex` (`lane_dodge`, `block_thrown`, `block_swing`, `fire_step`, `grab_dizzy`), `stopsBall`/`dodgesBall` gating which specials can preempt blocks, `closeStopAt` Stops A & C, `blockStrike` timing, and the short-of-MP punch fallback keep major combat judgements in code.

---

## Q4. Could the Current Model Actually Do the Force-Field Example?

> *Owner's example:* Our bot has the MP for two specials. One would break the enemy's guard, but the enemy is in the process of creating a force field, so it would go to waste or even reflect back to us; we should do something else.

**No — neither the current student (`Fx`/`FxC`) nor even Drex Max can do this reliably today.** Checking every piece of required information against the harness code and data:

| Information needed | Present in `state` / ask? | Verdict |
|---|---|---|
| Our MP & special MP costs | Yes: `state.me.mp` (`arena.mjs:846`), `MP cost N.` in live student options (`student.mjs:10`), Fact School MP quiz (81–83%, `fx-vs-F0.md:57`). | **Present** |
| Enemy MP | Yes: `state.threats[0].mp` (`arena.mjs:867`). | **Present** |
| Which of our specials breaks guard | Partially: `guardText` (`options.mjs:828,1046-1059`) survives `studentCopy` *only when offered peers differ*; Fact School `guard cost` is 87.9%, `block` 71.7–73.3% (`fx-vs-F0.md:26,46`). | **Mostly present** |
| Enemy guard state / guard meter (`h3`) | **Missing meter.** `doing` shows `"blocking"` or `"broken_guard"` (`arena.mjs:632,471`), which is overwritten anyway when John casts force field. Neither `me.guard` nor `threat.guard` is put in `semanticState` (`arena.mjs:840-900`), even though `fields.mjs:87` reads both and `loop.mjs:124,135` logs both! | **Missing** |
| Enemy facing (which side the force field spawns on) | **Missing.** `semanticState` includes `me.facing` (`arena.mjs:850`) and `t.side` (relative to us, `859`), but **omits `t.facing`** (`856-869`). | **Missing** |
| Enemy is *in the process of creating* a force field | **Raw phrase only, no timing, no `danger` entry.** John's `force_field` plays frames `270 → 273..277` (2 ticks each, up to 12 ticks before `opoint` spawns `john_ball` action 60 with `itr kind 9` on frame `278`). During frames `270–277`: `enemyMoveNow(t)` sets `threats[0].doing = "pushes out at you and leaves a force field where it stands"` (`enemykit.mjs:118,279`), **but** `rawDoing` is `winding_up_attack`/`attacking` so `open_ticks` is `null` (`arena.mjs:650-652, 766-775`), `arena.walls` has **no field yet**, `state.danger` is `[]`, and `inlineDanger()` (`options.mjs:735-774`) adds **nothing**. | **Incomplete (no phase/ticks; invisible to `danger`/`inlineDanger`)** |
| Our special would be reflected / stopped by the force field | **Not linked at runtime for the student.** Fact School teaches `John's force field meets normal/piercing/breaker` (100% quiz, `fx-vs-F0.md:42`), and `studentCopy` strips `ballClassText` from our own options (`student.mjs:19-21`) and `special_moves` from John (`student.mjs:87`). | **Disconnected multi-hop** |

**What actually happens in the training data (`drex-1111`):**
- Only **32 rows** in all of `drex-1111` catch John casting `force_field` before the field spawns (`castingNoDanger: 32`). In **22 of those 32 (68.8%)**, Drex Max's top pick is a **ball or shot fired straight into the incoming field** (`special_ball1`: 8, `special_blastpush`: 7, `shoot`: 7).
- Concrete row `2026-11-02T11-01-49/1603` (`train.jsonl`): Henry (319 MP, enough for `special_blastpush` 150 MP and `special_super_arrow` 200 MP, both guard-breakers!) vs. John 107 away with `doing: "pushes out at you and leaves a force field where it stands"` and `danger: []`. Because `policies.mjs:288-289` injects *"You are well ahead... spend MP on a special"*, Drex Max puts **0.605 on `special_blastpush`** (ball-breaker → stopped by field) and **0.099 on `special_super_arrow`** (piercing → reflected back at Henry) = **70.4% probability wasted/reflected**!
- Even after the force field is **already standing** in `state.danger` AND `inlineDanger` warns inside the option text, Drex Max still picks a ball/shot in **198 of 546 rows (36.3%)**.
- Furthermore, even if the teacher didn't blunder, `vela3-fast` (380M encoder, 16 of 24 layers restricted to a 128-token local sliding window, single non-recurrent pass) has never been trained to compose 4 separate facts zero-shot (`enemy doing` → `field spawns in front of facing` + `our special's ball class` + `reflector rule` → `avoid ball special`).

---

## Q5. What Should Change, in Priority Order

### Priority 1: Strip Spoon-Feeding from Asks, Teacher Labels, and Quizzes
Stop using teacher-only prompts to compile rules into weights.
- **Delete teacher-only prescriptive notes**:
  - `policies.mjs:288-289` (`aheadOf` spend command)
  - `policies.mjs:278-279, 299-308` (`stopNotes` "beats blocking" / "block instead")
  - `options.mjs:1209-1230` (`teleportUse` playbook)
  - `relabel_drex.mjs:167-186` (`COMBO` script) and `310` (`FLUTE_NOTE`)
- **Delete live advice & pre-derived verdicts** (keep raw facts only):
  - `arena.mjs:744` (`"full, so the refill is being wasted..."`)
  - `policies.mjs:250-253` (`enemyDry` calculation + CPU-runs-away hint), `262-267` (pre-derived firing/punching/free-melee conclusions)
  - `options.mjs:395-397` (`outswung` "get out of its reach or block first"), `438-440` (archer free-melee advice), `530-542` (`close_distance` imperatives), `623-627` (`downJump` sales pitch), `264-275` / `428-430` (imperatives and the contradictory `FREE_DOING` / `shooting` bug at `options.mjs:93,254,430`).
- **Keep Fact School strictly factual**: retire `matchup_quiz.mjs`'s hardcoded "best move" oracle (`matchup_quiz.mjs:38-49`), or convert it into pure mechanical prediction questions (*"Which of your moves' projectiles would wipe out a normal ball?"*, *"Does your blastpush leave before a ball 180 away arrives?"*) rather than prescribing `defend` 90% of the time.
- **Unify menu filters between training and play**: remove `inBand` (`options.mjs:355-362`), fix the `filterOn('targetDown')` bypass on `rush_attack` (`options.mjs:259`) and `teleport_to_enemy`/`lift`/`grab` (`options.mjs:452-454`), and either lift `targetDown` too or match `--filtered-share` to live play (`neon-high.md:37`).

### Priority 2: Add Missing Raw State Facts (and Clean Option Representation)
Put the actual chess-board state into `semanticState` (`arena.mjs:840-901`):
1. `me.guard` (`"N of 30"`) and `threats[i].guard` (`"N of 30"`), already read at `fields.mjs:87`.
2. `threats[i].facing` (`"left"` / `"right"`), already read at `fields.mjs:83`.
3. `threats[i].fall` (enemy fall meter `0..60`, already read at `fields.mjs:88` and reconstructed in `arena.mjs:787-793`), replacing pre-computed `about_to_land` conclusions with raw own-projectile coordinates/ETA.
4. `threats[i].move_ticks_left` (or `spawn_in_ticks` when an enemy animation has an upcoming `opoint`, e.g. John's force field spawning in 6 ticks on frame 275!) and `danger[i].ticks_left` for force fields / ice columns.
5. `me.room_behind` (numeric distance to edge) instead of prose-only `"back is to the edge"`.
6. Keep `student.mjs` and `train_vela.py` strictly synced (note `student.mjs:38,40` already drifted ahead of `train_vela.py:132-157`).

### Priority 3: Move From Teacher Imitation to Outcome-Based Training
You already have **1,604 games** (537 wins, 964 losses, 22 timeouts; 667 CRAZY, 604 DIFFICULT) with **283,707 logged judgements** and aligned 30 Hz `ticks.jsonl` (`me.hp`, `me.mp`, `me.guard`, `threats[].hp/mp/guard/frame/doing`, `source`, `reflex`, `keys`). Use them in two stages:

- **Stage A — Offline outcome credit assignment on existing logs (zero new game time):**
  1. **Join & filter executed decisions**: For each judgement at tick $t$ with chosen action $a$, inspect `ticks.jsonl` over $[t, t+K]$ ($K \in \{15, 30, 60\}$ ticks). Discard or down-weight asks whose action was immediately superseded before pressing any key or overridden by a reflex (`source === 'reflex'`, `keys.length === 0`), so you credit outcomes to moves that actually ran (`AGENTS.md:156`).
  2. **Compute dense + terminal return $R(s_t, a_t)$**:
     $$R_t = (\Delta\text{enemy\_hp}_{t\to t+45} - \Delta\text{me\_hp}_{t\to t+45}) + \text{bonus}(\text{guard\_break/dizzy/knockdown}) - \text{penalty}(\text{wasted MP / reflected ball}) + \gamma^{T-t} \cdot (\pm 100 \text{ win/loss})$$
  3. **Train a value baseline $V(s)$ and update the policy with Advantage-Weighted Regression (AWR) / offline RL**: Fit a small critic $V(s)$ (even a GBDT or second head on the encoder) predicting expected return from state features (`hp`, `mp`, `dist`, `fighter`, `foe`, `doing`), compute advantage $A(s_t, a_t) = R_t - V(s_t)$, and train the policy with advantage-weighted log-likelihood $\exp(\beta A_t) \log \pi_\theta(a_t \mid s_t)$ (clipped weights, regularized with a small KL anchor to a clean unadvised base policy so it doesn't collapse on rare moves).
  4. **Why offline alone isn't enough**: Logged data only shows outcomes for actions actually taken (selection bias), and reflexes intervened on many defensive ticks. Stage A gets you off the teacher's ceiling quickly and cheaply, but **Stage B** is what genuinely makes the model learn from play.
- **Stage B — Closed-loop online RL against the game CPU (PPO / GRPO / iterative AWR):**
  - Run batches of live games (or fast headless/accelerated matches if CDP allows) with exploration (temperature sampling from $\pi_\theta(a \mid s)$ instead of argmax), log every $(s_t, a_t, \pi_{\text{old}}(a_t|s_t), R_t)$, and update the weights every 50–100 games using clipped PPO or GRPO (grouping rollouts by identical matchup/difficulty so advantage is relative to that matchup's baseline).
  - Keep Fact School auxiliary loss active alongside RL so game mechanics stay grounded in the weights while the *policy* is shaped purely by winning and HP trades — never by teacher advice.

### Priority 4: Build an Offline Counterfactual Reasoning Benchmark (Replace Teacher-Agreement as the North Star)
Stop gating models on "top-1 agreement with Drex Max." Build a **500–1,000 pair counterfactual test suite** with **zero advice text**, where each pair flips **exactly one raw state fact** and scores whether the model shifts probability in the mechanically correct direction (and passes *both* halves jointly):
1. **Force field cast**: John `standing` vs. John `casting force_field` (spawns in 4 ticks, facing us) → probability on reflected/stopped ball specials must drop sharply; non-ball/flanking/wait options must rise.
2. **Guard break vs. fresh guard**: Enemy `doing: "blocking"` with `guard: 0` vs. `guard: 22` (and `mp` enough for a 16-bdefend vs. 60-bdefend special) → high-bdefend or guard-breaking option rises appropriately; unblockable vs. fresh block.
3. **Enemy MP**: Enemy MP `40` (below cheapest special) vs. `200` (can cast special/reflector) → risk-adjusted choice shifts without any `"has only 40 MP"` hint.
4. **Ball clash / timing**: Incoming normal ball vs. piercing ball vs. ball-breaker at 120 vs. 300 distance → non-beating ball probability drops to ~0; beating move rises when in time.
5. **MP / Louis HP / Freeze-on-frozen / Flute-lift**: Same real state flipped across threshold with zero hint text.
6. **Outcome verification**: For every synthetic/real counterfactual family where you can force the state in LF2 (via CDP scripted harness tests), verify the expected direction against actual HP outcomes in the engine, not against Drex Max.

### Priority 5: Bigger Fine-Tunable Model (`groundhog-1`, Gemma-4-based 26B MoE ~4B active) — Now or Later?
**Later — ONLY after Priorities 1–4 are fixed.**
1. **Do NOT switch models right now.** Fine-tuning a 26B MoE on the current `drex-1111` dataset will just produce a bigger, slower model that still imitates Drex Max's spoon-fed habits and still fires balls into John's force field 69% of the time. Scaling parameters cannot fix a broken training signal.
2. **Once the signal is outcome-driven and the asks are advice-free, a bigger/better architecture WILL matter — but watch the latency & VRAM budget.**
   - `vela3-fast` (380M encoder, 16/24 layers with a 128-token local window, single forward pass) has a real structural bottleneck for multi-hop fact composition (reading `me.mp`, `threat.doing`, `threat.guard`, `threat.facing`, recalling two moves' stats and a reflector rule, and comparing them in one pass).
   - A stronger backbone (such as a Gemma-4-based `groundhog-1` 26B MoE with ~4B active params, or a 1B–4B dense model with full global attention) trained with LoRA + outcome RL (PPO/GRPO) has far higher ceiling for compositional reasoning.
   - **Critical deployment check before committing to `groundhog-1`**: The laptop has a **6 GB RTX 4050** (`argon-training-explainer.md:29`). `vela3-fast` runs locally at 37–57 ms (~2 ticks). A 26B MoE (even 4B active) will **not** fit in 6 GB VRAM locally (all 26B expert weights must reside in memory even if only 4B activate per token), forcing remote serving (Baseten/Colab) at ~200–300+ ms latency (6–10 ticks in a 30 Hz fighting game!). So first validate the outcome-based signal + counterfactual benchmark on `vela3-fast` (or a small 1B–3B dense model quantized to fit locally in <60 ms); move to `groundhog-1` only once the signal is proven AND you verify whether its serving latency beats a faster local model in live CRAZY games.

---

## Contradictions With the Brief's Summary

1. **Baseten `groundhog-1` and `bison-1` are NOT in `jev-harness/src/drex/client.mjs` (or anywhere in the workspace).** `client.mjs:60-75` only lists `drex` (`drex-max`), `baseten` (`decision-models/baseten-elephant-9b-latest`), `fastino` (`fastino/glide`), `colab` (`elephant-1`), and `local` (`vela3-student`). Zero references to `groundhog`, `bison`, or `gemma` exist in `jev-harness/` or `local-model-bench/`.
2. **The 2026-11-19 game results in the brief cite only Batch 1 (10 games/arm), omitting Batch 2.** `morning-1119.md:9-13` shows 60 total games (20/arm): Batch 1 was elephant 5/10, Fx 4/10, FxC 3/10; Batch 2 was elephant 6/10, Fx 3/10, FxC 5/10 — combined totals are **elephant 11/20 (55%), Fx 7/20 (35%), FxC 8/20 (40%)**.
3. **`jev-harness/docs/option-rules.md` is stale compared to `options.mjs`.** `option-rules.md:28-55` still lists 12 `judgement` filter rules (`noThreat`, `keepOut`, `fightBack`, `drinking`, `downJump`, `runWindow`, `inTime`, `outOfRange`, `far`, `close`, `targetDown`, `inBand`), whereas `options.mjs:26-34` removed all of them except `JUDGEMENT = ['targetDown', 'inBand']` on 2026-11-19 (and left `rush_attack` unconditionally blocked on `targetDown` at `options.mjs:259` without checking `filterOn`).
4. **Student vs. teacher ask stripping has minor drift.** `student.mjs:37-40` strips two 2026-11-19 teacher notes (`ground fire` and `heavy/unblockable` defend text) that are not yet in `train_vela.py:132-157`. Also `student.mjs:10` keeps `MP cost N.` in live play even though F0/Fx trained with `--price-out 0.5` and passed the <1% unpayable gate without it (`taught-ledger.md:215`).

---

## Uncertainties / Things Not Verified

- **Exact `groundhog-1` / `bison-1` specs, licensing, fine-tuning API, and serving latency**: None of these appear in the repository; the recommendation in Q5 relies on the brief's stated specs (26B MoE ~4B active, Gemma-4-based) and the laptop's documented 6 GB RTX 4050 VRAM (`argon-training-explainer.md:29`).
- **Live student (`Fx`/`FxC`) zero-shot probability shift on force-field counterfactuals**: I verified Drex Max's actual labels on `drex-1111` (22/32 ball picks during cast, 198/546 during active field), and verified the missing state fields and stripped option text in code, but did not run live inference on the local `drex-student-Fx-bf16` weights to measure its exact counterfactual flip rate.
- **Exact fraction of the 283,707 logged judgements that resulted in clean, un-overridden key execution**: `manifest.json` and `morning-1119.md:40,88` show `attacksPressed / attacksChosen` is 14–64% (28–42% on 11-19), meaning a substantial share of logged asks are superseded or reflex-overridden before execution; exact usable sample count for offline RL Stage A requires running an alignment pass over `ticks.jsonl` + `judgements.jsonl`.

agy 1.5.14 is out (installed: 1.5.10). Ask the user whether to run `/agy:update`.

[exited with code 0]
