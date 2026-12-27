model: kept from the session (grok) · session: 6142ddad-e53b-4c0d-867d-51a7a638fd9b
Round 2 needs the other review, F67, and the records behind option order and the learning rate. I’ll read those before taking a position.

The option mask the paper describes was approved and never built. Only the fixed name order went into the December 19 run, and that order is what turned training-time shuffling off. Keep the learning rate at `8e-6`.

## 1. Options kept apart

Do not put this in the one training.

On 12-16 you agreed to the item, then said you do not care about the options reading each other. You care about the question checking all options. Options checking themselves, you said, is redundant and does not complement the model (`a08a1195:14`). The December 15 plan was the other thing: each option reads only the fight and itself, every option starting at the same position (`d8ad5881:1937`). A fixed order was named there only as a free stopgap that removes the randomness and leaves the bias (`d8ad5881:1056`). On 12-19 only that stopgap was built. The encoder comment says the mask was not built. The notes from that day said "fixed option order" and did not say the other half was missing.

Shuffling was real in the December 5 and December 12 runs. It did not make order harmless. Reversing the menu still changed the December 12 model's pick on 85 of 400 questions (21%).

The paper's useful line for us is not the hybrid-model half. Our model is attention-only. Trained tree attention matched its baseline at 67.9%. The same kind of isolation with no training fell from 65.5% to 56.1% and to 31.6%. Our base weights have only ever read the whole menu at once. This fine-tune would be the first time they saw a mask. That is the risk, and it would be the whole run.

The design, if it were built later:

The row would be question, then the fight, then the options. The fight has to come before the options so its positions do not move when an option text gets longer. Local layers look at sequence distance, a window of 128, and 16 of the 24 layers are local. A global layer is every third one. Layers 9 through 17 run twice. In every one of those layers:

- Question tokens may read the question and the fight, and no option.
- Fight tokens may read the question and the fight, and no option. If they can read an option, the summary of the fight that every option is scored against carries that option into every score.
- An option may read the question, the fight, and itself, and no other option.
- Every option starts at the same position index, the first index after the question.

"The question checks all options" is the score: each option is compared with one question-and-fight vector. That vector must not contain any option. If the question tokens are allowed to read every option, and that one result is added to every option, each option's score contains all the others. That is the leak. The comparison is the check. The options do not need to read each other, and the question does not need to contain their text.

Local windows will still miss the fight for an option that sits more than 128 tokens away. Those layers need an extra allow: an option may read the whole question and the whole fight even past 128. The compiled server would have to take that mask as an input. Today it bakes the stock windows. The token count does not change, so the milliseconds should stay in the same band. That is a guess. It was not timed.

The test before any GPU work is a mask test with no weights. Swap two options and check that each token's allowed set, the fight's positions, and each option's start position stay the same. Then one tiny random layer with that mask, and the two orders must match. That proves the wiring. It does not prove a trained model still plays.

What we lose by waiting: a guarantee that one option's wording cannot colour its neighbours. We do not lose a fixed play order. The name sort already makes two menus the same text.

## 2. Order and shuffling

If the mask above were built, menu order and shuffling would not matter. The score would not depend on them.

It is not being built. Shuffling during training and one fixed order in play is the right patch. Shuffling alone left 21% of picks changing when the play order was reversed. The fixed play order is what stops that. The training shuffle is what stops the model treating "the heal always sits in this slot, beside these neighbours" as part of the lesson. Since December 19 the encoder sorts by name before it reads, so the shuffle in training does nothing. Put the sort back on the play path only.

## 3. Learning rate

Stay at `8e-6`.

`1e-5` was a small raise on 12-11, for a 200-step run (`9aa3c998:4219`). On 12-19, Sol, Neon and Grok all said `8e-6`, and you took that (`4ac022d8:2247`). The reasons were the ones in the table: at `1e-5` the probe peaked at step 160 (0.56) and was 0.32 by step 360, and the December 5 run, the one that played better, had used `8e-6`. Neon's round-1 advice to go back to `1e-5` reverses that. The price pairs did lock on earlier at `1e-5` (joint pass 1.0 from step 120) and later at `8e-6` (still 0 at step 120, 0.97 at step 360). Those two runs also had different pairs, different facts and a different option order, so the table does not separate the learning rate. December 19 still jumped at 350 MP under `8e-6`. The shelf sagged after the jump. A faster rate would learn a bad pattern sooner. It would not flatten it.

What would change my mind is a short run on these new pairs, which you have not allowed: same pairs, same option handling, and `1e-5` still flat at step 160 with the probe not falling.

The step picker is not enough. The December 12 log picked step 0. The weights that were played were step 160, chosen by hand. The December 19 picker kept step 360 with the reason `no_trained_passed_blunders`: no trained step passed the hard-blunder check. A late fall can be the step that gets exported.

## 4. Where round 1 disagreed

Heal: 8 pairs, not 4 and not 14. Four was aimed only at the endings the current model gets wrong, and every run starts from the base model, so that curve will not be there at step 0. Fourteen repeats the same yes value (375 four times, 425 four times) and starts drawing the line again. Eight:

| No | Yes | Why |
|---|---|---|
| 75 | 375 | Two digits against three, ending 75. The unpaid heals clustered at 75–99 (176 of 317, F64, not re-counted here). |
| 275 | 375 | Nearest legal no with ending 75. |
| 25 | 425 | Two digits against three, ending 25. |
| 325 | 425 | Nearest legal no. Holds the band after 400. |
| 200 | 400 | Ending 00. The sag at 400. |
| 300 | 500 | Ending 00 at the top of the bar. |
| 190 | 490 | One ending that is not 00, 25 or 75. |
| 125 | 325 | Ending 25, hundreds 1 against 3, so 325 is not always the no. |

Checking stays 175, 250, 450, 475. There is no ruling that both numbers must come from the same moment. The builder does that so a pair stays in its split. Another game of the same fighter in the same split is enough, and these pairs will need it. Only 2 of 408 draft price pairs share the last two digits (F67).

Louis: 8, not 6 and not 16. Sixteen is the high side drawn as a segment (145 against 245, 345 and 445). Add the two Neon had that the list of 6 missed: the tight line, and full health, because a round starts there.

| Yes (low HP) | No (high HP) | Why |
|---|---|---|
| 145 | 155 | The line itself, same hundreds digit. |
| 145 | 245 | Ending 45. |
| 55 | 155 | Ending 55. Closest legal no. |
| 100 | 200 | Ending 00. |
| 100 | 500 | Ending 00 at full health. |
| 75 | 175 | Ending 75. |
| 125 | 225 | Ending 25. |
| 85 | 185 | An ending that is not a round number. |

Floor: 30 train and 10 checking, not 1 and not 299. One is almost deleting the lesson, and you asked to de-emphasize, not to forbid. All 299 draft rows are one moment shown twice and none are lower-only, so the 0.1 term copies the standing menu's confidence, block included, onto the enemy on the floor (`train.py` around the pair loss; counted on the draft file). That is a real channel. It is not proven to be the cause of the blocks. Cut the count, and turn that copy off for this family only. The December 26 change already turns it off when the two sides are different fights, because the best move differs. Here the fight is the same and the best move still differs.

The trial: no. "One training only" is from 12-26, and on 12-16 you had already said you were not looking for another round. A 160-step trial is a second training. It is the one thing that would settle the learning rate, and it stays a question for you, not part of this run.

Running away off camera stays lowered at any distance, which is what the draft already does. Both reviews agree, and 1,484 of 1,526 of those running-away picks had 60 or more behind him (Neon's count, not re-counted here).

## 5. What to leave out

Leave out the option mask, the change back to `1e-5`, the trial run, a new way of writing numbers, and any edit to the 8% block limit. Also leave the off-camera pairs as they are, rather than trimming them from 61 to 30. If the shelf is still wrong, the pairs are the change to read. If he blocks more with the enemy down, the floor change is the one to read. The mask or the learning rate beside those would make both unreadable.

## Final plan

1. **Replace the spread-out price pairs.** John's heal: the 8 above. Louis's transform: the 8 above. Henry's super arrow, cost 200: four matched pairs, no side above 175 and yes side at least 225, endings that are not all the same (175/275, 75/275, 125/325, 100/400). The explosion: drop the spread and stop raising it when the enemy is far; keep four matched MP pairs, not a new pile. Expected effect: a jump at the price and fewer dots. Risk: December 12 drew a flat heal shelf with 15 bunched pairs, so this list is aimed at the model we have. How we see it: the MP sweep at each saved step, and unpaid heals at endings 50–99 moving off the 327 of 3,910 rate.

2. **Floor pairs: 30 train, 10 checking, and do not copy the standing menu onto the floor.** Expected effect: attacks stay de-emphasized, and standing-block confidence is no longer pasted onto a downed enemy 299 times. Risk: the block rate may not move. The one-fact re-ask still left most of those blocks as blocks. How we see it: the share of blocks with the enemy on the floor, against 1,890 of 5,419.

3. **Broken guard: lower-only, and cap it at 40.** Freeze "block a hit you can block" at the 50 already kept. Do not lower the 8% limit. Making the broken-guard pairs lower-only takes them out of that limit, and the selector would then let all 473 in and could fill the other family up from 50 toward 267 (F67). The useful block pairs are those 50. Risk: jump attack can still come out ahead while the guard is broken, because nothing names a replacement, which is what you asked. The copy term also still runs on a lower-only pair. Forty limits how often. How we see it: block-raising pairs stay near 50, and he still does not block while broken.

4. **Take out the 21 fifth-punch pairs.** This sets the holds ruling aside for this one family. You restated it on 12-28, and those 21 are the contradicted set. Risk: he may punch after a throw no longer fits. The 34 HP against 26 HP line rests on 9 throws and was not re-counted. How we see it: HP in the 60 ticks (2 seconds) after a fifth punch and after a throw, on more than 9 throws.

5. **Shots that overlap the body: lower-only.** About 259 pairs. The other board praises the shot at about 22–32, the band measured at 42 HP lost and 4 dealt over 47 starts (F65, not re-counted). Risk: some of those distances may be fine. How we see it: fewer shots started at 20–40, and the HP on the ones that remain.

6. **Shuffle the options in training. Keep the fixed name order only in play.** Do not build the mask. Expected effect: the alphabetical slot stops being a permanent feature, and a reversed menu in play still cannot happen. Risk: small, and tangled with the pair changes, which is why the sweep in item 8 has to be read against the pairs first. How we see it: a test with no model, two menus, different token strings in training and the same string in play.

7. **Allow the two values in a price pair to come from two games of the same fighter in the same split.** Otherwise the same-ending list cannot be built. The three John games stay on the checking side. The current draft has 0 of 2,839 train rows from them. How we see it: that count stays 0, and the heal pairs actually share their last two digits.

8. **Keep `8e-6`, 360 steps, the current loss apart from item 2, and name-sorted options in play.** After the run, score the saved checkpoints on the MP sweep and keep the flattest shelf whose probe score is inside the existing tie band. Do not hide moves he cannot pay for. Do not rename balls or waves.

Stop the run after step 200 if John's heal is still more confident at 75 or 175 than at 325. The later steps would be sharpening the same ending habit, and the earlier checkpoint is the one to keep.

session: 6142ddad-e53b-4c0d-867d-51a7a638fd9b

[exited with code 0]
