# Active owner rulings (consolidated 12-13)

Every standing ruling that binds the harness, asks, data, and training for the touch-up, with the owner's words and receipt (`<session>:<line>` or session id; open with `recall.py`). Where code holds a rule or number, the cite points at the code.

- **Only the 10 base fighters count** (12-14, session ffb9f88e: "We don't care about Julian's or Mark, we only care about the 10 base characters. So this should be added into the notes for the touch up so we don't get accidental fixes or mentions of other characters"): Henry, Rudolf, John, Woody, Deep, Davis, Dennis, Freeze, Louis, Firen. Fixes, findings, pairs and checks target these; other fighters are left as the code handles them, without new work or mentions.
- **Move away from constant blocking** (12-14, session ffb9f88e): "we are trying to move away from constant defending because it would mean our guard will break anyways ... stalling the game till your guard is broken ... that is really a fool's play." Blocking that breaks our own guard (F1, F14) is a training miss to fix, not a style to keep.

## Executor and reflex
- **Reflex or fixed rule only as a last resort** (`7fc923f6:502`, 11-25): leave decisions to the model whenever it has time to answer.
- **Block rule (12-10, `142c3d6`):** "so we got by the nov 27 consensus that give up early is removed, cleanup the left over". The reflex blocks every hit that is not a pass-through (`bdefend <= 60` and in front); `swingBlockWorks` checks `bdefend <= UNBLOCKABLE` only (`src/executor/reflex.mjs:288-294`), and `guardHolds` (`src/executor/reflex.mjs:274-277`) remains only for `punchBack` (`src/executor/reflex.mjs:118`). Under review in `findings.md` F1/F6/F8.
- **Off-line balls are not blocked (12-12, session 440f311b):** "yeah great catch remove it" (after the reflex blocked Louis's gust passing off our line after 66 of 119 sidesteps). Check: `src/executor/reflex.mjs:176-185,354-366`; `scripts/check-dodge.mjs` C15.
- **15 executor controls removed (12-12, session 440f311b, council lf2-executor round 1):** "remove all yes let's do it" — the reach, line, lift and off-screen holds, jump-attack line refusal, upper-hand spacing, run/dash attack approach and give-up, dash-to-run swap, run early stops and time cap, run steering and drift, close-in backstep and depth lock, roll lease over reflexes, mid-air turn, grab pursuit ("since it's the model's choice tihs can go as well"), auto depth keys, MP-loop and teleport key monopoly, and `on_screen` following the camera. Restored on `touchup` (12-13): the line hold (`34f7d1f`, `a21380b`) and run/dash/special steering (`6d8da63`, `87f9f68`); the rest remain under review (`README.md`, `plan.md` H4).
- **Looping specials stop by the model's pick, never by the executor** (12-17, session 67c28c78:12, on bringing back
  the 11-16 stop when a loop can no longer hit: "i don't want to"; the stop is to be taught instead: "this needs to be
  taught so the model chooses it"). `findings.md` F28.
- **"Close the distance" stops by MP** (12-18: "that's much better go for it", council lf2-1218-feedback D5 "this one";
  12-19 "do it", replacing the 12-17 one-stop ruling): with the MP for the cheapest ranged move, at shooting range;
  without it, just outside the enemy's punch reach, and the text says which. MP pairs keep only moments where that text
  reads the same on both boards (their audit allows no option text difference). Training boards draw the stop 90-300
  (L19). `src/executor/actions.mjs` `closeStopAt`.
- **Other 12-12 executor/reflex rulings (session 440f311b):**
  - Ball from behind: the reflex turns and blocks ("you can block a ball coming from behind if you turn and press block (that's it)", `src/executor/reflex.mjs:359-363`).
  - Ground-fire step stays ("agreed", `src/executor/reflex.mjs:315-323`); keyboard added direction, one reflex priority rule and ask timing stay ("ageed"); no defence once every enemy reads 0 HP ("agredd").
  - Dizzy grab is a model menu option, no automatic reflex (12-05, session dacaaa54: "i'd want to remove this automatic reflex"; `3e8bb34`).
  - Summon sword is keyed into full hands like any special; state `holding` and teaching decide, not the executor or menu ("executor shouldn't have a say in this so remove it"; "he should have it in it's state and if he is holding one by observing the state he shouldn't pick the sword").

## Asks, state and menu
- **Founding intent (`9e623e2a:281`, 11-21):** "it would make decisions on its own, not that we would give it optimal answers".
- **No answers handed over (`ef13f71e:11504`, 10-31):** "we shouldn't make it plain obvious in the desc of the attack type as we did before". Raw state and game rules are fine; advice and worked-out verdicts are not (`archive/docs/neon-review-2026-11-21.md:124-135`).
- **A calculator is welcome (`31baf90f:928`, 11-25; `65a5618e:2364`, 11-03):** "a calculator in the model hand's is better than working those numbers out from the tokens".
- **One copy of asks, shown numbers (12-02):** "just switch to our proven shown" (`src/state/student.mjs:7,10`: `NUMBERS = 'shown'`, `withoutSaid` is identity; no regex stripping).
- **Text rules:**
  - No "N ticks to afford" line (`c20dcd73:5855`: "tbh i think it shoudn't be added again").
  - No "N short of reach" line: menu prints only `, reaching N` (`src/state/options.mjs:685`; council lf2-r8 `3d28564`, lf2-reach 12-12).
  - No enemy `height` in state (12-08: "i think that's not worth adding"); `lands_in_ticks` stays.
  - Homing ball in `danger` says `chases` (12-06: "i'd use chases instead of homes since the move is called chasing ball").
  - No ball miss-zone line in the menu (12-09, session addc8876: "agreed remove it"; `training/train/filter.py:27-42` uses `move.spawnDeadzone` from `src/lf2data/profile.mjs:702`).
  - No bottles or weapon pick-ups for our side (12-06: "i won't do it ... i want to get over with this porject").
  - **No recoverable-HP field in the state** (12-09, session addc8876: "no i don't want that"; reaffirmed 12-13 and `hp_ceiling` from `01b30dd` removed in `79c7cc0`: "take it out it's redundant, the model knows the cap is 500").
  - Enemy ground fire sits in `danger` as where and how long only; our own fire is not listed there (12-12, session 440f311b: "agreed it should be in the danger list"; `scripts/check-invisible.mjs`).
  - Our own lasting moves sit in the state (`own_objects`, `own_clones`, own invisibility); casting again stays the model's choice (12-12: "agreed").
  - Hit log records burn damage, HP-halving and heals too (12-09: "agreed").
- **Menu hides (12-08, 12-10, 12-11, 12-12):**
  - **One-on-one only: no ally-only move, ally field or ally fact anywhere** (12-14, session 9e9174b1:16, replacing the 12-13 "keep offering them" ruling: "we can ignore them the ally moves and hides them everywhere for simplicity ... i want this model to be very good on 1v1 ... i'd drop the ally related matters ... make sure you are not leaving traces for it in the training data and the harness and th menu"). The teleport to an ally is withheld under `oneVsOne` (`src/state/options.mjs` `ALLY_ONLY`, `docs/option-rules.md`); `phase` has no `allies`/`ally_status`; no ally facts or pairs; `training/scripts/check-data.py` fails any trace. John's heal orb stays: it heals the first fighter of either side to touch it, John included (px.js @894532), and its text says so (`f41b21a`).
  - **Rudolf's transform stays on the menu; the state shows `stored_form: 'none'` before a catch and the model is taught not to pick it then** (12-14, session 9e9174b1:16, replacing the 12-14 hide `dcd914e`: "id love to keep it so that the state would show it and we teach the model not to pick it because it doesnt have a state for consistency"; `ec5a2f6`). The teaching needs an edited board (no saved game has a stored form): waiting on the owner.
  - **A move whose damage depends on the distance states its damage here and its best damage closer in** (12-14, session 9e9174b1:16: "you give the model the knowledge that if he steps in he can deal more damage ... it needs to be generalized for all the other options we need consistency"; `4dfe256`, `src/state/options.mjs` `moveFacts`).
  - **Henry's flute is a move for several enemies** (12-14: "it's not really wise to use [the flute] against one enemy"): no pair teaches it as a good pick against one enemy.
  - **Falling-enemy hide deleted** (`df4ad87`, 12-10: "The model should work both out on its own. Don't fix the 55-tick bug; delete the rule"; menu prints raw `Fall N` at `src/state/options.mjs:599-602`).
  - **Out-of-reach hide stays removed** (12-08: "Remove the outOfReach hide and keep the downed-enemy hide. No attack walks in by itself; close_in (diagonal) and line_up are the walk-ins."; 12-10: "it's crutches for the models"; `scripts/check-options.mjs`).
  - **`room` hide and executor roll refusals removed** (12-11, session 440f311b; `docs/option-rules.md:33`).
  - **Lying + get-up + thaw-blink hide stays** (`src/state/options.mjs:112-119`, `src/executor/policies.mjs:12,64`; 12-10: "I want to hide what the model cannot make use of ... to help the model ask faster ... the token would be lower"; 12-12: asked "should the enemy-down hide go entirely", "no"; getting up and thaw blink are one case: "exactly so they should be treated as one, we should use the game codebase as reference"; thaw: "hide it").
  - **No question while we're held: the one exception to the 12-11 hiding rule** (12-18, side session eb74fc6e,
    Hypermark 22:50: "we can make it so we don't ask while we are being held"; "if we fire the question right after we
    are no longer being held, is much better than asking a question a few ticks before we are let go and we basically
    don't know when we are going to be let go"). The held frames (130-144) start no move in any of the 24 fighter
    files (px.js code reading), so it falls under "code decides only when the current frame can't start a move". Ask
    the moment we're released; drop an answer that lands while held (the 12-06 "fresher snapshot" rule,
    836eb6b2:3759). Being frozen is not ruled yet. Ledger L21.
  - **Invisible Rudolf keeps the menu** (`src/state/arena.mjs:530` `Math.max(0, t.blink)`; 12-10 D3: "invisible = the menu stays"; 12-11: "state it as a fact" that hits pass through him, "The only reason we are hiding options is for when the model is laying down or getting up ... nothing else"). Rolling and recovery rolls are not hidden ("We won't be hiding those").

### House rules for asks (every field or sentence must pass all four)
1. **Raw facts only — never conclusions, verdicts, or waiting hints.**
   - *Allowed:* `hp: "228 of 500"`, `mp: "319 of 500"`, `guard_meter: "18 of 30"`, `guard_state: "none"`, `facing: "left"`, `distance: 107`, `move: "casts a force field"`, `takes_effect_in: 6`, `hittable_in_ticks: 18`, `arrives_in_ticks: 9`, `MP cost 150`, `Normal ball`, `Piercing ball`, `Ball-breaker`, `Fall N`.
   - *Forbidden:* `"this is the time to spend MP"`, `"get out of its reach or block first"`, `"so this would miss now"`, `"picked now, nothing comes out until your MP reaches N, in T ticks"`.
2. **No teacher-only cheat sheets.** The local model sees the same plain facts as any cloud model.
3. **Neutral state fields for *what is happening and when*; fighter kit & Fact School for *what each move does*.**
   - Every enemy threat uses the same neutral fields (`doing`, `move`, `takes_effect_in`). Never add a special `danger` row for one move's wind-up, a per-ask `leaves` field, or per-ask verdict tags ("Your guard is worn").
   - Standing stage objects (projectiles, force fields, enemy ground fire) stay as normal `state.danger` entries.
   - Move mechanics live in `src/state/enemykit.mjs` for untaught fighters and in Fact School for the 10 taught fighters; each combat option prints its own damage, MP cost and raw `Fall N`.
   - Guard state, guard meter, fall meter, facing, pose, move and timing each keep their own state field.
4. **Menu filters are for physical execution or proven speed savings only — never to hide "bad" ideas.**
   - Active hides (`docs/option-rules.md`): `executor` (`src/executor/policies.mjs:100-102`, no plan to carry it out from here), `targetDown` (`src/state/options.mjs:112-119`, lying down + arrivals before `hittableIn` during get-up/thaw blink; hides ~10 options in ~19% of asks, ~1,000 tokens / 100 ms each), and `oneVsOne` (`src/state/options.mjs:248,642`, ally-only moves in 1v1).
   - Legal-to-press useless moves (unaffordable specials, `defend` while guard is broken, retreats at the wall) stay on the menu and are taught.
   - No exploiting CPU-specific quirks (no "its computer runs away about half the time").

## Data, pair families and Fact School
- **Engine-only rows, never model-written (12-05: "agreed"; 12-10: "We can synthesize data"):** every row comes from game engine tables, real logs, or scripted/forced games played out by the real game and proved by the engine (12-11 night, session 440f311b; scripted dev kept out of tie-break; 12-12, session 606becb0: "i want consistency as much as possible if they should get a pair but the circustances aren't there we create the circumectances forcefully").
- **Data checks before sealing (12-05: "i'd want some data checks"):** `python -I training/scripts/check-data.py <build>` runs in `training/build-data.sh:64`.
- **No mirror matches anywhere (dacaaa54:3589, 12-05):** "all the possible combination we could do except character facing the same character" (repeated in quiz dictation: "remove that please"). It covers matchups only: Rudolf turned into the enemy's fighter mid-fight is allowed (836eb6b2:1116, 12-05, "correct agreed"; `check_mirror` in `check-data.py` lets exactly that through).
- **The t9 model's games of 12-19 and 12-20 stay out of the data (daaa290f:6720 note 17, 12-23, "agreed"):** `excluded` in `split-final.json`, read through `training/kept-out.mjs`; the 15 `l20-train` games stay in.
- **Hold specials (daaa290f:6720 notes 1 and 5, 12-23):** right with the MP, wrong without; the owner sees the pairs before they go into the data.
- **A hold is the model's to play (daaa290f:8857 M3-6; the owner's yes on 12-23, notes 5-9 and 14 on the reply after it):**
  0 to 4 punches, then a throw or a special, or a special straight out of the grab. Taught only: no special without the
  MP (each pair with its "with the MP it is allowed" half, never "best"), and no punch so late that the throw no longer
  fits. No pair or quiz question calls an early throw or special wrong or names a best punch count. This replaces "no
  reward before 4 punches" and "4 punches into a throw is the highest damage".
- **Owned objects only (12-09, session addc8876):** never inject a ball on an enemy who cannot fire it or a Freeze into a non-Freeze game ("shouldn't be a case to begin with"; `training/build-flips-projectiles.mjs:370`).
- **Consistency across Fact School and pairs (12-11 night, session 440f311b):** "we need to be consistent we can't have moves in x and y and other moves only in y or x", except where a pair label would rest on our executor (`training/AGENTS.md` rule 4). Facts retired from Fact School go into the move's description (12-09: "we won't be teaching through fact school but teaching them alongside ... the moves desc").
- **No teaching by absence (12-11, session 440f311b):** "i don't like teaching absentisim" — skip narrow edge cases (Inferno/ground fire on an already-burning enemy) rather than teaching "don't use them".
- **No R2 defensive-credit fight rows (95fca229, 12-04):** "Leave R2 out" ("teaching the model to do smth that the harness does it on it's behalf is kind of redundant"). Check on `data-t5` train starts (no HP lost / no KD over 45 ticks): `defend` 951 / 26.4 HP, `jump_back` 387 / 40.2, `roll` 132 / 31.1, `wait` 86 / 15.3 vs placebos `punch` 27 / 34.1 and `dash_attack` 28 / 28.5 — "no HP lost" makes any move look protective.
- **Pair-family rulings (`training/train/select_flips.py:34-74`):**
  - `downed_enemy_hittable` stays out (95fca229, 12-03: "agreed").
  - `sonata_lift` left pairs for Fact School (dacaaa54, 12-05: "i want that gone and only noted in the fact school").
  - Louis's transform is taught in pairs like the MP prices (12-23, session daaa290f: "they should be moved to training pairs for consistency ... like mp pairs already getting the same thing"; 12-25 "do it"): `louis_armour_hp` is in the build again, 60 training pairs.
  - `DROPPED_BY_RULING` (`select_flips.py:34-42`): `paid_cancel_vs_free_defence`, `burning_enemy_melee`, `falling_enemy_weak` (12-11); `room_no_room` (12-12: "Agreed", 0/0 honest yield), `field_cast_too_late` (12-12: "agreed drop it ... a very narrow edge case"), `thrown_weapon_vs_strong_ball` and `thrown_weapon_into_strike` (12-12, session 606becb0: "we can drop that instead of chasing it i agree"; normal-ball arrow fact stays in `factschool_gen.py:2101`).
  - Active families include `melee_out_of_reach` (12-12, council lf2-reach: "2. is off the table", "seems like 5. is the fix for that"), `run_out_at_edge` (12-12: "this needs teaching afaik to the model"), `flip_up_edge` paired with `thrown_fall` (`select_flips.py:61,117-122`), `lying_filter_off` (12-10/12-11).
  - Neck hold: Fact School keeps the timer fact only (`hold_best` in `factschool_gen.py`); pairs as ruled on 12-23, above.
  - One pair per source moment across families (`select_flips.py:170-180`, 12-12: "agreed"); borrowed HP/MP scalar donors do not count as a shared moment.
  - `PENDING_REDESIGN` (`select_flips.py:47-50`): `field_punishes_walk_in`, `invisible_filter_off`.
  - Ball builder starts first in `training/build-data.sh:30` (12-12: "do 1"; splitting per family waits: "leave 2 when you are 100% it won't cause problems").

## Training, eval and downloads
- **Loop arm only, no head (12-05, session dacaaa54; 12-09, 12-11):** "in essence i won't be training a with head variant again"; "loop only". Trains one random K in `{1, 2, 3}` per step (`training/train/train.py:319`), served at K = 2 (`training/train/run.sh:66,128`).
- **Recipe for the 12-19 run (`training/train/run.sh`, owner 12-19 "Go with the recommended", council lf2-lastdance round 2):** `--skip-fight-rows` (no attack rows: they would copy played moves, the spoon-feeding the owner ruled out), 360 steps, eval and save every 40 (`--keep-evals`), warmup 20, cosine lr `8e-6` (was `1e-5` on 12-12). Checkpoint pick (`training/train/pick_reason.py`): step 0 is a reference only and is never exported ("keeping step 0. Exactly which was bad"); the ungraded share is printed, never a rule ("make it non blocking"); hard blunders rule a step out, but if every trained step has one the best trained step is still exported; best graded probe mean within a 0.05 band, ties to fewer block-top scenario groups, then flip-family mean; a pick below step 0 or past a blunder leaves a `BELOW_STEP_0` warning.
- **Stay on the looped recipe** (12-14, session ffb9f88e: "we don't want to revert or deviate from the looped transformer idea or from how we were training the model that we've got into that 12-12 model"): train on K in {1, 2, 3}, serve at K = 2 (checked 12-14: both runs' `log.jsonl` show `loop_k` 1, 2 and 3; both `config.json` have `decision.loop` = `{start: 9, end: 17, k: 2}`).
- **Touch-up scope (12-11, session 440f311b; 12-13, session b5304089):** a touch-up fixes measured misses (e.g. small attack-row share, pair balance, executor/reflex adjustments — `README.md`).
- **Patching only, no new add-ons (12-14, session ffb9f88e):** "we are not making new addons or changing how we [train] the model, we are [patching]; we are not for example teaching the model how to pick up bottles to replenish his mp and hp." Fixes correct or restore what exists (pairs, Fact School kinds, menu text, executor and reflex jobs); no new skills, new data sources (such as scripted 2v2 games for the ally moves) or new training mechanisms.
- **No downloads of the 12-12 checkpoints (12-14, session ffb9f88e:3874):** "i won't download existing flawed models only when we fix our next training run we would download new models" (Neon had suggested step 360, `findings.md` F15).
- **Commits carry their receipts (12-14, session ffb9f88e:3874):** "make sure you commit accordingly so that diffing is easier instead of trying to find context from the session ... stating in the commit message the session transcript alongside the lines where we have made the decision that this commit relies on." One change per commit; the message ends with `Claude-Session: <session uuid>` and one `Decided-At: <session>:<line> ("<owner's words>")` per decision (line = the line of `~/.claude/projects/C--LF2-Remastered/<session>.jsonl` holding the owner's message; `rg -n -o "<words>" <file>` finds it).
- **main is frozen; touch-up work goes on the branch `touchup`** (12-14, session 9e9174b1:16: "main should be frozen and the two branches each have what we've talked about so that it's easier to compare the diff ... we should just freeze main on what it was on 1212 when we were training the model and any touchup fixes it should be on the branch"). Rules and hooks: `../../AGENTS.md`, "Branches".
- **The parked-block release stays a harness rule** (12-19, session 4ac022d8:226: "for the block i'd like it maleable as if i found it not that good enough i can change the harness i.e i don't want to bake it in the model"; :278, on keeping today's rule, option C: "do it"). A block answer waits behind a lining-up special for at most 10 ticks and goes through early on a shot within 6 ticks, a reachable swing within 3, and the special rated under half the block; the numbers are the constants in `src/executor/loop.mjs` (`SETUP_HOLD_TICKS`, `RELEASE_*`), tuned after games, never trained into the model.
- **No artificial reaction delay on the reflex's shots: every shot is seen from its first frame and foreseen from the caster's windup** (12-19, session f0e1a8f0: "Since this is actually a harness thing, let's just get it to the where it was. So just remove any kind of artificial delay, even the one that we've I have asked about for the gust wind. Remove it. Remove everything that has to do with, artificial. Stuff remove it."; on the restatement "every shot seen from its first frame, foreseen from the windup again, undoing the 12-13, 12-14 and 12-17 rulings": "Delays, I agree with how you phrased it. This is what I had in mind for removing the artificial, stuff like the gust and sure about the short six tick windows and the [3 ticks] for every shot. Remove all of that. That is how it was meant."). This undoes the 12-13/12-14/12-17 rulings (a 6-tick window for the gust, then for every shot only a special spawns, then a 3-tick window for every shot a move spawns, and no foresight from the windup): `src/executor/reflex.mjs` has no window and no flag, `scripts/check-dodge.mjs` C14, C17 and C18. Swing blocks: not ruled.
- **Keep the two-board contrast and fix the pairs** (12-15, Hypermark `~/.hypermark/feedback/lf2-remastered/index.jsonl` line 67, on
  "I'm changing my pick to option 1: keep the contrast and fix the pairs": "agreed"); `training/train/train.py`
  `flip_loss`/`flip_good_loss` stay.
- **No executor bridge while an answer is pending** (12-15, same line, on leaving out Neon's block-or-step-back for the
  2-4 ticks until the answer: "agreed").
- **One-on-one, John's heal orb included** (12-15, same line: "there is heal an ally and heal myself. There is no more to
  think about"): the orb is a teammate move and is withheld (`src/state/options.mjs` `ALLY_ONLY`).
- **Downloads capped at two models (12-12, session 606becb0):** "as long only 2 models gets downloaded on my wifi thats fine", "more than that no".
- **Paired games (12-05, session dacaaa54):** 40 pairs CRAZY, one student served at a time (`scripts/paired-games.sh`, `scripts/check-paired.mjs`: "i don't wnat a flag for it as i always want it done").
- **Moves that take MP as they play offer only "carry on" and "stop"** (12-25, daaa290f:11166: "I like that, carry on and stop. And we should also hide block"). `drainOptions` in `src/state/options.mjs`; check: `scripts/check-menu-dispatch.mjs`.
- **Words for the two kinds of repeating move** (12-25, "i'm ok with them"): a **drain move** keeps taking MP (Firen's fire run and
  fire breath, Dennis's whirlwind kick); a **fixed move** plays to its end and gets no "stop": Louis's kick, run attack and dash
  attack; LouisEX's run attack, dash attack, air push and up spear; Woody's turning kick and tiger dash; Deep's dash sword and sword
  strike; Davis's dragon punch and many punch; Dennis's many-foot. The run and dash attacks of Louis and LouisEX cost MP but still
  work without it, so do not teach avoiding them at low MP.
- **The two-choice menu in a drain move stays** (12-25, daaa290f:12424 note 15, confirmed by "go" at :12445: "Agreed, but it needs to be done
  right"). An answer that misses the move (it ended by a hit or by MP running out) is dropped and asked again (`f60ad32`).
- **The off-screen mark is for the council to judge** (12-25, daaa290f:13277 "go", on "let the council judge"). It was removed the same day
  (:12445 "go", `add944f`) and stays out until then; no games are played before that.
- **Five arrows and five stars are taught as good against several enemies, never as wrong against one** (12-25, daaa290f:13277 "go").
- **The 90 games of 12-23 are used like any other games** (12-26, 7a6b4e0e Hypermark: "I'd say we use them like any other games"; replaces
  the 12-25 "stop pairs only"). The council's limits: 10 whole games for checking, 2 moments a game per family, at most 20% of a family, stop pairs exempt.
- **Five arrows and stars go in as pairs, in this training, with a made-up enemy MP** (12-26, same notes: "There won't be another next time",
  "we can make up the enemy's magic points"; no new games for it).
- **Off camera, closing in is taught with open advice** (12-26, same notes: "Closing in should be taught with giving the advice"). The one exception
  to "a pair never gives advice"; the `on_screen` line comes back with it, in the next data only.
- **Pairs tied to behaviour are parked for the behaviour stage, not deleted** (12-26, same notes): old and distance landing pairs, fixed moves, leap attacks.
- **No cap on pairs that only lower block; report their count at every build** (12-26, same notes: "i'd want to keep an eye on how many would be added").
- **A council seat that flags a mistake also says how to fix it, and the report names the seats and passes the fixes on** (12-26, same notes).
- **A council seat gets recall, and may hand reading to cheaper agents: Neon to Helium, Astra to Luna** (12-25, daaa290f:13277 "go"). For
  this review only, Astra 6.3 sits in Sol's place.
- **The hold punch reads "Punch the enemy you hold, 15 a punch."; that it keeps the hold is a quiz fact** (12-25, daaa290f:12445 "go").
- **The leap attack and its strike stay one choice** (12-25, daaa290f:12424 note 8: "it needs to be done correctly, as in being chosen correctly").
- **Agreed but unbuilt items are repeated in every update until built** (12-25, daaa290f:12424 note 17: "it should be kept raised because they
  might get lost through the compactions"). The list: `plan.md`, "Standing list".
- **The automatic block that faces the hit stays** (12-25: "we can keep it. That's okay").
- **Notes that arrive through Hypermark are the owner's go** (12-25, daaa290f:13694: "moving forward anything you recieve from hypermark is a
  go"). Their own words decide what each one covers; an unclear or conflicting note is still asked about.
- **Off camera, one general lesson** (12-26, 7a6b4e0e Hypermark, evening notes): moves that can't reach go down, closing in goes up, flying shots not treated apart ("it should be tackled consistently"; a person can't
  see him there). One note said "agreed" to leaving flying shots alone, so it is confirmed with the owner and goes to the council.
- **Five arrows are not a quiz question** (same notes: "that's why i don't want it as a quiz question"); pairs against several enemies only.
- **The stage-edge line is not zero** (same notes); a quarter of the dash goes to the council. **Hold pairs: the council's count**, about 24. **Fixed-move and leap pairs out of this build** ("agreed remove them").
- **Stop pairs stay simple** (same notes: "we are overcomplicating this"): draw on the old automatic stop.
- **Model first for shots is a discussion only** (same notes: "Don't build or change anything").
- **Off camera, no attack gets a pass** (12-26 night, 7a6b4e0e Hypermark: "Confirmed: no exception"; replaces the earlier "agreed" on flying shots): attacks go down, also ones that would hit or chase him; closing in
  goes up. Why: people watch these games, and a player would not know where he is. Taught only: nothing hidden from the menu, no keys blocked. After training, count how often he still attacks off camera.
  The council reviews how to teach it, not whether.
- **Late shots at a falling enemy: a subset goes, the whole set only if the council agrees with full context** (same notes).
- **The gap after an automatic block: no fix** (same notes, "agreed"); the root cause is the block replacing answers that had seen the shot.
- **The automatic block stays, but should step in less** (same notes: "we would want the executor to be stepping in less and raising the model, better choices"). Counted only (F62); no change without his go.
- **The next council also gets what we called settled** (same notes: "pass them as well"): hold pairs, fixed-move and leap pairs, the 14 own-shot pairs, five arrows, stop pairs, the gap, model first, behaviour items.
- **The owner's 10 notes of 12-26, 23:19** (7a6b4e0e:4018): a quarter of the dash "agreed"; explosion pairs "fix those while we are at it"; off camera the same moment twice "agreed"; no third reviewer ("the plan is over").
  John leaves a shot to his own field and does not shoot into it; moves that could not come out are a training-data fault to fix.
- **Names for balls and waves: not changed** (same notes: "if the blast area of this change is huge and it wouldn't gain much ... it's ok to go without it"): about 220 lines in 18 files, and the class word already
  tells what beats what. So no Ember helpers.
- **A pair the saved game contradicts is listed, never dropped by itself**: recommended, not commented on, so taken as agreed under "anything you recieve from hypermark is a go". The list is not built.
- **The owner's notes of 12-27 evening** (28414f6f, 7a6b4e0e pages): own-field pairs only as they happen in play, no far fields, no double fields; the field 10-11 off his row "okayish", not looked into further; ten test games "yes";
  blocks at an enemy on the floor: find the cause, behaviour stage; the full data build comes after the behaviour stage. Pairs are not cut only because he fails elsewhere: what works must stay covered.
