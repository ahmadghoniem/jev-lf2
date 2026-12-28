# Behaviour stage: what to work on, and what we already know

Start here for the behaviour stage (the owner, 12-26: a clean file to pick behaviour changes from, his dictation tidied and
what we found together added, "i don't want to miss useful context"). It opens after the current fixes; a new session picks it
up through a handoff. **Nothing here is ruled for training.** Each item: what the owner sees, what we know, where the work is.

- Clips: `scratch/pages-1223/behaviour-problems.html` (numbers like 6.2 are its clips). Counts per habit: `behaviours.md`. Checks: `findings.md` (F-numbers).
- The owner's words: 12-24 daaa290f:10948 (tidied at :10998), 12-25 :11166 and :12011, 12-26 7a6b4e0e (first message).
- How he wants it done: explain what is wrong and what a fix does before building it (12-26); check outcomes, not only counts; look in every
  saved game, not only the last 90 (12-18, 12-26); no spoon-feeding one answer; ideas from the computer player are for study, not to copy.

**How he learns (12-27, F64, F65). Read this before drafting any pair.**
- He can learn a limit: the 12-12 model kept every price almost perfectly with 15 pairs a move. The 12-19 one reads the last two digits (375 is enough for the heal, so 75 and 175 look good; F66). So give
  each "yes" value a "no" value with the same last two digits, and don't add dots to draw the line. Keep covering where he already behaves: every training starts from the base model (survivorship bias, 12-27).
- Neon and Grok reviewed the repair plan on 12-28 (F67); the owner approved it the same day ("do all"). What was built from it is in `rulings.md`, section "Repairs of 12-28".
- The owner, 12-28: not "drawing a line by dots"; few pairs at the right spots, and use his confidence, not only his pick. The right pick should be left standing by itself: "We are not trying to create our own holes".
- A pair raises its move on the good board. If that lesson isn't meant to praise the move, make it `bad_only` (the icicle, the landing dash, close shots).
- Ruling moves out leaves the rest: nothing says what to do instead, and whatever other pairs praise wins (block, item 4). Show the good move too.
- First find what makes him do it: ask saved questions again with one fact changed (`scratch/gaps-1227/sweep2.py`). The owner, 12-27: find the cause, don't patch.
- About 15-40 pairs for something new in the state, 50-100 for comparing numbers, 10-15 for one more move in a known lesson, and at least 4 checking pairs.

**Paused 12-28: the owner picks the project up later ("i just wanted to give feedback use it to your liking").** Of the list below only 4 is built. 7 is "agreed"; on 1 he said "not sure" about the counts (0 praise
the flip, about 30 praise staying down), so explain it again before building; 2, 3, 5, 6, 8 wait for his answer. Then: build the pairs, show him, one full data build, training on his go.

**Checked 12-28 (F68; Neon and Grok, then counted again; the owner's notes the same day). Every clip of `behaviour-problems.html` with its fix: `scratch/pages-1228/behaviour-problems-2.html`.**
1. Flips up into an attack: `flip_up_edge` only lowers ("agreed"), and about 30 of the 50 built `thrown_fall` pairs stay (the 2:1 rule in `select_flips.py` keeps 5). Edge line: a quarter of the dash
   (47-71 by fighter) instead of 60, the line agreed for landings. All landing moves stay on the menu ("i don't want to deny the landing options").
2. Jump attack: the 88 `jump_attack` rows of `melee_out_of_reach` only lower. The owner: "redundant tbh", only useful for Henry; he likes the leap attack (Davis, Deep, Rudolf; John only out of his uppercut, frame 73) and Woody's sweeping kick.
3. A jump or leap attack that comes too late: about 20 lower-only pairs (`jump_at_falling`, side B; plus "thrown out of reach"). Clips 8, 12, 20.
4. **Built 12-28, not played:** a waiting follow-up whose enemy lands on the floor before its first key is dropped and he is asked again (clip 20.1; 5 of 282; `src/executor/loop.mjs`, `scripts/check-menu-dispatch.mjs`).
   The leap itself stays on the menu there and nothing teaches it by name (`rulings.md`, "Menu"). After the training, run `scratch/behaviour-1228/leapfloor.py` again: the present model
   goes from 33 to 5 of 37 when only the enemy's state changes to "on the floor".
5. Blocking a ball: about 18 pairs with the enemy calm on both boards (Grok's objection to `own_ball` holds: he is shooting in 25 of the 40 block boards, never on the other). `own_ball` stays lower-only.
6. A second field on the same spot: about 20 new lower-only pairs. 7. Firen's explosion out of reach (93): about 15.
8. Fewer price values: heal 18 rows to 11, transform 12 to 6 (the owner: "an if else statement with a range").
9. Idea, not proposed yet: Rudolf's leap hits 31 of 51 from 80-200 away, 4 of 68 nearer and 5 of 54 farther (F68). Pairs could lower it nearer and farther; nothing teaches its distance.
Left alone: balls at 50-150 (cost no more than his other picks), landing dashes, run attack from far, running from a dizzy enemy, Louis's kick past the enemy.

## 1. First, small and clear

**John casts two fields on the same spot (clips 14).** The owner would start here.
- History: 12-12 he asked to show John's own standing field in the state ("show it, and don't block casting again. A second field ... can be
  the right move, so that stays the model's choice", 440f311b:6637). It is shown, with the time left. The same night a field cast twice in a
  row was traced to the model being asked again while the first cast still played. 12-22: 89 of 99 picks had nothing coming at him
  (daaa290f:544). 12-24: the same spot is the real problem, "if we could fix this problem, it could fix the other stuff" (:10948).
- Counted 12-26 (`scratch/john-fields-1226.mjs`, 13 games): 38 of 67 fields were cast with one up, 16 of them within 40 of it. Of the 16: 9 did
  nothing, in 2 the first field would likely have done the same, 3 went off together (once three at once, 120 HP), 1 the first had run out, 1
  sent a ball back.
- So: teach "a field already stands on this spot", not "never cast a second". The pair would change only where the standing field is. Nothing
  teaches it today.

**Louis's transform above 150 HP (17).** Pairs are back in the build (60), spread from 155 to 500 HP since 12-27 (draft). The owner: yes. Until trained, a jump
above 150 HP is usually this failed transform, or a special without the MP, not a wish to jump.

## 2. No sense of reach (4, 5, 6.2, 9.1, 15.2, 16)

- Close moves from far, balls at arm's length (then he gets hit), five punches on the spot when one step in would do.
- 6.2: Woody's sweeping leg move is the natural follow-up to his special; he used a jump attack. The enemy's Woody does it well.
- 18: Rudolf rolls to keep his distance; we strike from the same place, as in 15.2.
- 16.1: a special straight out of a block worked for Freeze. Check where that lesson stands. It exists to answer before the next hit
  (Rudolf's shower of stars), so keep it fast.
- Known: a ball at 80 or less was picked in 7-8% of asks; hurt in 55% of those started (B8). No pairs teach it; the owner is unsure of the fix.
  An idea from 12-24: pairs where only the distance changes. Fourteen drafted pairs for moving specials out of reach are on branch `ts-l30` (`304b4a9`), never trained.
- Shots at 20-40 away: 226 of 1,541 questions (15%; step 160: 5%), 47 tries lost 42 HP and dealt 4 on average (F65). `ball_overlap_miss` raised them there; it only lowers since 12-28.
- Run and dash attacks have no sense of distance: picked 4-8% at every distance, 410 of 8,986 from 300 or more. No pair teaches it (F64).
- The computer hardly sees anything off its own row and lines up before it hits, so stepping onto the row late, or striking from slightly
  above or below, is the safest way in ([Bot behavior](https://lf2.fandom.com/wiki/Bot_behavior); the 2006 player guide says the same: come from
  above or below, not from the side). Nothing in our data teaches it.

## 3. Closing in, and running away for no reason (1, 2, 4.2, 5)

- The owner, 12-05 (dacaaa54, Hypermark note 2): a simple state line that the enemy is off screen, "and if it is we teach the model to close in".
  The line came; the lesson never did. The 12-12 wall and reach pairs then showed it mostly where running away worked or an attack failed, so
  the model learned the opposite (F46). The owner's reading of the wall pairs: he can't be cornered by an enemy who isn't there.
- Teach it from the distance, walking or running. The wall pairs now only teach "don't run into the wall".
- Runs of one answer ("run away" for a moment, then a special): 57% of the run-away spells last one answer. The brake bug behind some
  of them is fixed (F45).

## 4. Blocking, attacking or jumping when nothing can come of it (3, 7, 8, 13)

- **An enemy on the floor, nothing coming: 1,890 of 5,416 questions are a block (35%).** The owner, 12-27: find the cause, don't patch. Cause (F65): nothing in the state
  triggers it (90 blocks asked again with one fact changed: 69-86 stay a block). Every attack is ruled out there (`lying_filter_off`, about 295 pairs), no pair and none of the 2,266
  natural rows shows a good move there, and other pairs raise block. Our own ball in play adds to it (62% against 31%; `own_ball` pairs drafted).
- **The owner, 12-27 evening: closing in is not taught explicitly here** ("i'm not looking to teach him close in explicitly"; 12-03, 95fca229: closing in to melee range "is not a good idea tbh").
  What is left to raise is waiting.
- What he picks with the enemy on the floor, 192 t9 games since 12-19, 5,927 questions (`scratch/prune-1227/floor-picks.cjs`): close in 2,631 (44%), block 2,073 (35%),
  run away 669 (11%), close the distance 223 (4%), wait 20 (0.3%).
- Not taught directly: in data-t9 no pair, quiz answer or ordinary training row says closing in is right there (`scratch/prune-1227/floor-pairs.cjs`); in the draft 4 pairs raise it by accident
  (`field_punishes_walk_in`, whose good board happens to have him on the floor). But 295 training pairs (`lying_filter_off`) push every attack down with the enemy on the floor, closing in
  stays on the menu in all 295 and none marks it wrong. So they may push him toward it; not proven. The trainer also copied how much he wants to block the standing enemy onto the one on the floor (F67).
- **The owner, 12-28: de-emphasize, don't tell him "do not attack".** Built 12-28: 30 of these pairs instead of 299, and the copying is off for them. Whether that ends the blocks is not known until a training.
- **A broken guard:** he never blocks (0 of 1,182), but nothing says what to do. 991 breaks: free after about 3 ticks, enemy within 100 in 888, hurt within 1.5 s in 86%, 45 HP
  lost on average; jump attack worst (55), special 38. The better question is how not to be broken (F65). The owner, 12-28: a pair that says "jump attack when the guard is broken" would be a mistake (there is none).
  Built 12-28: the `our_guard_broken` pairs only lower block, at most 45. What still raises block is `unblockable_incoming` (50, all melee swings), so **no pair raises block against a shot**; to decide here.
- 3.6 Rudolf blocks with nothing in play. 7.3 jumps on the spot; the owner wonders if he answered the first frame of the enemy's slash. 7.2:
  the reaction was late, to Rudolf's first jump and not the second. Check what each question was told and how old the answer was.
- Drain moves going on with the enemy down (13.1, 13.5; in 13.4 he hits the boulder): the two-choice menu from the first tick, then the stop pairs.
- Does he learn to jump over, instead of roll under, something coming? Not checked.

## 5. After a throw or a launch: leap attack, not jump attack (12.1-12.5, 20)

- The owner: the jump attack is the wrong follow-up; the leap attack, which slams the enemy down, is the right one. John does it to us in 6.4.
- 9 jump attacks after a throw in the 90 games: we left the ground 5 ticks after being free, but he was already 145-184 away at the strike. The
  keys were not slow (`scratch/after-throw.py`).
- Leap attacks at a falling enemy hit 2 of 31, standing 38 of 208, in the air 5 of 25; jump attacks at a falling one 0 of 62 (F48).
- From the guides: Davis's and Deep's slam can't be flipped out of, except when it follows Deep's strike. The enemy can still flip before it. If he flips, jumping after him gets you hit:
  walk to where he lands and punch. A throw does no landing damage to someone who flips.
- Open: who can reach a thrown enemy at all (Davis, Deep, Rudolf have the leap), and by which tick it must start. That is a frame count, before any lesson.

## 6. Falls and landings (10, 11)

- **Flips up beside the stage edge** as often as mid-stage: 64 of 87 against 693 of 956; 8 pairs last time, 10 now, 1 checking pair. The owner, 12-27: concerning, belongs here.
- **Landing dash:** 795 of 974 landing questions, 144 of 149 at a calm enemy 120 or more away. The 36 pairs that raised it are out and nothing replaces them (below, Parked). From 120+ it lost
  35 HP and dealt 4 in 1.5 s; doing nothing lost 42 (25 cases). So a good landing move is still to be found (F65).
- 10.5, 11.3, 11.5: gets up into the same arrow again and again. The owner: stay down when something is coming.
- In 191 of 204 flips that got hurt no shot was in play yet, but the enemy was attacking or shooting in 159 of them (F48). So the sign to read is the enemy's
  move, not the shot. First question: was the model told in time?
- A flipped fighter can't be hit until he lands, then can for 3 frames; good opponents wait at the landing. Flipping every time loops
  (Little Fighter Wiki, NamuWiki, the Japanese guide). Staying down gives a safe get-up, but the enemy may pick things up or wait beside you.
- Landings: the distance pairs are drafted now (F55). Left for this stage: what to do on landing with a shot coming. Roll and doing nothing both did
  badly (-20 and -23 HP), too few dashes to say. 10.6: dashing away may give time; do not spoon-feed it.

## 7. Holds (12)

- He throws at once in nearly every hold. The owner: not a big deal, don't force punches. A quiz fact now says only a punch keeps the hold.
- `hold_fifth_punch` (21 pairs) said a fifth punch is too late to throw. True, but in 20 games the enemy lost 34 HP in the 2 s after it (89 times), 26 after a throw (9). Out since 12-28; the quiz
  question about the hold timer stays.

## 8. Looked at, low priority

- 2, second clip: not a problem, Woody used his special across the enemy both ways. 9.3: the move should have been stopped once past him.
- 15 ice blast at a frozen enemy: unsure it is a problem. 16 a fixed gap: 2 cases.
- 3.2: how could the enemy grab and spin us while we blocked? Not looked up.
- 9.1: a harness bug, fixed 12-26 (`b47883d`).

## Study, not copy

The computer player follows up well from above and chains specials (6.4, 20). Its rules by distance are listed on the Bot behavior page: very close,
close, medium on the same row, far on the same row.

## Parked here on 12-26: pairs taken out of the repairs because they are about behaviour (the owner)

- `landing_dash_into_hit` (36, in data-t9): "enemy calm: dash at him"; he now does so in 314 of 323. `landing_dash_short` (20, `scratch/landing-distance-1226`): can't be
  taught as a bad move, "or else he won't choose it at all".
- `fixed_at_falling` (19) and the 3 leap pairs of `jump_at_falling` (`scratch/drain-1226`): the script credits any hit that follows. Repair before use: the hit must come from the
  named move's own frames, and the enemy must be within its reach. All 3 leap hits were a blast or a punch.
- One training only, so whatever comes out of this stage goes into the same data as the repairs (asked 12-26, no answer yet).

## 9. Firen's explosion (the owner, 12-26 night)

- His words: "an explosion towards a wall is not something that I want. And I want an explosion when you are, close to the enemy where you could explode and cause him damage and throw him away."
- Counted (F62): 247 picks since 12-19, 224 (91%) without the 300 MP it costs, so nothing came out. It came out 16 times and hurt the enemy 5, always from 58-119 away.
- Clips: `scratch/pages-1226/whatif/clips/26.mp4`, `27.mp4`, `38.mp4` (three picks our block replaced, all without the MP).
- So two lessons: not without the MP first, then only with him close. Check what `mp_unaffordable_special` and `explosion_low_hp` (86 pairs) teach about it now.
- Asked again with only the MP changed (F65): picked wrongly at 35-130 MP (35 of 280), hardly at 160-275 (2 of 160); by HP he keeps the 40 HP limit exactly. The price pairs now run from about 40 MP up (draft).
- Found by council lf2-final-data: our own pairs push it from far. `explosion_low_hp` 41 of 86, `mp_unaffordable_special` 7 of 11 with the enemy more than 120 away (reach 93).

## 10. Off camera (the owner, 12-26 and 12-27)

- Marked off camera he runs away in 32% of questions, 13% at 380 or more away without the mark (step 160: 12 and 3). With little room behind him he runs least (11% under 60, about 32% above).
  Clip: `scratch/pages-1227/offcam-run.mp4`. Pairs are drafted (attacks and running down at any distance, closing in up; settled 12-28).
