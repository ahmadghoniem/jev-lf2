model: gemini-4-neon-high (agy) · conversation: 260c9b33-c5f6-445a-b1b8-e18860bdc5f7
## Note on the test

The owner's dictation ("remove a) what doesn't cause regression b) what helps us with this current phase before the last training") is a clear negation slip on (b): the drafted two-part test in the brief reads his intent accurately — **keep a passage only if it is true today AND either (1) prevents a regression not already blocked by code/checks, or (2) helps the remaining work before the last training** (behaviour stage → pair repairs → one full data build on the laptop → final training → new model's games). Everything else is archived (if citable history) or deleted (if git/code already holds it).

---

## 1. Verdict on all 52 proposal items

Verdicts are **Agree**, **Change**, or **Reject** against the files as they sit now (including uncommitted edits and the owner's 12-27 notes) on branch `touchup` (base commit `ae69678`).

| ID | Verdict | Reason | Proof |
|---|---|---|---|
| P1 | **Change** | Agree to archive lines 1–308 and keep one "Open now" list, but the Carry-over list misses agreed items and keeps two closed ones (see §4). | [plan.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/plan.md#L197-L335); [build-data.sh](file:///C:/LF2-Remastered/jev-harness/training/build-data.sh#L44-L48); [select_flips.py](file:///C:/LF2-Remastered/jev-harness/training/train/select_flips.py#L98-L99) (`6f0aabd`) |
| P2 | **Agree** | Verified false and actively harmful (reopened a settled 12-17 ruling on 12-26); delete both. | `cc06fbb5:2822` ("The limit stays at 250 ms"); `f0e1a8f0:339` ("overruled on 12-17"); [plan.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/plan.md#L95) |
| P3 | **Agree** | All 11 bullets of "Waiting on the owner (12-14)" are closed/superseded; archive. | Commits verified: `a4518a4`, `097bb00`, `e11fdb3`, `1d9459b`, `6a09212`, `9880766`, `0166777`, `51de1bd`, `a787a07`, `9c16af4`, `8b16e83`; [plan.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/plan.md#L166-L195) |
| P4 | **Agree** | All five ledger statuses are stale/wrong; archive the ledger (after verifying carry-overs in §4). | L19 `529635a`; L20 15 `l20-train-160` manifests in `runs/`; L27 `8b16e83` ([loop.mjs](file:///C:/LF2-Remastered/jev-harness/src/executor/loop.mjs#L409-L413)); L30 dropped 12-19 ([last-dance.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/last-dance.md#L72)); L13 re-ask `4ac022d8:754` |
| P5 | **Change** | Delete the entire lines 332–335 council recap block, not just the stale "Open" sentence — its outcomes already live in `rulings.md` and `6f0aabd`, and council recaps fail the owner's 12-27 council note. | [plan.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/plan.md#L332-L335); [rulings.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L157-L168); `6f0aabd`; `28414f6f:13` |
| P6 | **Change** | Agree to archive the 12-12 inquiry (matches owner 12-27: "i don't want to bother with the 12-12 model tbh"), but note lines 56–61 overlap P7, and R3 at line 48 ("against teaching `close_in` when enemy is down") must be flagged before archiving (see §2, §4). | [plan.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/plan.md#L3-L61); [behaviour-stage.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/behaviour-stage.md#L58) |
| P7 | **Agree** | Commit lists of 12-13 to 12-17 duplicate `git log` (note: commit lists actually start at line 62, not 56); archive. | [plan.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/plan.md#L62-L105); `git log` |
| P8 | **Agree** | Fixed in `078fca4`: automatic block uses `drainFrames`. Delete. | [loop.mjs](file:///C:/LF2-Remastered/jev-harness/src/executor/loop.mjs#L538); `078fca4` |
| P9 | **Agree** | Draft builders (`offscreen`, `hold`, `count`, `timing`) are wired into `build-data.sh` since `6f0aabd`. Delete. | [build-data.sh](file:///C:/LF2-Remastered/jev-harness/training/build-data.sh#L44-L48); `6f0aabd` |
| D1 | **Agree** | 12-19 mission is finished (data-t9, t9-step360, games done), unlinked in `README.md`, full of unticked steps. Archive after moving D3 only (not D2/D4). | [last-dance.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/last-dance.md#L1-L108) |
| D2 | **Reject** | Owner 12-27 explicitly ruled out keeping council seat rules ("remove stuff about council... remvoe that all ootgether"). Do not move to `AGENTS.md`; archive with `last-dance.md`. | Owner 12-27 notes; [last-dance.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/last-dance.md#L19-L29) (see §6 on non-council worker note) |
| D3 | **Agree** | `infra.md` still omits Qualia's new URL (`app.quadrillion.ai`) and workspace id while the final training still runs on Qualia. Move to `infra.md`. | [last-dance.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/last-dance.md#L48); [infra.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/infra.md#L9-L19) |
| D4 | **Change** | Drop **both** (archive with `last-dance.md`); do not move "only new model's games" to `AGENTS.md` (owner 12-27: "keeping a rule just for that is reudnandt i'd remvoe it"). | Owner 12-27 notes; [kept-out.mjs](file:///C:/LF2-Remastered/jev-harness/training/kept-out.mjs#L1-L9); [rulings.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L133) |
| A1 | **Change** | Delete lines 221–223 altogether instead of rewriting the seat roster (owner 12-27: "remvoe that all ootgether again i'd be naming the seat myself"). See §6 on lines 211–220. | Owner 12-27 notes; [AGENTS.md](file:///C:/LF2-Remastered/jev-harness/AGENTS.md#L221-L223); `4ac022d8:1258`, `:1453` |
| A2 | **Change** | Delete lines 177–179 altogether instead of rewriting to "40 CRAZY games of new model" (owner 12-27: "keeping a rule just for that is reudnandt i'd remvoe it"). Also clean paired-game refs at `AGENTS.md:197-198` and `rulings.md:121`. | Owner 12-27 notes; `4ac022d8:1202`; [paired-games-t9-step360.log](file:///C:/LF2-Remastered/jev-harness/runs/paired-games-t9-step360.log); [AGENTS.md](file:///C:/LF2-Remastered/jev-harness/AGENTS.md#L177-L179) |
| A3 | **Agree** | `data-t9/val.jsonl` exists and was used for `t9-step360-bf16`; replace hardcoded `data-t8` with `<bundle>/val.jsonl`. | `training/data-t9/val.jsonl` exists; `e8cdaaf4:531`; [AGENTS.md](file:///C:/LF2-Remastered/jev-harness/AGENTS.md#L202-L203) |
| A4 | **Agree** | `series.mjs` defaults to `difficult` while post-12-05 labelled runs are 460 crazy vs 5 difficult / 11 easy; switch example to `--difficulty crazy`. | [series.mjs](file:///C:/LF2-Remastered/jev-harness/scripts/series.mjs#L12); `runs/2026-12-*/manifest.json` count (460 crazy, 5 difficult, 11 easy) |
| A5 | **Agree** | Contradicts `MAX_IN_FLIGHT = 1` and the "dropped question still finishes first" rule directly above it. Rewrite to match. | [AGENTS.md](file:///C:/LF2-Remastered/jev-harness/AGENTS.md#L50-L59), [AGENTS.md](file:///C:/LF2-Remastered/jev-harness/AGENTS.md#L111-L113) |
| A6 | **Agree** | File list is duplicated in three places (all three stale, missing `behaviour-stage.md`, still naming Instabox). Keep one copy in `touchup/README.md`. | [AGENTS.md](file:///C:/LF2-Remastered/jev-harness/AGENTS.md#L36-L39); [training/AGENTS.md](file:///C:/LF2-Remastered/jev-harness/training/AGENTS.md#L6-L9); [README.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/README.md#L37-L44) |
| R1 | **Agree** | First file agents read is still framed around the 12-12 vs 12-05 inquiry and never names `t9-step360-bf16`, `data-t9`, or `behaviour-stage.md`; owner 12-27 confirms ("i don't want to bother with the 12-12 model tbh"). Rewrite top, archive 12-12 framing & table, keep Ground rules. | Owner 12-27 notes; [README.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/README.md#L1-L28), [L46-L54](file:///C:/LF2-Remastered/jev-harness/training/touchup/README.md#L46-L54) |
| R2 | **Agree** | File index is wrong (claims F1–F36 while findings reach F65; omits `behaviour-stage.md`; lists Instabox and `/lf2-regression.html`). Rewrite without F-range. | [README.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/README.md#L37-L44); [findings.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/findings.md#L872) |
| R3 | **Agree** | Exact duplicate of `AGENTS.md` "Branches". Delete. | [README.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/README.md#L56-L60); [AGENTS.md](file:///C:/LF2-Remastered/jev-harness/AGENTS.md#L17-L29) |
| U1 | **Change** | **Needs owner confirmation (see §5).** `rulings.md:44` ("John's heal orb stays") directly contradicts `rulings.md:118` and `src/state/options.mjs:614` (`ALLY_ONLY` hides `heal_ally` since 12-15 `e6b2c1a`, reaffirmed 12-16 `a08a1195:14`), while `heal_self` stays. Likely the owner's 12-27 "i believe it does" meant `heal_self`; confirm before cutting or restoring. | `f41b21a`, `e6b2c1a`; Hypermark `index.jsonl:67,68`; `a08a1195:14`; [options.mjs](file:///C:/LF2-Remastered/jev-harness/src/state/options.mjs#L610-L614); [profile.mjs](file:///C:/LF2-Remastered/jev-harness/src/lf2data/profile.mjs#L677-L685) |
| U2 | **Agree** | `, reaching N` and travel distances were removed 12-19 (`529635a`); keeping line 34 risks restoring a regression (F31). Replace with "No reach or travel numbers in the menu". | `529635a`; [findings.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/findings.md#L533-L546) (F31); [rulings.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L34) |
| U3 | **Agree** | Superseded by 12-26 lines 137 & 157 and built in `6f0aabd`. Delete line 130. | [arena.mjs](file:///C:/LF2-Remastered/jev-harness/src/state/arena.mjs#L1217); `6f0aabd`; [rulings.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L130) |
| U4 | **Agree** | Keep the ruling ("repeat unbuilt items"), update pointer from "Standing list" to "Open now". | [rulings.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L146-L147) |
| U5 | **Agree** | Both families are in `KEEP`; `PENDING_REDESIGN` holds only `loop_stop_lying`. Delete line 99. | [select_flips.py](file:///C:/LF2-Remastered/jev-harness/training/train/select_flips.py#L70-L74), [L89](file:///C:/LF2-Remastered/jev-harness/training/train/select_flips.py#L89) |
| U6 | **Agree** | Stale inline copy missing four 12-26 dropped families; point at `DROPPED_BY_RULING` in `select_flips.py` and drop the list. | [select_flips.py](file:///C:/LF2-Remastered/jev-harness/training/train/select_flips.py#L35-L47); [rulings.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L95) |
| U7 | **Agree** | Frozen was ruled 12-19 and built in `loop.mjs`; update to "Held or frozen: no question". | [loop.mjs](file:///C:/LF2-Remastered/jev-harness/src/executor/loop.mjs#L506-L510); `f0e1a8f0:683`; [rulings.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L57-L58) |
| U8 | **Agree** | Rudolf's `stored_form` quiz built 12-17 in `addefe7` (and turn-back in `8ad265c`); cut "waiting on the owner". | `addefe7`, `8ad265c`; [rulings.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L45) |
| U9 | **Agree** | Line 10 is wrong against L29 (`9c16af4`, reachable swings only) and `078fca4` (not own-field shots, not in drain moves), and has 3 drifted line cites; merge with line 162. | `9c16af4`, `078fca4`; [loop.mjs](file:///C:/LF2-Remastered/jev-harness/src/executor/loop.mjs#L538); [rulings.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L10), [L162](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L162) |
| U10 | **Change** | Agree "the rest remain under review" is stale, and trim the 15-item 12-12 inventory down to one line (restored: line hold + steering; the rest stay out without owner's go). | [last-dance.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/last-dance.md#L70); [plan.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/plan.md#L163); [rulings.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L12-L13) |
| U11 | **Agree** | All three "goes to the council" items settled the same night (lines 157, 164, `6f0aabd`, `select_flips.py:39`). Merge into 157 and 164 (preserving hold-pair count ~24). | [rulings.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L151-L164); [select_flips.py](file:///C:/LF2-Remastered/jev-harness/training/train/select_flips.py#L39); `6f0aabd` |
| U12 | **Agree** | Add the two live exceptions (`bad_only` / `good_only` pairs; unlike-moment KL off). | [train.py](file:///C:/LF2-Remastered/jev-harness/training/train/train.py#L631-L635), [L1808-L1815](file:///C:/LF2-Remastered/jev-harness/training/train/train.py#L1808-L1815) |
| U13 | **Agree** | Verified 22+ of 30 `file:line` cites in `rulings.md` have drifted to wrong lines (e.g., `reflex.mjs:288-294`, `options.mjs:685`, `arena.mjs:530`, `build-data.sh:64`, `train.py:319`), and `check-docs.mjs` only checks line count. Cite function/symbol names instead (and drop "cite `file:line`" in `training/AGENTS.md:14`). | Automated check of all 30 cites in [rulings.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md); [check-docs.mjs](file:///C:/LF2-Remastered/jev-harness/training/check-docs.mjs#L36) |
| U14 | **Agree** | Exact duplicate of `AGENTS.md` "Branches", plus hardcoded incomplete transcript folder (`C--LF2-Remastered` misses `C--Users-Ahmed-Ibrahim`). Delete; keep `AGENTS.md`. | [rulings.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L109-L110); [AGENTS.md](file:///C:/LF2-Remastered/jev-harness/AGENTS.md#L17-L29) |
| F1 | **Agree** | F18 landing bugs fixed 12-17 (`e11fdb3`). Tag "fixed 12-17" (or archive F18 with the 12-12 inquiry; see §3). | `e11fdb3`; [findings.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/findings.md#L318-L324) |
| F2 | **Agree** | F33 late recording start fixed 12-23 (`9845656`, 0 of 90 since in F42). Tag "fixed 12-23" (or archive; see §3). | `9845656`; [findings.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/findings.md#L576), [L626](file:///C:/LF2-Remastered/jev-harness/training/touchup/findings.md#L626) |
| F3 | **Agree** | F54 wrong-way block specials fixed 12-26 (`b47883d`). Tag "fixed 12-26". | `b47883d`; [findings.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/findings.md#L753) |
| F4 | **Agree** | F57 LouisEX run state fixed 12-26 (`e8a3af0`). Tag "fixed 12-26". | `e8a3af0`; [findings.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/findings.md#L783-L784) |
| F5 | **Agree** | F62 Davis one-pixel step fixed 12-26 (`078fca4`, `LEAST_STEP`). Tag "fixed 12-26". | `078fca4`; [reflex.mjs](file:///C:/LF2-Remastered/jev-harness/src/executor/reflex.mjs#L285); [findings.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/findings.md#L834) |
| F6 | **Agree** | High-value fix: F52's "90 games missing from `excluded`" could trick an agent into re-excluding them against the 12-26 ruling (`rulings.md:133`, `6f0aabd`). Add status line. | `6f0aabd`; [rulings.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L133); [findings.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/findings.md#L720-L725) |
| F7 | **Agree** | F14 cheapest-special skip fixed `0166777` (Firen/Dennis `51de1bd`); F17 walk-in/invisible/jump-attack built `6a09212`. Tag "built 12-17 / 12-19" (or archive; see §3). | `0166777`, `51de1bd`, `6a09212`; [findings.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/findings.md#L258), [L308-L316](file:///C:/LF2-Remastered/jev-harness/training/touchup/findings.md#L308-L316) |
| H1 | **Change** | Agree A1–A6 is stale (A1–A4 fixed, A5 pairs back, A6 open), and also prune/freeze the stale "Likely cause" column in B1–B12 (e.g., B4/B5 "not traced", B6 "no pairs", B10 "to be checked") since `behaviour-stage.md` now owns diagnosis and `behaviours.md` is only a baseline count table. | `9845656`, `ca249cc`, `94f643e`, `2adf2ca`, `e8a3af0`, `6b789dc`; [behaviours.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/behaviours.md#L9-L36); [behaviour-stage.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/behaviour-stage.md#L7) |
| O1 | **Change** | Agree line 33 misses the special menus (`holding_enemy` grip, `drainOptions`, `fallOptions`, `inTheAir` jump/jump_landing/flip) and held/frozen no-ask (`loop.mjs:507-510`); also add the `air` gate emitted in `policies.mjs:55,68` to the Gates table. | [policies.mjs](file:///C:/LF2-Remastered/jev-harness/src/executor/policies.mjs#L29-L70); [loop.mjs](file:///C:/LF2-Remastered/jev-harness/src/executor/loop.mjs#L507-L510); [option-rules.md](file:///C:/LF2-Remastered/jev-harness/docs/option-rules.md#L12-L33) |
| N1 | **Agree** | Disk list omits `t9-step360-bf16` and `data-t9` (both exist on disk). Delete lines 31–33 (`ls` is source of truth). | Disk check: `training/train/models/t9-step360-bf16`, `training/data-t9`; [infra.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/infra.md#L31-L33) |
| N2 | **Change** | Agree 12-13 Capy/Weave balances are expired (period ended 12-15), and prune the whole Capy/Weave block down to nothing or a 1-line pointer unless still needed before the last training (see §3). | [infra.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/infra.md#L21-L25) |
| N3 | **Agree** | Confirmed none of `ON_SCREEN_MARGIN`, `JUMP_BACK_X`, `JUMP_AIR_TICKS` (or `leapText`), `ROLL_DZ` exists in `src/`, `scripts/`, or `training/`; `VIEW_HALF` on line 65 still exists in `arena.mjs`. | `rg` check across `src/`, `scripts/`, `training/`; [comment-facts.md](file:///C:/LF2-Remastered/jev-harness/training/reference/comment-facts.md#L65-L76) |
| N4 | **Agree** | Duplicate of `AGENTS.md:36-39` and `README.md:37-44` (and still mentions Instabox). Replace with one line pointing to `touchup/README.md`. | [training/AGENTS.md](file:///C:/LF2-Remastered/jev-harness/training/AGENTS.md#L3-L9) |
| N5 | **Agree** | `docs/analysis-scripts.md` does not exist in repo (moved to Desktop in `e336350`). Delete line 8. | `Test-Path docs/analysis-scripts.md` = False; `e336350`; [scratch/INDEX.md](file:///C:/LF2-Remastered/jev-harness/scratch/INDEX.md#L8) |
| C1 | **Change** | Agree lines 22–23 contradict `KEEP` (`flip_up_edge` is at line 85), and prune the rest of the stale chronological diary in lines 17–27 and 52–69 (`burning_enemy_melee`/`falling_enemy_weak`/`room_no_room` listed as rejoining right above `DROPPED_BY_RULING`; `field_punishes_walk_in`/`invisible_filter_off` still described under `PENDING_REDESIGN`). | [select_flips.py](file:///C:/LF2-Remastered/jev-harness/training/train/select_flips.py#L17-L27), [L35-L89](file:///C:/LF2-Remastered/jev-harness/training/train/select_flips.py#L35-L89) |
| C2 | **Agree** | Rejected/parked for the behaviour stage on 12-26; update header from "DRAFT ... until the owner has seen". | [build-flips-landing-distance.mjs](file:///C:/LF2-Remastered/jev-harness/training/build-flips-landing-distance.mjs#L2-L3); [behaviour-stage.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/behaviour-stage.md#L119-L120) |

---

## 2. Proposed removals that could cause a regression (worst first)

1. **Archiving `plan.md:48` (R3, inside P6) — owner's 12-03 stance against teaching `close_in` when the enemy is down.**
   - **Mistake it prevents:** `behaviour-stage.md` Item 4 ([behaviour-stage.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/behaviour-stage.md#L58)) currently says: *"The first move to teach is what to do instead: step closer or wait beside him."* Without R3 visible, a behaviour-stage agent will draft pairs raising `close_in` when the enemy is down, contradicting the owner's 12-03 warning (*"closing in to melee range which we don't excel at is not a good idea tbh"* — raw 12-03 transcript line unchecked via `recall.py`, quote cited verbatim in [plan.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/plan.md#L48)).
   - **Shortest text to keep** (in `rulings.md` or `behaviour-stage.md` Item 4): *"Check with the owner before teaching `close_in` against a downed enemy (12-03: against closing into melee range; confirm whether `wait` or `close_in` is wanted)."*

2. **Cutting `AGENTS.md:213-220` wholesale under A1 / council removal (see §6).**
   - **Mistake it prevents:** When the owner *does* call a review or multi-model check (naming seats himself), an agent paraphrasing his prompt instead of quoting it verbatim, or omitting `recall.py` context / failing to unset `CLAUDE_CODE_SESSION_ID` so reviewers can't read the current session. Both came from painful incidents (`3bb7ae7e:5764`, `c20dcd73:8076`, 12-11).
   - **Shortest text to keep** (under `AGENTS.md` Rules, without mentioning councils): *"When briefing another model to review the owner's request, quote his exact words (not only a paraphrase), include the `recall.py` command and relevant session ids, and unset `CLAUDE_CODE_SESSION_ID` so recall does not hide the current session."*

3. **Archiving `last-dance.md:19` (D1/D2) — "Muse Spark is off the table" (`4ac022d8:1258`).**
   - **Mistake it prevents:** The owner's 12-27 note removed *council* seat rules, not necessarily his 12-19 worker ruling that Muse Spark is too slow and off the table (`4ac022d8:1258`: *"I don't want to use Muse Spark at all... Muse Spark is off the table"*). If an agent still invokes opencode/Weave workers during the behaviour stage, it could pick Muse Spark again.
   - **Shortest text to keep** (if the owner still uses opencode workers; confirm in Open Questions): *"Do not use Muse Spark (too slow, `4ac022d8:1258`)."*

4. **Dropping `AGENTS.md:197` ("One student is served at a time") as collateral damage of A2.**
   - **Mistake it prevents:** Running two `vela_server.py` instances at once on the laptop GPU during replay/testing causes VRAM contention and latency skew. Only the *paired-games* requirement (`paired-series.mjs` / `paired-games.sh` two-arm test) was dropped; serving one student at a time still prevents GPU contention.
   - **Shortest text to keep** (in `AGENTS.md` "Serving a new student model"): *"Serve one student model at a time on the laptop GPU."*

5. **Cutting `rulings.md:44` ("John's heal orb stays") without first confirming U1 with the owner (see §5).**
   - **Mistake it prevents:** Silently editing the doc in the opposite direction of what the owner thought he confirmed on 12-27 ("i believe it does").

---

## 3. What fails the two-part test but is NOT in the proposal (worst first, doc by doc)

### A. `training/AGENTS.md` & `training/touchup/infra.md` & `AGENTS.md` — Instabox & laptop data-build contradiction (directly ordered removed 12-27)
- **[training/AGENTS.md](file:///C:/LF2-Remastered/jev-harness/training/AGENTS.md#L21):** *"data builds are not run on the laptop's CPU without the owner's go"* — directly contradicts the owner's 12-27 note (*"we would do data build on laptop so remove instabox"*) and rule 10 (`L45-L49`). **Fix:** remove the Instabox/no-laptop-build prohibition (keep "full data build waits for the owner's go" only if desired, or fold into rule 10).
- **[infra.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/infra.md#L13), [L27-L28](file:///C:/LF2-Remastered/jev-harness/training/touchup/infra.md#L27-L28):** *"Instabox (11-26, `74038d82:208`): heavy work (data builds, full-run scans, evals) runs on Instabox..."* and *"never temporary Instabox links"*. **Delete** per owner 12-27. Rename section to "Local heavy jobs" (or delete the section and rely on `training/AGENTS.md` rule 10, which it just duplicates).
- **[AGENTS.md](file:///C:/LF2-Remastered/jev-harness/AGENTS.md#L38), [training/AGENTS.md](file:///C:/LF2-Remastered/jev-harness/training/AGENTS.md#L9), [README.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/README.md#L42):** All three still mention `Instabox` in their `infra.md` description. **Delete** "Instabox" from all three.
- **[training/AGENTS.md](file:///C:/LF2-Remastered/jev-harness/training/AGENTS.md#L14):** *"the docs cite `file:line` rather than copy it."* Directly conflicts with U13 (drifted line numbers). **Change** to "cite function/symbol names, not line numbers".
- **[training/AGENTS.md](file:///C:/LF2-Remastered/jev-harness/training/AGENTS.md#L18-L19):** `test-moments.jsonl` / 129 retired-test games note — historical (done 12-19 in `fa6a635`, enforced by `test_l25_release.py`). Fails both tests. **Delete.**
- **[training/AGENTS.md](file:///C:/LF2-Remastered/jev-harness/training/AGENTS.md#L43-L44):** Rule 9 ("A council brief quotes...") — remove council framing per owner 12-27 (keep general review-brief rule in `AGENTS.md` only; see §6).
- **[training/AGENTS.md](file:///C:/LF2-Remastered/jev-harness/training/AGENTS.md#L24-L49) (Rules 1–8, 10):** Rules 1–8 and 10 all **PASS** test 1 or 2 and stay (Rule 2 could add the F64/F65 spread-over-range lesson if owner approves Q3).

### B. `training/touchup/rulings.md` — Entry-by-entry audit (beyond U1–U14)
Grouped by verdict so every entry is accounted for:

**Incorrect / contradicted today (missed by proposal):**
- **[L121](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L121) (`Paired games (12-05)`):** Still says *"40 pairs CRAZY, one student served at a time (`scripts/paired-games.sh`...)"*. Replaced 12-19 (`4ac022d8:1202`) and owner 12-27 said remove the rule altogether. **Delete.**
- **[L166-L167](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L166-L167) (`Names for balls and waves: not changed`):** Superseded the next day (`28414f6f:13`, 12-27: *"i'm not planning to do it right now i'd do it once we get to the behvaioral part"*, recorded in [behaviour-stage.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/behaviour-stage.md#L139)). **Update** to "Deferred to the behaviour stage (12-27, `28414f6f:13`; before the full data build)" or delete since `behaviour-stage.md` item 11 owns it.
- **[L140-L143](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L140-L143), [L163](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L163) (Council rules: seat fixes, recall/Helium/Luna, Astra in Sol's place "for this review only", "The next council also gets..."):** Directly removed by owner 12-27 council note (and L143/L163 were one-shot instructions for finished 12-26 councils). **Delete** (see §6 for the tiny non-council piece of L140).
- **[L164](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L164) ("no third reviewer ('the plan is over')"):** One-shot 12-26 note for `lf2-final-data`. **Delete** that clause.
- **[L102](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L102) (`Recipe for the 12-19 run`):** Named for the 12-19 run and restates constants already enforced in `training/train/run.sh` and `training/train/pick_reason.py`. Keep only the standing decisions (no attack rows / `--skip-fight-rows`, 360 steps, lr `8e-6`, step 0 never exported, ungraded share non-blocking) as a short standing recipe, or delete the `pick_reason.py` prose that duplicates code.

**Fails both tests (completed history or already enforced by code/checks — archive or delete):**
- **[L104](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L104) (`Touch-up scope`):** 12-11/12-13 framing ("e.g. small attack-row share...") — obsolete (no attack rows ruled 12-19) and fails both tests. **Delete.**
- **[L105](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L105) (`Patching only, no new add-ons`):** 12-14 rule against 2v2/bottles — **check:** "no bottles" is already at L37, "1v1 only" at L44, and we are now in the behaviour stage, not 12-14 patching. Still useful as a 1-line guard against scope creep ("no new skills, modes, or training mechanisms") — **Shorten to 1 line or ask owner.**
- **[L107](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L107) (`No downloads of the 12-12 checkpoints`):** 12-12 is over (owner 12-27: "don't want to bother with the 12-12 model"). **Delete.**
- **[L120](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L120) (`Downloads capped at two models`):** Question for owner whether still relevant when only one final model remains (keep as 1 line unless dropped).
- **[L100](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L100) (`Ball builder starts first in build-data.sh:30`):** Already in `build-data.sh:27-30` comment + code. **Delete.**
- **[L97-L98](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L97-L98) (`One pair per source moment`):** Enforced by `select_flips.py` and `check-data.py` (`L634`). **Delete** (or keep 1 clause on borrowed HP/MP donors).
- **[L92-L96](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L92-L96) (`Pair-family rulings`):** `downed_enemy_hittable`, `sonata_lift`, `DROPPED_BY_RULING`, `Active families` duplicate `select_flips.py` comments and `KEEP`/`DROPPED_BY_RULING` tables. Keep only the standing non-code policy (e.g., Louis transform stays in pairs like MP pairs; `flip_up_edge` balanced with `thrown_fall`) and point at `select_flips.py`.
- **[L82](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L82) (`Data checks before sealing`):** Already wired in `build-data.sh:73`. **Delete.**
- **[L41](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L41) (`Hit log records burn damage, HP-halving and heals too`):** Already built and tested by `check-hit-log`. **Delete.**
- **[L11](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L11) (`Off-line balls are not blocked`):** Enforced by `check-dodge.mjs` C15. **Delete.**
- **[L22-L26](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L22-L26) (`Other 12-12 executor/reflex rulings`):** Ball from behind, ground-fire step, no defence at 0 HP, dizzy grab, summon sword into full hands — all implemented in code. Keep only **summon sword** + **dizzy grab** (non-obvious anti-regression rulings: "don't add an executor guard for full-hands summon sword or auto-grab on dizzy").
- **[L31](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L31) (`One copy of asks, shown numbers`):** Code (`student.mjs`) has no other mode; removing this won't bring back hidden numbers. **Delete.**
- **[L122-L129](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L122-L129) (`drainOptions` / `drain move` / `fixed move`):** L122 and L128 duplicate each other (both state the two-choice drain menu). **Merge into one bullet** alongside the drain/fixed terminology (L123–L127).
- **[L131](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L131), [L135](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L135), [L153](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L153) (Five arrows / five stars):** Three separate bullets saying overlapping/sequential versions of the same ruling. **Merge into one bullet:** pairs only (not a quiz), good against several enemies (`good_only`), never wrong against one, made-up enemy MP allowed.
- **[L85](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L85), [L86-L89](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L86-L89), [L144](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L144), [L155](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L155) (Hold rules):** Four scattered bullets. **Merge into one concise bullet** (0–4 punches then throw/special is model's choice; `hold_special_mp` two-sided ~24 pairs; hold punch text + quiz fact).
- **[L137](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L137), [L151-L152](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L151-L152), [L157-L159](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L157-L159), [L164](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L164) (Off camera):** Four bullets with superseded intermediate text. **Merge into one bullet** (real-camera `on_screen: false` stays; no attack gets a pass, closing in goes up with open advice, same moment twice; count post-training off-camera attacks).
- **[L138](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L138), [L155](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L155) (Parked behaviour pairs):** Duplicate each other. **Merge into one.**
- **[L148](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L148) (`automatic block that faces the hit stays`)** and **[L161-L162](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L161-L162) (`gap after automatic block: no fix`; `automatic block stays, should step in less`):** Merge with L10 (U9) into one block-reflex bullet.
- **[L156](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L156) (`Model first for shots is a discussion only`):** Merge with L162 ("no change without his go").

**Passes test 1 or 2 — KEEP (tightened):**
- L5 (`Only the 10 base fighters count`), L6 (`Move away from constant blocking`), L9 (`Reflex only as last resort`), L13 (`Looping specials stop by model, never executor`), L15–L18 (`Close the distance stops by MP`), L28–L30 (`Founding intent`, `No answers handed over`, `Calculator welcome`), L33–L40 (`Text rules`: no ticks-to-afford, no reach/travel numbers [U2], no enemy height, `chases`, no miss-zone line, no bottles/pickups, no recoverable-HP, enemy ground fire in danger / not own, own lasting moves in state & recasting is model's choice), L44–L59 (`Menu hides`: 1v1 only [confirm U1], Rudolf transform stays, distance-dependent damage generalized, Henry flute not taught as good in 1v1, falling hide deleted, out-of-reach hide stays removed, room hide removed, lying+get-up+thaw hide stays, held/frozen no question [U7], invisible Rudolf keeps menu), L61–L78 (`House rules for asks` — core anti-regression contract, just drop drifted line numbers), L81 (`Engine-only rows, never model-written`), L83 (`No mirror matches except Rudolf mid-fight`), L84 (`t9 12-19/20 games stay excluded; 15 l20-train stay in`), L90 (`Owned objects only`), L91 (`Consistency across Fact School and pairs`), L92 (`No teaching by absence`), L93 (`No R2 defensive-credit fight rows`), L101 & L103 (`Loop arm only, K in {1,2,3}, serve K=2`), L111 (`Parked-block release stays harness rule`), L112 (`No artificial reaction delay on reflex shots`), L113–L115 (`Keep two-board contrast` + U12 exceptions), L116 (`No executor bridge while answer pending`), L133 (`90 games of 12-23 used with limits`), L139 (`No cap on bad_only block pairs; report count`), L145 (`Leap attack and strike stay one choice`), L146–L147 (`Repeat unbuilt items`), L149 (`Hypermark notes are the owner's go`), L155 (`Stop pairs stay simple`), L168 (`Saved-game contradictions listed, never silently dropped`), L169–L170 (`12-27 evening rulings`: own-field only as in play, 10–11 off-row okayish, blocks on floor = behaviour stage, full build after behaviour stage, don't cut pairs that cover working ranges).

---

### C. `training/touchup/findings.md` — Finding-by-finding audit (82 KB; proposal left almost all of it untouched!)

First, **seven MORE stale/unfixed-reading passages the proposal missed** (even if kept in place):
- **F28** ([L502](file:///C:/LF2-Remastered/jev-harness/training/touchup/findings.md#L502)): *"No training row or quiz covers the stop today."* — Stale: `loop_hit_lying` quiz built 12-19 (`1dd5c9d`) and `drain_stop` pairs built 12-26 (`6f0aabd`).
- **F41** ([L613](file:///C:/LF2-Remastered/jev-harness/training/touchup/findings.md#L613)): *"No pair teaches any of them."* — Stale: `hold_special_mp` built and wired in `6f0aabd`.
- **F46** ([L653](file:///C:/LF2-Remastered/jev-harness/training/touchup/findings.md#L653), [L659](file:///C:/LF2-Remastered/jev-harness/training/touchup/findings.md#L659)): *"Nothing changed yet... No pair or quiz says to close in on an enemy off screen."* — Stale: `offscreen_no_attack` & `offscreen_close_in` built in `6f0aabd`.
- **F49** ([L682](file:///C:/LF2-Remastered/jev-harness/training/touchup/findings.md#L682)): *"and no pair teaches it."* — Stale on pairs (`own_ball` wired in `6f0aabd`; only quiz is open).
- **F51** ([L714](file:///C:/LF2-Remastered/jev-harness/training/touchup/findings.md#L714)): *"`teaches_block` still counts such a pair as raising block."* — Stale: fixed in `6f0aabd` ([select_flips.py](file:///C:/LF2-Remastered/jev-harness/training/train/select_flips.py#L155-L162)).
- **F53** ([L739](file:///C:/LF2-Remastered/jev-harness/training/touchup/findings.md#L739)): *"Cause not traced."* (wrong-way out of block) — Stale: traced in F54, fixed in `b47883d`.
- **F60** ([L806](file:///C:/LF2-Remastered/jev-harness/training/touchup/findings.md#L806)): *"The 3 checking games must be added to `val` before a build."* — Stale: already added to `split-final.json` in `6f0aabd`. Also F60's "121 of 205" was corrected in F62.
- **F64** ([L859-L860](file:///C:/LF2-Remastered/jev-harness/training/touchup/findings.md#L859-L860)): *"**Open, harness:** two own shots flew on past a field 10-11 off their row ... Not settled"* — Closed 12-27 evening (`28414f6f:764`: `"okayish"`, [rulings.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L169)).

Second, **finding-by-finding test against (1) prevents regression / (2) helps current phase** — `findings.md` is 82 KB because it still carries the entire 12-12 vs 12-05 regression audit and 30+ closed bug reports. Archiving finished findings to `training/archive/docs/findings-1213-1226.md` cuts `findings.md` by ~65–70% without losing any citable history:

| Finding | Verdict | Reason under the two-part test |
|---|---|---|
| **F1, F2, F3, F5, F6, F7, F8, F9, F10, F11, F12, F13, F14, F15** | **Archive** | Pure 12-12 (`step 160`) vs 12-05 investigation; bugs fixed (`97e805f`, `34f7d1f`, `e34a8b7`, `f41b21a`, `0166777`, `a787a07`) or superseded by t9 findings. Owner 12-27: *"i don't want to bother with the 12-12 model tbh"*. (F4's two-board contrast mechanism is kept separately below.) |
| **F4** | **Keep (1-paragraph summary or keep)** | **Prevents regression:** proves why unbalanced two-board contrast + no attack rows inflates a raised option (cited by F34, F65, `behaviour-stage.md` Item 4). |
| **Baselines (L156–L186)** | **Archive** | 12-05 `data-t5` and 12-12 `data-t8` run summaries + `sonata_lift` precedent (already in `training/AGENTS.md` rule 5 and `select_flips.py:11`). The K=1 vs K=2 loop test is superseded by F36 on t9. |
| **F16** | **Archive** (keep check in `check-data.py`) | Quiz giveaway findings on `data-t8`; superseded by F39 on `data-t9` and enforced by `check-data.py`. |
| **F17, F18, F19, F20, F21, F22, F23, F24, F25, F26** | **Archive** | All 12-12/step-160 measurements or fixed bugs (`6a09212`, `e11fdb3`, `0166777`, `a787a07`). Keep **F23**'s one-line takeaway only if someone might repropose keeping a block through a reflex block (already ruled out in `plan.md:92`); **F20**'s K=1/K=2 and order-dependence are superseded by `fa6a635` (order-free) and F36 (t9 K=1 vs K=2); **F21/F22** superseded by F40/F63/F64/F65. |
| **F27** | **Keep** | **Helps behaviour stage Item 6 (falls/flips):** 2,044-game sweep of flips with shots and why far flips lose HP. |
| **F28** | **Archive** | 12-17 step-160 loop-stop counts; superseded by F44/F57/F58 on t9 (after fixing L502). |
| **F29** | **Archive** | 12-08 run-steering count on step 160; closed ("not to build", 12-18). |
| **Note: Rudolf caught a foe (L514–L519)** | **Keep** | **Prevents regression:** twice missed by searches (`AGENTS.md` haystack rule cites it); tells how to find those 3 games (`rg -l '"lastForm":[0-9]'`). |
| **F30** | **Archive** | Engine proof `XNl6` that lying frames 230/231 have no body box; already quoted in `build-flips-timing.mjs:18` and `engine-proofs.md`. |
| **F31** | **Keep (short)** | **Prevents regression:** proves printed `, reaching N` was read backwards (stops anyone re-adding reach numbers to the menu). |
| **F32, F33** | **Archive** | Fixed bugs (`check-fight-screen.mjs`, `check-data.py`, `9845656`, verified 0/90 in F42). |
| **F34** | **Keep** | **Helps behaviour stage Item 3 & prevents regression:** why `run_out_at_edge` caused mid-stage running away (`bad_only` fix). |
| **F35** | **Archive** | Superseded by F63/F64/F65 (Louis transform back in build, spread 155–500 HP). |
| **F36** | **Keep** | **Helps post-training K=1 vs K=2 test & prevents regression:** documents the trap that re-asking logged asks without the opening sentence moves 25% of picks! |
| **F39** | **Keep (short)** | **Prevents regression:** documents quiz-blind test and `crossed`/`number_window` rule for any new quiz rows added before the last build. |
| **F40** | **Keep** | **Helps pair design:** proves 25 MP margin does not make 155/150 read as unaffordable (complements F64/F65). |
| **F41** | **Archive** | Hold specials list (code has it) + Dennis free round (ruled not taught). |
| **F42** | **Archive** | 12-23 harness-fix verification table (all landed and verified). |
| **F43** | **Archive** | Interim 12-23 hold draft (superseded by 12-26 `6f0aabd`) + mirror-leftover check (already enforced by `check_mirror` in `check-data.py`). |
| **F44** | **Archive** | t9 pre-drain-menu stop picks; superseded by F47/F57/F58. |
| **F45** | **Keep (1 line) or Archive** | Brake bug fixed (`4d9ad63`), only the "57% of run-away spells last one answer" stat is cited by `behaviour-stage.md` Item 3 (already copied there). |
| **F46** | **Keep** | **Prevents regression & helps behaviour stage Item 3/10:** proves why `on_screen: false` differing on one board of unrelated pairs teaches "run away" (also checked in `check-data.py:540`). |
| **F47** | **Keep (short)** | **Helps behaviour stage Item 4/7:** drain-menu wording test and hold wording test (why "10 ticks each" suppressed hold punches). |
| **F48** | **Keep** | **Helps behaviour stage Item 5 & 6:** jump/leap hit rates at falling enemies, 191/204 flips hurt with enemy attacking rather than shot in flight, landing dash into shots. |
| **F49** | **Keep** | **Helps behaviour stage Item 4 & pair repairs:** proves model reads `own_projectiles` like enemy balls and wording alone did not fix it (needs `own_ball` pairs + quiz). |
| **F50** | **Archive** | Fixed LouisEX rolls (`f60ad32`), repeated air pushes (fixed), drain-late (`2ace139`), old off-screen error (fixed `6f0aabd`). |
| **F51** | **Keep** | **Helps behaviour stage Item 5/6 & Parked list:** 7% of falls flip up (why falling-enemy pairs can't assume un-hittable), why `own_projectiles` exists (don't remove it!), why `own_ball` is `bad_only`. (Fix stale L714 `teaches_block` sentence.) |
| **F52** | **Archive** (after F6 tag) | 12-25 council report findings — all actioned in `6f0aabd` or superseded by F53–F55 and `behaviour-stage.md` Parked list. Keeping F52's 12-25 snapshot in active `findings.md` only invites confusion (even with F6). |
| **F53, F54, F55** | **Keep** | **Directly feeds behaviour stage Item 6 (landings)** and Item 1 (John fields) and Item 5 (after throw). (Tag F53 L739 & F54 L753 wrong-way block fixed `b47883d`.) |
| **F56** | **Archive** | Multi-enemy search already materialized into `training/multi-enemy-games.json` and `build-flips-count.mjs`. |
| **F57** | **Archive** | 12-26 harness fixes (`f711030`, `b47883d`, `e8a3af0`) already committed and tested in F58. |
| **F58** | **Keep** | **Helps behaviour stage & next test games:** shows live verification of 12-26 fixes, LouisEX brake still unplayed, and the new "stops drain moves too early" finding (52% ≤ 8 ticks). |
| **F59** | **Keep (1 bullet: camera formula) or Archive** | Camera formula is now in `training/camera.mjs` and verified in F63 (3 of 34,325); draft faults all fixed in `6f0aabd`. **Archive.** |
| **F60** | **Keep (trimmed)** | Keep the dash-quarter survival numbers and Dennis-kick vs Firen-fire-run "passed behind" proof (prevents breaking `drain_stop` or `landing_dash_edge`). Drop the corrected "121 of 205" and stale "3 checking games must be added" lines. |
| **F61, F62** | **Keep** | **Prevents regression & helps behaviour stage Items 9–10:** F61/F62 are the empirical base for "automatic block should step in less", real off-camera shot outcomes & why he shoots (MP), Firen explosion reach/MP failure, why `falling_enemy_late` was dropped. (Tag Davis step fixed `078fca4`.) |
| **F63** | **Keep** | **Helps current pair repairs & next build:** unpaid-specials breakdown, `own_field_shot` rationale, rebuilt camera parity (3/34,325), `close_distance` audit exception. |
| **F64, F65** | **Keep** | **Core active findings for the behaviour stage and pair repairs** (gap theory, sweep2, blocks on floor, broken guard, runroom, landings, 5th punch, 12-27 draft). (Tag F64 L859 `ownFieldStops` closed 12-27 evening.) |

### D. `AGENTS.md` (beyond A1–A6)
- **[L4-L11](file:///C:/LF2-Remastered/jev-harness/AGENTS.md#L4-L11):** Historical prose (`drex` until 12-04, `jev` before 10-10, Baseten, Fastino, Colab elephant, `pre-local-only`). Fails both tests. **Delete** those historical sentences; keep only current local-student architecture (`buildAsk`, `STUDENT_URL`, `studentPolicy`, never print API keys).
- **[L17-L29](file:///C:/LF2-Remastered/jev-harness/AGENTS.md#L17-L29) (`Branches`):** Keep `main` frozen / commit on `touchup` / hooks / commit receipts. Drop the 12-05 vs 12-12 comparison command `git log harness-1205..harness-1212` (owner 12-27: don't bother with 12-12 model).
- **[L87-L97](file:///C:/LF2-Remastered/jev-harness/AGENTS.md#L87-L97) (`--video` / `review-clips.mjs`):** Verbose, and names specific models (`Neon`, `Helium-high`) and a 12-20 anecdote ("batches 2-3 of 12-20 recorded only a terminal window"). Keep the operational gotcha ("window must stay uncovered; logs `coveredAtStart`/`coveredAtEnd`") and command flags; trim the 12-20 story.
- **[L128-L129](file:///C:/LF2-Remastered/jev-harness/AGENTS.md#L128-L129) (`Judge a change on several games per arm, alternating arms`):** Directly tied to Q2 in the proposal — with the no-flags rule (`L146`) and paired games dropped, alternating arms in one batch is impossible for harness changes without branches/flags. Worth flagging to the owner (Open Questions).
- **[L136](file:///C:/LF2-Remastered/jev-harness/AGENTS.md#L136) (`Reproduce a bug with a scripted run that uses no model`):** Tension with 12-19 ruling (`4b3da385:4401`: *"figure it out from the game codebase same goes for toher scripted runs"*). Worth clarifying: "Reproduce a bug offline or from game code/logs first; scripted run only if needed."
- **[L148-L149](file:///C:/LF2-Remastered/jev-harness/AGENTS.md#L148-L149) (`prompt v7 ... v1-v6 in git history a9fca37`):** Historical — nobody is going back to v1–v6. **Delete** the v1–v6 history sentence.
- **[L175](file:///C:/LF2-Remastered/jev-harness/AGENTS.md#L175) (`Prefer Qualia/Colab over the user's laptop for training and heavy evals`):** Clarify "for GPU training (data builds run on the laptop)" so it doesn't conflict with the owner's 12-27 laptop data-build note.
- **[L197-L198](file:///C:/LF2-Remastered/jev-harness/AGENTS.md#L197-L198) (`paired-series.mjs` / `paired-games.sh` two-arm switch instructions):** Stale now that paired games are dropped (A2). Keep only *"Serve one student model at a time."*
- **[L199](file:///C:/LF2-Remastered/jev-harness/AGENTS.md#L199) (`refuses any config with "calc": true`):** Code already enforces it (`vela_server.py`); calc head gone since 12-04. Fails both tests. **Delete.**
- **[L204-L205](file:///C:/LF2-Remastered/jev-harness/AGENTS.md#L204-L205):** Cites `training/archive/docs/p2-games-1202.md` and `housekeeping-1202.md` for sealed holdout rule — already in `training/AGENTS.md:21` and `seal_build.py`. Drop the archive doc citations.
- **[L211-L223](file:///C:/LF2-Remastered/jev-harness/AGENTS.md#L211-L223) (`## Councils`):** Delete section per owner 12-27 (see §6 for the 1 general rule to relocate).

### E. `training/touchup/infra.md` (beyond N1–N2)
- **[L18-L19](file:///C:/LF2-Remastered/jev-harness/training/touchup/infra.md#L18-L19):** `gdrive:lf2-models/data-t8-evals/` (12-12 checkpoints — owner 12-27: don't bother with 12-12 model). **Delete.**
- **[L21-L25](file:///C:/LF2-Remastered/jev-harness/training/touchup/infra.md#L21-L25):** Entire `Capy and Weave` section — Capy Lite period expired 12-15, API key minted 12-13, Weave limits from 12-13, and neither is part of the remaining workflow (behaviour stage → laptop build → Qualia training → laptop games). **Archive or delete.**
- **[L27-L28](file:///C:/LF2-Remastered/jev-harness/training/touchup/infra.md#L27-L28):** `Instabox` — **Delete** per owner 12-27.
- **[L29](file:///C:/LF2-Remastered/jev-harness/training/touchup/infra.md#L29):** `Heavy-job lock slots` — exact pointer to `training/AGENTS.md` rule 10. **Delete.**
- **[L34](file:///C:/LF2-Remastered/jev-harness/training/touchup/infra.md#L34):** `agy update held (12-04)` — confirmed from `635f4105:6591`; ask owner if still held (Open Questions).
- **[L36-L41](file:///C:/LF2-Remastered/jev-harness/training/touchup/infra.md#L36-L41) (`Fast-cores setting`):** One-off 12-23 measurement ("stays on"); fails both tests unless someone would toggle it off. **Archive** to findings/archive.
- **Keep in `infra.md`:** Student model architecture (L3–L7, needed to understand global-attention number comparisons and compiled padding) + Qualia launch recipe (L9–L18, updated with `app.quadrillion.ai` from D3, minus Instabox link note and Drive `data-t8-evals` note).

### F. `training/touchup/behaviours.md` (beyond H1)
- Besides H1 (section A), rows **B4, B5, B6, B9, B10** in section B ([L24-L30](file:///C:/LF2-Remastered/jev-harness/training/touchup/behaviours.md#L24-L30)) still say `"not traced"`, `"only a quiz fact teaches it, no pairs"`, `"to be checked in the game code"` — all now traced/acted on in F47–F65 and `behaviour-stage.md`. Either strip the "Likely cause" column so `behaviours.md` is purely a dated baseline count table (79 + 90 games) referenced by `behaviour-stage.md`, or archive it once `behaviour-stage.md` embeds the baseline counts it needs. Keep the "Watch list: walk-stop quiz questions" in `plan.md` "Open now" if archived.

### G. `training/touchup/README.md` (beyond R1–R3)
- **[L44](file:///C:/LF2-Remastered/jev-harness/training/touchup/README.md#L44):** Hypermark canvas `/lf2-regression.html` — built for the 12-12 vs 12-05 regression timeline; fails both tests. **Archive with R1.**
- **[L54](file:///C:/LF2-Remastered/jev-harness/training/touchup/README.md#L54):** `Run lists: runs/{loop-head,challenger,control,oldexec,fairtest}.txt` — 12-05/12-12 run lists; fails both tests. **Archive with R1.**

### H. `docs/option-rules.md` (beyond O1)
- **[L12-L23](file:///C:/LF2-Remastered/jev-harness/docs/option-rules.md#L12-L23) (`Gates`):** Verified all 10 listed gates (`mp`, `cheapestRangedMp`, `canShoot`, `upperHand`, `enemyDoing`, `nearest`, `threatened`, `weaponInbound`, `targetDown`, `runWindow`) DO still exist in `policies.mjs:124-127` and `options.mjs:191`, **missing** only `air` (`'jump' | 'flip' | 'jump_landing'`, emitted at `policies.mjs:55,68`).
- **[L30](file:///C:/LF2-Remastered/jev-harness/docs/option-rules.md#L30):** Cites drifted line numbers `src/state/options.mjs:112-119` (those lines are now function params, not `targetDown`). Drop line numbers.
- **[L37-L40](file:///C:/LF2-Remastered/jev-harness/docs/option-rules.md#L37-L40):** Verified `MENU_FILTERS_OFF` and `judgement` still exist (`options.mjs:11-15`) and `dodge_up`/`dodge_down` still stay off the menu — **Keep.**

### I. `training/reference/comment-facts.md` (beyond N3)
- Every other symbol in §3 (`MEASURED_RANGE`, `MEASURED_FLIGHT`, `hit-gaps.json`, `ON_LINE_Z`, `SHOT_REACH_SHARE`, `VIEW_HALF`, `GET_UP_SAFE`, `DOUBLE_TAP_MS`, `STALE_MS`, `REPLY_GUESS_MS`, `deadlineMs`, `MAX_IN_FLIGHT`, `loneWalk`, `LANE_CLEAR`, `LAND_ROLL_X`, `NEAR_X`, `factChanged`) was **verified present in current code**.
- **Minor cleanup missed by proposal:**
  - [L21](file:///C:/LF2-Remastered/jev-harness/training/reference/comment-facts.md#L21): parenthetical about `itemUnderHand` removed 12-11 — historical, delete parenthetical.
  - [L3](file:///C:/LF2-Remastered/jev-harness/training/reference/comment-facts.md#L3): old extraction commits (`805b5c4`, `ab9a3f2`, `dd78df1`) — harmless provenance, or trim.
  - Otherwise `comment-facts.md` is on-demand reference that directly prevents regression (why undocumented `px.js`/Windows/CDP/CUDA/empirical constants exist). **Keep.**

### J. `scratch/INDEX.md` (top, beyond N5)
- **[L3-L7](file:///C:/LF2-Remastered/jev-harness/scratch/INDEX.md#L3-L7):** Paragraph about the 2026-11-07 prune tarball (`Baseten`, `Colab elephant-1`, `Fastino Glide`) and 09-29/10-07 prunes no longer on disk. Fails both tests (pure November housekeeping history). **Delete** lines 3–8 (keep line 9: *"Most take `[since] [until]` run-id prefixes."*).

### K. Builder header comments (`training/build-flips*.mjs` & `training/train/select_flips.py`, beyond C1–C2)
The proposal only caught 2 builder headers (C1, C2); **six more** contain stale or false statements:
1. **[build-flips-count.mjs:2](file:///C:/LF2-Remastered/jev-harness/training/build-flips-count.mjs#L2):** Says *"pairs plus the quiz, 12-26 'agreed'"* — **Wrong:** owner later ruled 12-26 evening *"Five arrows are not a quiz question"* ([rulings.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L153)).
2. **[build-flips-landing.mjs:1-10, 26](file:///C:/LF2-Remastered/jev-harness/training/build-flips-landing.mjs#L1-L26):** Lists `landing_dash_into_hit` as active and claims *"the tested landing move is a good pick on the works board of every pair"* — **Wrong:** `landing_dash_into_hit` is in `DROPPED_BY_RULING` (12-26, parked), and `landing_dash_edge` uses `bad_only: true` ([L427](file:///C:/LF2-Remastered/jev-harness/training/build-flips-landing.mjs#L427)) and quarter-dash threshold ([L176](file:///C:/LF2-Remastered/jev-harness/training/build-flips-landing.mjs#L176)).
3. **[build-flips-knowledge.mjs:12](file:///C:/LF2-Remastered/jev-harness/training/build-flips-knowledge.mjs#L12):** Claims *"live menu hides only lying/getting-up/invisible"* — **Wrong:** live menu does NOT hide invisible (and line 13 immediately contradicts line 12!).
4. **[build-flips-falls.mjs:31](file:///C:/LF2-Remastered/jev-harness/training/build-flips-falls.mjs#L31):** Run example says `--split training/data-t5/split.json` — **Stale** (should be `training/split-final.json`).
5. **[build-flips-reverse-field.mjs:1-32](file:///C:/LF2-Remastered/jev-harness/training/build-flips-reverse-field.mjs#L1-L32):** Lists three dropped families (`thrown_weapon_vs_strong_ball`, `thrown_weapon_into_strike`, `field_cast_too_late`) as active without noting `DROPPED_BY_RULING`, and lines 30–32 claim `normal_ball_into_fire_run` and `field_returns_normal_ball` are dropped at select time — **Contradicts `select_flips.py:81-82`**, which still keeps BOTH in `KEEP`!
6. **[build-flips-paid-cancel.mjs:1-12](file:///C:/LF2-Remastered/jev-harness/training/build-flips-paid-cancel.mjs#L1-L12)** and **[build-flips-loop-stop.mjs:1-19](file:///C:/LF2-Remastered/jev-harness/training/build-flips-loop-stop.mjs#L1-L19):** Both read as active builders even though their families are in `DROPPED_BY_RULING` (`paid_cancel_vs_free_defence`) and `PENDING_REDESIGN` (`loop_stop_lying`, superseded by `drain_stop`). Add a 1-line top notice on each.

### L. `C:/LF2-Remastered/CLAUDE.md`
- 6 lines, only imports `jev-harness/AGENTS.md`. True, prevents dual-instruction regression. **Keep as is.**

---

## 4. Is `plan.md`'s "Carry over" list complete?

**No — it both drops agreed/open items and wrongly carries over two closed ones.**

### Missing from "Carry over" (found in `plan.md:1-335` and current docs):
1. **One-sided pairs check (`plan.md:314`, agreed 12-22 "worthy of a fix"):** Verified in [check-data.py](file:///C:/LF2-Remastered/jev-harness/training/scripts/check-data.py#L538-L539) that `only ruled-out option text differs` still only calls `warn(...)`, not `bad(...)`. Remaining cases after dropping `falling_enemy_late`: `thrown_fall` (3) and `flip_up_edge` (1).
2. **Name for balls and waves (`28414f6f:13`, `behaviour-stage.md` Item 11):** Deferred to the behaviour stage, *"Must be in before the full data build."*
3. **10 test games on the 12-26 harness fixes (`rulings.md:169`):** Owner approved 10 test games on 12-27 evening (`ten test games "yes"`); note also LouisEX's brake was never played in `t9-fixed-1226` (F58).
4. **R3 warning on teaching `close_in` against a downed enemy (`plan.md:48`):** Needed before acting on `behaviour-stage.md` Item 4 (see §2).
5. **18 old worktrees — `wt-l30` is NOT the only one with unmerged/untracked files:** Checked all 18 worktrees (`git worktree list`):
   - `wt-l30` (`ts-l30`): 3 modified files (`build-flips-reach.mjs`, `plan.md`, `select_flips.py`).
   - `wt-fairtest` (`fairtest`): 3 untracked scripts (`scripts/fairtest-10.sh`, `-10b.sh`, `-games.sh`) + 6 unmerged commits (A/B branch; fixes were cherry-picked, games already copied).
   - `wt-oldexec` (`oldexec`): 1 untracked script (`scripts/ab-oldexec.sh`) + 1 A/B-only commit (games already copied).
   - `wt-exec-rolls`, `wt-mp-pairs`, `wt-regrade`: 3, 2, 1 unmerged commits (cherry-picked or one-off regrade).
   Verify nothing in `wt-l30` or those `.sh` scripts is needed before `git worktree remove`.
6. **Watch list from `behaviours.md:37`:** Walk-stop quiz questions (keep, remove if nuisance — owner 12-22).
7. **Unmentioned minor item from `plan.md:53`:** "Ice sword barely swung (old open-issues #8)" — Freeze v Louis 11-25 swung sword 2 of 72 asks; never resolved or explicitly dropped. (Worth confirming whether dropped under 12-14/12-16 "get to the finish line".)
8. **12-27 draft repairs (`F65`):** `build-flips-projectiles.mjs` (50 MP slice spread), `build-flips.mjs` (`louis_armour_hp` 155–500 HP spread), `build-flips-offscreen.mjs` (`own_field_shot` 12 pairs, 0 checking pairs) are currently uncommitted drafts awaiting owner review; also `hold_fifth_punch` removal proposed 12-27 (`behaviour-stage.md` Item 7) is undecided.

### Wrongly carried over (already closed):
1. **F64's open harness question (`ownFieldStops` 10–11 off row):** **Closed 12-27 evening** — `28414f6f:764` (*"no need to overcomplciate it that's okayish"*, recorded at [rulings.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L169)). Do not carry over.
2. **Scripted tests of Woody's knee and Freeze's ice column against Firen's fire run (R8/R7):** **Dropped 12-19** — `4b3da385:4401` (*"you are not claerly doing the objective itnded by the fire runs into woody so you may stop it and figure it out from the game codebase same goes for toher scripted runs"*), after which Neon proved R7 and R8 from `px.js` in `0583d33` (L9). Do not carry over unless the owner explicitly re-requests scripted verification.

*(Also verified already done in `6f0aabd`: the 10 overnight checking games and 3 five-arrow checking games are already in `training/split-final.json`.)*

---

## 5. John's heal: which move each ruling is about (`U1`)

There are **two distinct moves** in `src/lf2data/profile.mjs`:
- **`heal_self` (`special_heal_myself`, [profile.mjs:677](file:///C:/LF2-Remastered/jev-harness/src/lf2data/profile.mjs#L677)):** John heals himself directly (state 1700, 350 MP). **Always on the menu**, never hidden — and the move discussed all through `28414f6f` ("John's heal: 317 of 358 unpaid picks").
- **`heal_ally` (`special_heal_other`, "John's heal orb", [profile.mjs:685](file:///C:/LF2-Remastered/jev-harness/src/lf2data/profile.mjs#L685)):** John spawns a stationary orb 42 px ahead (object 200 frame 50, itr kind 8) that heals whoever touches it first (John, ally, or enemy). Hidden by `ALLY_ONLY` in [options.mjs:614](file:///C:/LF2-Remastered/jev-harness/src/state/options.mjs#L614).

**Chronology from primary transcripts:**
1. **12-14 (`9e9174b1:16`, commit `f41b21a`):** The owner ruled one-on-one only (*"we can ignore them the ally moves and hides them everywhere for simplicity ... i'd drop the ally related matters"*). He did **not** ask to keep the heal orb; **Claude** saw `px.js @894532` (itr kind 8 bypasses the team check), decided on its own to keep `heal_ally` (the orb) on the menu in `f41b21a`, and wrote *"John's heal orb stays"* into `rulings.md:44`.
2. **12-15, first note (`~/.hypermark/feedback/lf2-remastered/index.jsonl` line 67, feedback #3):** Replying directly to Claude's line *"The game gives the heal to whoever touches the orb first, John or the enemy. So it stays, and its text now says that instead of 'Heal an ally'"*, the owner overruled keeping the orb:
   > *"Jones [John's] heal like he heals himself, so there is no other option for this to misfire to someone else or an ally or something. Like there is heal an ally and heal myself. There is no more to think about"*
   — meaning: **`heal_self` stays; `heal_ally` (the orb) is an ally move and leaves the menu.** Claude immediately hid `heal_ally` in `e6b2c1a` (`ALLY_ONLY = new Set(['teleport_to_ally', 'heal_ally'])`).
3. **12-15, second note (`~/.hypermark/feedback/lf2-remastered/index.jsonl` line 68, feedback #1 on `scratch/john-heals.html`):** Seeing the sprite page, the owner briefly wondered if John could use the orb like Bard's shrine in LoL, asked whether enemies can touch it too, and ended: *"However, we can actually just remove it for now."*
4. **12-16 (`a08a1195:14`, feedback #1):** After Claude confirmed `px.js` lets the enemy heal from the orb too (unlike Bard's shrine), the owner closed it permanently:
   > *"I got it now. It would add, a lot of, handling because we would need to handle it for the enemy. ... heal self, the regular healing is much better than the orb ... So I, I guess that we shouldn't add it. I'd remove it. I just want to get to the bottom line, to the finish line."*

**Conclusion:** Every owner ruling (12-15 HM:67, 12-15 HM:68, 12-16 `a08a1195:14`) was about **removing the heal orb (`heal_ally`) while keeping self-heal (`heal_self`)**. The 12-14 sentence *"John's heal orb stays"* in `rulings.md:44` was Claude's `f41b21a` decision that the owner overruled the very next day. On 12-27, the owner almost certainly read "John's heal orb stays" as John's heal (`heal_self`, which had just been discussed in the same session) — ask him to confirm: if he meant `heal_self`, delete line 44's orb sentence and write clearly in line 118: *"One-on-one: John's heal orb (`heal_ally`) is withheld (`ALLY_ONLY`); his self-heal (`heal_self`) stays."*

---

## 6. Council text to remove, and general rules worth keeping without the word "council"

### Remove altogether (under owner 12-27: *"remove stuff about council i'd name councils myself when stating a review"* and *"remvoe that all ootgether"*):
- **[AGENTS.md:211-223](file:///C:/LF2-Remastered/jev-harness/AGENTS.md#L211-L223):** Delete the entire `## Councils` section (seat list Sol/Neon/Muse/Grok, `lf2-s11/council.json`, `lf2-final-review/context.md` template).
- **[training/AGENTS.md:43-44](file:///C:/LF2-Remastered/jev-harness/training/AGENTS.md#L43-L44):** Delete Rule 9 (duplicate of `AGENTS.md` "Councils").
- **[last-dance.md:19, 27-29](file:///C:/LF2-Remastered/jev-harness/training/touchup/last-dance.md#L19-L29):** Do **not** move D2 to `AGENTS.md`; archive with `last-dance.md`.
- **[rulings.md:140-143, 151-155, 160, 163, 164("no third reviewer")](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md#L140-L164):** Delete all council-process bullets (seat fixes, recall/Helium/Luna delegation, Astra-for-Sol one-off, "next council gets settled items", "goes to the council").
- **[plan.md:285-295, 332-335](file:///C:/LF2-Remastered/jev-harness/training/touchup/plan.md#L285-L335):** Archive/delete completed council recaps (`lf2-touchup-review-2`, `lf2-final-data`).

### General review rules worth keeping WITHOUT the word "council" (2 short lines in `AGENTS.md` Rules):
1. **Quote the owner's words + give `recall.py` context** (from `AGENTS.md:213-220`, `3bb7ae7e:5764`, `c20dcd73:8076`, 12-11):
   > *"When briefing another model to review the owner's request, quote his exact words (not only a paraphrase), include the `recall.py` command and relevant session ids, and run with `env -u CLAUDE_CODE_SESSION_ID` so recall does not hide the current session."*
2. **Reviews return fixes, not only complaints** (from `rulings.md:140`, 12-26):
   > *"When another model reviews work and flags a mistake, ask it for the fix too and pass both on."*
3. *(Optional, ask owner):* *"Do not use Muse Spark (`4ac022d8:1258`, too slow)"* — only if opencode workers are still used.

---

## 7. The 8 things an agent starting the behaviour stage must read (and where each lives)

With the cuts above, an agent starting the behaviour stage needs only **5 small files** (instead of 227 KB across 11 files) covering these 8 essentials:

1. **Workspace guardrails, branch/commit rules, one-question-at-a-time, game-running & plain-word reporting** → [AGENTS.md](file:///C:/LF2-Remastered/jev-harness/AGENTS.md) *(already auto-loaded; pruned of history, paired-games, and councils)*.
2. **Where we are now & reading map** (current model `t9-step360-bf16`, current bundle `data-t9`, what comes next: behaviour stage → pair repairs → one laptop build → final training → new model games; ground rules) → [training/touchup/README.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/README.md) *(~1.5 KB)*.
3. **What to work on & how the model learns** (the 11 behaviour items, parked pairs, and the 12-27 gap/spread/`bad_only`/cause-first rules from F64–F65) → [training/touchup/behaviour-stage.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/behaviour-stage.md) *(primary working doc)*.
4. **Open non-behaviour items that must not be lost before the final build** (one concise "Open now" list: contradiction list, thin checking sets, own-shot quiz, one-sided pairs check, ball-name deferral, 10 test games, 18 worktrees, shared RNG in `build-flips.mjs`, post-training K=1/K=2 + video + off-camera counts) → [training/touchup/plan.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/plan.md) *(~3 KB)*.
5. **Standing owner rulings & ask house rules** (10 base fighters, raw-facts-only ask rules, menu hides, drain/fixed terminology, off-camera/90-games/five-arrows/hold/contrast/block-reflex rulings, Hypermark-is-go) → [training/touchup/rulings.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/rulings.md) *(pruned to ~15 KB, symbol names instead of line numbers)*.
6. **Hard training-data rules from past misses & laptop job locks** (margins, object-by-id lookup, game-not-harness labels, no teaching by absence, no silent drops, 3-slot `heavy.lock`) → [training/AGENTS.md](file:///C:/LF2-Remastered/jev-harness/training/AGENTS.md) *(~3 KB, Instabox prohibition removed)*.
7. **Active empirical findings backing the behaviour stage and pair repairs** (pruned to ~20–25 KB: F4, F27, Rudolf note, F31, F34, F36, F39, F40, F46–F49, F51, F53–F55, F58, F60–F65; everything else archived) → [training/touchup/findings.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/findings.md) *(on demand by F-number from `behaviour-stage.md`)*.
8. **Qualia launch recipe & model architecture** (`app.quadrillion.ai`, workspace id, `run.sh`, 24-layer global/local attention, compiled padding) → [training/touchup/infra.md](file:///C:/LF2-Remastered/jev-harness/training/touchup/infra.md) *(~2.5 KB, read only at training launch)*.

*(On-demand technical references stay untouched outside the startup path: `docs/option-rules.md`, `training/reference/comment-facts.md`, `training/clashes/engine-proofs.md`, `training/touchup/behaviours.md` as baseline counts.)*

---

## Open questions for the owner

1. **John's heal (`U1`, §5):** Did "i believe it does" mean **`heal_self` (John's self-heal, which stays on the menu)**, or do you want to reverse your 12-15/12-16 rulings and bring back **John's heal orb (`heal_ally`, currently hidden in `ALLY_ONLY`)**?
2. **Margin + spread rule (`training/AGENTS.md` rule 2, proposal Q3):** Add *"and spread values over the whole range on both sides"* alongside the 5 HP / 25 MP margin?
3. **Alternating-arm harness comparisons (`AGENTS.md:128-129`, proposal Q2):** Keep the "alternating arms in one batch" rule for harness tests, or drop it since there are no feature flags and recent fixes are compared before vs after?
4. **R3 — teaching `close_in` against a downed enemy (`plan.md:48` vs `behaviour-stage.md:58`):** On 12-03 you spoke against teaching `close_in` when the enemy is down; `behaviour-stage.md` Item 4 suggests *"step closer or wait beside him"*. Should `close_in` stay off the table for downed enemies, or is it open for Item 4?
5. **Small standing holds to confirm before deleting:**
   - Is **"don't update `agy` yet"** (`infra.md:34`, 12-04 `635f4105:6591`) still active?
   - Is **"Muse Spark is off the table"** (`last-dance.md:19`, 12-19 `4ac022d8:1258`) worth keeping as a 1-line worker note, or drop with council rules?
   - Can **"Ice sword barely swung"** (`plan.md:53`, old open-issues #8) and the uncommitted L30 work in `wt-l30` be dropped?
   - Does the 2-model download cap (`rulings.md:120`) still matter if only one final model is left to download?

**Unchecked items explicitly noted:**
- Raw 12-03 transcript receipt for the R3 quote in `plan.md:48` (*"closing in to melee range which we don't excel at is not a good idea tbh"*) — not matched under `--role you` since 2026-12-01 in `recall.py` (may live in an older/different project folder or Hypermark); verified only as quoted in `plan.md:48`.
- Contents of `wt-l30`'s uncommitted diff beyond `git status -s` (confirmed 3 modified files: `training/build-flips-reach.mjs`, `training/touchup/plan.md`, `training/train/select_flips.py`).

conversation: 260c9b33-c5f6-445a-b1b8-e18860bdc5f7

[exited with code 0]
