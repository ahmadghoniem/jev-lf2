# Touch-up: where we are, and what each file holds

Read this first, then only what the task needs.

- **Model that plays now:** `t9`, step 360 of the 12-19 training (`training/train/models/t9-step360-bf16`), looped (layers 9-17, K = 2).
- **Its data:** `training/data-t9` (2,502 training pairs, 357 checking pairs).
- **Phase (12-27):** repairs to the training pairs are drafted. Next is the behaviour stage, then one full data build on the laptop, then one
  training and the new model's games. The build, the training and any games each wait for the owner's go.

- **Rolled back on 01-01 to `bd9dc9d` (12-28), the point before session 783cf9cd** (the owner, 780e92a0:215: "roll back to when this all started and then look at what we have").
  Everything that session made (12-30 and 12-31: code, lesson builders, trainer, findings F69 to F76, rulings) is parked on the branch `parked/behaviour-1230`, and its model `t12-step200-bf16`
  lost 7 of 7 games: don't play it. Never merge that branch: pieces come back one at a time, each on the owner's go. He is deciding on a board (`scratch/rollback-board/`).
  - His rulings of 12-30 and 12-31 still hold (no undrawn games, no automatic help, options before a fix): `git show parked/behaviour-1230:training/touchup/rulings.md`.
  - Facts checked there and not here, such as when Attack becomes the super punch: `findings.md` and `training/clashes/engine-proofs.md` on that branch.
  - Known faults that are back with the rollback: the "run in" line that makes him run away, and the leap hit times of Davis and Deep (24 and 18 ticks on the menu, really 7 and 5).

## Ground rules for this folder
- Every claim carries a check: a command, a run and tick, or a commit. "Probably" is not a finding ("i don't want probably i want you to
  check and come back (this is for everything moving forward)", b5304089).
- Explanations come with a real example from a game.
- Nothing is built, reverted or retrained without the owner's go.

## Files
- `behaviour-stage.md`: the start of the behaviour stage: what the owner sees, what we know, the causes.
- `rulings.md`: the owner's standing rulings, with quotes and receipts.
- `findings.md`: verified findings, each with its check. Older ones are one line here and in full in `../archive/docs/findings-archived.md`.
- `behaviours.md`: counts of the t9 model's odd habits.
- `infra.md`: the model's architecture and the Qualia launch recipe.
- `tools/`, `runs/`: scripts and run lists behind the older findings.
- `../clashes/engine-proofs.md`: read before saying what happens in `px.js` (every quote `pxq.py`-verified).
- `../reference/comment-facts.md`: `px.js`, OS, CDP and ffmpeg quirks, and where measured constants come from.
- `../archive/`: history. The 12-13 inquiry into the 12-12 model is in `../archive/docs/touchup-plan.md` and
  `../archive/docs/before-prune-1227-README.md`.

Two older harnesses are tags that never move (`harness-1205`, `harness-1212`): see `../../AGENTS.md`, "Branches".
