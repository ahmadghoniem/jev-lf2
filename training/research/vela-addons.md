# Add-ons for Vela 3: looped layers and the calculator (evidence, fit, experiments)

**Status 2026-12-02:** the loop ran in part 2 as plain-shown-loop (one K drawn per step, no Brier: 69.2% against
plain-shown's 71.6%, `probes-r8/compare.md`), so it is not a verdict on the recipe below. The touch-up's looped student
follows the RELOAD evidence here; `touchup-plan.md` owns its executable recipe (`archive/docs/housekeeping-1202.md` E3); the calc head is retired. The experiments
below (r6C continuation, r7Y control, compile checks on a holdout file) are history: the control is plain-shown, and
compile checks read val. The held-out family r7 named is `louis_armour_hp` in the flip files.

Superseded 12-02 by the status above. Status (the owner, 2026-11-29): **deferred**. These experiments run after everything to do with pre-training the
model is finalized (the harness parts 1 and 3, then part 2's data round). Until then this file is reference for the
owner and the council. Vela stays the base; each add-on (a loop over middle layers, the calc head and its number
signal, and any later one) is tried on top of it and measured against plain Vela.

Sources: a research pass on 2026-11-29 (web, Exa, X search through rsrc, the owner's bookmarks). Receipts are a URL,
`file:line` or a recall `session:line`. UNVERIFIED marks what nobody checked. The useful material comes first; what
did not help is at the bottom.

## 1. The idea in one paragraph

A looped transformer runs some of its layers more than once on the same input, so the model "thinks longer" without
new weights. For Vela that means: run a block of middle layers 2-3 times before scoring the options. The extra passes
give each option's `[O]` vector more rounds of reading the state, which is where Vela compares numbers (MP against a
cost, a gap against a reach). The published evidence says this helps reasoning that chains several facts, not
knowledge, and that on a model like Vela it only helps once the model is **trained** with the loop.

## 2. Evidence that bears on Vela

Ordered by how close the setup is to Vela (an encoder that scores a fixed set of options).

| Work | Setup | Result | Link |
|---|---|---|---|
| **RELOAD** (Fraunhofer / EPFL, 2026-11-05) | Fine-tunes pretrained encoders with a damped loop over a middle block, `h <- h + (1/K)(G(h) - h)`, trained on K = 1..4 together (mean CE + 0.5 Brier over K). Test models include Von, a 395M ModernBERT decision encoder (not ours; same kind and size as Vela). Block: layers 9-17 of 28, three whole groups of two local layers and one global. | Longer reasoning than seen in training: Von 70.6 to 85.7. In distribution about +1 pp. Ettin-400M looped beats single-pass Ettin-1B. Four passes cost under 2x the time. Training-free loop: no gain on encoders. Looping a block works; each layer in place does not. Gated (ReZero) loops gain nothing even fully fine-tuned. A small logistic controller picking K per request keeps the gain at about 3/4 of the compute. | https://arxiv.org/abs/2611.07736 |
| **LEV** (Lehigh, 2026-10-14) | Decision model on looped-pretrained backbones, readout per loop step plus a stopper. | 2.6B: 63.2% at depth 1 to 76.2% at depth 4 on JevBench; the stopper saves 15-24% of compute for under 1 pt. Gated loops retrofitted into Qwen3.5-0.8B: under 0.5 pt (gates stayed near zero). | https://arxiv.org/abs/2610.20951 |
| **SanSi** (Minnesota NLP, 2026-10-10) | Frozen Ouro-1.4B, LoRA, one readout per loop, 8 loops. | 72.0% against 58.4% for a same-shape non-looped model; +15.1 on multi-step reasoning, +3.1 on classification. Adding a loop to plain SmolLM2: no gain. | https://arxiv.org/abs/2610.07730 |
| **Joey-1** (Baseten decision model, X post 2026-11-23) | Training-free loop of 4 layers. | 412 of 480 routing decisions against 365 plain; whole-model twice and averaged: 366. "Looped Joeys sometimes got more confident in wrong decisions." No CI. | https://x.com/johnsonshi86/status/2124766849057636802 |
| **GLiDE** (Fastino decision models, X post 2026-11-23) | "Rerunning existing middle layers ... without adding parameters or retraining", plus distillation. | #1 on the HF Decision Index. No CI. Also in the owner's bookmarks (v1.2). | https://x.com/george_onx/status/2124933267568857420 |
| **A negative replication** (@rapp_dore_, 2026-11-24) | Training-free loop on Qwen3-0.6B-Base, MMLU 5-shot, 14,042 paired questions. | Full-strength x4 at 12-15: -8.8. Damped x2 at 8-11: -1.20. Damped x2 at 12-15: within +/-0.5. **In bf16, 8.5% of questions ended in exact ties**; -1.20 became -0.68 in fp32. | https://x.com/rapp_dore_/status/2125369747625939397 |
| **Inkling 2 Mini** (Thinking Machines, 2026-11-20) | 26B, 24 layers, the middle 12 loop three times (pretrained looped). | Posts agree loops add reasoning, not knowledge: three passes take BrowseComp from 29 to 66 while SimpleQA barely moves; "passes 2 and 3 re-read the prompt". | https://x.com/thinkymachines/status/2123871643797995872, https://x.com/_mo_sn/status/2126758040292732981, https://x.com/dr_hb_ai/status/2127015832253567277 |

What this adds up to:
- **Helps a pretrained non-looped model:** a damped update over a mid-stack block, **trained** on several K at once.
- **Does not help:** gated / ReZero loops; training-free loops on encoders; retrofits without the damped rule.
- **Where gains go:** decisions that chain several facts; little to one-glance classification. For Vela that points
  at the multi-fact flip families and the held-out family (r7 passed `louis_passive_armour`; the family is `louis_armour_hp`).

## 3. Vela 3 facts that matter here

- **Backbone:** UltraBERT, 24 pre-norm layers, each `x + attn(norm(x))` then `+ mlp(norm(.))`
  (`r4/models/r7Y-bf16/modeling_ultrabert.py:330-348`): the form the damped loop assumes.
- **Attention pattern: 16 of the 24 layers are local, 8 are global** (not "18 of 24", LEDGER "student model"). The
  pattern is `[128, 128, global] x 8` (`config.json` `attention_windows`), so the global layers are 2, 5, 8, ..., 23.
  In a local layer a token sees only the 128 tokens to its left and the 128 to its right (the mask is
  `tril(128).triu(-128)`, `r4/models/r7Y-bf16/modeling_ultrabert.py:444`); in a global layer it sees the whole ask. Comparing an
  option's number with the state's, hundreds of tokens apart, rests on the 8 global layers, so a looped block must
  contain global layers.
- **Size:** about 380M parameters; hidden 1024, 8 heads of 128, MLP 3072, vocabulary 49,160 (`config.json`).
- **Against RELOAD's Von** (ModernBERT-large, 395M; layer facts from the ModernBERT config, UNVERIFIED here): 28
  layers, global every third from layer 0, and a local window of 128 in all (64 each side), half of Vela's reach.
  Von puts the question and context first and the options last, each option seeing only the prefix and itself;
  Vela puts the options first and the state last, everything seeing everything within the window. RELOAD's block
  9-17 is three whole local-local-global groups; on Vela the same rule gives 9-17 too (globals 11, 14, 17).
- **The layer loop is one plain `for`** over `self.layers` (`r4/models/r7Y-bf16/modeling_ultrabert.py:534-548`); a loop is a change to
  its index schedule.
- **Readout:** each option's `[O]` vector is scored against the mean of the state (`vela3_encoder.py:125-139`).
- **Training:** r7Y = r6C + 449 steps (1.27 epochs, lr 5e-6, head lr 1e-4), about 30 min logged
  (`r4/models/r7Y-bf16/log.jsonl`). GPU type not logged (UNVERIFIED).
- **Speed today:** 47.4 ms median, 57.5 ms slowest tenth, compiled, 400 asks
  (`archive/bench-results/compile-check-1127.log`). Budget: "comfortably under 80-100 ms" (`archive/docs/PLAN.md:111`).
  All latency figures below assume about 2 ms per layer call (estimate, not measured).

## 4. The plan (after pre-training is finalized)

### Step 0: build and check the loop code (almost free)
- In `vela3_encoder.py`, read an optional `config.decision["loop"] = {"start": a, "end": b, "k": K}`; wrap the layer
  loop to run prefix, block K times with `h = h + (1/K)*(G(h) - h)`, then suffix; add `--loop a,b,K` to
  `train_r4.py` (which has `--eval-only`). About 30 lines, no new weights.
- Check: K=1 reproduces today's logits exactly (max |delta logit| = 0).
- Run `--eval-only` on r7Y with blocks 12-14, 9-14, 9-17 at K=2 (and layer mode 12-15 for comparison). Expect no
  gain (RELOAD, @rapp_dore_); it proves the plumbing and gives a first latency reading.
- The server compiles the whole encoder (`vela_server.py:13-36`), so `Compiled` must see the wrapped module.

### Experiment 1: trained damped loop over a middle block (RELOAD recipe)
- **Block:** layers 9-14 (two whole groups) or 9-17 (three, RELOAD's choice). K drawn from {1, 2, 3} each step (about
  1.3x cost; RELOAD's all-K loss is about 4x); K=1 stays in the mix so one-pass answers stay usable. Serve at K=2, or
  3 if latency allows.
- **Run as an r7-style continuation of r6C** with `--calc` and `--loop` added and nothing else. **r7Y is the matched
  control**: same base, data, seed and steps. That is the equal-training comparison the calc head never got.
- **Files:** `vela3_encoder.py` (`DecisionEncoder.hidden` plus the wrapper), `train_r4.py` (`--loop`, K sampling),
  `colab_r7.sh` (one more arm), `vela_server.py` (`Compiled` needs one fixed K per graph).
- **Cost:** about 40-45 min on Colab. Estimated latency:

  | Block | K=2 | K=3 |
  |---|---|---|
  | 9-14 (6 layers) | about 59 ms | about 71 ms |
  | 9-17 (9 layers) | about 65 ms | about 83 ms, at the edge of the budget |

- **Risk:** in-distribution gains in RELOAD (about +1 pp) are below Vela's noise floor; it could disturb what r6C
  learned (the r7Y control shows that).

### Experiment 2: choose the number of passes per ask (only if 1 shows a gain)
- Fit RELOAD's per-K logistic regression on prefix features (means of `h_0` over state tokens and `[O]` markers, log
  length, option count; PCA to 64) on the dev split; the server then runs the chosen K per ask. LEV's stopper is an
  alternative that needs no labels.
- **Cost:** minutes on CPU. But compile warm-up grows by one set of shapes per K (about 2-3x the 9 minutes the first
  time) unless prefix, block and suffix compile as separate graphs, which needs a change to `Compiled`.
- **Risk:** the operating point depends on how it is selected (Aston, https://arxiv.org/abs/2611.02333); fix the
  accuracy-loss budget (for example 0.5 pp good-move top pick) on dev before fitting.

### Experiment 3: a stronger number signal for the calc head
- Today the calc head feeds three harness-computed numbers (mp, hp, gap) through tanh scales
  (`vela3_encoder.py:12-32`); it was not better than plain at round 6.
- (a) Keep the head and add a small auxiliary loss: a linear probe on each `[O]` hidden state predicts the sign of
  each calc value (affordable, in range, below the HP limit). A probe loss like this gave +3.22% in EACL 2026
  (https://doi.org/10.18653/v1/2026.eacl-short.47). Nothing changes at inference.
- (b) Variant: swap the tanh scales for a sign plus an exact binary or Fourier code of the value (BitTokens,
  https://arxiv.org/abs/2510.06824, found exact bit codes beat xVal-style scales for comparisons).
- **Needs first:** a plain model trained on the r7 recipe (does not exist yet). That run also settles the council's
  open calc-against-plain question (lf2-s3 Q1).

### Experiment 4: the loop and the calc head together (only if Experiment 1 gains)
- The calc head hands the model three numbers (MP, HP, gap) but was not better than plain at equal training; the loop
  gives more steps for combining facts. Together the loop might be what lets the model use those numbers. Hypothesis,
  untested anywhere.
- **Arms on the same r7 recipe, base, data, seed and steps:** plain, loop, calc plus loop. Calc alone is already
  measured against plain (lf2-s3 Q1), so it is not rerun unless the recipe changes.
- **Measured more thoroughly than the calc model was** (the owner, 2026-11-30): the paired held-out bar of the section
  below, per fact family, plus the rate of picks the MP can't pay for, both on the held-out set and in the matched
  games; the calc model's "0 unaffordable picks" was never compared against a plain model trained the same way.

### Measuring every experiment against plain Vela
1. From `log.jsonl`, side by side with r7Y: S on `rel_pass` (`train_r4.py:472`) and recomputed on the old `pass`
   (same 0.4/0.3/0.3 weights; both are logged per family, `train_r4.py:426-452`); fact pass per family with the
   `state_only` split; good-move top pick, holdout top1, Fact School test top1, the held-out family.
2. Noise floor: top1 on `val_pos` (n=959) has a standard error of about 1.6 pp; one pair moves a flip family 1.7-2.5
   pp. Set a paired bar before the run (for example holdout top1 up 1.5 pp or more with a paired bootstrap CI above
   0, and no family's `state_only` pass down by more than one pair). Recheck any gain under 1-2 pp in fp32, since
   evals run under bf16 autocast (`vela3_encoder.py:154`). A second seed of both arms is the clean check.
3. Speed: `scripts/compile_check.py <model> .../holdout.jsonl 400` against 47.4 / 57.5 ms.
4. 20 CRAZY games on the `r7Y-1126` matchups (r7Y went 13-7), server started with `--bf16 --compile` (CLAUDE.md).

## 5. Questions for the council

1. Block 9-14 or 9-17, and K=2 or 3, given the 80-100 ms budget?
2. Is the r7Y control fair enough, or does experiment 1 need a second seed of both arms before games?
3. Should the plain-on-r7-recipe run (needed by experiment 3 and lf2-s3 Q1) come before experiment 1?
4. Which flip families are the "multi-fact" ones where a loop should show first?

---

## Less useful: kept for reference

### The owner's two links (training-free, decoder models)
Both re-run 4 middle layers of a frozen decoder twice with half-size steps, no training, fixed 2 passes. They come
from *Training-Free Looped Transformers* (UT Austin, https://arxiv.org/abs/2605.23872), which frames a pre-norm block
as one Euler step and re-runs it as K damped sub-steps. RELOAD found that training-free version gives nothing on
encoders, so these mostly matter as the origin of the damped rule.
- **vaultpls/LFM3-1.7B-Looped** (https://huggingface.co/vaultpls/LFM3-1.7B-Looped): LFM3-1.7B, layers 8-11 run twice
  as a block, baked into a 28-layer checkpoint (1.73B to 1.97B stored). ARC-Easy 5-shot 60.8 to 69.2, 0-shot +2.5,
  ARC-Challenge 5-shot +4.1, WinoGrande +2.7, HellaSwag +0.7, BoolQ -0.6 (n.s.); decode about 11% slower. The card's
  "repository README" with negative results is not linked (UNVERIFIED).
- **burtenshaw/qwen-arc-loop** (https://huggingface.co/buckets/burtenshaw/qwen-arc-loop/tree/eval): Qwen3-0.6B-Base,
  each of layers 12-15 twice in place. ARC-Easy 58.00 to 61.15 (paired CI +2.23 to +4.08); ARC-Challenge 38.65 to
  39.85 (CI crosses 0); a heavy-ball variant gave nothing. Files in `C:/tmp/dl-arcloop-1129/`.

### Other X posts (architecture news, no direct use yet)
- NVIDIA Dory1.0-4B: input block, 40-layer recurrent block (1-4 loops), output block; SWE-bench Verified 50.3 / 59.5 /
  61.8 at 1 / 2 / 4 loops (https://x.com/noahatwhere/status/2121779062016446910).
- ByteDance Mixture-of-Loops attention (arXiv 2611.34923): earlier loops read through KV-cache reuse; 1.7x training
  token efficiency at 700M (https://x.com/askalphaxiv/status/2126540399175184872).
- Loopback Transformer (https://x.com/HuggingPapers/status/2124415474590953662); looped causal encoder-decoders
  (https://x.com/askalphaxiv/status/2124696940713476302); "looped transformers are a laptop architecture"
  (https://x.com/zhengyaojiang/status/2124292767274713218); Energy-Based Reasoners
  (https://x.com/AlexiGlad/status/2122810849257574571); recAMPLIFY, a weight-tied encoder protein LM
  (https://x.com/BiologyAIDaily/status/2112532692675985871); an explainer blog linked by @lvwerra
  (https://huggingface.co/spaces/dlouapre/looped-transformers).

### Other literature (needs pretraining, or tested far from Vela's setup)
- Retrofitted recurrence, COLM 2026 (https://arxiv.org/abs/2511.07384): needs about 50B tokens.
- Retrofitting recurrent depth (https://arxiv.org/abs/2608.11233): a 6M LoRA retrofit on Qwen2.5-0.5B matches a 180M
  full one.
- LoopRes (https://arxiv.org/abs/2611.31094): looped layers attend to earlier loops; tested on decoder math/code SFT.
  Worth a look after experiment 1 if it works.
- Learning from Recurrence (https://arxiv.org/abs/2611.33468), UpLoop (https://arxiv.org/abs/2610.41720), ARLoop
  (https://arxiv.org/abs/2611.05234), Ouro / LoopLM (https://arxiv.org/abs/2510.25741), Huginn-3.5B
  (https://arxiv.org/abs/2502.05171), Saunshi et al. latent thoughts (https://arxiv.org/abs/2502.17416),
  Mixture-of-Recursions (https://arxiv.org/abs/2507.10524), TRM (https://arxiv.org/abs/2510.04871): pretraining from
  scratch or a new backbone, which would replace Vela as the base.
- Number encodings besides BitTokens: FoNE (ICLR 2026), value-aware prefix tokens (https://arxiv.org/abs/2601.09706).

### Bookmarks
- Synced 11-29 with Xtract (`node bin/xtract.mjs sync --yes`, main account, `~/.xtract`): 37 new, 934 total; a second
  run found nothing new. A scan of all 934 (text, quoted posts, article titles, links) found no looped-model post. The
  owner says one exists, so it may be image- or video-only, or the wording differs: **to add once the owner points
  to it.** Nearest hits: GLiClass v4 (latent reasoning in a decision model,
  https://x.com/knowledgator/status/2111119574317826489) and GLiDE v1.2
  (https://x.com/fastinoAI/status/2113661948596310451).

### Process notes
- rsrc runs on Python 3.13 since 11-29 (its venv in `C:/tmp/rs-review/src/.venv` was rebuilt with uv from the
  installed 3.13; the bridge `C:/tmp/rs-bridge/rsrc-alt.mjs` is unchanged and works). The owner's rule: use the
  installed newer Python, don't install older versions for a project.
- X search ran on the alt account's saved session (`C:/tmp/xalt`), one search about every 20 s; raw results in
  `C:/tmp/xs-1129b/`.
