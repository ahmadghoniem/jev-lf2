# LF2 student: context for Qualia

This repo is a trimmed copy of the LF2-Remastered workspace, made so the student's training and analysis can run on
Qualia without the game. It is rebuilt from the owner's laptop by `neon-plan/qualia/build-context.sh`; do not edit it
here, since the next rebuild overwrites it. `SOURCES.md` names the commits it was cut from.

## The project in short
A small bidirectional encoder (the "student", base `vllm-sr/vela3-fast` on Hugging Face, UltraBERT, ~380M) plays
Little Fighter 2 Remastered. Each game tick a harness turns the game into text: the state (both fighters, meters,
what each is doing) and a menu of our moves with their numbers (MP cost, damage, guard cost). The student scores the
menu options and the best one is played. It must answer within 100 ms on the owner's laptop (RTX 4050), which is why
the model stays small.

Training mixes four streams in every step:
- **Good-move rows** (`train.jsonl`, `rk = "pos"`): attacks that dealt enemy HP themselves.
- **Fact School** (`facts/`): questions about each fighter's moves and the game's rules.
- **Flips** (`flips-*-all.jsonl`): pairs where one detail of the state changes which move can work.
- **Consequence head** (`head-*.jsonl`, the `plain-head` arm only): a training-only head that predicts what each
  option leads to (meetings, block holds, contacts). It is removed from the served model.

## What is here
| Folder | Holds |
|---|---|
| `docs/` | The settled facts and plans; start with `docs/AGENTS.md`. Read in this order: `LEDGER.md` (the ask house rules at its end), `touchup-plan.md`, `cleanup-1204.md`, `council-research.md`, `clashes/open-issues.md`, `clashes/engine-proofs.md`, `reference/comment-facts.md`. Cites into `archive/` point at history kept on the laptop only |
| `game/src/` | The harness source: how the state and the menu text are written (`state/`, `executor/policies.mjs`), the move and frame data readers (`lf2data/`) |
| `game/build/` | The frame tables parsed from the game files (every fighter's frames, moves and objects); this is all of the game the code needs |
| `game/AGENTS.md` | The harness's own guide |
| `train/` | The trainer (`train_r4.py`), encoder (`vela3_encoder.py`), sealed-file guard (`sealed_lock.py` with `sealed_digests.txt`), bf16 export (`to_bf16.py`) and the launcher and setup (`colab_touchup.sh`, `colab_setup.sh`), which hold the exact flags of the current run |

The training data is not in this repo; it comes as a separate archive (`data-t5`, without the sealed holdout). data-t5
replaced data-t4 on 12-04 after the hit-credit fix (`docs/LEDGER.md`, "The outcome scorer's label").
The game itself, the recorded game logs and the sealed holdout stay on the laptop.

## Rules
- **The sealed holdout is never here.** `holdout.jsonl`, `holdout_prior.jsonl` and `head-holdout.jsonl` are read
  once per locked model, on the laptop. The trainer and launcher refuse to run if they find them. Select on val only.
- **Settings are locked at launch.** A resumed run keeps its step count and schedule; change settings only on a fresh
  run (`docs/council-research.md`, Neon's 12-04 step review).
- **What stays on the laptop:** data builds (they read the game logs, which also hold the holdout games), the one
  holdout read per locked model, the compile and speed check against the 100 ms bar, and the paired games against
  the current champion. A model trained here comes back for those.
- **Credits:** check the GPU price and the credits left before any run, and say what a run will cost first.
- The owner's rulings are quoted word for word in the docs; a ruling there outranks anything inferred here.

## The current run
`docs/touchup-plan.md` holds the run and its bar; `train/colab_touchup.sh` holds its exact flags (arms `plain` and
`plain-head`, 600 steps, eval and save every 100, head mix 2/1/5/8, checkpoint pick on the clash and multi-fact probe
files described in `docs/d9-probes.md`).

To run it here: put `qualia-data-data-t5.tgz` in a work folder, then
`WORK=<work folder> SAVE_ROOT=<persistent folder> SMOKE=1 bash train/colab_touchup.sh` (20 steps, stops at 10 and
resumes, exports bf16 and checks the served model has no head), then the same without `SMOKE=1` for the run. Saves go
to `$SAVE_ROOT/<build>-<manifest hash>/<smoke|run>/<arm>`; a rerun resumes from `resume.pt` there and refuses if any
setting or data file changed. Bring back `t-plain-bf16` and `t-plain-head-bf16` with their logs.
