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
| Touch-up data rebuilt | "you do that", "yes go" | Done: data-t3 (f1e575e); data-t2 deleted. Neon's check of data-t3: running |
| Bench scripts: keep 3, delete 73, guard, index | "agreed" | Done: bench b376e56, dd78df1 |
| Comments, step 1: comments that restate the code (~100) | (Neon's sweep, `archive/comment-sweep-2026-12-04/`) | Not started |
| Comments, step 2: measurements and px.js sources (~230) checked against LEDGER and the clash docs; the rest into a reference doc | "then review that reference doc remove anything that already exists in the code the the docs we created already" | Not started |
| Comments, step 3: strip every comment, parser-checked | (approved with the plan) | Not started |
| Who does the comment work | "neon alongside hydrogen subagents should do it after both of you agree" | Plan sent to Neon for agreement (12-04) |
| Stale comments the sweep confirmed (~68) | | Go with step 3 |
| Drex and relabelling removed; run label `drex` becomes `student` | "agreed" | Not started |
| Repos: harness public; neon-plan and local-model-bench private repos; `story` private folder | "agreed" | Not started |
| Push to GitHub, including the two private repos | "agreed" | Not started; after the split |
| `research/calc-vs-plain.html` committed | | Done |
| `data-t0.building` (a half build from before 12-04) | "no point in leaving it remove" | Done: deleted |
