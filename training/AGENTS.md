# neon-plan: start here

The student's data, training and plans. The harness that turns the game into asks is `../jev-harness` (its own
`AGENTS.md`). Read in this order, and stop when you have what you need:

1. `LEDGER.md`: settled facts with a check each (the model, game rules, scores, the owner's rulings with receipts,
   where work runs, the house rules for what an ask may say).
2. `touchup-plan.md`: the current run, its decisions, its bar and its order of work.
3. `cleanup-1204.md`: every cleanup item the owner approved, with its status.
4. `council-research.md`: open research items (R1-R12) waiting on a council or the owner.
5. `clashes/open-issues.md`: open causes behind the owner's game notes; `clashes/engine-proofs.md` before saying what
   happens when two things meet.

Everything under `archive/` is history: earlier plans, reviews, councils and fixed issues. Read it only when a live
doc cites it. Code facts live in the code; the docs cite `file:line` rather than copy it.

Layout: `r4/` the trainer, launchers and sealed-file guard; `serve/` the local student server and its checks;
`qualia/` the packager for the Qualia context repo; `data-*/` data builds (gitignored); `factschool_gen.py`,
`build-flips*.mjs`, `rebuild-touchup.sh` build the data.
`counterfactuals-r4.jsonl` is a frozen input: the retired `archive/build-counterfactuals.mjs` wrote it once, and `build-flips*.mjs`, `make-split.mjs` and `r4/filter_r4b.py` still read it.

Rules: the sealed holdout is read once per locked model, never before; data builds are not run on the laptop's CPU
without the owner's go; `node check-docs.mjs` must report 0 missing cites before a commit that touches docs.
