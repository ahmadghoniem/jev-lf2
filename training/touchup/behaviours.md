# Odd behaviours of the t9 model (step 360), counted over its 79 CRAZY games

Runs `2026-12-19T2[23]*` and `2026-12-20*` whose manifest label starts with `t9`. Opened 12-22 on the owner's
"correct" to growing the list (daaa290f:2593). **Nothing here is ruled for training yet**: the owner reviews the list
before any training data changes. Counts: `scratch/behaviours-1222.mjs`, `-1222b`, `-1222c`, history per model
`scratch/behaviours-history.mjs`; eight games watched picture by picture are in `scratch/video-1222/`.
"Dealt/lost" is over the 1.5 s (45 ticks) after the pick starts; it shows what followed, not what the pick caused.

## A. Our side fed the model something wrong

A1-A4 are fixed: gone balls of ours (F32), late recordings (`9845656`), the block facing the wrong way when they overlap (`ca249cc`), LouisEX's push and run read wrong
(`94f643e`, `2adf2ca`, `e8a3af0`). A5, Louis's transform above 150 HP coming out as a plain jump (47 of 430 asks), is taught at the next training (`6b789dc`). **A6 is open:** a special
pressed away from the enemy because he crossed over after the ask, 28 of 923 (3%); e.g. `2026-12-20T00-25-15` t424-468. The one out of a block is fixed (`b47883d`).

## B. The model's own habits

Causes, where known: `behaviour-stage.md` and the findings.

| # | What happens | Count | Earlier models |
|---|---|---|---|
| B1 | Blocks while the enemy lies on the floor | 803 of 2,056 such asks (39%); 780 with nothing dangerous listed | 12-02 r7Y 1 of 1,955; step 160 2,205 of 3,701 (60%) |
| B2 | Runs away mid-stage | 1,700 of 16,625 (10%); with 400+ px behind 1,108 of 9,628 | 12-05 model 0; r7Y 12 of 13,234 |
| B3 | Runs from a dizzy or guard-broken enemy | 90 of 414 (22%), 24 games, Henry 59 | r7Y 7 of 203 (3%), step 160 127 of 734 (17%) |
| B4 | On landing, dashes at the enemy | 347 of 417 (83%); lost 33, dealt 6 each | 12-05: 149 of 497 (30%); step 160: 0 of 1,702 |
| B5 | Flips up from a fall at once | 376 of 500 (75%); over 2 s lost 38 against 9 when he stayed down (different moments, not a test) | r7Y 52%, step 160 5% |
| B6 | Throws at once in a hold | first answer in 12 of 15 real holds (80%); a throw does 30, four punches and a throw about 90 | - |
| B7 | Attacks a falling or lying enemy | 266 of 3,076 attacks started (9%); 28 and 2 of them hit | - |
| B8 | Throws a ball at arm's length (80 px or less) | 230 of 3,030 asks (8%); the 137 started: hurt in 55%, lost 27, dealt 21 | r7Y no such option key; step 160 3% |
| B9 | Hovers: walks in and out without attacking | 56 stretches (John 21, Deep 11) | - |
| B10 | John casts a second field while one is up | 11 of 25 casts (44%) | - |
| B11 | Deep rolls out of a fall into an attack facing nobody | seen by the owner; rate not counted | - |
| B12 | Ice blast at an enemy who is already frozen | 27 of 231 frozen asks (12%), 3 Freeze games | - |

Watch list: walk-stop quiz questions (keep, remove if they become a nuisance, owner 12-22).

## The same habits in the 90 overnight games (12-23, `t9-fixed-1223`, CRAZY)

Same model on the fixed harness; the matchup mix differs, so this shows no cause. Clips for the owner to judge:
`scratch/pages-1223/behaviour-problems.html` (nothing is ruled for training until then).

- B1 1,002 of 3,172 (32%). B2 9% of asks. B3 71 of 474 (15%). B4 386 of 499 (77%). B5 400 of 593 (67%). B6 all 33 first
  answers a throw (29) or a special (4); punching gets 4% on average (`scratch/hold-first.mjs`; an earlier count of 14
  holds left out the short ones). B8 7% of asks within 80 px. B10 28 second fields in 9 games.
- A5 again: 29 of 36 transform picks from the ground above 150 HP came out as a plain jump. That is a wrong pick, not a
  jump habit; keep it out of any jump count.

The owner's dictation on the clips, tidied and joined with what we know, is in `behaviour-stage.md`: start there.
