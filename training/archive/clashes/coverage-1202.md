# Which meetings the part 2 training data teaches (2026-12-02)

The owner, 12-02: "its not just about fire run clashes it's about all possible clashes and specials and moves that
overrule each other which you said you didn't accoun for them that much in the training data".

Counted in `data-r8-shown` (the shown bundle the three shown part 2 students trained on; the two learned ones used `data-r8-learned`): Fact School kinds (data-r8-shown/facts/train.jsonl (deleted 12-04)) and
flip families (`flips-train-all.jsonl`, a pair of moments that differ in one thing, where the right pick must change).
The rules each row refers to are in `engine-proofs.md`.

**Teaches as a choice** means a flip family or rule rows: the student is graded on picking the right move.
**Facts only** means Fact School questions: the student is asked what happens, never graded on acting on it.

| Meeting (ours against theirs) | Engine rule | Taught as a choice | Facts only | Nothing |
|---|---|---|---|---|
| Our normal ball against their piercing ball | B1, B2 | `incoming_piercing_vs_our_normal` (300) | | |
| A punch or reflecting special against a strong ball | B3, B5 | `punch_back_vs_strong_ball`, `reflect_special_vs_strong_ball` (300 each) | | |
| Freeze's ice ball against a ball it turns | B6 | `ice_ball_converts_ours` (300) | | |
| A ball into Firen's flame | M4 | `ball_into_flame` (36) | | |
| Block against an unblockable hit (bdefend over 60) | G1 | `unblockable_incoming` (300) | | |
| Guard near breaking, guard worn | G2 | `our_guard_near_break`, `enemy_guard_worn` (300, 500) | `guard_cost` 396 | |
| John's field forming or standing between | F1-F4 | `force_field_forming` (438), `standing_field_between` (300) | `field_vs_*` 4 each | |
| Ground fire, a burning enemy, Louis's armour, a flip in the air | G5, R1 | the four families (300, 300, 101, 200) | | |
| Normal ball against normal ball (both stop) | B1, B3 | | `ball_clash` 60 | |
| Ball class (normal, piercing, breaker) | B1-B4 | | `ball_class` 216 | |
| **Reflecting a normal ball as the best answer** | B3, B5 | | `ball_reflect` 328, `punch_vs_ball` 88 | no choice: the families teach only "don't reflect a strong ball" |
| **Our piercing ball or ball-breaker into their normal ball** (we win and fly on) | B2 | | `ball_class` | 0 positive labels (round 6) |
| **Breaker against breaker, piercing against piercing** (both stop) | B4 | | | the enemy line says both vanish (4487357, 12-01); our own shot's tag is one word with no same-class line (housekeeping A8) |
| **Anything against a thrown weapon** (Henry's arrows, Rudolf's star) | W2-W6 | | `field_vs_thrown_weapon` 4 | |
| **Freeze's ice column as cover or as a target** | S1 | | | fixed in 4487357: no longer a ball-breaker (open-issues #11); the line omits that piercing and breaker shots break it (A8) |
| **Counters to Firen's fire run** | R1-R6 | | 2 questions, both on ground fire | round 6 probe only |
| **Melee against melee** (both hits land, a trade) | T3, R6 | | | |
| **The neck hold against weak hits** ("Grab beats weak hits", D5) | H1-H3 | hold rule rows | `hold_components` 128 | |
| **The block pose** (plain attacks cannot start, Defend-combo specials can) | G4 | | `block_interaction` 364 | round 6 probe only |
| **A rush or dash special through a ball, a teleport out of one** | | | | |
| **Hits that weaken with time or range** (winds, chaser, star) | engine-proofs, "Hits that change" | | text gives the damage now, not knock-down or stagger | |

In short: the data teaches about 13 meetings as choices, nearly all of them "don't do X into Z". About 8 more are
facts the student never has to act on, and 4 are in neither. What's missing is the positive side: "pick Y because Y
beats their Z". The student never gets credit for picking the super arrow into a ball, reflecting a normal ball,
countering the fire run, or knowing that two winds cancel.

## How it goes in now
Superseded by council lf2-s10 D10 and the owner's 12-02 rulings: no flip pair that picks a winner; a training-only
consequence head, attributable outcomes and scripted engine clashes, with one-change clash pairs held out as tests
(`housekeeping-1202.md` D3, D6; `touchup-plan.md`). The proposal below is kept as written on 12-02.

## How it would go in (as proposed 12-02, before D10)
- A clash table built from `engine-proofs.md` (the class table at "What each class does against each", R1-R6, W, F, G, H
  rows) for every taught fighter's moves, checked against the engine, not hand-picked per move.
- From it, three things per meeting:
  - a sentence in the move's menu text while the enemy's move is live (today it never mentions the meeting, as round 7
    found for the fire run);
  - a Fact School question;
  - a flip pair where the right pick changes, on both sides (pick the winner, avoid the loser).
- The same table as an offline probe on val games, so the touch-up can be scored before any game.
- Fix first the text that is wrong (breaker against breaker, the column's "Ball-breaker", the field's "sent back").
