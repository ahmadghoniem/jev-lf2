# The owner's comments on the 11-25 clash, reflect, grab and Deep-v-Henry reports: verdicts, evidence and next steps

Written 2026-11-26. There are 21 comments, on four messages sent 2026-11-25 between 22:57 and 23:03 (session 31baf90f).
Each entry gives the owner's words, what the data or engine shows, where the check is, and what follow-up it needs.
The engine rules are in [engine-proofs.md](engine-proofs.md), cited by number (B4, W4 and so on). Open harness causes
are in [open-issues.md](open-issues.md). **Status 2026-12-01:** the harness changes these comments led to are tracked in
open-issues.md's status table (kept current); this file is the record of the 11-25 answers. When written, nothing here was built yet; everything that changes the harness or training
data waits for the owner's go.

## The owner's preference order against an enemy ball (11-25, comments 1.2, 2.2 and 4.3)

> "if the character have a ball-breaker we can prefer it and if it doesn't we can go for something that would reflect
> the projectile also another case is prefer a rally of projectiles when his MP is down (but this is just for
> discussion i want it demphasized)"

In engine terms the order is:
1. A move that goes through the ball and on to the enemy. That is a piercing ball or a ball-breaker against a normal
   ball (B2), and a ball-breaker against a piercing ball.
2. Without one, a move that sends the ball back (B3, B5).
3. Trading ball for ball, which only breaks even (B1). This is de-emphasised.

What each of our fighters has, from the move data. "Sends it back" for a melee special comes from rule B3 and that
move's hit boxes (reflect.md catalogue). Only Woody's cleg has been seen doing it in a game (Woody v John `22-48-13`
tick 955: John's ball sent back, which hit for 55).

| Our fighter | Goes through an enemy normal ball | Sends an enemy normal ball back | Against a piercing ball | Against an arrow or star |
|---|---|---|---|---|
| Henry | blastpush (150 MP, ball-breaker), super_arrow (200, piercing) | super punch, run or dash attack (his plain Attack is the arrow, M5) | blastpush | super_arrow or blastpush go through it; his own arrow and it both fall |
| John | biscuit (250, piercing) | force_field (100), except Deep's ball, which vanishes; punch | force field: the biscuit comes back, the super arrow vanishes | force field knocks it down; a ball and it both stop |
| Louis | blastpush (150, ball-breaker, in front and behind) | 1000foot (50), punch | blastpush | blastpush goes through it |
| Woody | none | cleg (50), punch | none (cleg can't touch it, M1) | a ball and it both stop |
| Davis | none | many_punch (75), singlong (225), punch | none | a ball and it both stop |
| Dennis | none | many_foot (75), c_foot (75), punch | none | a ball and it both stop |
| Deep | none | jump_sword_Da (75), dash_sword (150), punch | none | the blast and it both stop |
| Firen | none (his fire burns a normal ball away but does not go on through it, M4) | punch | none | his fire knocks it down |
| Freeze | the ice ball against John's, Deep's, Dennis's, Woody's, Davis's or Jack's ball: it flies on, and theirs comes back as ice (B6) | punch or ice-sword swing: those 7 come back as ice (M3) | none (the column breaks, S1) | a ball and it both stop |
| Rudolf | none | jump_sword (0), super punch, run, dash or jump attack (his plain Attack throws a star, M5) | none | his star and it both fall |

The harness already lets a special that beats the coming ball take the keys from the block (`stopsBall`,
`reflex.mjs:105`). But nothing tells or teaches the model that sending a ball back beats trading one (2.7, 2.8 below).

## Message 1: the clash reference (23:02)

**1.1 "a plain arrow and a plain shuriken (probably: not sure) are thrown weapon and not the same class as balls".**
Confirmed, for both. `_res_data/_data.txt` lists `henry_arrow1` (201) and `rudolf_weapon` (202) as type 1, a light
weapon, and every ball as type 3. Both fly in state 1002 with the same frame layout (W1). The 5-arrow and 5-star
volleys are the same objects.

**1.2 "in certain characters if they don't have a ball-breaker a piercing specials".** Recorded as the preference
order above.

**1.3 "When two ball-breakers meet, both vanish ... we need to verify that".** The engine says both vanish (B4, quote
in engine-proofs). Fact School already teaches it (`factschool_gen.py` `ball_breaker_vs_all`: "two ball-breakers
cancel each other"). The enemy text says the opposite: "It wipes out any ball it meets and carries on"
(`enemykit.mjs:126`). No game has tested it. **Follow-up:** a scripted test once games are allowed: Henry against
Henry, both using blastpush, with no model. Then fix the enemy text (open-issues #14).

**1.4 "When two piercing balls meet, both vanish ... we need to double check that".** It is the same engine line as
1.3 (B4). It is missing from `enemykit.mjs:127` and from Fact School (`ball_piercing_vs_normal` covers only piercing
against normal). **Follow-up:** the same scripted test with the super arrow, then add the fact (open-issues #14).

**1.5 "Freeze's Down-punch ice column is probably mislabelled as a ball-breaker ... agreed".** Confirmed from the
data. The 3005 frames belong to the column mother (frames 101-103), which has no hit box and no body box, so it never
meets anything (S1, `framechain.py freeze_column 100`). The mislabel is in our own text, not the enemy's: the option
ends "Ball-breaker." in every one of the 461 training rows that offer it, and in live asks
(`2026-11-25T23-31-40`). `stopsBall` also lets it take the keys against any ball, including a ball-breaker it can't
stop. **Follow-up:** open-issues #11.

**1.6 Carrying out a special chosen in the block: "it was a good idea and i'd want to prove that it's a still good
idea ... favor moves that could be chained ... combos ... its for latter".** These are the specials chosen in the
block pose (frames 110-111) against those chosen standing or walking, over the 45 ticks after each choice
(`node scratch/block-special-asks.mjs <label> 2026-11-25T2` in `jev-harness`):

| Series | From the block: chosen, fired in 30 ticks | Enemy HP lost / ours | Standing: chosen, fired | Enemy HP lost / ours |
|---|---|---|---|---|
| `r7Y-1126` (manifest commit `28378b5`, before both) | 53, 26 fired (49%) | 14.4 / 23.1 | 189, 124 fired (66%) | 21.0 / 13.7 |
| `r7Y-hold-1126` (manifest `ec6d3f1+dirty`: `ec6d3f1` plus the setup hold, committed later as `f5fb099`) | 25, 19 fired (76%) | 21.1 / 17.3 | 116, 85 fired (73%) | 22.4 / 18.2 |

After the two fixes, a special chosen from the block fires as often as one chosen standing, and trades about as well.
Before them, it fired half the time and lost HP. This doesn't prove it yet: there are 25 choices, and two fixes went
in at once. The block-pose menu fix `70cbb7a` was in neither series. **Follow-up:** rerun the script on the next
series. Combos are parked.

What the two fixes changed (from the diffs):
- **`ec6d3f1`** (`actions.mjs` `aimedAttack`, `reflex.mjs` `blockWorn`). A chosen attack used to hold its first key
  while a star, ball or throw on our line (`laneDanger`) would land before it fired. It also held its last key while
  one would land inside the wind-up. Both waits now drop when blocking that thing would break the guard: `blockWorn`
  takes the guard meter, less one a tick until it arrives, plus the thing's bdefend, over 30. That decay matches the
  engine (G2). Waiting then only lets the guard break, which is what Deep did against Henry's arrows.
- **`f5fb099`** (`loop.mjs`). Once the model picks an attack, the harness doesn't ask again on the timer for up to 15
  ticks while the attack is still being set up (walking into line, waiting to press), or until we take a hit. A change
  in the fight still asks at once. Its answer replaces the attack only if the attack's own probability in it is under
  half the new choice's. Before this, the answer changed every 4 ticks (median), and specials need 5-15 ticks from the
  first key.

**1.7 "two cut sentences back; but not in the ask but rather as facts or let me know what u think".** See 3.1.

## Message 2: the reflect report (23:01)

**2.1 "i've said ball-breakers when i probably meant piercing balls i don't know the diff ... add it into notes".**
The Words table in engine-proofs.md now covers it: a piercing ball is 3006 (Henry's super arrow, John's biscuit) and a
ball-breaker is 3005 (the blastpush wind). Your "special arrow ... also called a ball-breaker" is a piercing ball.

**2.2 "they would probably knock him down ... if the model's character has a ball breaker he can use it against the
regular ball and if he doesn't he can use a specail like this one to reflect".** The engine agrees. Cleg's boxes
can't touch a piercing ball or ball-breaker (B2), so it hits Woody, and all three strong ones carry fall 70, a
knock-down (M1). The preference order is above.

**2.3 "nice" (Firen's flame destroys balls).** One detail to add: the ground fire the run leaves (effect 20) never
touches a ball. Only the run's body (effect 2) and the flame object (effect 21) burn balls (M4).

**2.4 "if he is using his sword (check the state you read this through maybe it's not counting his sword)".** You were
right on both counts. In the engine, Freeze's fists and his held ice sword send the 7 listed balls back as ice balls,
and any other normal ball back as itself (M2, M3). The report's "turns them to ice instead of returning them" was
wrong. The harness doesn't count the sword: with a weapon in hand, the punch option becomes "Swing your ...:
damage" and drops the send-back line (`options.mjs:394-400`), and `punchBack` times the fist, not the swing.
**Follow-up:** open-issues #15.

**2.5 "henry's arrows and rudolf shuriken are not reflected back through the force field? ... not sure what was the end
result".** They are not sent back. By the code, the field's box acts as a normal hit on any weapon flying in state
1002, so it is knocked out of the air and falls harmless on John's side (W5). A transcript reports a matching scripted
test on 11-15 (24b64f93:14095), which I haven't re-checked. Two things sent into the field also vanish rather than
come back: Deep's ball and Henry's super arrow. The field sends every ball that isn't a ball-breaker to frame 30
(F1), and frames 30-33 of `deep_ball` and 30-34 of `henry_arrow2` spawn nothing and end in `next 1000`, which removes
the object. The balls that do come back spawn a live copy at frame 31 (B5). Re-checked on 11-26 with
`framechain.py deep_ball 30` and `framechain.py henry_arrow2 30`. Our field text says "a normal or piercing ball is
sent back", which is wrong for those two (open-issues #12).

**2.6 "henry's wind is a unique action of it's own like firen's explosion".** The data supports you. The wind lives
about 15 ticks and weakens every frame: 80, 55, 20, then 5 damage (S5). Louis's goes both ways (S4). It is a 3005
object, so the ball rules apply, but the enemy text "throws a ball-breaker" tells it like a ball that flies until it
hits. **Follow-up (text only):** describe it as a short gust, keeping its class (open-issues #16).

**2.7 "Nothing teaches that returning a normal ball wins the exchange ... we should be doing so".** **2.8 "this should
be taught as a fact and linked to the descriptions idk the best way for it yet".** I suggest three parts, all game
facts, none a verdict:
- **Fact School:** one item per move that sends a normal ball back. Build it from the move's own boxes: kind 0 with an
  effect other than 2 or 20 sends it back. Example: "Woody's cleg meets a normal ball: it is sent back at its
  thrower." Add one generic item: "A ball sent back hits its thrower; two normal balls that meet both vanish."
- **Linked to the description:** a class tag on those melee specials, in the same way ranged moves already end
  "Normal ball." or "Piercing ball." (`options.mjs:821`), e.g. "Sends a normal ball back." It is the enemy line
  `enemykit.mjs` already builds, which is collected but never shown (`factschool_gen.py:227` `ballReturnLine`).
- **Flip rows:** a normal ball coming and both a reflecting move and a ball in reach, with the reflect labelled better
  only when it lands in time (the `punchBack` timing).

Which of the three to build is your call.

## Message 3: the grab report (22:59)

**3.1 "these should be treated as facts not added to the moves themselves".** Recorded in grab.md; it replaces that
file's "keep the sentences in the student's text". My view is facts plus one change to the training rows:
- **Fact School:** how the hold ends (the timer runs out on the idle grip, which at our key timing comes after the
  5th punch; 3.2), "a punch is 15, the throw 30", and "4 punches then a throw deal 90; 5 punches deal 75". The raw `punches_this_hold` count is already in the state.
- **Training rows:** facts alone don't tie the count to the choice, so the action rows need the right labels at each
  count (below). The sum sentence stays out of the ask, since it is close to a worked verdict (ef13f71e:11504).

**3.2 "so the 2nd punch favors the throw and the third also favors a punch put only if you actually reach it".** I'm
not sure I read this right, so here are the numbers to check it against (`node scratch/hold-choices.mjs <label>
<since>` in `jev-harness`):
- **r7Y, all 36 games:** with 2 punches done, the answer was throw 40 times out of 40. 12 of the 13 holds ended
  "2 punches, then a throw" (`r7Y`, since `2026-11-25T2`). So your Davis v Firen note is the rule, not a one-off.
- **Every logged game since 10-29:** at 3 punches done, throw 339 against punch 122; at 4, throw 69 against punch 63.
- **Training rows** (grab.md): at 1 punch, punch 24 against throw 4. At 3, throw 18 against punch 2. No rows at 2.
- **"If you actually reach it", from the code (H1-H3, `python -I neon-plan/scratch-r7/hold_timer.py`):** the hold is
  a 300 timer. Each tick in the idle grip costs 7 and a punch about 50. The hold ends on the idle grip after the timer
  passes 0, never in the middle of a punch.
  - With the harness's current key timing (about 1 extra idle tick per punch), every fighter gets 5 punches, and a
    throw is possible after at most 4. So 4 + throw (90) is the most there.
  - With 2 extra ticks per punch, the hold ends after the 4th punch and the throw never comes.
  - With a punch pressed on the grip's first tick, 7 of the 10 fighters get 6 punches and can throw after the 5th
    (5 × 15 + 30 = 105). Davis, Dennis and Woody still stop at 5.
  - So "the 5th punch ends the hold" is our key timing, not a rule of the engine.

**3.3 "i want that as we concluded this was the most damage".** Recorded: 4 punches, then a throw (90), the most at
our current key timing (3.2). The label is by `punches_this_hold`, which counts punches started so far. Punch at 0,
1, 2 and 3 gives the 1st to 4th punches, and throw at 4 throws once the 4th punch ends. So "punch at 0-3, throw at 4"
and "punch 4 times, then throw" are the same thing; there is no 5th punch. The 18 training rows labelled throw at 3
contradict this; relabel or drop them. **Open for the owner:** faster punch keys could make 5 + throw (105) possible
for 7 fighters. That would be a harness change first, and the labels would follow it.

## Message 4: Deep v Henry (22:57)

**4.1 "the special arrow ... goes through regular projectiles like a regular ball, an arrow and shruiken, not sure of
fireball or not ... the special_blast i'm not sure if it cancels the arrow and doesn't deal the enemy damage".**
- **The super arrow (a piercing ball):** it goes through every normal ball, Firen's fireball and Freeze's ice ball
  included (B2), and through arrows and stars, knocking them down (W4). It loses only to a ball-breaker, and against
  another piercing ball both vanish (B4).
- **Deep's blast against one plain arrow:** both stop. The blast is destroyed and the arrow falls, so the blast does
  not go on to hit Henry (W4). Against the 5-arrow volley, one blast stops at most one arrow. (Owner, 11-26: "true".)

**4.2 "why a thrown weapon is treated differently from the arrow both are of the same class".** (Owner, 11-26: "yeah
thats a bug on our end".) They are the same
class: the arrow is a thrown weapon, in the engine and in the harness. My 11-25 wording made it sound otherwise. The
real split is between thrown weapons and energy balls. `stopsBall` (`reflex.mjs:105`), the check that lets a chosen
special take the keys from the automatic block, returns false unless the incoming thing is an energy ball
(`!ball?.energy`). So against an arrow or star, no special ever counts as stopping it. Deep's chosen blast waited
behind the block until the guard broke, and since `ec6d3f1` it waits only until blocking the next arrow would break
the guard. By the engine, a ball
special does meet a thrown weapon (W4). **Follow-up (open-issues #17):** treat a flying weapon in `stopsBall` by
class. A piercing ball or ball-breaker clears it and goes on. A normal ball stops one weapon, which is enough against
a single arrow or star but not a volley.

**4.3 Two cases plus the rally.** Recorded as the preference order above.

## The owner's follow-ups on the 11-26 reply, and the code re-check

- **"Deep's ball and Henry's super arrow vanish in the field ... double check that".** Re-checked from the code and
  data: they vanish (2.5, F1, B5). No game has tested it.
- **"the automatic block only lets a special take over against energy balls ... yeah thats a bug on our end".**
  Recorded in open-issues #17. Two gates hold such a special: the block reflex in `loop.mjs`, and the wait in
  `actions.mjs` `aimedAttack`.
- **"what exactly happened in those two fixes?"** See 1.6.
- **"i'd doubt that" (the ice ball flying on).** Your reading of the turn is right: their ball stops coming at you,
  turns to ice on Freeze's side, and flies back at its thrower. The code also skips the stop for Freeze's own ice ball
  in exactly this case (B6, the quoted line), so it keeps flying too. No game has shown it, so it stays unconfirmed
  until a scripted Freeze v Davis test, and nothing gets taught until then.
- **"shouldn't it be punch 4 times then throw instead of a punch on the 5th?"** It is the same thing (3.3).
- **Re-checked on 11-26 against the code, with the owner's order of proof (code, then logs, then transcripts):**
  every rule in engine-proofs.md now rests on a quote or a data command, and those quotes all pass
  `pxq.py --doc`. Corrections this round:
  - The fire run breaks the guard through two run hits plus ground-fire chips, not "the second hit" (open-issues #4).
  - The ground fire is blockable by the code (G5, open-issues #18).
  - The hold's punch count depends on key timing (H3).
  - Henry's and Rudolf's plain Attack is not a fist (M5).
  - Dennis's chaser comes back by steering, not as a copy (B5).
  - The checks that rested on transcripts are now labelled as such.

## The owner's answers on 11-27 (Hypermark, on the 11-26 replies)

- **Settled, no further work:** the ice ball stays unconfirmed and untaught until a test ("yes"); "punch 4 times then
  throw" is the same as the labels ("agreed"); Henry's arrow and Rudolf's star fall harmless in the field ("That is
  true already"); Henry's arrow against a ball, both stop ("correct").
- **"Deep's blast against one arrow: you agreed"** referred to 4.1: "both stop, so the blast never reaches Henry"
  ("true", 11-26). By the code (W4) a normal ball and a thrown weapon both stop.
- **Same-class meetings:** the code is enough, no test; correct the teaching (open-issues #14).
- **The ice ball flying on:** "I need to see that with my own eyes" (open-issues #13, a visible scripted test).
- **Freeze's fists and ice sword turning balls:** wants a deterministic check like the 11-15 field rig, not the later
  ones; the rig is now kept as `jev-harness/scratch/fieldrig.mjs`. Needs a game, which the 11-26 rule holds back.
- **Freeze's column starter "can't touch anything":** re-checked over every frame (engine-proofs S1).
- **Fire run:** the counter is a special, for every fighter (engine-proofs R1-R6, open-issues #10); the side step
  checked (open-issues #19); a held Defend drops after 12 ticks (G4).
- **Guard breakers:** "be absolutely sure"; read from the data, and a blocked guard-breaking hit is still blocked at a
  tenth (G6, open-issues #5).
- **`70cbb7a` (no plain attacks in the block pose):** disliked as a harness intervention; how it is built is in
  open-issues #1, keep or revert is open.
- **The setup hold:** needs more investigation; measured in open-issues #2.

## The owner's second round on 11-27

- **Games:** "remove that rule we can run games". Scripted checks ran, and then: "enough testing i've seen the freeze
  ball take over go ahead". B6 is seen (open-issues #13); the other scripted checks were not run.
- **`70cbb7a`:** "i don't like removing stuff from the menu deterministically"; agreed to a taught fact instead.
  Reverted (`0e914e4`); `pose_ticks_left` added to our state (`6c3c77f`).
- **Fire run counters:** liked the details. Asked to count LouisEX (air_push; Louis's transform below 150 HP) and
  Woody's jump into a knee (engine-proofs, after R6).
- **Freeze's ice column:** asked whether it freezes things in flight. By the code it does not freeze them but stops
  one normal ball, arrow or star (engine-proofs S1); not tested.
- **The fire step in the block:** "we need this fixed" (open-issues #19, cause and proposal).
- **The 28% replaced:** "worth checking" (counted in open-issues #2).
- **The 128 padding:** "we should get the speed", and write it where a new model's setup will see it
  (`C:/LF2-Remastered/CLAUDE.md`, `LEDGER.md`).
- **CLEF-flash:** a section for the council on shrinking it to 0.6B or 380M (`reviews/council-next-run-brief.md`).
