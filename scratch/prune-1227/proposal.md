# FINAL: what to do, file by file (2026-12-27, owner's notes of three rounds)

This list wins over everything below it. Below: revision 2 (Neon's review and why), then the evidence tables with item ids (P1, U4 ...).
Neon's full review: `neon-review.md` in this folder. Line numbers are from `ae69678`: find the text, not the line.

**Safeguard (the owner: "i don't want to cause regression or drop important context").** Before a passage leaves, check that a live check,
code comment or ruling holds its lesson; if none does, it stays. Full text goes to `training/archive/docs/` first. Never delete an owner ruling without a copy there.

| File | Do |
|---|---|
| `AGENTS.md` | Delete the "Councils" section, the paired-games rule (177-179) and the paired-series text (197-198); keep "serve one student at a time". Add one line to "Rules": when briefing another model, quote the owner's exact words, give the recall command and session ids, unset `CLAUDE_CODE_SESSION_ID`, ask for a fix with every fault. A3, A4, A5, A6. Line 128 becomes a **suggestion**, not a rule: "Suggest to the owner: after a harness fix, about ten CRAZY games compared with the games before it. One game says little." Cut provider history, the v1-v6 prompt history, the "calc" note and the video anecdote. Remove links to `plan.md` and the word Instabox |
| `training/AGENTS.md` | Reading order becomes one line to `touchup/README.md` (N4). Line 21: data builds run on the laptop, the full build on the owner's go. Delete rule 9 (councils) and the `test-moments.jsonl` note. "Cite function names, not lines" |
| `touchup/README.md` | R1, R2, R3: name the current model (`t9-step360-bf16`), its data (`data-t9`) and the current phase; new file list without `plan.md`; keep "Ground rules"; archive the rest |
| `touchup/plan.md`, `touchup/last-dance.md` | Archive both whole. Move the new Qualia address (D3) to `infra.md` first. Fix the links to `plan.md` in `AGENTS.md`, `README.md`, `rulings.md`, `build-flips-loop-stop.mjs` and `build-flips-landing.mjs`. No "Open now" list anywhere |
| `touchup/rulings.md` | U1 to U14, with U1: orb hidden, self-heal stays; U4: keep the ruling, name no list. Merge holds, five arrows, off camera, drain moves, parked pairs and the automatic block into one entry each. Delete council process (140-143, 163), paired games (121) and the 12-12 checkpoints (108). Ball names: deferred to the behaviour stage |
| `touchup/findings.md` | Archive 41 findings in full under the same numbers, leaving one line each: number, lesson, where the fix or check is. Keep whole: F4, F27, the Rudolf note, F31, F34, F36, F39, F40, F46-F49, F51, F53-F55, F58, F60-F65. Add "fixed" or "built" tags: F46, F49, F51, F53, F54, F60, F62, F64 |
| `touchup/behaviour-stage.md` | Section 4: replace "step closer or wait beside him" and add the block below |
| `touchup/behaviours.md` | H1; drop the "Likely cause" column |
| `touchup/infra.md` | D3 in; Instabox, Capy and Weave, the disk list, the Drive checkpoints and the fast-cores test out |
| `docs/option-rules.md`, `reference/comment-facts.md`, `scratch/INDEX.md` | O1 and the `air` gate; N3; N5. Add INDEX rows for `prune-1227/floor-picks.cjs` and `floor-pairs.cjs` |
| Script notes | Remove the outdated text, do not rewrite it: C1, C2, and the tops of `build-flips-count`, `-landing`, `-knowledge`, `-falls`, `-reverse-field`, `-paid-cancel`, `-loop-stop`. Keep text that explains how the script works |

One commit per file, `node training/check-docs.mjs` after each, `node scripts/check-*.mjs` untouched and passing after the script notes.

## Block for `behaviour-stage.md`, section 4 (enemy on the floor)

> - **The owner, 12-27 evening: closing in is not taught explicitly here** (12-03, 95fca229: closing in to melee range "is not a good idea tbh").
> - What he picks with the enemy on the floor, 192 t9 games since 12-19, 5,927 questions (`scratch/prune-1227/floor-picks.cjs`): close in 2,631 (44%), block 2,073 (35%),
>   run away 669 (11%), close the distance 223 (4%), wait 20 (0.3%).
> - Not taught directly: in data-t9 no pair, quiz answer or ordinary training row says closing in is right there (`floor-pairs.cjs`). But 295 training pairs
>   (`lying_filter_off`) push every attack down with the enemy on the floor, closing in stays on the menu in all 295 and none marks it wrong. So they may push him
>   toward it; not proven. The same pairs are part of the block cause above (F65).

## Training data

Take out the two draft price pairs that show John's old orb on the stage (`own_objects`, "heal orb"): `mp_unaffordable_special`,
game `2026-12-12T20-38-10`, ticks 384 and 421, in `scratch/gaps-1227/draft`. The owner: "agreed". Make the builder skip such moments, so they do not return.

## Open when checked, for the main session to close; do not add to a doc

The list of pairs a saved game contradicts; thin checking sets; quiz questions for our own shots; the one-sided pair check only warns; ball
names before the full build; one shared random stream in `build-flips.mjs`; 40 games at one pass and 40 at two after training; 18 old
worktrees, of which `wt-l30`, `wt-fairtest` and `wt-oldexec` hold unsaved files (look before removing).

---

# Prune proposal, revision 2 (2026-12-27, after the owner's notes and Neon's review; nothing changed yet)

Neon (`gemini-4-neon-high`, conversation 260c9b33) checked all 52 items: 39 agreed, 12 changed, 1 rejected. This part replaces the
tables below wherever they differ. The tables stay as the evidence for each item.

**The test:** a passage stays only if it is true today and either stops a regression that no code or check stops, or helps the work left
before the last training (behaviour stage, pair repairs, one data build on the laptop, the training, the new model's games).
History moves to `training/archive/docs/`; nothing that holds an owner ruling is deleted without a copy there.

## Changed by the owner's notes

| Item | Now |
|---|---|
| A1, D2, `AGENTS.md` "Councils", `training/AGENTS.md` rule 9, `rulings.md` 140-143 and 163 (council process) | All out. One general line stays in `AGENTS.md` "Rules": when briefing another model, quote the owner's exact words, give the recall command and session ids, unset `CLAUDE_CODE_SESSION_ID`, and ask for a fix with every fault it flags |
| A2, D4, `AGENTS.md` 177-179 and 197-198, `rulings.md:121` (paired games) | All out, with no rule in their place. "Serve one student at a time" stays: two servers share one graphics card |
| `infra.md` 13 and 27-29, `training/AGENTS.md:21`, and "Instabox" in three file lists | Out. Data builds run on the laptop; the full build still waits for the owner's go |
| R1, P6, the 12-12 against 12-05 findings, Drive copies of the 12-12 checkpoints, `rulings.md:108`, the run lists and the canvas link | Archived |
| U1, John's orb | See the second notes below |

## Changed by Neon, checked here

| Item | Now | Checked |
|---|---|---|
| "Carry over" list | Drop two closed ones: the field 10-11 off his row ("okayish", 28414f6f:764) and the scripted fire-run tests (4b3da385:4401, "figure it out from the game codebase"). Add: the one-sided pair check only warns; the ball names must be settled before the full build; the ten test games ("yes", 12-27); walk-stop quiz watch list; `wt-fairtest` (3 files) and `wt-oldexec` (1) also hold untracked scripts, besides `wt-l30` (3) | yes |
| P6, line 48 of the plan | Before archiving, keep the owner's 12-03 words against teaching to close in on a downed enemy (95fca229, "not a good idea tbh"): `behaviour-stage.md:66` now suggests "step closer or wait beside him" (question 2) | yes; Neon could not find the source, it is in the 12-03 notes |
| `rulings.md` | Merge the scattered bullets on holds, five arrows, off camera, drain moves, parked pairs and the automatic block into one each; archive entries that code or a check enforces; update the ball-names entry (deferred to the behaviour stage, 28414f6f:13) | names and duplicates yes; each enforcement claim is to be checked at the edit |
| `findings.md` | Keep F4, F27, the Rudolf note, F31, F34, F36, F39, F40, F46-F49, F51, F53-F55, F58, F60-F65. Archive the other 41 under the same numbers. Code comments cite F16, F20, F28, F32, F41, F42, F52, F56 and F59, so `findings.md` says where the archived ones are | yes: 31,900 of 81,892 bytes stay |
| Kept findings that read as today's state | Tag F46 (off-camera pairs built), F49 (`own_ball` pairs built), F51 (block count fixed), F53 (cause found, F54), F60 (checking games added), F64 (field question closed) | yes, `6f0aabd`, `b47883d` |
| H1 `behaviours.md` | Also drop the "Likely cause" column: `behaviour-stage.md` owns the causes | yes |
| `AGENTS.md` | Also cut provider history (Drex, Baseten, Fastino), the v1-v6 prompt history, the "calc" note, and the video anecdote | read, yes |
| `infra.md` | Also cut the whole Capy and Weave section and the fast-cores test. Keep the model, the Qualia recipe with its new address, and the agy hold | read, yes |
| O1 `option-rules.md` | Also add the missing `air` gate | yes, `policies.mjs:55,68` |
| Builder headers | Six more: `-count` ("plus the quiz", ruled out 12-26), `-landing` (a parked family shown as active), `-knowledge` (says invisible is hidden), `-falls` (example uses data-t5), `-reverse-field` (says two families are dropped that are kept), `-paid-cancel` and `-loop-stop` (parked, not marked) | first five yes; the last from the family lists |

Not taken from Neon: a line banning Muse Spark. The owner names the models himself.

## Size after revision 2 (estimates, except findings)

| File | Now | After |
|---|---|---|
| findings.md | 81,892 | 37,500 |
| plan.md | 47,174 | 0 |
| rulings.md | about 31,000 | 15,000 |
| last-dance.md | 9,852 | 0 |
| AGENTS.md | 18,843 | 16,000 |
| training/AGENTS.md, README, infra, behaviours | 19,940 | 10,500 |
| option-rules.md, comment-facts.md | 21,906 | 21,500 |
| **Total** | **about 230,600** | **about 100,500 (56% less)** |

## Changed by the owner's second notes (12-27, evening): these win over everything above

| Subject | Now |
|---|---|
| Archived findings | Nothing may be lost ("i don't want to cause regression or drop important context"). The full text goes to `training/archive/docs/` under the same numbers, and `findings.md` keeps one line for each of the 41: number, what it taught, where the fix or check is. A finding whose lesson no code, check or ruling holds stays whole |
| "Open now" list | Not added. `plan.md` is archived whole, and links to it are removed. `rulings.md:146-147` keeps the ruling without naming a list. What is still open goes to the main session, below |
| Stale notes at the top of training scripts | Removed, not rewritten (C1, C2 and the seven more). Text that explains how the script works stays |
| John's orb | Removed for good (question 1 closed). `rulings.md:44` loses its last sentence; line 118 says: orb hidden, self-heal stays |
| Enemy on the floor | Closing in is not taught explicitly (question 2 closed) |
| `AGENTS.md:128` | A suggestion, not a rule: see FINAL |

# Revision 1: the evidence tables

Checked against branch `touchup` at `ae69678`. Kinds: **I** incorrect, **S** stale, **R** redundant, **B** setting us back.
Worst first inside each file; files ordered by harm. "Archive" = move to `training/archive/docs/`, not delete.
Items marked (owner) touch a ruling: the later ruling that replaced it is cited.

## training/touchup/plan.md

| # | Lines | Text in short | Kind | Proof | Do |
|---|---|---|---|---|---|
| P1 | 197-308 against 310-335 | Eight dated "notes / waiting / standing list" sections, each reading as today's state | B | Line 324 says it "replaces the two standing lists above", but both are still there and `rulings.md:147` sends agents to "Standing list" by name. Lines 298-306 list hold pairs, own balls and stop pairs as drafts not in the data; all are wired into `training/build-data.sh` (hold, count, timing, offscreen) and `KEEP` in `select_flips.py` since `6f0aabd` | Archive 1-308. Keep one list: "Open now" |
| P2 | 317 (and 167-170) | "Answer too old, 250 to 500 ms: never ruled" | I, B | Ruled out 12-17: council lf2-lastbuild Q3 "keep 250 ms", told to the owner at cc06fbb5:2822, and repeated 12-19 (f0e1a8f0:339 "overruled on 12-17"). Same file, line 95, says "keep 250 ms". **Real case of the harm:** lines 167-170 still read as waiting, so the 12-26 check reopened it | Delete both |
| P3 | 166-195 | "Waiting on the owner (12-14)", 11 bullets | S | Closed: answer too old `a4518a4`; block release `097bb00` and `rulings.md:111`; landing bugs `e11fdb3`, pairs `1d9459b`; step 360 habits `6a09212`; hint sentences `9880766`; MP pairs `0166777`, `51de1bd`; delay L26 `a787a07`; swing blocks L29 `9c16af4`; false win L27 `8b16e83`; edge balance L28 `9c16af4`; data build = data-t9. K = 1: 40 games approved 12-22 (line 213) | Archive |
| P4 | 144, 145, 152, 155, 138 | Ledger rows L19 "built, not merged", L20 "no", L27 "no", L30 "no", L13 "no" | I | L19 merged `529635a` (the row itself says merged and not merged); L20: 15 games with label `l20-train-160` in `runs/`; L27 `8b16e83`; L30 dropped by the 12-19 council (line 319 says so). L13: its 15 games were played; its re-ask was done 12-19 (4ac022d8:754) | Archive the ledger; no open row is left in it except those under "Carry over" |
| P5 | 332-335 | Council lf2-final-data, "Open: how the off-camera pairs are built, the name for balls, a saved-game check, how much of the explosion" | I | The heading says answered. `rulings.md:157,164,166,168` hold the answers and `6f0aabd` built the pairs | Delete the "Open" sentence |
| P6 | 3-61 | Goal "find what made the 12-12 model lose", hypotheses H1-H8, tracks and workers, output | S | That inquiry ended with data-t9 and the t9 model (`training/train/models/t9-step360-bf16`); the tracks name models and a Capy budget from 12-13 | Archive |
| P7 | 56-105 | Commit lists of 12-13 to 12-17 | R | `git log` with `Decided-At` lines says the same | Archive |
| P8 | 313 | "The automatic block is held off only from a drain move's repeating frames ... Not fixed" | I | Fixed `078fca4`: `src/executor/loop.mjs:538` uses `drainFrames`. Line 326 lists it as built | Delete |
| P9 | 316 | "Draft builders are not called by `build-data.sh`" | I | They are, since `6f0aabd` | Delete |

**Carry over into the one "Open now" list** (nothing below may be lost): line 329's open items; F64's repairs (heal, icicle and
transform pairs, the 12 own-field pairs) and its open harness question; 40 games at one pass and 40 at two, video reviews and the
off-camera count after training; 18 old worktrees (`wt-l30` has uncommitted work); one shared random stream in
`training/build-flips.mjs:55` (R7, still true); scripted tests of Woody's knee and the ice column against the fire run (R8/R7 are
code-only); 12-26 fixes not yet played live.

## training/touchup/last-dance.md

| # | Lines | Text in short | Kind | Proof | Do |
|---|---|---|---|---|---|
| D1 | whole file | The 12-19 mission: access table, quotas, "waiting on the owner: D1-D7", five unticked steps | S, B | Build, training and games all happened (data-t9, t9-step360, 79 games). D1-D4 and D7 are ruled in the same file (30-41, 70, 79). It is not listed in `README.md`, so an agent who finds it cannot tell it is over | Archive, after moving D2-D4 |
| D2 | 19, 27-29 | Muse Spark off the table; Sol, not Astra; Muse Ember, Helium and Weave never on a council | B | Live rulings that exist only here, while `AGENTS.md` says otherwise (A1) | Move to `AGENTS.md` "Councils" |
| D3 | 48 | Qualia moved to `app.quadrillion.ai`; the old login page is dead | B | `infra.md` "Qualia training launch" does not give the new address | Move to `infra.md` |
| D4 | 23, 35 | Only the new model's games; no training on the step-160 model's own play by default | B | The first contradicts `AGENTS.md` (A2). The second was narrowed: the 15 l20-train games are in (`training/kept-out.mjs`), the 90 games of 12-23 are in (`rulings.md:133`) | Move the first to `AGENTS.md`; drop the second |

## AGENTS.md (loaded into every session)

| # | Lines | Text in short | Kind | Proof | Do |
|---|---|---|---|---|---|
| A1 | 221-223 | Council seats: Sol, Neon, Muse; Grok only for final reviews | I (owner) | Muse is off (4ac022d8:1258 "Muse Spark is off the table"; :1453 on Ember); none of the last five councils has it, and Grok sat in all five (lf2-lastdance, lf2-last-round, lf2-touchup-review, -2, lf2-final-data). Astra was missing from lf2-final-data: "the ChatGPT account no longer offers that model" | "Seats: Sol `gpt-6.2-sol` high, Neon `gemini-4-neon-high`, Grok `grok-4.7` medium. Muse, Helium and Weave execute, never sit." See Q1 |
| A2 | 177-179 | After training: paired games, 40 pairs, both arms | I, B (owner) | Replaced 12-19: "Paired old-vs-new games are dropped: only the new model's games" (`last-dance.md:23`, 4ac022d8:1202). **Real case:** the t9 run played 40 challenger and 0 control games, and its log ends by telling the agent to serve step 160 and play the control's 40 (`runs/paired-games-t9-step360.log`) | "40 CRAZY games of the new model on the 20-fixture list; no old-model arm." See Q2 |
| A3 | 202-203 | Check a new model on `data-t8/val.jsonl`, "the newest data bundle" | I | `training/data-t9` is newer (12-19); the t9 model was checked on `data-t9/val.jsonl` (e8cdaaf4:531) | "the val of the bundle the model was trained on" (no name to go stale) |
| A4 | 78 | Example batch with `--difficulty difficult` | B | Of the labelled games since 12-05, 455 are CRAZY, 5 difficult and 11 easy, and only same-difficulty games compare. `scripts/series.mjs:12` also defaults to difficult, so a copied command gives games that compare with nothing | Example: `--difficulty crazy` |
| A5 | 112 | "a newer answer supersedes an older one" | S | At most one question is out (`MAX_IN_FLIGHT = 1`) and the section above says a dropped question finishes first | "one ask out; a dropped one finishes, then a fresh one goes" |
| A6 | 36-39 | Lists what each touch-up doc holds | R | Same list in `training/AGENTS.md:6-9` and `touchup/README.md:37-44`; all three miss `behaviour-stage.md` | Keep the list in `touchup/README.md`; the other two just point there |

## training/touchup/README.md (the first file agents are sent to)

| # | Lines | Text in short | Kind | Proof | Do |
|---|---|---|---|---|---|
| R1 | 1-28, 46-54 | "Why the 12-12 model plays worse than the 12-05 one"; "The two runs" | S, B | Never names the current model (t9, step 360), its data (data-t9) or its games. An agent starting here begins on the inquiry that ended 12-19 | New top: current model, current data, what happens next (behaviour stage, one build, training on the owner's go). Archive the rest, keep "Ground rules" |
| R2 | 37-44 | File list: findings "F1-F36", plan "hypotheses", behaviours "awaiting review" | I | Findings run to F64; `behaviour-stage.md` and `last-dance.md` are missing | Rewrite the list; no F-range |
| R3 | 56-60 | Branch rules | R | `AGENTS.md` "Branches" | Delete |

## training/touchup/rulings.md

| # | Lines | Text in short | Kind | Proof | Do |
|---|---|---|---|---|---|
| U1 | 44 (end) | "John's heal orb stays" | I (owner) | Line 118 (12-15: "There is no more to think about") takes it off; `ALLY_ONLY` in `src/state/options.mjs:614` holds `heal_ally` | Cut the sentence |
| U2 | 34 | "menu prints only `, reaching N`" | I (owner) | Removed 12-19 (L24, "don't hold back the removal", `529635a`); F31 shows the model read it backwards. An agent restoring the "ruled" text would bring that back | "No reach or travel numbers in the menu (12-19)" |
| U3 | 130 | The off-screen mark "stays out until then" | I (owner) | Lines 137 and 157 (12-26) bring it back; built in `6f0aabd`, `src/state/arena.mjs:1217` | Delete; keep 157 |
| U4 | 146-147 | Repeat unbuilt items; "The list: `plan.md`, Standing list" | B | That list is replaced (P1) | Keep the ruling, point at "Open now" |
| U5 | 99 | `PENDING_REDESIGN`: the field walk-in and invisible families | I | Both are in `KEEP` since 12-19; the table now holds only `loop_stop_lying` (`select_flips.py:70-74`) | Delete: the code says it |
| U6 | 95 | List of families dropped by ruling | S | The code has four more (12-26: `falling_enemy_late`, `landing_dash_into_hit`, `jump_at_falling`, `fixed_at_falling`) | Point at `DROPPED_BY_RULING`, drop the copy |
| U7 | 57-58 | "Being frozen is not ruled yet" | I | Ruled 12-19: "agreed since afaik nothing you do can unfreeze you"; built, `src/executor/loop.mjs:506-510` | "Held or frozen: no question" |
| U8 | 45 (end) | Teaching Rudolf's stored form "waiting on the owner" | I | "they go in" 12-17, built `addefe7` | Cut the sentence |
| U9 | 10 | The block reflex blocks every hit in front that is not a pass-through; "under review in F1/F6/F8" | I | Since then: only swings that can reach us (L29), not shots our own field stops, not in drain moves (`078fca4`). The review ended with "stays, but should step in less" (line 162) | Shorten to the rule plus line 162 |
| U10 | 12 | 15 executor controls removed; "the rest remain under review" | S | The run/dash helper stays out (`last-dance.md:70`), run steerings "not to build" (12-18, `plan.md:163`), no executor loop stop (line 13) | "The rest stay out" |
| U11 | 151-152, 154-155, 160 | Off camera "goes to the council"; a quarter of the dash "goes to the council"; late shots "a subset goes" | S (owner) | Settled the same night: line 157, line 164, and the whole late-shot set out (`select_flips.py`, "owner agreed") | Merge into 157 and 164 |
| U12 | 113-115 | "Keep the two-board contrast"; both losses "stay" | S (owner) | Narrowed since: pairs that only lower or only raise (12-22, 12-25), and the extra term is off for unlike moments (`train.py:634`, 12-26) | Add those two exceptions |
| U13 | 72 and about 15 other lines | Code line numbers | I | They point at other code now: `reflex.mjs:288-294` is the step code, `options.mjs:685` a list, `arena.mjs:530` a brace, `profile.mjs:702`, `build-data.sh:64`, `factschool_gen.py:2101`. `check-docs.mjs` still says 523 found, 0 missing, because it only checks that the line exists | Cite function names, not lines |
| U14 | 109-110 | Commit receipts; main frozen | R | `AGENTS.md` "Branches". The transcript path given is also incomplete: 7a6b4e0e lives under `C--Users-Ahmed-Ibrahim` | Keep the `AGENTS.md` copy |

## training/touchup/findings.md (history stays; only text that reads as today's state)

| # | Lines | Text in short | Kind | Proof | Do |
|---|---|---|---|---|---|
| F1 | 318, 324 | F18 "three landing bugs still live" | I | Fixed `e11fdb3` (F26 says so) | Add "fixed 12-17" to the title |
| F2 | 576 | F33 recorded games start late, "Not fixed yet" | I | `9845656`; 0 of 90 since (F42) | Add "fixed 12-23" |
| F3 | 753 | F54 specials the wrong way out of a block, "Not fixed" | I | `b47883d` (F57) | Add "fixed 12-26" |
| F4 | 783-784 | F57 LouisEX's state "still says attacking" | I | `e8a3af0`, same day | Add "fixed" |
| F5 | 834 | F62 Davis's one-pixel step, cause given with no status | S | `078fca4`, `LEAST_STEP` in `reflex.mjs:285` | Add "fixed" |
| F6 | 720, 725 | F52 "Nothing from it is fixed yet"; the 90 games "are missing from `excluded`" | S | Repairs in `6f0aabd`; the 90 are in on purpose since 12-26 (`rulings.md:133`). An agent could "fix" this by excluding them | Add one line saying so |
| F7 | 258, 308-316 | F14, F17: cheapest special skipped; walk-in and invisible families retired; "not built" | S | `0166777`, `6a09212` | Add "built 12-17 / 12-19" |

## training/touchup/behaviours.md

| # | Lines | Text in short | Kind | Proof | Do |
|---|---|---|---|---|---|
| H1 | 9-18 | "Our side feeds the model something wrong (fix first)", A1-A6 with no status | S, B | A1 fixed (F32), A2 `9845656`, A3 `ca249cc`, A4 `94f643e`, `2adf2ca`, `e8a3af0`; A5's pairs are back `6b789dc`; A6 is the only one with no fix of its own | Shorten to one line: A1-A4 fixed, A5 taught at the next training, A6 open |

## docs/option-rules.md

| # | Lines | Text in short | Kind | Proof | Do |
|---|---|---|---|---|---|
| O1 | 33 | "Only `targetDown`, `executor` and `oneVsOne` withhold options" | I | Whole menus are replaced in a drain move (carry on or stop, block hidden, 12-25), in a hold, a fall, a flip and a jump, and nothing is asked while held or frozen (`offer`, `src/executor/policies.mjs`). Those rows have no `withheld` entry, so a missing option looks like a bug | Add one paragraph naming the special menus |

## training/touchup/infra.md, training/reference/comment-facts.md, training/AGENTS.md, scratch/INDEX.md

| # | File, lines | Text in short | Kind | Proof | Do |
|---|---|---|---|---|---|
| N1 | infra 31-33 | Models and data on the laptop | I | `t9-step360-bf16` and `data-t9` are missing | Delete: `ls` says it |
| N2 | infra 22, 25 | Capy credits and Weave limits of 12-13 | S | Period ended 12-15 | Keep how to use them, drop the balances |
| N3 | comment-facts 65, 67, 68, 76 | Reasons for `ON_SCREEN_MARGIN`, `JUMP_BACK_X`, `JUMP_AIR_TICKS`, `ROLL_DZ` | S | None of the four exists in `src/`, `scripts/` or the builders | Delete the three lines and the half of 65 |
| N4 | training/AGENTS 3-9 | Reading order | R | See A6 | One line pointing at `touchup/README.md` |
| N5 | INDEX, top | "Lessons for writing new ones: `docs/analysis-scripts.md`" | I | Moved to the Desktop in `e336350` | Delete the line |

## Header comments in the builders

| # | File | Text in short | Kind | Proof | Do |
|---|---|---|---|---|---|
| C1 | `training/train/select_flips.py:21-22` | "flip_up_edge is removed from KEEP ... teaches never flip up" | I | It is in `KEEP` (line 84), balanced against the thrown fall since 12-19 | Say when it came back |
| C2 | `training/build-flips-landing-distance.mjs:2-3` | "DRAFT ... until the owner has seen the pairs" | S | Council 12-26: out; parked for the behaviour stage (`behaviour-stage.md`, "Parked here") | "Parked for the behaviour stage" |

## The owner's own rules (`~/.claude/rules`): report only

Nothing wrong found. Checked: the edit script, the ripgrep settings file, Python 3.13 as the only install, the feedback folder, the
line-ending setting, the Rex programs and the kept stand-in shell all exist as described. Not checked: the incident dates.

