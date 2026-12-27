model: grok's default (grok) · session: 6142ddad-e53b-4c0d-867d-51a7a638fd9b
I'll start from the rulings and the training notes, then work out the price-curve repair from the data before I read the existing gap write-up.

The rulings and the behaviour notes are in. Next I’ll measure the price curves and the draft pairs myself, and I won’t open the existing gap write-up until that is written down.

The saved curves and the draft pairs are enough to measure the price shape, the pair values, and the training settings without loading a model.

The earlier pass already wrote the independent analysis and checked the findings. I’ll confirm the ruling lines the plan has to respect, then write the report.

The independent note and the finding checks agree on the repair. I’ll remove the temp scripts and then give the report.

The next training should keep this model, this loss, and this learning rate, and replace the long runs of price pairs with a few pairs whose yes and no share the last two digits. That is the repair. A new way of writing numbers, or a new loss, would spend the one training we have left on a new problem.

This is the view from the pair files, the two training logs, and the saved confidence sweeps, written down before F64–F66. One claim in it did not survive the comparison and is marked there. No model was loaded, so the GPU lock was not taken. The workspace is unchanged.

## Own analysis

A near-perfect price graph is confidence near zero below the price, a jump at the price, and a level shelf above it. Training pushes confidence, not the pick. A checking score of “passed” can sit on a shelf that sags.

Numbers are one digit per token (`375 of 500` is the tokens `3`, `7`, `5`, `of`, `5`, `0`, `0`). Place value is not in the token. The fix that uses the format we already have is to give each yes the same tens and units as its no, so only the hundreds digit carries the label. The standing margin still applies: at least 25 MP and 5 HP off the line on both sides.

**Why 12-12 drew a shelf and 12-19 often did not.** Both runs start from the base model, both use the same push-down loss, 16 pairs a step, 360 steps, and a cosine schedule. The 12-12 run used learning rate `1e-5` on the December 12 pairs. The 12-19 run used `8e-6` on the later pairs. The played December 12 weights are the step-160 export. That run’s log records a pick at step 0 (score 0.2953), not at step 160. The 12-19 log keeps step 360 (score 0.4773) even though no trained step passed the hard-blunder check.

On the price checking pairs, December 12 was already passing from step 160. December 19 was about half passed at step 160, worse at step 200, and about 79% passed at step 360. Passing here means the bad side dropped. The yes-side confidence on those same pairs never got as high as December 12’s. At the exported December 12 step the yes side sat near 0.44, and near 0.54 at step 200. At December 19 step 360 it sat near 0.25. A pass rate near 1 does not mean a level shelf. (Counts are in the comparison, from `gap-pass.py` on `t9-step360-bf16/log.jsonl`.)

The confidence sweeps (`digits-t8b.json`, `digits-t9.json`, `curves-t9.json`, read by `gap-own.py`):

| Move | December 12 export | December 19, step 360 |
|---|---|---|
| Heal, 350 MP | Floor about 0.018. Shelf about 0.22 then 0.21. Flat. | Floor about 0.016. Jump at 350 from about 0.02 to 0.70, then 0.12 at 400 and 0.14 at 500. |
| Explosion, 300 MP | Floor 0.011, worst point 0.035. Shelf 0.32 then 0.29. | Floor 0.080, worst point 0.177 at 45 MP. Shelf falls (correlation of MP with confidence above the line about −0.68). The pick already steps (about 0 below, about 0.56 above). The leak is confidence. |
| Super arrow, 200 MP | Floor 0.014. Shelf rises slightly, 0.18 to 0.22. | Floor 0.009, which is good, then it falls after 200. |
| Ice blast | Floor about 0.14. Weaker than December 19. | Floor about 0.011. |

“Every price, almost perfect” is not true of the ice blast on the December 12 model. At step 40 of that run (`digits-t8e40.json`) the heal and the super arrow had not formed a shelf yet. The shelf is there by the exported step.

The first write of this analysis blamed John’s heal on the yes examples: 10 of the good sides sit at 375–376, so a 7 in the tens place looks like “yes”, and 400 and 500, which have no 7, sag. That shape is real on the December 19 curve. It is not a sufficient cause. The comparison below is where that gets corrected.

Explosion is a different fault. December 19 has about 11 MP pairs that name it, and a clean pick step, with a dirty floor. December 12 had on the order of 78 HP pairs that raise it and a clean floor. More dots do not explain the cleaner floor. Learning rate, which checkpoint we kept, the other new families, and the switch to reading options in name order are still tangled. Separating them needs a training, except the checkpoint question: if the December 19 intermediate saves still exist, the same MP sweep can score them without a new run.

Name order cannot draw the sag by itself. The sweep holds the menu fixed, so the heal’s slot does not change as MP changes. It can make a digit shortcut easier, because the heal text sits in one fixed slot. Both runs shuffle pairs during training. Only the December 19 encoder sorts options by name before it reads them. That sort was an approved fix: reversing the menu had moved the top pick on 85 of 400 asks. I would not revert it, and I would not spend the last run putting the learning rate back to `1e-5`. This learning rate already cut a sharp heal jump. What it did not do is hold the shelf up.

**What I would train for one price.** Keep real moments. Change the numbers. Do not also keep the in-between dots.

John’s heal costs 350 MP. A legal no is 325 or below. A legal yes is 375 or above. Four train pairs, same last two digits on both sides:

| No | Yes | Why |
|---|---|---|
| 275 | 375 | Shared ending 75. 275 is the closest legal no with the ending he currently treats as yes. 375 pins the line. |
| 325 | 425 | Shared ending 25. 325 is the closest legal no. 425 is the first yes in the band that now sags (400–445). |
| 300 | 400 | Shared ending 00. 400 is the bottom of the sag (confidence about 0.12). |
| 200 | 500 | Shared ending 00 again, hundreds digit 2 against 5. 500 is the other collapse (about 0.14). A second 00 pair so “ends in 00” is not itself the lesson. |

Checking, four values not used above: 175 must stay low, 250 must stay low, 450 must stay up, 475 must stay up. 175 and 475 share an ending, so a pass there means he read the hundreds digit.

His confidence can place these. The heal curve exists, and the broken endings are 75 below the line and 00 above it. One matched pair per broken ending, not a pair on every sag.

Louis’s transform is right below 150 HP and wrong at 150 or above. Closest legal values are 145 and 155. There is no confidence curve for it in `digits-t9.json` or `curves-t9.json`, so these values come from the margin, not from his confidence. Six train pairs:

| Yes (low HP) | No (high HP) | Why |
|---|---|---|
| 145 | 245 | Shared ending 45. Closest legal yes. Pins the line from below. |
| 55 | 155 | Shared ending 55. Closest legal no. |
| 100 | 200 | Shared ending 00. Round numbers that come up in fights. |
| 75 | 175 | Shared ending 75. |
| 125 | 225 | Shared ending 25. One interior point. |
| 135 | 235 | Shared ending 35. A second pin near the line, 15 HP away, inside the margin. |

Drop the other train pairs of that family (about 51). Checking: 85/185, 95/195, 115/215, 140/240.

Henry’s super arrow already has a good floor. It needs yes values above about 300 whose digits are not the 200–230 cluster, each matched with a no below 175. It does not need more dots between 200 and 250.

**The draft is still drawn as segments.** The draft train file has 2,839 rows (`gap-own.py` on `scratch/gaps-1227/draft/flips-train-all.jsonl`). The selector report `counts.txt` says 2,807. The lists below are the file. Price rows: 288 in the December 12 pairs, 264 in the December 19 pairs, 408 in the draft. Heal’s draft yes values include 375, 384, 417, 418, 434, 459, 376, 416, 458, and 500. That is the line drawn by dots. `explosion_low_hp` still raises the explosion with the enemy more than 120 away on 11 of 24 boards, and those boards already have the MP. `louis_armour_hp` is 57 train rows, one per HP value from the low 60s through 144, against highs from 164 to 500.

**Enemy on the floor.** `lying_filter_off` is 299 train rows, none lower-only. They push strikes down while he is shown a menu that still has block, wait, run away, and jump attack (all 299) and closing in (73). Punch is in the lowered set on about 202 of them. The push itself does not raise the other moves. The second term in the pair loss does: the moves that are kept can be lifted. Marking a pair lower-only skips only the other board. It does not stop that lift. The live menu already hides those strikes, so the pairs teach a choice he is not given. I would keep 1 train row and 1 checking row so the family does not vanish, and drop the rest. Thirty would still spend that lift on the floor.

**Broken guard.** `our_guard_broken` is 177 train rows, and all of them praise block on the other board. Jump attack is on that menu in 176 of 177 and is ruled out in none. Nothing in the draft says “jump attack when the guard is broken.” Block-praising pairs are 227 of 2,839 (8.0%), which fills the 8% cap. 177 are this family and 50 are the “block a hit you can block” family. Making the broken-guard pairs lower-only keeps the useful 50 and frees the cap. I would not add a pair that names a replacement move. The lift on the broken board can still leave jump attack in front. That is the hole that appears when we only say what is wrong. With one training left I would not change the loss to stop it.

**Off camera.** `offscreen_no_attack` is 61 train rows, all lower-only, and running away is in the lowered set with the attacks. The distances start around 384 and the room behind him starts around 313, so this is not the wall. The wall is already `run_out_at_edge`, 53 rows, room 0. `offscreen_close_in` is 50 rows, all raise-only, and the line he reads is still “Choose what to do next in this fight.” A scan of those asks found no “do not attack” sentence. I would keep running away lowered at any distance where his body is off screen, and not while he is on screen. Lowering it only at the wall would train the rare case and leave the open-ground run fighting the closing-in pairs.

A sentence that says “do not attack an enemy off camera” is a verdict in the question. The house rule forbids that. The pairs already lower the attacks without it. Closing in is the one kind of advice the rules allow, and even that is not written into these 50 questions.

**Fifth punch.** Twenty-one pairs lower the held punch on the board where the throw would no longer fit. They do not name a best punch count. Taking them out drops the only lesson that a punch can be too late. The damage comparison had not been re-counted at the time of the first write. The owner’s 12-28 note leans toward taking them out. That conflicts with the holds ruling, and the plan says so.

**What I would not change.** The loss, the learning rate, the digit-by-digit numbers, the ball and wave names, and moves he cannot pay for staying on the menu. A place-value token would be a new question format. The one extra that costs no new mechanism is to score the checkpoints the recipe already saves, on the same MP sweep, and prefer the flattest shelf whose probe score is inside the existing tie band.

## Comparison with F64–F66

**F66, the digit reading. Confirmed in the games, not in the quoted correlation.** In 192 games labeled t9 since 12-19 (`gap-endings.py` on each run’s `judgements.jsonl`): of heals picked short of 350 MP, 327 of 3,910 questions had MP ending 50–99 (8.36%) and 20 of 3,974 had MP ending 00–49 (0.50%). 327 + 20 = 347, which is F66’s “327 of 347.” With the MP, endings 50–99 were 38 of 46 (82.6%) and endings 00–49 were 6 of 15 (40%). Super arrow short of 200 MP is already rare: 8 of 2,336 against 0 of 998. With the MP it falls off in the first 50 above 200: 89 of 245 (36%) at endings 00–49, 2 of 94 (2.1%) at endings 50–99. Explosion barely cares about the ending: 109 of 1,903 (5.73%) against 115 of 1,505 (7.64%). F66’s “the explosion only partly” is right, and for the explosion a few suffix-matched pairs are unlikely to clean the floor.

A plain correlation of confidence with the value 100 MP away, on `digits-t9.json`, is 0.37 overall and 0.36 for the heal, not F66’s 0.60 and 0.89. Same-side correlation (pairs of values that do not cross the price) is very high, including on the December 12 heal, because a flat shelf correlates with itself. I would not cite 0.60 or 0.89. The game counts are the evidence.

**F66, bunched yes values do not by themselves spoil a shelf. Confirmed, and it overturns the first write.** December 12’s heal pairs, from the train file: 15 pairs, no bad side below 157 MP, 14 of 15 good sides between 375 and 382. That model’s heal shelf is flat. December 19’s heal pairs are the same kind of bunch (good sides at 375–376, plus one 419, and a bad side at 19 as well as 275–325) and the shelf sags. So “the 375 bunch caused the sag” is false. F66 is right: neither gaps nor a tight bunch spoil the graph by themselves. The suffix-matched list is still what I would train, because it is the repair aimed at the model we have, not a proven account of why December 12 worked.

**F66, the two runs are not separated. Confirmed.** Same loss, different learning rate, fewer pairs spread over more moves (288 price rows for 29 moves, then 264 for 45, draft 408 for 49), options sorted by name only in the later encoder, and other families added. The pass field on `mp_unaffordable_special` matches F66: December 12 step 160 is 30 of 37 (0.8108) and step 200 is 1.0. December 19 step 160 is 15 of 33 (0.4545), step 200 is 12 of 33 (0.3636), step 360 is 26 of 33 (0.7879). What the first write had called “passing” was partly the joint score. The yes-side confidence gap (about 0.25 against about 0.44) is the part F66 states less loudly, and it is why four heal pairs might be too few. That is a guess. We cannot know without the run.

**F66, moves with no price pair still jump, then decline. Confirmed as a reading of `curves-t9.json`.** The flute and Davis’s many-punch have no dedicated price pairs in the December 19 set, and the curve still jumps at the price and then falls. Almost every priced special in that file has confidence falling as MP rises above the cost. The energy ball (cost 40) is an exception. The decline is a habit of this run, not only a placement mistake. Suffix matching is aimed at the habit we can see. It is not guaranteed to flatten every move.

**F66, hiding unaffordable moves. Agreed, and already decided.** Taking them off the menu stopped unpayable picks in that probe and also moved payable picks. The owner has since said they stay on the menu. I would not propose it.

**F64’s gap theory, as corrected by F66. Confirmed.** Covering the missing MP bands was the wrong main fix. The draft still does it, and `howmany.py`’s doses (50–100 pairs to compare numbers, and 136 or 405 showings for the MP family) belong to that theory. I would not follow them. The super-arrow sweep in F65 (4 of 440 below 200 MP, with losing sides spread from 20 to 175) is the case where a spread did hold a floor. The December 19 super arrow still declines after the line, which is the owner’s complaint, so holding the floor is not the whole graph.

**F65, blocks with the enemy on the floor. The measurement stands. The cause is not proven.** 1,890 of 5,419 questions are a block on the December 19 model, against 0 of 11,255 on the earlier small models and 2,121 of 3,570 at step 160. Asking 90 of those blocks again with one fact changed left 69 to 86 as a block, and 70 when the enemy was called standing. No training has tested whether `lying_filter_off` is the cause. I still cut that family to 1 + 1, because those pairs teach a menu he is not shown and the pair loss can lift whatever remains. I do not claim the block rate will fall. If the cause is the way those three facts are written, the next model can block again. F66’s “punch offered in 0 of 1,755” was not re-counted.

**F66, broken guard. Confirmed on the draft, not on the HP split.** 177 of 227 block-praising draft rows are `our_guard_broken` (145 of 200 in the December 19 pairs). He blocks with a broken guard in 0 of 1,182. No pair raises jump attack or a special on the broken board. I agree with making this family lower-only. After that, the pairs that raise block are the about 50 “block a hit you can block” rows, about 1.8% of 2,839, still under the 8% cap, and still the useful block. The cap counts pairs that raise block. Lower-only pairs do not count toward it, so this change makes room rather than squeezing useful blocks out. The 1,070 breaks (punch 317 and 47 HP, special 279 and 36 HP, jump attack 260 and 56 HP) were not re-counted, and neither was “frames 112–114 read no key.” I am not treating jump attack as the most-voted move from a fresh count. The draft itself shows we did not teach it.

**F64 and F65, off camera. The direction matches. I would not narrow it.** He runs away in 41 of 378 questions with under 60 of room behind him, and in 1,013 of 3,132 with 400 or more (about 11% and 32%). Not re-counted. Ground gained in one second by running away is about 15 under 20 of room, about 20 at 20–59, about 70 at 60–119, and about 100 above that. Not re-counted. So a run with room can gain ground, and the owner is right to hesitate. I still lower it whenever his body is off screen. The common case is the far one, the wall is already its own lesson, and the closing-in pairs are the other side. Restricting the lesson to the wall would leave 1,013 questions untouched.

**F64, the 21 fifth-punch pairs. I would take them out, and that goes against a ruling.** The holds ruling says not to throw a punch so late that the throw no longer fits, and not to name a best punch count. These 21 do the first and not the second. `contradict.py` is the reason they are the ones to drop: of 619 draft pairs that name both moments, he picked the losing move in 76, and the enemy lost more than 5 HP within 45 ticks (1.5 s) in 26, and all 21 of these were in that 26. Not re-run. F65’s damage line, 34 HP after the fifth punch (89 cases) against 26 HP after a throw (9 cases), in 20 games, over the next 60 ticks (2 s), was not re-counted. Nine throws is a thin comparison. The owner restated on 12-28 that this bunch is too late and leaned toward taking it out. I would follow that, and I would say in the build notes that it sets the holds ruling aside for this one family.

**F65, a shot at 20–40. Not re-counted, and I would still change the pairs.** 47 starts, 42 HP lost, 4 dealt. The draft’s `ball_overlap_miss` is about 259 rows: the miss is at distance 4–7 and the other board, the one that praises the shot, is at 22–32. Making them lower-only lowers the overlap and stops praising that band. It does not add a new lesson.

**Left as they are.** Ball and wave names, including the wizard arc not being called a ball. The ended enemy shot no longer counting as live, already fixed. Three John games already on the checking side in `training/split-final.json` (`2026-12-12T00-32-30`, `2026-12-13T20-50-12`, `2026-12-12T19-53-50`). The current draft train file has 0 of 2,839 rows from those games. It was built before the move, and the rebuild has to keep the split. Own-field shots stay a behaviour item (12 pairs, no checking row). I am not proposing a second field lesson in this training.

## Draft plan

Best first. At most the training we already plan. No new loss, no new number format, learning rate stays `8e-6`, options stay sorted by name, unaffordable moves stay on the menu.

1. **Replace the spread price pairs for John’s heal and Henry’s super arrow with the short suffix-matched lists.** Heal: the four rows in the table above, and drop 384, 417, 434, 459 and the other extra shelf dots. Super arrow: a few yes values above about 300 whose last two digits are not the 200–230 cluster, each with a matching no below 175. Expected effect: a jump at the price and a flatter shelf, with far fewer pairs than Fire and Explosion. Risk: December 12 had the same heal bunch and a flat shelf, so this is aimed at the model we have. Four pairs may be too few, because yes-side confidence on the real price pairs only reached about 0.25. We will not know until this run. How we see it: the MP sweep, and in games the unpaid heals at endings 50–99 moving from 327 of 3,910 toward the 20 of 3,974 rate of endings 00–49. Super arrow picks with the MP should still be there past about 250, not only in the first 50.

2. **Stop raising the explosion from far away, and add only a few suffix-matched MP pairs.** `explosion_low_hp` should not praise it when the enemy is far. The HP range on a genuine close explosion can stay. Expected effect: less of a segment, and a slightly cleaner MP floor if the far praise was propping the low-MP confidence. Risk: the played unpaid rate barely changes with the ending (109 of 1,903 against 115 of 1,505), so suffix matching may do little. The dirty floor is not “too many MP dots.” How we see it: confidence below 300 MP closer to December 12’s 0.011 than to 0.080, and unpaid explosions not piled on one ending.

3. **Louis’s transform: the six rows above, and drop the other train rows of that family.** Expected effect: below 150 HP against at or above it, without one pair per HP value. Risk: there is no confidence curve, so the values are the margin plus shared endings. HP is also one digit per token, and the same shortcut can appear. How we see it: the four checking pairs, and a sweep of the same kind as the MP one if we run it on a saved checkpoint.

4. **Cut `lying_filter_off` to 1 train row and 1 checking row.** Do not mark the 299 lower-only and keep them. Lower-only still lifts the moves that remain. Do not drop the family out of the kept list. That would be a ruling change. 1 and 1 will be reported short of the usual 40 checking rows. That warning is acceptable. Expected effect: we stop training a menu he is not shown, and the punch-raise share falls. Risk: not proven that these pairs cause the floor blocks. The block rate may not move. How we see it: after the run, the share of blocks with the enemy on the floor, against 1,890 of 5,419, and the same one-fact re-ask. Report it either way.

5. **Make `our_guard_broken` lower-only.** Expected effect: block is no longer praised on the calm board of a broken-guard pair. The 8% cap is no longer full, and the about 50 pairs that raise block are the ones for a hit he can block. Risk: jump attack can still come out in front on the broken board, because we are not naming a replacement. The owner asked for that. A rise in jump attacks during a break is the hole we are accepting, not a failed change. How we see it: block-praising pairs near 50, about 1.8% of the train file. In games he still does not block while broken. Count jump attack during breaks and do not treat a rise as a reason to add a pair.

6. **Take out the 21 `hold_fifth_punch` pairs.** This sets aside the holds ruling for this family. The owner restated it on 12-28, and these are the pairs the contradiction check flagged. Expected effect: we stop lowering a punch that, on a thin count, did not look worse than the throw. Risk: he may punch after the throw no longer fits. The 34 HP against 26 HP line rests on 9 throws and was not re-counted. How we see it: in the next games, HP in the 60 ticks (2 s) after a fifth punch and after a throw, with more than 9 throws.

7. **Leave running away lowered at every off-screen distance.** Do not restrict `offscreen_no_attack` to the wall. Keep `run_out_at_edge` for room 0. Do not add a “do not attack” sentence. Expected effect: the common case (1,013 of 3,132 at 400 or more) stays in the lesson, and the question text stays free of a verdict. Risk: a run with a lot of room does gain ground (about 100 in one second, not re-counted). We would be lowering a move that sometimes helps. How we see it: the run-away share off camera at long range should fall from about 32%, and the share with under 60 of room should stay near 41 of 378.

8. **Make `ball_overlap_miss` lower-only.** Expected effect: an overlapping shot still goes down, and we stop praising the shot at 22–32, the band measured at 42 HP lost and 4 dealt over 47 starts. Risk: some of those distances may be fine, and that HP line was not re-counted. About 259 pairs change direction, not count. How we see it: fewer shots started at 20–40, and the HP on the ones that still start.

9. **After the run, score the saved checkpoints with the MP sweep and keep the flattest shelf inside the probe tie band.** If the December 19 intermediate checkpoints still exist on the training machine, sweep those first. That does not spend this training. Keep learning rate `8e-6`, 360 steps, the push-down loss, and name-sorted options. Expected effect: we might export a step whose shelf is flatter than step 360, the way December 12’s exported step was not the logged pick. Risk: a flat shelf on a step that fails the hard-blunder check is the wrong export. Stay inside the tie band. How we see it: the sweep at each saved step, next to the probe score. This is proven as a procedure. It is not proven that an earlier step is flatter. Nobody has scored those checkpoints.

10. **Rebuild on today’s split, and do not follow the old dose table.** The three John games stay on the checking side (0 of 2,839 draft train rows cite them). Checking pairs are the four heal values and the four Louis pairs above, at least. Do not add 50–100 pairs because a comparison of numbers used to need that many showings. Expected effect: the checking games are not also the training games, and the file stays small. Risk: low. The split is already written. How we see it: a count of train rows whose game id is one of those three, which should stay 0.

What we keep of what we have: the families other than the ones named above, the push-down loss, lower-only and raise-only as they already work, the 8% cap on pairs that raise block, the 25 MP and 5 HP margins, learning rate `8e-6`, 360 steps, the loop of two steps, options in name order, the ball and wave names, and unaffordable moves on the menu.

## Open questions

- Do the December 19 checkpoints between step 40 and step 320 still exist on the training machine? A sweep of them would not spend the training, and it is the only way to see whether an earlier step had a flatter shelf.
- Are four heal pairs enough when the yes side of the real price pairs only reached confidence about 0.25? I would still train four. I would not quietly expand them back into a segment if the first sweep after training is soft. That choice is the owner’s if the shelf comes out low.
- Louis has no confidence curve. His six values are the margin. A sweep before the build would place them better, and it would load the model, so it waits until the other reviewer is off the GPU.
- The fifth-punch HP split (34 against 26, 89 cases against 9) and the broken-guard HP split were not re-counted. They are not what the plan rests on. The plan rests on the owner’s 12-28 note and on the 21 pairs being the contradicted set.

session: 6142ddad-e53b-4c0d-867d-51a7a638fd9b

[exited with code 0]
