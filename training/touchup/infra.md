# Infrastructure, model architecture and launch recipe (consolidated 12-13)

## Student model (`vela3-fast`, UltraBERT-380M)
- **24 layers: 16 local (128 tokens either side), 8 global (every 3rd).** Check: `attention_windows` is `[128, 128, None] x 8` and `rope_theta` is 10,000 local / 2,560,000 global in any `training/train/models/*/config.json`.
- **Input order and readout:** `[BOS] [Q] instructions [O] option ... [SEP_SCHEMA] [SEG_user] state [EOS]`. Each option is scored by `cosine(w_o(norm(H[O_i])) + w_q(norm(H[Q])), w_p(norm(mean state))) / tau + MLP(H[O_i])` (`training/train/vela3_encoder.py:128,203`). Comparing a number inside an option with a number in the state hundreds of tokens away relies on the 8 global layers.
- **Compiled padding:** `Compiled` in `training/serve/scripts/vela_server.py:20-50` rounds each ask up to a multiple of 128 tokens (up to 2,560, `max_rows=1`). Padding is masked and changes only speed, never the answer. The model's own blocked CUDA path (`modeling_ultrabert.py`, `BLOCK = 128`) starts at `BLOCKED_FROM = 4096`.
- **Looped serve cost (12-02 check, `archive/bench-results/compile-check-loop-1202.log`):** K = 2 (`layers 9-17`, 37 passes vs 28) adds about a third to latency (90.7 ms median, 123.3 ms p90 on 400 asks); compiled vs plain bf16 differed on 2 of 400 top picks (max prob diff 0.0092). First compile takes ~14 min.

## Qualia training launch and gotchas
- **Before launching (`dacaaa54:426,1860,2365`):** check BOTH GPU credits and the agent's AI usage (if AI usage hits 0%, the workspace terminal still works by hand). Every GPU needs the owner's approval; remove the GPU from the compute panel as soon as the run ends (otherwise up to 15 idle minutes / ~1.3 credits are billed; outputs stay on shared storage).
- **What Qualia's agent gets (12-12):**
  - Public repo `ahmadghoniem/jev-lf2` cloned at the pinned commit given in the handoff (start at `training/AGENTS.md`; `lf2-qualia-context` is retired).
  - Direct workspace uploads (never temporary Instabox links, `dacaaa54:736`), neither containing a sealed holdout file:
    1. `data-<name>.tgz`: the upload set listed in `bundle.txt` (omit `bundle.txt`), extracted to `<work>/data` so `DATA=<work>/data/data-<name>`.
    2. `engine-tables.tgz`: generated `build/` frame tables (`scripts/build-move-tables.mjs`, gitignored), extracted into the clone root so engine tools work (training does not read them).
- **Launch command:**
  `DATA=<work>/data/data-<name> WORK=<work> SAVE_ROOT=<persistent dir> bash training/train/run.sh`
  Leave `SMOKE` and `CKPT` unset (any value enables them). `training/train/preflight.py` runs first and stops on a bad bundle; `--keep-evals` keeps every eval checkpoint (~1.45 GB each) so re-picking needs no retrain.
- **Fallback & archive:** Colab (`colab` CLI) is the fallback; last Colab retry launcher is in git history (`git show 3a1918e:training/r4/colab_touchup.sh`). Data-t8 eval checkpoints (all 10, bf16) live on Drive at `gdrive:lf2-models/data-t8-evals/`.

## Capy (`capy.ai`) and Weave (checked 12-13)
- **Capy Lite ($20/mo, renews 15th, next 2026-12-15):** $20 model credits, 30,000 machine minutes (Large = 4 CPU / 16 GB burns 4/min, ~125 h/period), 250 review credits, none rolling over. On 12-13: $10.12 credits left, 30,000 minutes unused. Linux VMs only (Ubuntu 24.04, no GPU, no Windows -> no game or training). Up to 128 GB awake (8 Large at once); 8 subagents per thread tree, nested 3 deep.
- **Capy API:** `capy` CLI (`capy dock`) only turns a computer into a runner. Start/read/message threads via `https://api.capy.ai/api/v1` (`POST /threads` takes `model` and `machineSize`; `GET /threads/{id}/messages`) with bearer token in `~/.config/capy/api-key` (minted 12-13, expires 2027-01-12).
- **Capy models:** connected Codex and SuperGrok seats run without credits. `deepseek/deepseek-v4.1-flash-1017` is $0.30 in / $1.20 out per 1M tokens (its free `-ads` twin works only from the web app in US/CA/UK/AU/NZ/IE). Weave is connected as a personal custom endpoint (12-13, owner: "agreed that's fine"), serving `auto` only.
- **Weave (`weave/auto` via pi, WeaverOS router):** Weave Max routes to open-source models only behind `auto`. Included six-hour, weekly and billing-period limits (12-13: 54%, 59%, 13% used; period resets in 19 days).

## Instabox and local heavy jobs
- **Instabox (11-26, `74038d82:208`):** heavy work (data builds, full-run scans, evals) runs on Instabox (`npx instabox@latest help`), not the laptop CPU without the owner's go. Boxes auto-pause/delete: copy outputs off before ending the session.
- **Heavy-job lock slots:** up to three local heavy jobs at once using `~/.mngr/heavy.lock`, `heavy.lock-2`, `heavy.lock-3` (see `training/AGENTS.md` rule 10).

## Laptop state on disk (checked 12-13)
- **Models (`training/train/models/`):** `t5-plain-bf16`, `t5-loop-head-bf16` (12-05), `t8-eval40-bf16`, `t8-eval160-bf16` (12-12).
- **Data bundles (`training/`):** `data-t5`, `data-t8` (sealed digests locked in `training/train/sealed_digests.txt`).
- **Held tool update:** `agy` update held (12-04: "don't update agy yet").

## Fast-cores setting and the student's answer time (12-23)

Same 300 saved asks, served alone with no game open, setting on, off, on, off (`scratch/fast-cores-test.mjs`): median
66.8 ms on, 70.8 off; slowest 10% 78.4 on, 83.1 off; all 1,200 picks the same. About 4 ms (6%), the same way in both
rounds. So the setting does not explain the drop from 92 ms (12-19/20 games) to about 65 ms; that cause is not traced,
and the effect with the game open is not measured. It stays on.
