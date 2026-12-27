# Infrastructure, model architecture and launch recipe (consolidated 12-13)

## Student model (`vela3-fast`, UltraBERT-380M)
- **24 layers: 16 local (128 tokens either side), 8 global (every 3rd).** Check: `attention_windows` is `[128, 128, None] x 8` and `rope_theta` is 10,000 local / 2,560,000 global in any `training/train/models/*/config.json`.
- **Input order and readout:** `[BOS] [Q] instructions [O] option ... [SEP_SCHEMA] [SEG_user] state [EOS]`. Each option is scored by `cosine(w_o(norm(H[O_i])) + w_q(norm(H[Q])), w_p(norm(mean state))) / tau + MLP(H[O_i])` (`training/train/vela3_encoder.py:128,203`). Comparing a number inside an option with a number in the state hundreds of tokens away relies on the 8 global layers.
- **Compiled padding:** `Compiled` in `training/serve/scripts/vela_server.py:20-50` rounds each ask up to a multiple of 128 tokens (up to 2,560, `max_rows=1`). Padding is masked and changes only speed, never the answer. The model's own blocked CUDA path (`modeling_ultrabert.py`, `BLOCK = 128`) starts at `BLOCKED_FROM = 4096`.
- **Looped serve cost (12-02 check, `archive/bench-results/compile-check-loop-1202.log`):** K = 2 (`layers 9-17`, 37 passes vs 28) adds about a third to latency (90.7 ms median, 123.3 ms p90 on 400 asks); compiled vs plain bf16 differed on 2 of 400 top picks (max prob diff 0.0092). First compile takes ~14 min.

## Qualia training launch and gotchas
- **Address:** `app.quadrillion.ai` (Qualia was renamed; the old `app.qualia.dev` login page is dead), workspace "LF2 student model training".
- **Before launching (`dacaaa54:426,1860,2365`):** check BOTH GPU credits and the agent's AI usage (if AI usage hits 0%, the workspace terminal still works by hand). Every GPU needs the owner's approval; remove the GPU from the compute panel as soon as the run ends (otherwise up to 15 idle minutes / ~1.3 credits are billed; outputs stay on shared storage).
- **What Qualia's agent gets (12-12):**
  - Public repo `ahmadghoniem/jev-lf2` cloned at the pinned commit given in the handoff (start at `training/AGENTS.md`; `lf2-qualia-context` is retired).
  - Direct workspace uploads (never temporary links, `dacaaa54:736`), neither containing a sealed holdout file:
    1. `data-<name>.tgz`: the upload set listed in `bundle.txt` (omit `bundle.txt`), extracted to `<work>/data` so `DATA=<work>/data/data-<name>`.
    2. `engine-tables.tgz`: generated `build/` frame tables (`scripts/build-move-tables.mjs`, gitignored), extracted into the clone root so engine tools work (training does not read them).
- **Launch command:**
  `DATA=<work>/data/data-<name> WORK=<work> SAVE_ROOT=<persistent dir> bash training/train/run.sh`
  Leave `SMOKE` and `CKPT` unset (any value enables them). `training/train/preflight.py` runs first and stops on a bad bundle; `--keep-evals` keeps every eval checkpoint (~1.45 GB each) so re-picking needs no retrain.
- **Fallback:** Colab (`colab` CLI); the last Colab launcher is in git history (`git show 3a1918e:training/r4/colab_touchup.sh`).
- **`agy` update held** (12-04: "don't update agy yet").
