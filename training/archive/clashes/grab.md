# Grab / hold / throw (neck hold) in LF2 Remastered, as the bot sees it

**12-02:** this is an 11-26 investigation note kept as written. Current status lives in [open-issues.md](open-issues.md) (each issue's heading) and the rules in [engine-proofs.md](engine-proofs.md); the touch-up's changes are in `../touchup-plan.md` and `../housekeeping-1202.md`. The hold's rule rows are retired (the owner, 12-02: facts only).

Read-only research, 2026-11-26. All paths are absolute under `C:/LF2-Remastered`. The game data is in `LF2-Remastered(The Game)/resources/app/`, abbreviated `APP/` below.

Background: Davis grabbed a dizzy Firen, punched twice (`punch_held`), then chose `throw_forward`. The owner expects about 5 punches before the throw.

**Current as of 2026-12-01 (jev-harness `ebb8b83`):**
- The hold is the model's from its start (`f97d226`, lf2-s6 step d). The grip reflex below ("The reflex") is gone: a new
  hold lets go of whatever was pressed and presses nothing until the answer, which lands in 2-3 ticks of the hold's
  about 40.
- A hold answer lasts the whole hold, only while we hold; out of it, `punch_held` and the throws end.
- Specials a hold's frame takes are follow-up options (`then_*`, `fb3d208`): Davis's singlong and many punch, Dennis's
  chase ball, many foot and c-foot, Deep's dash sword, Louis's throw; Rudolf's D J A stays `turn_into_held`.
- The text sits at `options.mjs` `gripOptions` (about line 1453); `HOLD_LAST_PUNCH = 5` (about 1403); the 5th-punch
  sentence (about 1472) and the sums sentence (about 1480) are still cut from the student's copy (`student.mjs:27-28`).
  Line numbers further down are from 11-26.
- A plain grab of a dizzy enemy is on the menu (`e444e48`, 11-29).

## 1. Engine rules for a hold

- **Catch frames.** A hold is the catcher's frames 120 to 123, then a loop 121 to 122 to 123 (Davis: `APP/_res_data/davis-r.txt:783` for 120, `:792` for 121, `:800` for 122, `:808` for 123). Firen's are the same (`APP/_res_data/firen-r.txt:703`, `:711`, `:718`, `:725`).
- **Punch.** Frame 121 carries `aaction 122` (`davis-r.txt:795`), so Attack starts a punch on frame 122. Frame 123 carries `injury 15` (`davis-r.txt:811`, `firen-r.txt:725` for Firen's own data). So a punch deals 15. Frame 121 has `taction -232` (`davis-r.txt:795`), which is the throw key, and it turns the catcher round.
- **Throw.** Frame 232 (`throw_lying_man`) at `davis-r.txt:1245`, and frame 233 carries `throwvx 13 throwvy -7 throwvz 3 throwinjury 30` (`davis-r.txt:1257`). So the throw deals 30 on landing.
- **Hold timer.** px.js sets the catcher's hold timer to 300 on catch (`APP/px.js:1185`, `t.Je[s].i3=300`). Each catching frame's `decrease` is read (`APP/px.js:1183`, `"decrease"==i[t]`), and at `APP/px.js:1185` the timer is cut by `h.nn` on positive decrease and by `|h.nn|` on negative. When it drops below 0 on a negative-decrease frame (121), the hold is released (`Ts=0`, knockback set, same line). Davis's values are: 120 `decrease 7`, 121 `decrease -7`, 122 `decrease 7`, 123 `decrease 3` (`davis-r.txt:783-811`). I did not fully re-derive the per-punch arithmetic; the bot's own notes say the timer falls about 61 a punch and 7 a tick (comment at `jev-harness/src/state/options.mjs:730-732`), so treat that figure as the bot's measurement, not something I verified in the engine.
- **Measured hold length (bot data).** A median of 5 punches in 53-59 ticks, 67-68 HP lost by 30 ticks after (`jev-harness/src/state/options.mjs:746`). 5 punches in 116 of 119 holds since 2026-10-29 (`options.mjs:742`, `:1324-1325`). About 11 ticks per punch; the enemy stands up 38 ticks after the 5th punch; a thrown enemy stands up 55 ticks after the throw, and the thrower acts again after 8 (`options.mjs:754`).
- **What ends a hold early.** The engine release above (timer under 0). The bot's own rule is that the 5th punch ends it: `HOLD_LAST_PUNCH = 5` (`jev-harness/src/state/options.mjs:744`), and the throw options are removed from the menu once `punches >= 5` (`options.mjs:775`, `:1362`). Nothing in the data file names a punch count; "5" comes from the bot's measurements, and the option text calls it "the 5th punch ends the hold" (`options.mjs:773`).
- **Turn into held (Rudolf only).** Offered on the neck-hold frames (120 to 123) before the 5th punch, not after (`options.mjs:784`).

## 2. What the option text tells the model

Builder: `gripOptions` in `jev-harness/src/state/options.mjs:755`.

- `punch_held` (`options.mjs:773`): "Punch the enemy you hold, 15 a punch, about 11 ticks each. The 5th punch ends the hold: the enemy falls beside you and stands up about 38 ticks later." It says the 5th punch ends the hold. It does not say how many punches are left, nor how much grip time remains.
- `throw_forward` / `throw_backward` (`options.mjs:777-781`): "Throw the enemy you hold the way you face, as soon as the current punch ends. It takes 30 on landing about 180 away and stands up about 55 ticks after the throw; you can act again after 8 ticks." The sum sentence "Four punches and then a throw deal 90 in all; five punches deal 75" is built at `options.mjs:780`. By the bot's own arithmetic, four punches plus a throw (90) beats five punches (75).
- The menu only offers throws while `punches < 5` (`options.mjs:775`).

**What the student is shown.** The training text strips the 5th-punch sentence and the arithmetic sentence before the model sees them (`jev-harness/src/state/student.mjs:25-26`). In the training rows the texts read "Punch the enemy you hold, 15 a punch." and "Throw the enemy you hold the way you face ... It takes 30 on landing about 180 away ..." (neon-plan/data-r6-calc/train.jsonl:167 (deleted 12-04) onward; the one I printed is the Davis-Firen row family). None of the 88 hold rows has the arithmetic sentence (0 of 88).

**The count.** The only count the model gets is `punches_this_hold` in the state (`jev-harness/src/state/arena.mjs:527`). It is counted on entry to frame 122 (`jev-harness/src/executor/loop.mjs:268`) and set on catching frames (`loop.mjs:270`). The prompt does not explain the field. I found no text in the prompt or Fact School that says how many punches are left.

**The reflex (removed 11-30, `f97d226`; as it was on 11-26).** `reflex.mjs:277` returned `punch_held` when the catcher's frame has an `aaction`, else `hold_grip`. It punches until the model answers, with the reason "punch it while the grip lasts" (`reflex.mjs:277`). It does not state a count either.

## 3. Fact School and the training rows

**Fact School.** The neck-hold fact is `neck_hold_timings` (`neon-plan/factschool_gen.py:2079-2090`). It teaches "about 11 ticks per punch; the 5th punch ends the hold and the enemy stands up about 38 ticks later" as the answer, with distractors "the 3rd punch ends the hold", "the 8th punch", and "never ends until you throw". It is a standalone quiz (neon-plan/data-r6-calc/facts/train.jsonl:3059 (deleted 12-04), neon-plan/data-r6-calc/facts/test.jsonl:1087 (deleted 12-04)). I found no link from the fact into the action prompt. The per-fighter grab damage is taught at `factschool_gen.py:1004-1006`, with the answer "30 up close, about 80 from a spin and throw if farther" for other fighters; it is not the hold's 15/30 values.

**Training rows.** `train.jsonl` has 88 rows whose options include `punch_held`, and they carry `throw_forward` in 88 (`throw_forward` also offered in the same rows). Target labels (`questions.action.target`):

| `punches_this_hold` | `punch_held` | `throw_forward` | `turn_into_held` |
|---|---|---|---|
| 1 | 24 | 4 | 1 |
| 3 | 2 | 18 | 0 |
| 4 | 0 | 3 | 0 |
| absent (older rows) | 34 | 2 | 0 |
| 2 | 0 rows | 0 rows | 0 |

Overall: 60 `punch_held`, 27 `throw_forward`, 1 `turn_into_held`. The Davis-vs-Firen rows (8 `punch_held` rows among the 88) show the same split: punches at 1 chose `punch_held`, and at 3 chose `throw_forward` (`2026-11-18T22-57-41/713`, `22-53-06/1157`, `22-58-46/988`, `22-51-52/641`).

No training row has 2 punches, and none has 5 (the 5th punch hides the throw). The label is what the answer was for that state; I could not tell from the file alone whether it came from the model or from a teacher.

## 4. Why the model throws after 2 punches

Best explanation, from the code and the rows:

1. **The count is in the state, but the meaning of the count is not.** The model sees `punches_this_hold: 2`. The "5th punch" rule is in the `punch_held` text, but the student's copy of that text has the sentence stripped (`student.mjs:25`). Nothing states "3 punches left".
2. **The throw looks better by the numbers it is shown.** A throw gives 30 at once, a punch 15 (`davis-r.txt:811`, `:1257`), and the throw's stun (55 ticks) is longer than a punch's. With the arithmetic stripped, a throw at 2 looks like a bigger hit now than another 15-damage punch.
3. **Learned behaviour is throw-heavy at mid-hold.** In the training rows the label at 3 punches is `throw_forward` 18 of 20 times. The model's habit at that count is to throw.
4. **One answer rules the whole hold (still so, with no reflex before it since 11-30).** Once the model answers a grip move during the hold, the reflex stops and the answer stays in force (`jev-harness/src/executor/loop.mjs:271-272`, `:686`). The throw is retried until it fires (`loop.mjs:263-267`). So a `throw_forward` answered at 2 punches is carried out at the next punch end, with no further punches.
5. **Data gap.** No row has 2 punches, so the model was never trained on the 2-punch state, and I could not check the bot's log for that game (I did not search `~/.hypermark/feedback`, which is outside the research sources listed).

## 5. Facts it would need to hold for 5 punches

- The count left, not just the count done: for example "3 punches left, the 5th ends it" in the `punch_held` and throw texts (`options.mjs:773`, `:1362-1370`).
- Keep the arithmetic sentence (`options.mjs:780`) and the 5th-punch sentence (`options.mjs:773`) in the student's text, or remove the stripping in `student.mjs:25-26`.
- Also state that a throw cannot happen before the 5th punch unless the owner wants it (the bot's own menu removes throws only at 5, `options.mjs:775`). If the owner wants 5 punches, the throw options should be cut at `punches < 5`, not only at 5.
- The damage sums need the owner's reason: by the bot's own numbers, four punches plus a throw (90) beats five punches (75), so the sum sentence (`options.mjs:780`) argues for throwing early.

## Gaps and limits

- I did not run the engine; the hold-timer arithmetic is read from px.js line 1185 and the bot's notes, not re-derived.
- I did not locate the actual game log for the Davis-Firen run.
- The train labels' origin (model vs teacher) is not stated in the file.

## Owner's decision (2026-11-26)
Aim for the most damage: **4 punches, then a throw (90)**, over 5 punches (75). The hold's rules go in as **facts
(Fact School), not in the move text** (the owner, on the 11-25 report: "these should be treated as facts not added to
the moves themselves"; this replaces the earlier "keep them in the student's text"). For the next data build: the
facts (how the hold timer ends it, below; 15 a punch, 30 the throw; 4 + throw 90, 5 punches 75), action rows
labelled punch at 0-3 punches started and throw at 4 (4 punches, then the throw), and the 18 throw-at-3 rows
relabelled or dropped. In play the r7Y student threw at 2 punches in 40 of 40 asks (`node scratch/hold-choices.mjs
r7Y 2026-11-25T2` in `jev-harness`). feedback-1125.md 3.1-3.3.

**From the code (2026-11-26, `clashes/engine-proofs.md` H1-H3, `python -I neon-plan/scratch-r7/hold_timer.py`):**
the hold timer above is now worked out. It loses 7 a tick in the idle grip (121) and about 50 a punch, and it ends
only on 121. So the punch count depends on how fast each punch is pressed:
- **At the harness's current key timing** (about 1 extra tick per punch): 5 punches, and a throw after at most the
  4th (90).
- **With every punch pressed on the grip's first tick:** 6 punches and a throw after the 5th (105) for Deep, John,
  Henry, Rudolf, Louis, Firen and Freeze. Davis, Dennis and Woody still get 5.
- **With 2 extra ticks per punch:** 4 punches and no throw.

So "the 5th punch ends the hold" is our key timing, not an engine constant, and the fact should not say it is.
