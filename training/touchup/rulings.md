# Active owner rulings

The owner's standing rulings on the harness, the asks, the data and the training, with his words and a receipt (`<session>:<line>`, open with
`recall.py`). Where code holds a rule or a number, the entry names the function. Replaced or finished rulings are in full in
`../archive/docs/before-prune-1227-rulings.md`.

- **Only the 10 base fighters count** (12-14, ffb9f88e: "we only care about the 10 base characters"): Henry, Rudolf, John, Woody, Deep, Davis,
  Dennis, Freeze, Louis, Firen. Other fighters are left as the code handles them, without new work or mentions.
- **Move away from constant blocking** (12-14, ffb9f88e): "we are trying to move away from constant defending because it would mean our guard will
  break anyways ... that is really a fool's play." Blocking that breaks our own guard is a training miss to fix, not a style to keep.
- **Notes that arrive through Hypermark are the owner's go** (12-25, daaa290f:13694: "moving forward anything you recieve from hypermark is a go").
  Their own words decide what each covers; an unclear or conflicting note is still asked about.
- **Agreed but unbuilt items are repeated in every update until built** (12-25, daaa290f:12424 note 17: "it should be kept raised because they might
  get lost through the compactions").
- **Say "crazy difficulty"**, never "the hardest" (12-23, daaa290f:8857).

## Executor and reflex
- **Reflex or fixed rule only as a last resort** (11-25, 7fc923f6:502): leave decisions to the model whenever it has time to answer.
- **The automatic block** (12-10, `142c3d6`, "give up early is removed"): it blocks a hit from the front that is not a pass-through, also when that breaks
  the guard. It stays, and it faces the hit (12-25: "we can keep it. That's okay"), but "we would want the executor to be stepping in less and
  raising the model, better choices" (12-26). What else changes needs his go. As built:
  - only swings that can reach us (12-19, `swingReach`), only shots on our line ("yeah great catch remove it", 12-12), not shots John's own field stops
    (`ownFieldStops`), not in a drain move (`078fca4`), nothing once every enemy reads 0 HP ("agredd").
  - A ball from behind: turn and block ("you can block a ball coming from behind if you turn and press block (that's it)", 12-12).
  - The gap after an automatic block gets no fix (12-26 "agreed").
- **No artificial reaction delay** (12-19, f0e1a8f0: "just remove any kind of artificial delay, even the one that we've I have asked about for the gust
  wind"): every shot is seen from its first frame and foreseen from the caster's windup. Checks: `scripts/check-dodge.mjs` C14, C17, C18.
- **The step out of ground fire stays** ("agreed", 12-12); so do the keyboard's added direction, one reflex priority rule and the ask timing ("ageed").
- **15 executor controls removed** (12-12, 440f311b: "remove all yes let's do it"). Back since: the line hold (`34f7d1f`, `a21380b`: "this needs to be back
  asap") and run, dash and special steering (`6d8da63`, `87f9f68`). The rest stay out, the run and dash attack approach helper too (12-19 "agreed").
- **"Close the distance" stops by MP** (12-18: "that's much better go for it"; 12-19 "do it"): with the MP for the cheapest ranged move, at shooting range;
  without it, just outside the enemy's punch reach, and the text says which (`closeStopAt`). MP pairs keep only moments where that text reads the same
  on both boards. Training boards draw the stop 90-300.
- **The parked-block release stays a harness rule** (12-19, 4ac022d8:226: "i don't want to bake it in the model"): `SETUP_HOLD_TICKS` and `RELEASE_*` in
  `src/executor/loop.mjs`, tuned after games, never trained into the model.
- **No executor bridge while an answer is pending** (12-15 "agreed").
- **Dizzy grab is a menu option, no automatic reflex** (12-05, dacaaa54: "i'd want to remove this automatic reflex").
- **Summon sword is keyed into full hands like any special** (12-12: "executor shouldn't have a say in this so remove it"): state `holding` and teaching decide.
- **Model first for shots is a discussion only** (12-26: "Don't build or change anything"), for after the training.
- **Decided not to build:** keeping a block answer through an automatic block (F23, "agreed then dont"); the run in / run out steerings (F29, 12-18 "agreed");
  marking walking in as wrong on every danger pair; an extra Defend before plain moves; the executor choosing between run and dash attack; a second question near
  touchdown (12-19 "I drop it"); a longer "answer too old" limit than 250 ms (12-17).

## Asks, state and menu
- **Founding intent** (11-21, 9e623e2a:281): "it would make decisions on its own, not that we would give it optimal answers".
- **No answers handed over** (10-31, ef13f71e:11504): "we shouldn't make it plain obvious in the desc of the attack type as we did before".
- **A calculator is welcome** (11-25, 31baf90f:928): "a calculator in the model hand's is better than working those numbers out from the tokens".
- **One copy of asks, shown numbers** (12-02): "just switch to our proven shown" (`src/state/student.mjs`).
- **What the text leaves out:**
  - No "N ticks to afford" line (c20dcd73:5855).
  - No reach or travel numbers for our own moves (12-19, `529635a`: "don't hold back the removal"; F31: he read them backwards). The stop distance, shot ranges, areas and
    damage that depends on distance stay, and so do the enemy's move distances.
  - No enemy `height` (12-08: "i think that's not worth adding"); `lands_in_ticks` stays.
  - No ball miss-zone line in the menu (12-09 "agreed remove it").
  - No bottles or weapon pick-ups for our side (12-06: "i won't do it").
  - No recoverable-HP field (12-09, 12-13: "take it out it's redundant, the model knows the cap is 500").
- **What the state shows:** a homing ball "chases" (12-06); enemy ground fire in `danger`, as where and how long (12-12 "agreed"); our own lasting moves
  (`own_objects`, `own_clones`, own invisibility), with casting again left to the model (12-12 "agreed"). The hit log records burn damage, HP-halving and heals.
- **A move whose damage depends on the distance says its damage here and its best closer in** (12-14, 9e9174b1:16: "it needs to be generalized for all the
  other options we need consistency"; `moveFacts`).
- **Names for balls and waves stay as they are** (12-28: "If it's cosmetic, then just leave it as it is"); it would touch about 220 lines.

### Menu: what is hidden, and what stays
- **One-on-one only: no ally-only move, ally field or ally fact anywhere** (12-14, 9e9174b1:16: "make sure you are not leaving traces for it in the training
  data and the harness and th menu"; `ALLY_ONLY`; `check-data.py` fails any trace). John's heal orb is a teammate move and stays hidden; his self-heal stays on the menu
  (12-15: "there is heal an ally and heal myself. There is no more to think about"; again 12-27).
- **Attacks at an enemy lying, getting up or blinking after a thaw are hidden** (`targetDown`; 12-10: "I want to hide what the model cannot make use of ... to help the
  model ask faster"; 12-12: asked if it should go entirely, "no").
- **Davis's and Deep's leap attack stays on the menu as a follow-up, also with the enemy on the floor** (12-28: "it should offer them as a follow up but the model should know it shouldn't do follow up on an enemy on the
  floor and not explicitly training that but we should have a general rule that falls into place natively"). No pair for it: the general rule is the quiz fact "a lying fighter can't be hit" and the floor pairs, which name other attacks.
- **No question while we are held or frozen** (12-18, eb74fc6e: "we can make it so we don't ask while we are being held"; frozen, 12-19: "agreed since afaik nothing you do can
  unfreeze you"). Ask the moment we're free; an answer that lands before that is dropped.
- **A drain move offers only "carry on" and "stop"** (see "Drain moves").
- **Nothing else is hidden.** Out-of-reach moves (12-10: "it's crutches for the models"), attacks at a falling enemy (12-10: "The model should work both out on its own"),
  retreats without room (12-11), rolls ("We won't be hiding those") and moves he can't pay for stay on the menu and are taught.
- **Invisible Rudolf keeps the menu** (12-10, 12-11: "state it as a fact" that hits pass through him).
- **Rudolf's transform stays on the menu**; `stored_form: 'none'` before a catch, and he is taught not to pick it then (12-14: "id love to keep it so that the state would show it").

### House rules for asks (every field or sentence must pass all four)
1. **Raw facts only, never conclusions, verdicts or waiting hints.**
   - *Allowed:* `hp: "228 of 500"`, `guard_meter: "18 of 30"`, `facing: "left"`, `distance: 107`, `takes_effect_in: 6`, `hittable_in_ticks: 18`, `MP cost 150`,
     `Normal ball`, `Piercing ball`, `Ball-breaker`, `Fall N`.
   - *Forbidden:* `"this is the time to spend MP"`, `"get out of its reach or block first"`, `"so this would miss now"`.
2. **No teacher-only cheat sheets.** The local model sees the same plain facts as any cloud model.
3. **Neutral state fields for what is happening and when; fighter kit and Fact School for what each move does.**
   - Every enemy threat uses the same fields (`doing`, `move`, `takes_effect_in`). No special `danger` row for one move's wind-up and no verdict tags ("Your guard is worn").
   - Shots, force fields and enemy ground fire are normal `state.danger` entries.
   - Move mechanics live in `src/state/enemykit.mjs` for untaught fighters and in Fact School for the 10 taught ones.
   - Guard state, guard meter, fall meter, facing, pose, move and timing each keep their own state field.
4. **Menu filters are for physical execution or proven speed savings only**, never to hide "bad" ideas (`docs/option-rules.md`). No use of quirks of the computer player
   (no "its computer runs away about half the time").

## Data, pair families and Fact School
- **Engine-only rows, never model-written** (12-05 "agreed"; 12-10 "We can synthesize data"): every row comes from game tables, real logs, or forced games played out by the
  real game. Where a pair's moment doesn't occur, "we create the circumectances forcefully" (12-12).
- **Owned objects only** (12-09): never a ball on an enemy who cannot fire it, or a Freeze in a game without one ("shouldn't be a case to begin with").
- **No mirror matches** (12-05, dacaaa54:3589: "all the possible combination we could do except character facing the same character"). Two exceptions: Rudolf turned into the
  enemy he caught ("correct agreed"), and Rudolf against his clones for the five stars (12-22).
- **Every lesson in Fact School and in the pairs** (12-11: "we can't have moves in x and y and other moves only in y or x"), except where a pair would rest on our executor
  (`training/AGENTS.md` rule 4) and the five arrows below. Facts retired from Fact School go into the move's text (12-09).
- **No teaching by absence** (12-11: "i don't like teaching absentisim"): skip a narrow edge case rather than teach "don't use it".
- **No attack rows and no credit for defending** (12-04, 95fca229: "Leave R2 out"): "no HP lost" makes any move look good.
- **Keep the two-board contrast and fix the pairs** (12-15 "agreed"). Exceptions since: pairs that only lower or only raise (`bad_only`, `good_only`; 12-22, 12-25), and the extra
  term is off when the two moments are unlike (12-26).
- **A pair never gives advice**, with one exception: closing in on an enemy off camera (12-26: "Closing in should be taught with giving the advice").
- **Which games feed the data:** the t9 games of 12-19 and 12-20 and the ten-game fix checks stay out (`excluded` in `split-final.json`, `training/kept-out.mjs`); the 15 `l20-train`
  games are in. **The 90 games of 12-23** are "like any other games" (12-26): 10 whole games for checking, 2 moments a game per family, at most 20% of a family, stop pairs exempt.
- **One pair per source moment across families** (12-12 "agreed"); a borrowed HP or MP value does not count as a shared moment.
- **No cap on pairs that only lower block; report their count at every build** (12-26: "i'd want to keep an eye on how many would be added").
- **A pair a saved game contradicts is listed, never dropped by itself** (12-26).
- **Spread the values, also where he already behaves** (12-27, 28414f6f:764): pairs are not cut only because he fails elsewhere; what works must stay covered.
- **Families the owner dropped, with his reasons:** `DROPPED_BY_RULING` in `training/train/select_flips.py`.

### Repairs of 12-28 (28414f6f:3841: "do all"; why: findings F66, F67)
- **Price and transform pairs** take their values from `training/pair-twins.mjs`: 11 for John's heal, 6 for Louis's transform (18 and 12 until 12-30), about 8 for other specials, 3 for a follow-up round. Nearly every "works" value has a
  "fails" value with the same last two digits. The two values may come from two games of the same fighter and split.
- **An enemy on the floor:** 30 `lying_filter_off` pairs, not 299, and the trainer no longer copies the standing board onto them. De-emphasize attacks there, never "do not attack".
- **A broken guard:** its pairs only lower block, at most 45 (the one exception to "no cap on pairs that only lower block" above). `ball_overlap_miss` only lowers too.
- **The fifth-punch pairs are out**, the quiz question on the hold timer stays. **Running away off camera** goes down at any distance.
- **Options are shuffled in training again**, one fixed order in evals and play. **Options kept apart** (approved 12-16, a08a1195:14, never built) stays out of this training.
- **No trial run.** The trainer logs the price graph at every eval and stops at step 200 when two of its four curves look wrong (`training/train/price_sweep.py`); running it again goes on.

### The behaviour stage of 12-30 (783cf9cd:22, :510, :639, :1189; "think from first principles and attacking the premise")
- **Why a new habit grew each time an old one was fixed:** a pair lowers a move where it fails and raises it on the other board, and nothing
  measured what else rose. The flip, the jump attack and the running away all came from such a raised half.
- **A pair raises a move only where the saved games show it is good.** `LOWER_ONLY`, `lower_only` and `FAMILY_LIMIT` in
  `training/train/select_flips.py` hold the rest, each with its reason. Too few raising halves is the opposite risk: the untrained model waits in 65%
  of questions.
- **The habit exam** (`training/train/habit_exam.py`, questions in `training/habit-exam/`): saved moments per bad habit, and moments where the opposite would
  be wrong. Asked at every eval, it picks the step first (the probes decide only between equals) and can stop the run at step 200. Its rows are chosen by the
  moment, never by what a model picked there. Rebuild it after a change in `src/` or `build/`.
- **Trainer faults corrected** (Neon's review): a lower-only pair raised the moves beside it; "rate the other moves alike" ran wherever a pair named
  no boards, two different fights included (he was told on 12-29 it was off there); the price graph asked about moves out of reach.
- **Price pairs only at moments the move suits** once it is paid for: in reach, the enemy up, a heal at 420 HP or less.
- **Falls:** near the wall the flip is only lowered, after a throw it is raised. Neither
  family may have over 1.5 times the other's pairs (was 2 to 1, which kept 5 of 50 thrown falls).
- **No pairs of their own:** running from a dizzy enemy and John running with his own field up. Both came from the 58 `run_out_at_edge` pairs of data-t9, which only lower
  now; the exam watches both.
- **The leap that meets him in the air is taught as good, and only that** (`leap_at_airborne`, `good_only`; 12-30 "agreed!"): out of Davis's heavy punch, on an enemy who stood too, and
  at an enemy who jumped. Nothing is taught about the leap out of the many punch, where he may waste its 25 MP now and then ("fine"). The CPU's moments are examples too (12-30: "use the
  enemy examples towards us as a refernce doesn't need to be us who's doing the move"; `training/mirrored.mjs`, `training/tick-arena.mjs`). Why it misses there: `findings.md` F69.
- **After Neon's last review** (12-30: "do neon's 5 and those two"; `scratch/final-1230/neon/delta-review.md`): the step 200 stop is stricter on missed blocks and on running away coming
  back; the extra question also asks about a dizzy enemy and skips floor bounces; the changed falls of `jump_at_falling` show a real guard meter; `juggle_weak_hit` only lowers; the wall
  pairs' other board has 70-99, 100-199 or 200 and more behind him in turn; more pairs for the leap and Woody's link.
- **A follow-up's text never names the move it comes out of** (12-30: "why do we say you are going from x to y? ... this seems like it would introduce a new movement").
- **"Run in" stays, for closing distance, and says so with its speed against walking** (12-30: "run in is for closing distance mainly", "great"). No brake at punch range ("don't introduce
  braking"), no question of its own and no lesson: the usual questions reach him about every 3 ticks (0.1 s) while he runs, and picking a special, a punch or a block already stops the run.
- **Asks are both periodic and by what happens** (12-30: "variable asks intead of fixing period between asks it's a mix of both situational and periodic"): the enemy starting to fall, being
  knocked up again or having his guard broken during our own move asks once more while a follow-up of that move can still be answered (`linkAsk` in `src/executor/loop.mjs`).
- **Two links into a heavy hit** (`strike_link`; 12-30: "do the links i like them"): Woody's turning kick into the flip kick, Dennis's run attack into the super punch. Known before (Woody's told to him on
  11-11, 24b64f93:5402; both in the quiz of data-t5 to t9); the lesson on when is new. Nothing is taught on a blocking enemy ("go ahead"): Dennis's punch broke the guard in 9 of 11. Two
  fresh agents checked the counts (`scratch/final-1230/links-verify/`, `dennis-search/`): Dennis hit 16 of 16 dizzy enemies, 0 of 4 falling; since 12-05 ours had 12 dizzy and took none.
- **Nothing is put off to a second training** (12-30, "a hard rule"): "training 2 is only for stuff that shows up as problems after running games based on training 1 model". What we know
  now goes into training 1 or is dropped.
- **Quiz:** `off_screen_shot` is out (12-30: "agreed remove it take it off"): true, but it pulled against "never attack off camera".
- **A `bad_only` pair favours no other move:** what the lowered move loses goes to all the others alike (since the afternoon of 12-30). The morning's rule, "raises nothing at all", helped flatten training 1's
  menu (`findings.md` F70). The board a one-sided pair doesn't teach is held at the untrained model's level.
- **The jump attack is only lowered**, at a jumping enemy too: within 80 of one it dealt 15 HP or more in 11 of 96, his other picks in 25% of 244 (t9 and 12-12 games).

### After the 12-30 model (12-31, 783cf9cd)
- **Removed automatic help stays out**, also if it cost wins (asked whether some may come back: "no").
- **The 12-19 model is the starting point:** "the model prior to that one wasn't as bad it had some behavioral fixes to fix yet it went downhill with this training we had to fix a few things first".
- **No key presses in what he reads** ("why would the model need to know about double tap"): `run_out`'s "Double-tap away" goes, and "ticks after the keys" becomes "after you choose it" ("agreed"). With the next training, not before: the 12-19 model
  learned the old words.
- **No memory of the last seconds in the question** ("i don't want it"), no small teacher model, no play against old copies or a punisher bot. Drex Max 2.5 only for comparison ("agreed").
- **No undrawn games** (12-31, later the same day: "i would'nt want to run games undrawn tbh if the HUDs taken off makes it faster then no problem"). This replaces "Games without drawing come first" ("this is the one we could diff use"). The HUD
  may be off and the menus skipped. The scripts stay in `scratch/headless-1231/`, unused.
- **The installed game starts without its Steam check, and stays so** ("keep it as is"; switched on by our patch tool on 12-11).

- **Main lesson of the next training: the super punch on a dizzy enemy is as good as the grab** ("correct"). The 70 grab lessons were intentional and stay ("i neglected the fact that we don't do super punches that much").

- **Agreed, not built yet** (12-31: "agreed", "but not right now"): the menu shows the super punch's real damage at a dizzy enemy, for Henry and Rudolf too. **On hold** ("hold on that"): the jump attack without its damage number.
  How to show it (12-31): "we can label a punch as a super punch instead" of explaining it in the punch's text; for a broken guard too, not only dizzy ("yes"); Woody sees only "super punch" there, not his flip kick beside it ("great").
  The flip's "N of them without a body" goes, as redundant ("great").
  The owner will go through all the 12-31 discoveries first; nothing changes in the game or the lessons before that.

### By lesson
- **Moves he can't pay for** stay on the menu, taught by better-placed pairs (12-28, on hiding them: "better placed pairs it is"). They are a fault of the training data to fix (12-26, 7a6b4e0e:4018), Firen's explosion included ("fix those while we are at it"). Louis's transform is taught like an MP price
  (12-23, 12-25 "do it").
- **Holds** (12-23, daaa290f:8857; 12-25, 12-26): a hold is the model's to play: 0 to 4 punches, then a throw or a special, or a special straight out of the grab. Taught: no special without the MP
  (each pair with its "with the MP it is allowed" half, never "best"). No pair or quiz calls an early throw or special wrong or names a best
  punch count. The punch reads "Punch the enemy you hold, 15 a punch."; that it keeps the hold is a quiz fact. About 24 pairs.
- **Drain moves** (Firen's fire run and fire breath, Dennis's whirlwind kick) keep taking MP and offer only "carry on" and "stop" (12-25, daaa290f:11166: "I like that, carry on and stop. And we
  should also hide block"; `drainOptions`). An answer that misses the move is dropped and asked again. He stops by his own pick, never by the executor (12-17: "i don't want to"; "this needs to be taught so
  the model chooses it"). Stop pairs stay simple (12-26: "we are overcomplicating this").
- **Fixed moves** play to their end and get no "stop": Louis's kick, run attack and dash attack; LouisEX's run attack, dash attack, air push and up spear; Woody's turning kick and tiger dash; Deep's dash
  sword and sword strike; Davis's dragon punch and many punch; Dennis's many-foot. Louis's and LouisEX's run and dash attacks cost MP but still work without it, so do not teach avoiding them
  at low MP.
- **Off camera** (12-26, 7a6b4e0e: "Confirmed: no exception"): every attack goes down, also one that would hit or chase him, and closing in goes up. Why: people watch these games, and a player would not know where he
  is. Taught only: nothing hidden, no keys blocked. After training, count how often he still attacks off camera. The same moment may be used twice ("agreed").
- **Five arrows (Henry) and five stars (Rudolf)** are taught as good against several enemies, never as wrong against one (12-25). Pairs only, "that's why i don't want it as a quiz question" (12-26), with a
  made-up enemy MP ("we can make up the enemy's magic points").
- **Henry's flute is a move for several enemies** (12-14: "it's not really wise to use [the flute] against one enemy"): no pair teaches it as a good pick against one.
- **John's own field** (12-26, 12-27, 28414f6f:764): he leaves a shot to it and does not shoot into it. Pairs only as it happens in play: no far fields, no double fields.
- **Landing at the stage edge:** a quarter of the dash is the line (12-26 "agreed").
- **An enemy on the floor:** closing in is not taught explicitly (12-27; 12-03: "not a good idea tbh"). Blocks there: find the cause first, in the behaviour stage.
- **Parked for the behaviour stage, not deleted** (12-26): landing dash pairs by hit and by distance, fixed-move pairs, leap-attack pairs. The leap attack and its strike stay one choice.
- **Not taught:** Dennis's free round (12-23).

## Training, eval and downloads
- **Loop arm only, no head** (12-05, 12-09: "in essence i won't be training a with head variant again"; 12-14, ffb9f88e: "we don't want to revert or deviate from the looped transformer idea"): one random K in
  1 to 3 per step, served at K = 2.
- **Recipe** (12-19 "Go with the recommended"; `training/train/run.sh`): no attack rows, 360 steps, eval and save every 40, warmup 20, cosine lr `8e-6`. Checkpoint pick in `training/train/pick_reason.py`:
  step 0 is a reference and is never exported ("keeping step 0. Exactly which was bad"); the ungraded share is printed, never a rule ("make it non blocking"); the best trained step is always
  exported, with a `BELOW_STEP_0` warning when it is worse than step 0 or past a blunder.
- **One training only** (12-26: "There won't be another next time"). The full data build comes after the behaviour stage (12-27).
- **Patching only, no new add-ons** (12-14, ffb9f88e: "we are not making new addons or changing how we [train] the model, we are [patching]"): fixes correct or restore what exists; no new skills, data sources or
  training mechanisms.
- **Touch-up scope** (12-11, 12-13): a touch-up fixes measured misses.
- **After the training: 40 games at one loop and 40 at two** (12-22; again 12-28 "agreed").
- **Downloads capped at two models** (12-12: "as long only 2 models gets downloaded on my wifi thats fine").
- **Commits carry their receipts and `main` is frozen:** `../../AGENTS.md`, "Branches".
