model: grok's default (grok) · session: 48d6b723-339d-453d-9e34-30f2b60cad6f
I'll start from the rulings and the behaviour-stage scope, then measure each listed habit in the December games before deciding what should change.

The scope is the nine behaviour sections plus anything in the games that costs more. Next I’ll learn the log shape and which games belong to this model.

The next training should teach three things this model does not do, and should not bring the landing dash back. Across 182 crazy games of the current model (19 December 23:01 through 27 December 19:04, 47,162 answered questions), the expensive habits are standing up into an attack that has not spawned yet, jumping where Woody's sweeping kick would land, and shooting from inside about 80. Blocking a shot that is already due is worth keeping, and nothing in the drafted pairs teaches it.

Windows below are the next 45 ticks (1.5 seconds) after the question. Nearby questions share that window, so the figures are averages per question, not a sum of damage. December 12 is the 89 crazy games of the older model, 12 December 18:58 through 19 December 18:45.

| Behaviour | How often | HP in the next 1.5 s | Cause | Change | Priority |
|---|---|---|---|---|---|
| Stands up while the enemy is already attacking, no shot listed yet | 638 of 759 (84%). With 6–12 ticks of warning, 47 flips against 6 stays | Flip loses 33 and deals 4; staying loses 11 and deals 0 | Proven: the warning is in the question and he still stands. A listed shot he does respect (stays 40 of 65) | New pairs. Lower standing up when the enemy's hit is already timed. Keep a calm and a thrown-fall board so he does not always stay down | 1 |
| Blocks a shot that is due within 20 ticks | 282 of 453 (62%). Jumps over it 0 times | Block loses 20 and deals 4; shooting back loses 34 and deals 4 | Proven for the next training: the 40 "our ball" pairs never train the board where his ball is coming, and the base model did not block | About 20 clean pairs that raise block only when the ball is his | 2 |
| Woody jumps instead of the sweeping kick, enemy within 100 and not down | 362 jumps against 372 sweeps, when both are offered | Jump loses 41 and deals 6; the sweep loses 27 and deals 18 | Proven: both moves are on the menu. Nothing teaches the difference | New pairs, plus boards in the air where the jump is the one that lands | 3 |
| Shoots from 20–79 away | 221 of 2,410 (9%) at 20–39; 658 of 6,288 (10%) at 40–79. Under 20: 37 of 2,945 (1%) | 20–39: loses 37, deals 15. At 120–199 a shot loses 20 and deals 23 | Proven: he already shoots less when close. The overlap pairs cover the dead zone, not this band | Extend the existing lower-only close-shot pairs into 20–40. Leave shots from 120 and beyond alone | 4 |
| Dashes toward the enemy as he lands | Calm and 120 or more away: 190 of 192. A shot already due: 66 of 100 | Calm and far: loses 20, deals 10. Into a shot: dash loses 66, waiting loses 51 | Proven: the rate does not change with distance. The pairs that praised the dash are out, and nothing replaces them | Do not bring those pairs back. Only lower the dash toward when a shot is already due. Do not name a replacement | 5 |
| Run-in attack from any distance | 4–8% of the questions that offer it, at every range. 449 picks from 300 or more | From 500 or more: loses 0.1, deals 4. From 40–79: loses 21, deals 16 | Proven: none of the 200 out-of-reach pairs is this move | Add it to that existing family, far board against a close board where the hit at the 5th tick can land | 6 |
| Firen's explosion price taught while the enemy is far | 224 of 252 explosion picks have under 300 magic. 11 of 24 drafted price pairs sit at 120 or more away | With the magic and the enemy within 120: 19 picks, loses 61, deals 72 | Proven on the draft: the price lesson is tied to a distance the blast does not reach (about 93) | Move those far boards in. The "not enough magic" lesson itself stays | 7 |

## 1. Two fields, and Louis over 150 health

John's second field on the same spot is real and small. Of 202 casts (a new cast counted only if 25 ticks, about 0.8 seconds, had passed), 140 already had a field up and 10 had one within 40. Those 19 questions lost 2 and dealt 12. A second field somewhere else is often fine, and these games do not show the same-spot cast costing health. Example: `2026-12-19T23-21-40` tick 849, a field 31 away, the enemy 25 away. Leave it out of this training. If it is taught later, the two boards should differ only in whether a field is already that close.

Louis's transform at 150 health or more is 199 of 1,656 questions (12%). It loses 25 and deals 5, against 22 and 17 for his other specials. The twelve pairs for that line are already drafted. Not solved until the training, and not proposed again.

## 2. Reach

Shots are the part with a real bill. Under 20, where the overlap pairs apply, he shoots on 1.3% of offers. At 20–39 and 40–79 he still shoots on about 10%, and those questions lose about 37 while dealing about 15. From 120–199 a shot loses 20 and deals 23; from 200 or more it loses 5 and deals 16. Example of the close one: `2026-12-19T23-01-00` tick 1138, Deep's sword wave at Freeze from 38. He does use distance somewhat (1% under 20, 10% at 20–79, 25% from 80 up). The hole is the band just outside the dead zone, not "he cannot see distance at all."

The run-in attack does not use distance. It is picked on 8% of offers under 20, 7% at 40–79, 4% at 300–499 and 6% from 500 up. From 500 or more it barely matters (loses 0.1, deals 4 over 1.5 seconds). The punch and the jump are in the out-of-reach pairs; this run-in attack is in none of the 200. Punches from 120 or more still happen (173), so those pairs have not fully generalised. I would add the run-in attack and not pile on more punch pairs.

Woody, enemy within 100, not on the floor, both moves offered: the sweeping kick 372 times (loses 27, deals 18), the jump attack 362 times (loses 41, deals 6). The owner wrote the same thing during `2026-12-27T18-51-05` at tick 1564. Example: `2026-12-27T18-55-34` tick 586, enemy 45 away and winding up, he jumps. Both moves are offered, so this is a missing lesson, not a missing menu entry. A pair that only says "never jump" would also kill the jump when the enemy is in the air. That board has to be in the set.

On his own line at 45–80, with the enemy standing, walking, blocking or recovering: 423 punches lose 32 and deal 15; 52 steps in lose 31 and deal 19. He prefers the punch, and over 1.5 seconds it is not worse than stepping in. Low priority.

A special straight out of a block, and Rudolf rolling away while we strike from the same spot, I did not separate cleanly from ordinary attacks. I am not recommending pairs for either.

## 3. Closing in, and running away

With the enemy on the floor: 5,605 questions, close in 2,460 (44%, loses 15, deals 10), block 1,969 (35%, loses 14, deals 8), run away 643 (11%), wait 19 (0.3%). The block costs about 1 health more than walking in over 1.5 seconds. The cause was already found, and the repair (fewer of those pairs, and no copying of the standing answer onto the floor) is built. I would not add a "wait" lesson in this training. The risk, which is a guess, is that once blocking falls, walking in becomes the default because nothing praises waiting.

Off the screen he runs away on 1,511 of 4,776 questions (32%), against 390 of 3,025 (13%) when the enemy is on screen and 380 or more away. December 12 was 13% off screen. With under 60 of room behind him he runs on 12%. The health cost is small because the enemy is far (the run loses 1 and deals 5). The pairs that lower attacks and running, and raise closing in, are drafted. Nothing further.

Running away mid-stage with room behind him and the enemy within 250 is 1,927 questions, losing 14 and dealing 10. I did not separate one-answer flickers from real retreats. No new pairs.

## 4. Blocking when nothing is coming, and a shot that is

Nothing in the drafted pairs raises block against a shot. The 40 "our ball" pairs only lower block, and on every one of them the unused board is his ball coming while he is shooting. The base model did not block. This training starts from that base, so a model that only lowers block will not block a shot. Today he does: a shot due within 20 ticks, while he is on his feet, 282 of 453 block (62%), losing 20 against 34 if he shoots back instead. He jumps over that shot 0 times out of 453 offers. December 12 blocked 305 of 381 (80%) and lost the same 20. Example: `2026-12-19T23-01-00` tick 390, a shot due, Deep runs away from 423.

Turning the existing 40 pairs into ordinary two-board pairs is not clean. On the bad board the enemy is walking, not shooting. I would write about 20 pairs whose boards differ only by whose ball is in the air.

With the guard broken, 1,216 questions, he never blocks. The jump attack, 320 of them, loses 55 and deals 4; the punch, 362, loses 50 and deals 7. That matches the earlier count. Do not teach the jump there. How the guard gets broken is the earlier habit of blocking too much, which this training is already cutting back.

A drain move with the enemy down is 23 questions, 15 of them "keep going," losing about 0. Too small to teach. With the enemy up, keeping going loses 18 and deals 23, and stopping loses 29 and deals 31. Leave the stop pairs as they are.

## 5. After a throw

For Davis, Deep and Rudolf, with the leap on the menu, the enemy falling, and the hold released within the last 40 ticks: the leap 15 times at under 80 (loses 0, deals 14) and the jump attack twice. He already picks the leap when he has it. The jump attacks the owner sees are mostly fighters who have no leap. The parked leap pairs credited hits that were not the leap. I would leave them out. There are too few clean leaps here to say by which tick the leap must start. That part is unchecked.

## 6. Falls and landings

Standing up at the edge is 162 of 207 (78%), losing 43 against 5 if he stays. Mid-stage is 705 of 977 (72%), losing 30 against 6. December 12 stayed down on 91% at the edge and 97% mid-stage, so this is this model's habit. The ten edge pairs did not separate the edge from the middle. The owner's note in `2026-12-27T18-51-05` is the same complaint.

He was told. With no shot on the line yet and the enemy attacking:

| Warning in the question | Stands up | Stays down |
|---|---|---|
| Hit is already this frame | 449 | 64 |
| 1–5 ticks (under 0.2 s) | 56 | 14 |
| 6–12 ticks (0.2–0.4 s) | 47 | 6 |
| No timing given | 86 | 37 |

The late questions are real: 449 of the stand-ups have no time left for that hit. The warning he does get, he ignores. Example with time: `2026-12-19T23-13-13` tick 84, Firen against Henry, a plain shot in 6 ticks from 275, and he stands. When a shot is already listed he stays on 40 of 65 and loses 4, against 37 if he stands. Fifty-four games have two or more of these stand-ups against a shooter. The repeated arrow is this, not a failure to see an arrow that is already in the question.

The landing dash does not depend on distance. Calm, no shot on the line: 99% dash from 120 or more (190 of 192, loses 20, deals 10), 96% at 40–79 (loses 32, deals 6), 97% under 20 (loses 33, deals 6). "Calm" here includes an enemy who is on the floor. With a shot already due, the dash is 66 of 100 and loses 66, while waiting, 34 questions, loses 51. Both are bad. He almost never rolls (2 picks in the whole set); I did not count how often the roll was offered, so I cannot say he refuses it. December 12's landing menu was used differently (roll and block, and those rows lose almost nothing), so that is not a fair health comparison.

I would not restore "dash at a calm enemy," and I would not ban the dash. The one landing change I would make is to lower the dash toward when a shot is already due, without naming what to do instead. What a good landing is when the enemy is calm is still open: these games have almost no other choice to compare.

## 7. Holds

While the enemy is caught, the first choices are a throw 48 times and a punch 4 times, in 62 questions. A throw deals about 29 over 1.5 seconds. The owner already called this a small matter, and the fifth-punch pairs are out. Leave holds alone.

## 9. Firen's explosion

252 picks. 224 are under the 300 magic, so nothing comes out (far: loses 17, deals 9; near: loses 26, deals 13). With the magic and the enemy within 120, 19 picks lose 61 and deal 72. The 40 health the blast spends is inside that 61, so the blast is ahead. With the magic and the enemy past 120, only 9 picks. The price pairs are the right fix and are drafted. In the draft, 11 of 24 low-health explosion pairs have the enemy at 120 or more on both boards, so the price is being taught at a distance the blast cannot reach. Move those in. Do not add a separate "only when close" family on top.

## 10. Off camera

Covered under running away. It is drafted, it is mostly a viewing problem, and the health cost in these games is about 1 per question.

## What must not break

- Shots from 120 or more stay about a quarter of those offers, and they still deal at least as much as they lose. The close-shot pairs have to stay lower-only.
- Shots under 20 stay rare (now 37 of 2,945).
- When a shot is already listed during a fall, he stays down (now 40 of 65). A new stand-up lesson has to be about the enemy's attack, not about erasing this.
- After the training, a shot due within 20 ticks is still blocked. That is the check that the new block pairs worked and did not become "block everything." Today that block loses 20 against 34 for shooting back.
- He still never blocks with a broken guard (0 of 1,216).
- An explosion with the magic and the enemy within 120 still deals more than it costs (19 questions, 72 dealt against 61 lost).
- Off screen with under 60 of room behind him, he still runs on about 12%, not the 32% he runs with room.
- Davis, Deep and Rudolf still pick the leap rather than the jump after a throw, on the rare questions where the leap is offered and the enemy is falling.

## Changes for this training, best first

1. Pairs that lower standing up when the enemy's hit is already timed and no shot is listed yet, with calm falls and thrown falls left so that standing up is not wrong everywhere. The edge does not need its own set.
2. About 20 pairs that raise block when the ball is his and lower it when the ball is ours, boards otherwise the same. Not a flip of the existing 40.
3. Woody's sweeping kick up, and the jump attack down, when the enemy is on the ground within about 100. The matching boards put the enemy in the air, where the jump is the one that can hit.
4. Move the far explosion price boards to inside the blast's reach. Keep the magic lesson.
5. Extend the lower-only close-shot pairs from the dead zone into 20–40. Do not touch shots from 120 out.
6. Add the run-in attack to the out-of-reach pairs, one board where the hit on the 5th tick cannot arrive and one where it can.
7. Lower the landing dash toward only when a shot is already due. Do not praise the dash, and do not ban it when the enemy is calm.

Leave alone: the floor (the repair is built, and the health gap is about 1), a second field (10 casts, no health cost), off-camera pairs beyond what is drafted, holds, the leap-after-a-throw pairs, anything that says "jump when the guard is broken," and Louis's transform beyond the twelve pairs already drafted.

## Open questions

- What he should do on a calm landing. He dashes on 95–100% of them at every distance, so these games have no other move to compare. Roll, wait, and dash away would need to be forced.
- Whether any of the current "our ball" pairs can be reused once the enemy's action is made the same on both boards. I did not rewrite them.
- Who can reach a thrown enemy, and by which tick. The leap is already what Davis, Deep and Rudolf pick, and there are not enough clean hits to time it.
- I took "every training starts from the base model" from the behaviour file. The launch script does not name the current model as the starting point. If this training instead continues from the current model, item 2 is less urgent, because he already blocks a due shot 62% of the time.

session: 48d6b723-339d-453d-9e34-30f2b60cad6f

[exited with code 0]
