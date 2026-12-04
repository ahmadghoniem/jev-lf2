# Cleanup of 12-03/04: every approved item and where it stands

The owner, 12-04: "why was this lost in translation? if i hadn't pointed it out it would've been lost!". Every item the
owner approves goes here the same turn, and leaves only as done (with its commit) or dropped (with the owner's words).

| Item | Owner's words | Status |
|---|---|---|
| Old branches and worktrees, kept as tags and bundles | (12-03) | Done: `archive/` bundles, `archive/...` tags |
| Top level unified: game, `archive`, three repos, `story`, CLAUDE.md | (12-03) | Done |
| Calc head removed end to end | "i'd remove it end to end" | Done: harness 8f29759, neon-plan 3728771, bench 0403a8c, dd78df1; round-8 Colab scripts e868ae1 ("remove that") |
| x-sim removed | "remove that x-sim thing" | Done: `archive/x-sim-2026-12-04/` |
| Real-game values only (HP 5 from 150, MP 25 from every cost) | "not 150 vs 149 mp difference"; "yeah remove them"; "go ahead" | Done: 1e0d845, c70f47e (after Neon's review found 113 of 340 MP pairs too close); data-t3 |
| Louis: real low-HP moments on side B | "agreed" | Done: 66f6ea4, c70f47e; data-t3 has 27 train, 12 dev |
| Guard meter: 5-tick freeze after a blocked hit | "go ahead" | Done: harness 805b5c4, neon-plan 1e0d845 |
| Touch-up data rebuilt | "you do that", "yes go" | Done: data-t3 (f1e575e); data-t2 deleted. Neon's check of data-t3: clean (12-04 12:14); its probe bug fixed in 759dfc8 |
| Bench scripts: keep 3, delete 73, guard, index | "agreed" | Done: bench b376e56, dd78df1 |
| Comments, step 1: comments that restate the code, stale ones, old run logs (~2,100 of ~2,200 blocks, all three repos) | (Neon's sweep, `archive/comment-sweep-2026-12-04/`); "leaning towards removing more commnets" | Done: 2,070 blocks + 34 embedded, 35,793 → 28,639 lines; harness 3e3002a, bench a9220b6, neon-plan d944207 |
| Comments, step 2: what the code and docs can't show into `reference/comment-facts.md`, kept small | "then review that reference doc remove anything that already exists in the code the the docs we created already" | Done: `reference/comment-facts.md` (80 lines), open-issues #21-26 (d944207) |
| Comments, step 3: strip every comment, parser-checked; docstrings cut to usage lines; linter directives and comments in embedded JS go | (approved with the plan); "save your tokens just reach a consensus" | Done (same commits); data-t4 rebuilt from the cleaned code matched data-t3 file for file apart from build info (commits, elapsed time), then deleted |
| Who does the comment work | "neon alongside hydrogen subagents should do it after both of you agree" | Agreed with Neon 12-04 (Neon's 7 changes taken); no per-diff review by Claude ("nah not neccessary") |
| Tests pruned with the `prune-tests` skill (Hypermark repo), leaning to removal: the 16 check/test scripts | "apply it to the harness and lean more towards pruning tests than keeping them" | Done: 4 files removed (check-interactions, check-reach, r8/check_r8.py, overnight-r8.sh), cases cut in 8; 13 checks left, all pass (3e3002a, d944207) |
| Stale comments the sweep confirmed (~68) | | Go with step 3 |
| Drex and relabelling removed; run label `drex` becomes `student` | "agreed" | Done: harness 599fd93 (client now `src/student/client.mjs`, `studentPolicy`, label `student`; old runs' `drex`/`jev` still read), neon-plan builders and argon renamed |
| Repos: harness public; neon-plan and local-model-bench private repos; `story` private folder | "agreed" | Done 12-04: harness is the public `ahmadghoniem/jev-lf2`; `ahmadghoniem/neon-plan` and `ahmadghoniem/local-model-bench` private; `story` stays a local folder, no repo |
| Push to GitHub, including the two private repos | "agreed" | Done 12-04: harness main and tags, both private repos. Before pushing, every repo's history was scanned for keys: only neon-plan's `reviews/owner-words.md` held one (the Liquid key, pasted 10-15); redacted from now on, history kept ("Redact, keep history"); the owner revokes it at Liquid |
| `research/calc-vs-plain.html` committed | | Done |
| `data-t0.building` (a half build from before 12-04) | "no point in leaving it remove" | Done: deleted |
| Open issues #21-26 (found by the comment sweep): council lf2-s13 (Neon, sol, Claude) to consensus; Terra workers (codex gpt-6.1-terra) fix, sol and Claude verify | "do a council review neon on high, you, chatgpt sol 6.2 on high all 3 reach a consensus"; "get terra workers to do the work while you and sol verify their work" | Council done (sol + Claude; "dont wait for neon"): all six real, #23 a wording fix; #26 before the smoke, #21-25 land after the run's paired games (`~/.mngr/council/lf2-s13/report.md`). #21-25: sol passed round 3; committed on branch `fix/open-21-25` (jev-harness 28e3bf2, neon-plan da67303, worktrees `wt-2125/`), merged into main 12-04 for the touch-up run (lf2-s14). #26: sol failed rounds 4 and 5 on resume edge cases (a different head-dev split; then an old checkpoint with no saved digest resuming on an edited split, which must stop); Terra on round 6 |
| Two-beat special typing (#24 follow-up): Defend+direction, then the last key; only the last key if our own Defend+direction is already typed; specials the block-start frame 110 can't take (Woody's Uj, Dj) also go in two beats, the last key once his block pose ends (changed from one-tick on 12-04: without the detection, one-tick typing left them open to the same wrong-special bug). Removes the leftover detection, extra Defend press, read-back and 12-tick give-up. Simulated on px.js's extracted readers: 0 wrong of 126 leftover cases (one-tick typing: 72) | the owner, 12-04 (Hypermark on the proposal): "agreed"; earlier: "can't we re-think the approach of the agent remembering the half-typed combo forever thing?" | Done by Claude on `fix/open-21-25` (jev-harness `bd158fc`); `check-motion.mjs` 1b: 1560/1560 leftover cases right |
| Old data folders: `data-r4`, `data-r5`, `data-r6-calc`, `data-r6-said`, `data-r8`, `data-r8-learned`, `data-r8-shown` | "remove old data folder" | Done 12-04: deleted (2.1 GB); summaries, logs and a SHA-256 of every file in `archive/data-receipts-2026-12-04/`; split and val defaults moved to data-t3; LEDGER updated |
| agy update (1.5.14 to 1.5.24) | "don't update agy yet" | Held |
| Catch-up page refresh (Woody example, statuses) | "ignore updating the catch-up page" | Dropped |
| Louis armour text (#22 follow-up): explained once in Louis's move list; each tick only `armour: on`, `off (attacking)` or `off (guard above 1)` | the owner, 12-04 (Hypermark): "do your original approach, not this one" | Done by Claude on `fix/open-21-25` (jev-harness `bd158fc`) |
| Delete `data-t1` (superseded by data-t3) | "delete data-t1" | Approved; council lf2-s14 reviewing first |
| Fold local-model-bench into neon-plan; drop its stale data, results and unused models; delete the GitHub repo | "yes do so"; "i'd remove any stale or old data i don't want to bloat the context"; "delete" | Approved; council lf2-s14 reviewing first |
| Merge `fix/open-21-25` into this run: merge, rebuild data from merged code, Neon checks, then the run (overrides lf2-s13's after-the-games order) | "i want them merged and going into the next run"; "agreed do tha" | Approved; council lf2-s14 reviewing first |
| Docs pruning so Quadrillion's agent reads a small current set | "i'm looking to continue this from quadrillion ... i don't want to bloat the context" | Proposal from council lf2-s14, owner approves before any cut |
| Louis armour explanation (#22, lf2-s14 D1): short tick stays; trim `transform`'s Fact School answer; add Fact School questions on the armour | "Teach it in Fact School" | Approved |
| lf2-s14 D2: lf2-s12 menu-text trim lands before data-t4; raise `Compiled.max_len` to about 2560 | "do all but don't run a laptop p90" | Approved; no laptop p90 run |
| Keep data-t3 until data-t4 is accepted (lf2-s14 D3) | the chair's default, both seats | Approved |
| History docs into `neon-plan/archive/` in git, out of the default reading set and the qualia packager | "neon-plan/archive in git (Recommended)"; Quadrillion = Qualia: "Yes, I meant Qualia" | Approved |
