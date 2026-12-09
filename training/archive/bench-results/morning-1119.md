# Night of 2026-11-19

60 games on crazy on the one merged harness (jev-harness main, prompt v7, filters lifted): elephant (Baseten), the
students Fx and FxC (local), taking turns on every matchup, sides swapped in round 2. No failures, no crashes, the laptop
stayed awake. Training data unchanged.

## Results

| | Batch 1 (Davis, Woody, Firen, Freeze, Dennis, John) | Batch 2 (Henry, Rudolf, Deep, Louis, + Davis, Firen) | All |
|---|---|---|---|
| elephant | 5 of 10 | 6 of 10 | 11 of 20 (55%) |
| Fx | 4 of 10 | 3 of 10 | 7 of 20 (35%) |
| FxC | 3 of 10 | 5 of 10 | 8 of 20 (40%) |

Reply p50: elephant 250-255 ms, students 53-57 ms. Report: `node scratch/unify/night-report.mjs night-` / `night2-`.

## Elephant on the students' own asks (1,200 asks, scratch/unify/teacher-on-student*.jsonl)

- Same top pick: Fx 307 of 601 (51%), FxC 328 of 599 (55%). Leaving out the asks where elephant picks the dash: 68-69%.
- The dash: 273 of the 1,200 asks (23%) are elephant picking dash_attack where the student did not. Students picked it
  on 83 of 6,955 asks offering it (1%); elephant on 1,781 of 4,858 (37%). Never in their training (audit item 5).
- Staying down: 51 asks where the student stayed down and elephant gets up (flip_up). Students stay down on 53-73% of the
  asks that offer it; elephant flips up on 100%.
- Waiting: wait is 30-43% of the students' picks against 14-16% for elephant; 59 of batch 2's 600 asks are a student
  waiting where elephant does something else (mostly defend).
- Blunders (student picks a move elephant gives under 5%) outside the dash asks: 25 of 1,200 (2%).

## Harness flaws found (proposals, nothing changed)

1. The dash jump starts when it cannot hit: of elephant's 76 dash jumps, 40 swung (53%). In batch 1's 51: the enemy was
   already in the air or down at the jump in 6, more than 14 off the line in 5, moving away in 2. Proposal: no jump at an
   enemy in the air or down, nor off the line by more than the dash can steer.
2. The step off a shot's line against Henry: in the three Deep v Henry games 15 of 40 hits (38%) landed while the reflex
   was stepping. Henry's wind arrives 4-5 ticks after he starts it and Deep needs about 7 to clear its depth; one hit landed
   at 17 off the line with nothing seen in the air. Proposal: block instead when the step cannot clear in time, and check
   which Henry object hit at tick 185 of 2026-11-19T03-10-04. In Fx's game the 7 hits during a step came after 3-7
   ticks of stepping, 5-14 off the line.
3. Deep's strikes break a block (bdefend 60), so the swing block correctly stays off, but elephant still picked defend
   against them (Louis v Deep, 589 ticks). Check that the defend option says so.
4. To check: of attacks taken up from answers, Attack was pressed for 28% (elephant) and 23% (Fx); the rest were replaced
   first. Not compared with older runs yet.

The mid-air dash fix: in the cases looked at, the answers that changed during a dash came after the dash had given up its
swing (the enemy out of reach or off the line), which the fix allows; not checked on all of them. Ground fire: the fire
step fired 4 (elephant) and 9 (FxC) ticks in batch 1, none in batch 2.

## Rules against the student (scripts/rules_vs_student.py, results/rules-vs-student-1119.log)

On Fx's own data and tests (400 held-out, 175 final exam), soft 27B labels, per-option features read from the text:
16 rules 35/33%, 64 rules 60/57%, 256 rules 68/70%, 1,024 rules 70/73%, boosted trees 72/75%, against Fx's 80/82%. An
8-point gap: by Neon's test the neural student is earning its keep, unless better hand-built features close it.

## Reviewers (jev-harness/scratch/review-test/results-1119.md)

Neon named every HP loss in 16 clips (55 of 55, no tick outside its clip), at 5-9 min a clip; Hydrogen 22 of 22 in 5
clips at about 1 min; old Flash 54 of 55. Whole games with Neon: 117 of 133 HP losses (88%), 9-15 min and 177-290k input
tokens a game. Claims checked by hand held.

## For your yes (training)

Neon's priority holds after the night: one relabel that adds the dash and plays the two kept filters as in play, with
the students' own live asks in it (closed-loop shift: 68-69% agreement on them against 80-82% offline). Getting up and
waiting are the next two gaps.

## Also done

Commits eb1d5b3 (review-clips --whole, --timeout) and 264bde9 (AGENTS.md: DREX_PROVIDER=local, v7 only). Moved to
local-model-bench/archive/2026-11-19 (not deleted): data/drex-1105, -1107, -1108F, -orig, -1111-pre-*, two bundles,
models/drex-student-F0-bf16.

## Follow-up, after the user's notes (2026-11-19, later)

- Correction to flaw 2: the hits during a depth step against Henry were mostly his plain arrow (49 of his 53 steps), not
  his wind. Tick 185 of 03-10-04: the plain arrow, fired from 83 away, appears 100 ahead of Henry and hits the tick it
  is there. Henry's arrow object carries his super arrow's frames too (bdefend 60), so the harness takes every arrow for
  a guard-breaker: it never blocks one and steps even with 1-2 ticks left. The plain arrow adds 16 to the guard; a block
  would have held in 41 of the 49 steps (19 of the 24 hit). Before the step, 22 of all 277 steps waited out a run or
  skid (the model's run attack): 13 of those were hit.
- Distance (all 60 games, scratch/unify/lane-distance.mjs): thrower under 200 away 57 of 147 steps hit (39%), 200 and over
  16 of 130 (12%); Henry and Rudolf at 100-199: 39 of 59 (66%). A step needs about 8 ticks (0.27 s) at 2.5 a tick.
- Balls sent back (ball-return.mjs): 54 in 60 games, 35 by us, 19 by the CPU; none of ours was picked to send a ball
  back. No option says a punch or kick would do it now; elephant reads it only in the enemy's move list, which the
  students' copy leaves out.
- Defend against hits a block cannot hold (defend-vs-breakers.mjs): heavy hits (breaks any block) defend picked on 127
  of 172 offers (elephant, 74%), 103 of 123 (Fx, 84%), 87 of 94 (FxC, 93%); worn guard 64%, 95%, 97%. The worn guard
  is told in the defend option; a heavy basic hit (Woody's, Firen's, Freeze's super punch) is told nowhere. HP lost in
  the next second was lower after defend (29-37) than after other picks (49-58), situations not matched.
- Attacks pressed of chosen: night 28-42% per arm, in the range of earlier crazy runs (14-64%): not new.
- Mid-air dash, all 25 cases checked (dash-check): 22 had given up the swing, 1 did swing, 2 jumped out of reach or too
  close (flaw 1).
- Power settings restored (sleep and screen off at 60 min plugged in, hibernate never, unattended sleep 120 s, Windows
  Update active hours 9 to 3); the stay-awake script is gone. Screen dimming and the lid action on power stay at 0
  (their old values were not recorded).
