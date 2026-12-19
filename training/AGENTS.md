# training: start here

The student's data, training and plans. The harness that turns the game into asks is `..` (its own
`AGENTS.md`). Read in this order, and stop when you have what you need:

1. `touchup/README.md`: the one folder holding active context for the touch-up — indexes `touchup/plan.md`
   (hypotheses & open items), `touchup/findings.md` (verified findings & run baselines), `touchup/rulings.md`
   (standing owner rulings & ask house rules), and `touchup/infra.md` (model architecture, Qualia launch recipe,
   Capy/Weave, Instabox, disk state).
2. On demand only: `clashes/engine-proofs.md` before saying what happens in `px.js` (every quote `pxq.py`-verified);
   `reference/comment-facts.md` for undocumented `px.js`, OS/CDP/ffmpeg/CUDA quirks and empirical constants.

Everything under `archive/` is history: earlier plans, reviews, councils and fixed issues. Read it only when a live
doc cites it. Code facts live in the code; the docs cite `file:line` rather than copy it.

Layout: `train/` the trainer, launchers and sealed-file guard; `serve/` the local student server and its checks; `data-*/` data builds (gitignored); `factschool_gen.py`,
`build-flips*.mjs`, `build-data.sh` build the data.
`test-moments.jsonl` is a frozen input the retired `archive/build-counterfactuals.mjs` wrote once; since 12-19 (L25) nothing excludes its games any more: the 129 retired-test games are in train (`split-final.json` `moved_to_train`).

Rules: the sealed holdout is read once per locked model, never before; data builds are not run on the laptop's CPU
without the owner's go; `node check-docs.mjs` must report 0 missing cites before a commit that touches docs.

## Rules from past misses (the owner, 12-11: add each prevented failure as a rule)
1. This run gets everything that can be done now; a later run is only a touch-up for an obvious miss (`touchup/rulings.md`,
   "Touch-up scope"; we are now in that touch-up, so do not defer touch-up work to yet another run). No doc, brief or report defers work to "the next run".
2. HP and MP values in a pair come from real games and sit at least 5 HP / 25 MP from the line they test, on both
   sides, real or edited; the "works" side must make a real difference. No 150-vs-149 MP (the owner, 12-01,
   `c20dcd73:16763`), no heal at 499 of 500, no explosion at 41 HP (12-11). Every builder uses one shared check for it,
   and `check-data.py` fails a pair inside the margin.
3. Outcomes are looked up for the actual object, never its class: ice converts only the seven balls of B6 and stops
   with Firen's fireball (B7); the field sends most normal balls back but Deep's blast vanishes (F1). A grounded
   question names the object it means (12-11 Fact School miss).
4. A can't-work label rests on the game, not on our harness: if our executor carries the pick out a moment later
   (staggered, landing crouch) or our reflex makes it unnecessary (paid cancel), it is not a can't-work pair.
5. No teaching by absence: no family whose lesson becomes "never use move X". Where a move fails only in a narrow
   case (Inferno on an already-burning enemy), skip the case. A two-option pair needs its counterpart family
   (flip at the edge with the thrown fall), or it pushes one option down everywhere (12-05 `sonata_lift`: 99% stay_down).
6. Before removing an executor mechanism, measure the claim it rests on in saved games. The setup hold went on
   "an attack is pressed at once or never" (12-09); specials then started 9 of 92 (12-11).
7. A worker's brief restates the `touchup/rulings.md` rules and owner rulings that bind the files it touches.
8. Nothing disappears silently: a kept family with no pairs fails the build with per-stage counts; any validation,
   test or sealed game id anywhere in a training line fails it too (12-11).
9. A council brief quotes the owner's words, gives the recall command and the sessions that hold the rulings
   (`../AGENTS.md`, "Councils"), and asks the seats to search them.
10. Heavy jobs (a builder pass, a full replay, the data build) run up to three at once (owner 12-12: "do both"; builders
    measured at 0.3-0.4 GB each): take the first free of `~/.mngr/heavy.lock`, `heavy.lock-2`, `heavy.lock-3` with
    `mkdir`, write `<your session name> <date +%s>` into its `owner`, hold it only while the heavy command runs, and
    treat a slot as abandoned only when its time is over 3600 s old. `build-data.sh` runs its independent steps side
    by side (`JOBS`, default 3) and counts as one job.
