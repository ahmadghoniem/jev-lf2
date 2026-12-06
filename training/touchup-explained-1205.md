# The touch-up run, explained (12-05)

For the owner, who asked for "the big picture" with no jargon. These are the results from offline tests on saved
fight situations. Today's 25 games are left out on purpose ("don't anaylze those yet"). The last section shows where
each of your 23 questions is answered; receipts are just before it.

## 1. The results in one table

The model was tested offline on three sets of questions. Each question is a fight situation (some adjusted to test
one rule) plus the menu of moves the model could pick from.

- **Clash questions (70).** Two moves are about to meet, e.g. your Firen's punch against Davis's incoming ball.
- **Several-facts questions (28).** Picking well needs two or more facts at once, e.g. "the enemy is dizzy" and
  "I don't have enough MP for the special".
- **Replay questions (174).** Moments from held-back fights where one attack really did damage. Does the model pick
  that attack first?

On the first two, the model gets credit whenever its chosen move is not one we can prove would fail. Some credited
picks have no verdict at all (for loop-head, 9 of its 30 clash credits and 7 of its 9 several-facts credits). So read
them as "avoided a move we know fails", not "got it right".

| Model | Clash | Several facts | Replay |
|---|---:|---:|---:|
| Untrained starting model (vela3-fast, "step 0") | 22 of 70 | 13 of 28 | 9 of 174 |
| **plain-shown** (the champion, trained 12-02) | 28 of 70 | **15 of 28** | 121 of 174 |
| plain, step 100 (the version it kept) | 29 of 70 | 5 of 28 | 116 of 174 |
| **loop-head, step 100** (the version it kept) | **30 of 70** | 9 of 28 | 117 of 174 |
| plain-head, step 100 | **30 of 70** | 4 of 28 | 116 of 174 |
| plain-head, step 400 (the version it kept) | 27 of 70 | 4 of 28 | **135 of 174** |

The fourth score you asked about is the average of the first two percentages, each quiz counting the same whatever
its size. plain-shown: 46.8%; the untrained model: 38.9%; loop-head step 100: 37.5%.

What the table says:
- **plain-shown leads on the combined quiz score.** loop-head beat it by 2 clash questions but lost by 6
  several-facts questions and 4 replay questions. How they compare in live games is the question you're holding.
- **"Step 0" is the starting model before any of our LF2 training.** It scored 13 of 28 on several facts, ahead of
  every touch-up version (the best got 9). plain-shown did beat it (15). The trainer can only keep a trained version,
  so "no training" was never an option for it.
- **For each new model, step 100 had the highest combined quiz score** among the trained versions we have records
  for. plain-head kept step 400 instead: its quiz average there was within 5 points of step 100 (a near tie), and in a
  near tie the replay score decides (135 against 116). It finished all 600 steps and saved step 400 (checked in the
  Qualia workspace 12-05: `DONE`, `eval-600`, `t-plain-head-bf16/best_meta.json` step 400).

## 2. How training works, with numbers

- **A fight example** is one recorded moment plus a move that worked there, e.g. "Henry 120 px from Woody, the arrow
  did damage". It shows a move that worked, not necessarily the best one.
- **A step** is one small adjustment to the model, after showing it up to 32 fight examples plus some fact questions
  ("Fact School") and some paired examples (section 3).
- **A pass** is one trip through the whole pile of fight examples.
- **More steps means more time,** roughly in proportion; the checks and saves every 100 steps add time on top.

The numbers that matter:
- plain-shown: 1,200 steps over a pile of 12,839 fight examples, so it saw each example about **3 times**.
- This run: 600 steps over a pile of only 1,513 (only attacks that did damage), so about **12.5 times**.

Half the steps, but a pile eight times smaller, so each example came round four times as often. Your 150-step idea
would give about 3.1 passes over today's pile, close to plain-shown's 3. That arithmetic is solid; the scores it would
give can't be predicted.

**"Action loss 0.03"** (0.031, plain at step 500) measures how confident the model was in the recorded attacks in
that step's batch of practice examples. By the trainer's averaging it works out to about 97% confidence. It is not
"97% correct", and it is on practice examples. The replay score is the one that tells you how often it matched the
attack in fights it hadn't trained on.

## 3. Why the quiz scores dropped after step 100

What we measured: plain matched 116 replay attacks at step 100 and 128 to 131 at the later checks (129, 128, 131, 131,
128), while its combined quiz score fell. The other two models followed the same pattern.

Possible explanations, none proven by this run:
1. **Seeing the same fights over and over:** with 12 passes the model may learn those fights instead of the game.
2. **Attacks only:** every fight example rewarded an attack. The replay questions reward attacking; the quizzes often
   reward not attacking.
3. **The recipe, not the loop:** both models without a loop also lost quiz points after step 100, so the loop isn't
   needed to explain it. Whether the loop helped or hurt is something this run can't tell.

Telling these apart needs runs that change one thing at a time.

**The cheap check (item 19)** looks at explanation 2 without training: on the laptop, ask plain and loop-head at step
100 the same 98 quiz questions and count how often each picked a move known to fail that was an attack, when waiting
was on the menu and not marked as failing. It shows how common that mistake is, not what caused it. loop-head's step
100 is already on the laptop; plain's would be the one extra download.

**The paired examples ("hard pairs").** Two nearly identical situations where one fact changes what's allowed, with
the same moves on both menus. Example: the same Firen at the same distance, but in the second one his MP is lowered.
To pass, the model must give the specials he can no longer afford at most half the chance it gave them before and
keep them out of first place. There are seven kinds: not enough MP, a broken guard, an enemy who can't be hit
mid-flip, Louis's transform (it only works under 150 HP; the family is misnamed `louis_armour_hp`), an incoming attack that can't be blocked, point-blank spacing where a ball starts past the
target, and the sonata lift. The bar was 70% of pairs in each kind.

At step 100, loop-head passed only "not enough MP" (33 of 40); the other six were at zero, and in "can't be hit
mid-flip" it picked the forbidden attack first on 39 of 40 pairs. Later versions learned some: loop-head passed
mid-flip on 39 of 40 at step 400 and 38 of 40 at step 600. The pair training error went up and down rather than
falling steadily (plain: 0.35 at step 100, 0.46 at step 600), which is what "the loss didn't fall" referred to.

**Teaching "wait" and "defend"** (your 12-03 question: facts and let it work it out, or labelled examples). Already
decided: the "downed enemy" pairs are out (you agreed 12-03), examples that give credit for defending were left out
(12-04), and Louis's armour (a different thing from his transform pair) is taught in Fact School ("Teach it in Fact
School"). Still open: whether to bring back the
pairs showing when your normal shot loses to a stronger incoming shot, and whether the head's practice at predicting
what each move does teaches that well enough.

## 4. The loop and the head

**The loop** runs one middle section of the model (layers 9 to 17) more than once per question, like re-reading a
hard question before answering.
- In training it made 1, 2 or 3 trips through that section, chosen at random each step.
- In quizzes and games it makes 2 trips.
- You remembered 4. The standard launch settings say 1 to 4, but Qualia's run overrode them, and the training log
  confirms 1 to 3.
- The cost is speed. Loop-head on the laptop: 119 ms typical, 136 ms in the slowest tenth. In an earlier test with the
  same model and questions both ways, adding the loop moved the typical answer from 68 to 91 ms.

**The head** is an extra exercise used only in training: for each move it also guesses what happens, e.g. "if I punch
now, does my punch meet his ball, and what happens to each?". The idea is that predicting outcomes helps it choose.
It is removed before the model plays, so it costs no speed.

Did the head help? This run can't show it either way:
- At step 100, adding the head to plain gained one clash question and lost one several-facts question, same replay.
- plain-head's kept step 400 picked more replay attacks (135) than plain's step 100 (116), but that compares different
  steps, so it doesn't isolate the head.
- The head's own guesses stayed weak. At steps 100 and 200 both head models always guessed "no meeting" (50%, a coin
  flip, on both measures). They peaked at step 300: plain-head about 76% and 71%, loop-head 74% and 69%, against a
  bar of 85% each.

**Loop without the head** was never trained. It would differ only by dropping that extra exercise. No run separates
the loop from the head, so we can't say which helped.

**How loop-head was, from the offline numbers (step 100):** tied for the best clash count (30 of 70); 9 of 28 on
several facts, the best touch-up version but behind plain-shown (15) and the untrained model (13); replay 117 of 174
(plain-shown 121). It picked a special it couldn't afford in 98 of 2,723 questions that offered one (the limit is 27),
missed six of the seven pair kinds and both head bars. That is why it carries the GATES_FAILED label.

## 5. The rules and blockers, for your cleanup

**GATES_FAILED** is a warning file the launcher writes when the version it saved failed the training checks. Deleting
the file only deletes the warning. The checks themselves do matter: when some versions pass, passing versions get
first choice, so changing the checks can change which version gets saved. When none passes (this run), the trainer
still saves the best-scoring one.

For each rule, two questions: keep measuring it? And should it decide anything?

| # | Rule | Protects against | Suggestion |
|---|---|---|---|
| 1 | Record the code, data and reference scores before training; keep the sealed test fights out of training; short rehearsal run first (it checked saving, restarting and exporting) | Comparing runs with different inputs; a broken save found after paying for the full run | Keep |
| 2 | Quiz checks before training: both starting models below 95%, picks with no verdict below 15%, "always wait" at most 25% on clash and 50% on several facts | A quiz that's too easy or rewards a lazy strategy | Keep; it checks the questions, not the models. You accepted 31.4% for clash on this build |
| 3 | Blunder checks: unaffordable specials under 1%; Louis's transform at 150 HP or more at most once | Mistakes an average hides | Keep measuring; decide whether it should give passing versions priority |
| 4 | Pair checks (kinds with at least 25 pairs): 70% in each kind, 85% averaged across kinds, forbidden move first at most 8% | One bad habit hidden by easy kinds | Same as 3 |
| 5 | Head check: 85% on each of the two "do the moves meet" measures | A head that learned nothing | Candidate to stop deciding: no version reached it. Dropping it alone would not have passed this run's models, since the pairs still failed |
| 6 | Pick rule: passing versions first; within 5 points of the best quiz average, replay decides | Choosing on a tiny quiz difference | Keep; it's how a version gets picked at all |
| 7 | Compare with plain-shown: better on both quizzes, no drop over 2 points in movement, waiting or defending | Losing something plain-shown already did | Keep as information; it never set the warning file |
| 8 | ~~If nothing beats plain-shown, play no games~~ | | Dropped by you ("ignore that rule") |
| 9 | Laptop speed bar: 100 ms in the slowest tenth | A model too slow for the game | Loop-head was allowed to train before the check and then missed it (136 ms). Candidate to drop or replace with "the games decide" |
| 10 | The sealed test fights are read once, for the final chosen model | Fooling ourselves by testing many times on the same fights | Keep |
| 11 | Promotion: 40 paired CRAZY games; the challenger's HP lead over plain-shown must be above zero even at the low end of a 95% range, and it must win at least as many games | Promoting on luck | Keep; this is the decision that matters |
| 12 | The game series checks that the right models, settings and harness version are used | Games on the wrong model or a modified harness being counted | Keep; it rejected games during today's uncommitted edit |

## 6. What the harness still decides instead of the model

Your 12-04 question, answered in one place.

1. **Five automatic reactions.** The harness presses keys itself to:
   - block a swing about to land (up to 6 frames ahead);
   - block a suitable incoming shot or thrown weapon;
   - dodge certain shots across the lane, when there's room and time;
   - step away from ground fire when free to move;
   - grab a nearby dizzy enemy.
   A fresh model answer that already saw the same danger can take over from an automatic block.
2. **One judgement on the menu:** attacks it expects to miss an enemy who can't be hit right now (e.g. lying down) are
   hidden, with exceptions such as a jump attack that can meet an enemy in the air. Other menu rules use reach, room
   and the fighter's state.
3. **When an answer is used.** While setting up an attack, the harness keeps going if the model still gives that move
   at least half the confidence of its new choice. Once a move has started and can't be interrupted, a new answer
   waits until it ends. It lets a roll finish and waits until recovery is close before asking again.
4. **How a move is done.** When the model picks a punch from out of reach, the harness walks in and lines up, chooses
   the target, steers in the lane, holds or taps the keys, types two-beat specials, and drops a held special when MP
   runs out.

These are what the "crutches" question is about, which you're holding until after the games.

## 7. Speed: how the game copes with a slow answer

The game runs 30 frames a second, so 120 ms is about four frames. In ordinary play the harness waits at least 33 ms
between questions, or longer when recent answers took longer, and tracks one question at a time. A new threat can make
it drop the old question and ask sooner. While it waits:
- the move already under way keeps going (a walk, a combo, a held ball);
- the automatic reactions handle some threats;
- when an answer arrives more than 250 ms after it was asked, the harness doesn't act on it.

That is how the model keeps playing while it waits. How much a slower answer costs in a fight hasn't been measured.
The main timing settings are the same as in part 2.

**Item 21, the two servers.** Yes: the game series switched students between games, so both servers were loaded
together. With the game, browsers and Spotify, the laptop's graphics card had 5,721 of 6,141 MB in use and was fully
busy, and plain-shown's server averaged about 250 ms of work per question. That isn't directly comparable to the 68 ms
from its earlier solo test (a different measure on different questions), and why it slowed (Windows moving model data
into shared memory is one possibility) wasn't measured. It slowed rather than crashed. Since 12-05 the game series
always plays one student's games at a time, with one server loaded (no flag).

## 8. Settings to bake in (items 22 and 23)

Student server:
- **bf16** (the model's 16-bit number format) **and compile** (the start-up step that speeds up answers): on by
  default, with an override for tests.
- **One question per batch:** the default is 16; games use 1. Make 1 the default.
- **The server's own log of every question:** on by default, pointed at an old folder (`C:/d1-bench`); games turn it
  off. Make off the default.
- **The default model** points at the old folder too: fix it or make the model required.
- Keep as settings: the model, the port, and the three tuning settings (host, batch wait, token budget).

Game scripts: the series already passes CRAZY and one question at a time, and uses two repetitions by default; the
timing (30 frames, 33 ms, 250 ms) comes from the play script's defaults and the 300 ms request deadline from the student
client. Nothing needs baking in there; keep the standalone play options for testing.

## 9. What changed for this run (refresher, main items)

What the model sees and how moves are done:
- Punches and other melee moves describe their reach again.
- John's force field shows the push first, then when the field forms.
- Shot descriptions say when a shot leaves and when it can hit, counted from the key press; per-hit timings for combos.
- A block's guard cost is always stated; the force field's guard cost was fixed.
- A coming fire run is shown as a time window; moves describe how they interact with the enemy's attack (trimmed
  12-04).
- Henry's five arrows and Rudolf's five stars are described as spreading out; a line about enemy reflects removed.
- The grab menu uses the remaining hold time to show which follow-ups can finish.
- A blocked hit holds the defender in the blocking pose for five frames.
- The five fixes merged 12-04: Firen's ground-fire reach, Louis's armour during a dash, wording about lining up shots,
  entering special moves, and the guard effect of held-weapon swings. Louis's armour wording too.
- One menu format only; separate openings for follow-up moves; steering by target; the fire step only when free to
  move; weapon-swing timing; a record of who controlled each key press.
- The calculator part and the old Drex student removed; old comments stripped.

Data and training:
- Fight examples reward only attacks that dealt damage; fixing which decision gets credit for a hit cut the pile from
  1,926 to 1,513.
- Seven pair kinds built with realistic small changes; 16 pairs a step (was 12).
- Fact School cut from 5,972 to 2,402 questions.
- The two quizzes (70 clash, 28 several facts) built, and used to choose the version to keep.
- 600 steps instead of 1,200; a check every 100 steps instead of 150.
- The head's practice labels; the checks and the GATES_FAILED warning added; restarting a run now reloads the head
  correctly.
- Serving: the speed-up now covers questions up to 2,560 pieces long (was 1,536).
- Game series: one student's 40 games, then the other's, with one server loaded (12-05, built in).
- New software versions on the laptop (Python 3.13 and newer libraries).

## 10. Open for you

1. Which rules in section 5 should keep deciding, and which should only be reported.
2. Whether to run the cheap check (section 3); it needs plain's step-100 copy as the one extra download.
3. The 150-step idea, once the above lands.
4. Held by you: the loop-head audit, the 25 games, the crutch removal.
5. plain-head did finish and save (step 400); confirmed in the Qualia workspace 12-05.

## Receipts

- Scores: `qualia-results/x/lf2-save/data-t5-a7f5b81c/run/{plain,plain-head}/log.jsonl` and
  `qualia-results/x/lf2-save-loop/data-t5-a7f5b81c/run/loop-head/log.jsonl`, `select_score` events (`probe_mean`,
  `val_pos_top1`, hard blunders, head); question counts `qualia-results/x/data-t5-pre-run-lock.md:20-28`.
- Passes: 18,924 draws over 1,513 (600 steps), 38,350 over 12,839 (plain-shown); `qualia-results/x/REVIEW.md:177`.
- Version pick: `neon-plan/r4/train_r4.py:785-794`; checks `:1214-1261`; loss `:402-414`; pairs `:674-702`.
- Loop: `train_r4.py:323`; override `qualia-results/x/REVIEW.md:185`; served config
  `neon-plan/r4/models/t5-loop-head-bf16/config.json` (layers 9-17, 2 trips); 68.4 vs 90.7 ms `neon-plan/LEDGER.md`
  "Looped model, compiled"; 119.1/136.4 ms `neon-plan/scratch-r7/local-results/compile-check-t5-loop-head.log`.
- GATES_FAILED: `neon-plan/r4/colab_touchup.sh:80-107`. Rules: `neon-plan/touchup-plan.md` section 2,
  `neon-plan/build-probes-d9.mjs` (header), `jev-harness/src/paired.mjs`, `jev-harness/scripts/paired-report.mjs:32-50`.
- Harness: asking `jev-harness/src/executor/loop.mjs:17-24,370-526`; reactions `src/executor/reflex.mjs:265-354`;
  menu `src/state/options.mjs:108-198`; request deadline `src/student/client.mjs:6`.
- Server settings: `neon-plan/serve/scripts/vela_server.py:161-169`.
- Cheap check proposal and the two-server readings: this session's transcript, `dacaaa54:2217`, `:2667`, `:2713`.
- Council: `~/.mngr/council/lf2-s15/` (rounds 1-3, disputes, report).

## Your 23 questions, and where they're answered

1 step and pass: s2 · 2 plain-shown comparison: s2 · 3 drop after step 100: s3 · 4 action loss: s2 · 5 hard pairs: s3 ·
6 step 0 and the untrained model: s1 · 7 plain-shown's scores: s1 · 8 teaching wait and defend: s3 · 9 150 steps: s2,
s10 · 10 the four scores: s1 · 11 what plain-shown leads on: s1 · 12 does the loop hurt: s3 · 13 loop 4 vs 2: s4 ·
14 GATES_FAILED and other rules: s5 · 15 how loop-head was, and the help it still gets: s4, s6 · 16 the head, and loop
without it: s4 · 17 audit: held · 18 what the harness still decides: s6 · 19 cheap check: s3 · 20 speed: s7 · 21 two
servers: s7 · 22-23 settings: s8 · change refresher: s9.
