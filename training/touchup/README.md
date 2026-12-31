# Touch-up: where we are, and what each file holds

Read this first, then only what the task needs.

- **Model that plays now:** `t9`, step 360 of the 12-19 training (`training/train/models/t9-step360-bf16`), looped (layers 9-17, K = 2).
- **Its data:** `training/data-t9` (2,502 training pairs, 357 checking pairs).
- **Phase (12-30):** the behaviour stage is in the pairs ("The behaviour stage of 12-30" in `rulings.md`); the full build is `training/data-t12`. One training on Qualia, then the
  model is downloaded and the job ends: the owner decides about games afterwards. A second training only for problems those games show. The training stops itself at
  step 200 when the habit exam or the price graph looks wrong. The first try did stop there (he waited at everything); the pair loss was repaired (`findings.md` F70).
- **The 12-30 model is not played** (the owner, 12-31: "the worst model version to date"; 0 of 7 won, `findings.md` F72): `training/train/models/t12-step200-bf16` (step 200 of 360 on `data-t12`, code `c0268dd`; `findings.md` F71). `compile_check.py` on
  400 val asks, 12-30: compiled 66.1 ms median (76.8 slowest tenth), plain 76.0; the top pick differs on 7, the largest probability change is 0.0154.

## Ground rules for this folder
- Every claim carries a check: a command, a run and tick, or a commit. "Probably" is not a finding ("i don't want probably i want you to
  check and come back (this is for everything moving forward)", b5304089).
- Explanations come with a real example from a game.
- Nothing is built, reverted or retrained without the owner's go.

## Files
- `behaviour-stage.md`: the start of the behaviour stage: what the owner sees, what we know, the causes. What was done about it: `rulings.md`.
- `../habit-exam/`: the questions that watch his habits (`build.mjs`), what the model that plays now does on them, and `ask.py` for any saved model.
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
