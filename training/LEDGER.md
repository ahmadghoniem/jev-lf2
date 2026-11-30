# Settled facts (the ones we kept re-deriving from transcripts)

Each entry: the fact, and how to check it. A check is a command, a file:line, or a transcript receipt
(`<session>:<line>`, open with `python "<recall.py>" show <session> --line <line>`, recall.py in the kit:recall skill).
If a check stops holding, fix or delete the entry the same day. Game and harness mechanics from the owner's notes are
in `clashes/open-issues.md`; what happens when two things meet (balls, arrows, fists, the field), each rule with a px.js
check, in `clashes/engine-proofs.md`; the ask rules in `PLAN.md` section 1.

**Order of proof (the owner, 2026-11-26):** the game code and data first, then game logs (they are sampled out of step
with the game's tick, so one-tick details can be off), then transcripts, which can be wrong. An entry that rests only
on a transcript says so.

**Words:** "piercing ball" is state 3006 (Henry's super arrow, John's biscuit); "ball-breaker" is 3005 (the blastpush
wind). The owner has used "ball-breaker" for the super arrow (11-25); read it as piercing. Henry's plain arrow and
Rudolf's star are thrown weapons (type 1), not balls (`clashes/engine-proofs.md`, Words).

## The student model (vela3-fast, UltraBERT-380M backbone)

- **24 layers; 16 see only 128 tokens either side, 8 (every third) see the whole ask.** Not "18 of 24".
  Check: `config.json` of any model in `r4/models/*/`: `attention_windows` is `[128, 128, None] x 8`; `rope_theta`
  10,000 local, 2,560,000 global. Neon raised it on 11-21 (`neon-review-2026-11-21.md:170`); argon confirmed
  (`argon/argon-pass1-writeup.md:16`); not acted on until 11-25 (31baf90f:926).
- **Options come first, the state last, and each option is scored against one average of the whole state.** Input:
  `[BOS] [Q] instructions [O] option ... [SEP_SCHEMA] [SEG_user] state [EOS]`; readout: cosine of the option's `[O]`
  vector (plus the `[Q]` vector) with the mean over the state's tokens, plus an MLP on `[O]`
  (`r4/models/r7Y-bf16/vela3_encoder.py:12-15`: `cosine(w_o(norm(H[O_i])) + w_q(norm(H[Q])), w_p(norm(mean H over
  [SEG_user] .. state))) / tau + MLP(H[O_i])`). So
  comparing "MP cost 200" in an option with "mp: 165" in the state, hundreds of tokens apart, rests on the 8 global
  layers. This is why sentences that put both numbers inside the option ("MP cost 200. MP you have 165.") help.
- **Inputs are padded to a multiple of 128 tokens only on the compiled server path, and the calc models don't use
  it.** In `local-model-bench/scripts/vela_server.py`, the `Compiled` wrapper (`--compile`) rounds each ask up to a
  multiple of 128 (`W = -(-w // self.bucket) * self.bucket`). But a calc model (r6C, r7Y) is left uncompiled: "--compile
  is off for a calc model", lines 203-205. So r7Y's asks run at their own length. The padding is masked and doesn't
  change the answer. The model itself pads to 128-token blocks only on its blocked path, for inputs of 4096 tokens or
  more on CUDA (`modeling_ultrabert.py` `BLOCK = 128`, `BLOCKED_FROM = 4096`). (Corrected 11-26 from the code: the
  11-08 transcript, 34f543d3:4747, described the compiled path, which r5-era models used.)
  **What it means (the owner asked, 11-27):** neither good nor bad for the answers, since padding is masked. It is
  only speed: the compiled path is the faster one, and a calc model loses it because the calc head feeds the encoder
  `inputs_embeds`, which the `Compiled` wrapper did not take.
  **Fixed 11-27 (the owner: "we should get the speed"):** `Compiled` now takes embeddings for a calc model
  (`embeds=True`). On r7Y, 400 held-out asks one at a time: median 47.4 ms compiled against 58.2 plain, slowest tenth
  57.5 against 71.4, top pick changed on 2 of 400, largest probability change 0.018, warm-up 553 s the first time
  (`local-model-bench/scripts/compile_check.py`, `results/compile-check-1127.log`). Also found: the r7Y games ran
  without `--bf16 --compile` at all (`jev-harness/scratch/r7-games.sh`, now fixed). The rule for any new model is in
  `C:/LF2-Remastered/CLAUDE.md`.
- **Decision-model design notes (CLEF's head, Jev's backbone, the Decision Index), 11-27:** `decision-models-notes.md`.
  Main point: CLEF never averages the state into one vector; each option attends over every token. Our r4B lookup
  was a much smaller version, so its null result does not rule the design out.
- **The per-option lookup head (round 4) bought nothing and was dropped:** r4A (none) and r4B (lookup) matched on
  counterfactuals 212/89/134 against 208/89/137 and replay 150/456 against 154/456 (`reviews/council-r4.md:97-99`).
  r4B and r4C have `"lookup": true` in `config.json`; r5E onward do not.
- **The calc head (round 6):** per option, `mp` (MP you have minus cost), `hp` (HP limit minus your HP), `gap`
  (distance minus dead zone), each as sign/zero bits plus tanh scales, added to the `[O]` embedding and the logit
  (`vela3_encoder.py`, CALC_KEYS; harness `student.mjs` `calcFor`). r6C and r7Y have `"calc": true` in `config.json` `decision`.

## Results so far

| Model | Selection score S | Fact pass (trained families) | Good-move top pick | Check |
|---|---|---|---|---|
| r5E | 0.838 | 91.9% | 54.1% | `r4/models/r5E-bf16/log.jsonl`, best `S` |
| r6C (calc) | 0.830 | 90.1% | 53.5% | same, r6C |
| r6S (said) | 0.842 | 93.3% | 54.0% | same, r6S |
| r7Y (r6C + 450 steps, Fact School full weight) | 0.870 | 100% | 56.5% | same, r7Y; recipe `r4/colab_r7.sh` |

r7Y's S and fact pass are not on the same scale as the rows above: round 7 switched the selection score's fact pass
from `pass` (bad-half probability lower by more than 0.05) to `rel_pass` (at most half the good-half probability),
`r4/train_r4.py:478-480,524-525`. On the old `pass`, r7Y's families range from 0.225 (ball_overlap_miss) to 1.0
(`r4/models/r7Y-bf16/log.jsonl`, last `eval_flips`); Seat B of council lf2-s3 round 4 put the mean at 85.2% (S 0.825).
Only the good-move column compares directly. The calc head was not better than said or plain Vela at round 6, and no
plain model has had the r7 recipe, so its effect at r7 scale is unknown (lf2-s3 round 4, Q1).

The good-move column above is `val_pos_top1` at the selected step; the 54.9% / 55.3% quoted on 11-25 for r6C / r6S
were on all 2,699 practice rows (31baf90f:224).

CRAZY games (count wins with `outcome` in each run's `manifest.json` by `label`):

| Model / arm | Record | Runs |
|---|---|---|
| r7Y | 13-7 (65%) | label `r7Y-1126`, 2026-11-25T22-21 to 22-53 |
| r7Y + setup hold (`f5fb099`) | 9-5 after 14 of 20 | label `r7Y-hold-1126`; the same 14 in `r7Y-1126`: 8-6 |
| elephant (Baseten 9B teacher), two nights of 10 | 11-9 (55%) | `local-model-bench/results/morning-1119.md:11` |
| old students Fx / FxC | 7-13 / 8-12 | `local-model-bench/results/morning-1119.md:9-26` |

Matchups differ between these rows except the two r7Y rows.

## The owner's rules on what the ask may say

- No answers handed over: "we shouldn't make it plain obvious in the desc of the attack type as we did before"
  (ef13f71e:11504, 2026-10-31). Neon's line (11-21, `neon-review-2026-11-21.md` Q3, lines 124-135): raw state and game
  rules are fine; advice and worked-out verdicts are not. House rules: `PLAN.md` section 1.
- A calculator is welcome: "a calculator in the model hand's is better than working those numbers out from the
  tokens" (31baf90f:928, 2026-11-25); first asked for on 11-03 (65a5618e:2364, the qwenputer link).
- No reflex or fixed rule in place of a model decision except as a last resort (7fc923f6:502, 2026-11-25).

## Where work runs

- **2026-11-26, the owner:** heavy work (data builds, scans of every run, evals) goes to an instabox. The pause on games
  that day was lifted on 11-27 ("remove that rule we can run games"). Use the instabox (`instabox` CLI, signed in; `npx instabox@latest help`). Data builds have run
  there since 11-24 (`data-r6-calc/build-info.json`: `"built_on":"instabox-lf2-r6, node v22.23.3"`). Boxes delete or pause themselves:
  copy results off before the session ends (74038d82:208).
- **r6C's weights deleted 12-01** (the owner: "agreed we remove it"; it was only r7Y's starting point, and r7Y has its
  own full weights). Its code, configs and logs stay in `r4/models/r6C-bf16/`. r7Y is now the only model with weights.
- **Model weights on the laptop (11-27, the owner: delete old models):** only r7Y (played) and r6C (r7Y's base) keep
  `model.safetensors` in `r4/models/`. r4A-D, r5E and r6S, and `local-model-bench`'s drex-student Fx, FxC and F0 (archive),
  kept their code, configs and training logs, but not their weights (about 6.6 GB freed). Results stay in the tables
  above. The old student data `local-model-bench/data/drex-1111`, `drex-1111-s1` and `drex-F0` (411 MB) went too. The
  owner is not sure about the other data builds (`data-r4`, `data-r5`, `data-r6-said`, `data/train.jsonl`), so they stay.
- Training runs on Colab (`colab` CLI). An A100 is often unavailable; `r4/colab_r7.sh` shows the retry loop and the
  Drive copy. Models are kept in `MyDrive/lf2-r7/` and `r4/models/`.
- The laptop's C: drive had about 2.7 GB free on 11-26, so no game videos were recorded (31baf90f:1991).
