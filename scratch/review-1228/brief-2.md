# Round 2: the same review, with the history behind the choices

The owner read our summary of round 1 and asked, word for word:
> recall context about any of those findings decisions liek the one i've annotated and see if that context could go into another round if useful

On "The December 19 training lost its option shuffling":
> was it in previous training?
> also i remeber we've made a decision that lets a the options see the questions only and not the other options
> it was based on a research paper
> did that ever go into effect?

On "use December 12's learning speed":
> why?

The other report from round 1 is `C:/LF2-Remastered/jev-harness/scratch/review-1228/neon.md` or `grok.md` (yours is the other one). Claude's checks of both are `training/touchup/findings.md` F67.

## What the records say (Claude, checked today; open a receipt with `recall.py show ID --line N`)

**A. Options kept apart: approved, never built.**
- 12-15 (d8ad5881:1056, 1937): the plan was "each option reads only the fight state and itself, and every option starts at the same position", then retrain. One fixed order was named only "a free stopgap" that "removes the randomness but not the bias".
- 12-16, the owner (a08a1195:14): "agreed i don't care about the options reading each other out i care about the question checking all options not that the options check themselves it's redundant and don't complement the model".
- 12-19 (`2a8aacf`, L18): only the fixed order was built (sorted by name). The old plan file said so ("the restricted-attention half ... not built"), but the messages to the owner said "fixed option order" and never said the other half was missing.
- Before 12-19 the options really were shuffled in training (12-05 and 12-12 runs). It did not make the order harmless: reversing the menu still changed the 12-12 model's pick on 85 of 400 questions (F20).
- The paper is arXiv 2612.17970 (html version readable). Its related work names encoders built this way: Nullspan (ModernBERT-Large) and Narrow Decision Models, a block mask with logical positions. Trained tree attention matched its baseline (67.9%); isolating options *without* training cost a lot (65.5% to 56.1% and 31.6%).
- Our layout is `[BOS] [Q] instructions [O] option ... [SEP_SCHEMA] [SEG_user] state [EOS]`, bidirectional, 16 of 24 layers local with 128-token windows, layers 9-17 run twice. So the options stand between the question and the state, and the state could carry one option to another.

**B. Learning rate.**
- 12-11 (9aa3c998:4219): 8e-6 was raised to 1e-5 on the owner's "raise it a little", for a short run of 200 steps.
- 12-19 (4ac022d8:2247): Sol, Neon and Grok all advised 8e-6 and the owner took the recommendation. Reasons: the 12-12 probes peaked at step 160 and fell at 240-360, and the 12-05 run, better in play, had used 8e-6.
- So Neon's round 1 advice (back to 1e-5) reverses Neon's advice of 12-19. The logs, 12-12 against 12-19:

| step | 40 | 80 | 120 | 160 | 200 | 240 | 280 | 320 | 360 |
|---|---|---|---|---|---|---|---|---|---|
| probe mean, 1e-5 | .48 | .40 | .46 | .56 | .44 | .36 | .33 | .41 | .32 |
| probe mean, 8e-6 | .29 | .35 | .39 | .37 | .28 | .37 | .28 | .41 | .48 |
| MP pairs joint, 1e-5 | .27 | .92 | 1 | 1 | 1 | 1 | 1 | 1 | 1 |
| MP pairs joint, 8e-6 | 0 | 0 | 0 | .52 | .85 | .91 | 1 | .94 | .97 |

  The two runs had different pairs, facts and option order, so this does not separate the learning rate.

**C. Copying the kept moves (the 0.1 term in `flip_loss`).** On 12-26 it was switched off for pairs made from two different fights ("two moments from different fights have different best moves", 372 pairs). It stayed on for pairs made from one moment, which includes all 299 `lying_filter_off` pairs.

**D. Block pairs.** On 12-19 they were 28% of all pairs; the 8% limit dates from then. Neon advised at most 120 `our_guard_broken` and 120 `unblockable_incoming`.

**E. Values from one game.** No ruling asks for it. The builder takes both values from one game so that a pair stays inside its split (`build-flips-projectiles.mjs`). Another game of the same fighter and the same split would keep that too.

**F. A trial run.** "One training only" is from 12-26 ("There won't be another next time"). On 12-16 the owner also said "i'm not looking to do another round of training". A short trial is only a question to him so far.

## Questions
1. **Options kept apart.** Should the one training left include it? Give the exact design for our encoder: who may attend to whom (question, each option, state) in local and global layers and in the repeated layers, the positions, and whether the state must move before the
   options. "The question checks all options" is what the owner wants kept: how does that not leak one option into another? What does it cost in work, milliseconds and risk (the base model never read options this way), what must change in `training/serve`, and which test would prove
   it works before the GPU? If you advise against it now, say what we lose.
2. **If it is built,** do option order and shuffling still matter? If it is not built, is shuffling in training with a fixed order in play right, given that shuffling alone left 21% of picks changing?
3. **Learning rate.** With the history above: which one, and why? Say what would change your mind. Is the step pick (`pick_reason.py`) enough to protect us from the late fall of the 1e-5 run?
4. **The rest of the plan.** Where you differed in round 1 (heal pairs 14 or 4, transform 16 or 6, floor pairs 30 or 1, the trial): does the history or the other report change your view? Take one position on each.
5. **Too many changes at once?** With one real training, which changes would you leave out so that we could still tell what went wrong?

## Rules
As in round 1: change nothing in the workspace, own scripts in your temp folder, no games, no training, no data build; take `~/.mngr/gpu.lock` with `mkdir` before loading a model and remove it after; scripts about a minute. Give counts and commands. Mark proven and guess.

## Report
Answers 1 to 5, short, then the final plan of at most eight changes in order, and one line on what would make you stop the run.
