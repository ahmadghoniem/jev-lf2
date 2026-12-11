# The next run (2026-12-11)

The order of work, the recipe and the bar. The launcher `train/run.sh` and the trainer `train/train.py` hold every
flag; read them for numbers not given here. The rulings, with the owner's words, are in `LEDGER.md` ("Recipe after
council lf2-recipe", "Neon's plan", "Run length", "How Qualia went"). Founding intent (9e623e2a:281, 11-21): "it would
make decisions on its own, not that we would give it optimal answers".

## 1. Decisions
| Decision | Source |
|---|---|
| One looped arm from base `vela3-fast` (layers 9-17, random K in {1,2,3} per step, served at K = 2); no plain arm | owner 12-11 |
| No attack rows this run (`run.sh --skip-fight-rows`): the run trains Fact School and the can't-work pairs. This run gets everything that can be done now; a later run is only a touch-up for an obvious miss (attack rows if it plays passive, a plain model if the loop fails, a missed case, a bigger model) | council lf2-recipe; Neon's plan, owner 12-11 |
| Fact School: its fight facts (falling body, clashes, force field, holds, dizzy) are also asked on real train-split game states, answers from the engine (`factschool_gen.py`); one phase, 20 a step at 0.40 | owner 12-11 |
| Can't-work pairs, 16 a step at 0.5 (`train/select_flips.py` KEEP), including the lying/getting-up pairs with attacks put back on the menu; a kept family with no pairs in train or dev fails the build; family sizes by Seat B's tiers (council lf2-final-review round 3, D13) | owner 12-10/12-11 |
| 360 steps (about 3 passes over Fact School and the pairs, with an exposure check on both), warmup 20, cosine 1e-5 to a tenth, eval and save every 40, every eval checkpoint kept | owner 12-11 with the council (lf2-final-review round 3, D12) |
| Checkpoint pick: probe mean of the clash and multi-fact probes (`build-probes.mjs`) with a 0.05 tie band, ties on the can't-work family mean; step 0 (the untrained start) competes, and if it wins nothing is exported (`START_WON`). One eligibility rule: more than 15% ungraded probe picks. No other gates | council lf2-recipe; owner 12-11 |
| Data: one build named by date, from the merged code, `build-data.sh <name>`, same `split.json` as data-t5 | owner 12-10 |
| Where: a new Qualia workspace; Qualia clones a pinned commit of the public repo and gets one uploaded data archive (no holdout files); the sealed holdout never leaves this machine and is read once per locked model | owner 12-09, 12-11 |

## 2. The bar
- The run reports every eval: probes, Fact School test, val, and per can't-work family the pass rate and the mean
  probability left on the ruled-out options.
- Games: the picked checkpoint against step 0 served at the same loop depth (the start model is downloaded once, only
  if a trained checkpoint wins), 40 pairs CRAZY, one student served at a time (owner 12-05). Promoted if the paired net
  HP's lower 95% bound is above zero and it wins at least as many. Each game logs the telemetry (`src/telemetry/`).

## 3. Order
1. Data build on the laptop; `scripts/check-data.py` clean; `seal_build.py` writes the upload set (`bundle.txt`).
2. Final review council (`~/.mngr/council/lf2-final-review/`), on the frozen commit and build.
3. Qualia: check the GPU credits and the agent's AI usage; new workspace; upload the archive; its in-house audit of
   the data; the run (`run.sh`); remove the GPU as soon as it ends.
4. Download the picked checkpoint, `compile_check.py` on the build's val, the sealed holdout read once, the games.
