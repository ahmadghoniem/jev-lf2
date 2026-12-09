# Moves and what beats what: index (2026-11-26)

**12-02:** this is an 11-26 investigation note kept as written. Current status lives in [open-issues.md](open-issues.md) (each issue's heading) and the rules in [engine-proofs.md](engine-proofs.md); the touch-up's changes are in `../touchup-plan.md` and `../housekeeping-1202.md`. The hold's rule rows are retired (the owner, 12-02: facts only).

Written after the owner's notes on the r7Y games (runs `2026-11-25T22-*`, label `r7Y-1126`). Three files, each with
file:line sources; the engine (px.js and `_res_data/*.txt`) is the ground truth, the harness and Fact School are checked
against it.

| File | Covers |
|---|---|
| [balls.md](balls.md) | Every base fighter's projectile: class (normal 3000, breaker 3005, piercing 3006), element, MP; the engine's clash rule; what beats each enemy projectile; where Fact School or option text disagrees |
| [reflect.md](reflect.md) | Moves that send a ball back (Woody's `cleg`, punches on normal balls, John's force field) or destroy it (Firen's flame), and what the student is taught about them |
| [grab.md](grab.md) | Neck hold: punches, throw, what the student's text keeps and cuts, training labels by punch count, the owner's choice (4 punches then a throw). The "5th punch ends the hold" it quotes from Fact School holds only at today's key timing (engine-proofs H3) |
| [open-issues.md](open-issues.md) | **Start here after games.** Each cause behind the owner's notes, with runs, ticks, a rerunnable check and its fix status; how to read a note |
| [engine-proofs.md](engine-proofs.md) | **Look here before saying what happens when two things meet.** Every engine rule (balls, thrown weapons, fists and swords, the force field, spawned objects, blocking and the guard meter, the neck hold, Firen's fire run and its counters per fighter) with a px.js quote or data command that checks it, and whether a game has tested it; the words table (piercing ball 3006 vs ball-breaker 3005) |
| [feedback-1125.md](feedback-1125.md) | The owner's 21 comments on the 11-25 reports: verdict, evidence, follow-up; the owner's preference order against a ball with a per-fighter table; the owner's follow-ups of 11-26 and answers of 11-27 |

Henry's plain arrow against a ball: both are stopped when their boxes meet (engine-proofs W4). An 11-26 log scan that
said they pass through is withdrawn: it ignored height and box sizes.

## The owner's notes, answered

| Game | Note | Finding |
|---|---|---|
| Deep v Henry (lost) | Deep's special should eat Henry's arrows | The model chose `special_blast` 6 times (ticks 681-716, about 40-48%), but no key was pressed while Deep held the block and the block reflex kept re-raising it; MP never dropped. A harness bug (special chosen in the block not carried out; fixed `ec6d3f1`; `stopsBall` still ignores arrows, open-issues #17). The blast and one arrow both stop (engine-proofs W4), so each blast eats one arrow and does not reach Henry. Needs an in-game check. |
| Firen v Freeze (lost) | Ice and fire cancel equally | Confirmed in the engine: both are normal balls and both vanish. Fact School already says so. |
| Woody v John (won) | Lean towards the reflecting move | `cleg` reflects normal balls. Only the plain punch's option says "sends it back"; no special's text does, and Fact School and the flip families only teach not to reflect strong balls. |
| Davis v Firen (won) | Throws after 2 punches, not 5 | The student's copy cuts "The 5th punch ends the hold" and the damage sum (`student.mjs:25-26`); no punches-left count; training has no 2- or 5-punch moments and labels "throw" 18 of 20 times at 3 punches. Harness sums: 2 punches + throw 60, 5 punches 75, 4 punches + throw 90. |

## Engine vs harness mismatches
Now tracked as open-issues #11-19 (column told as a ball-breaker, force-field text, ice ball flies on, same-class
meetings, weapon swings, the wind's shape, specials against arrows, the ground fire's block, the fire step from the
block pose).
