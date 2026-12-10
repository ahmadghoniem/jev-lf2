# Looped layers for Vela 3: the evidence and what we found

The loop runs a block of middle layers (9-17) more than once, `h <- h + (G(h) - h) / K`, so the model reads the ask
longer with no new weights. The code is the recipe: `train/vela3_encoder.py` `_Loop`, `train/train.py --loop 9,17,2`
(one K drawn from {1, 2, 3} per step, `train.py:316`), served at K = 2 from the model's `config.json`.
The calculator half of this file went with the calc head (removed end to end 12-04).

## What we found
- Part 2 (12-02): plain-shown-loop, one K per step, 69.2% against plain-shown's 71.6% (`archive/part2-student-scores.md`).
- Touch-up (12-05): loop-head step 100 failed 60 of the 98 quiz rows, plain step 100 failed 64 (`engine-tools/local-results/
  cheap-check-*.json`): inside the noise.
- The owner's cheap test (12-05, `engine-tools/loop_k_check.py`, `engine-tools/local-results/loop-k-check.log`): the same
  loop-head run at 1, 2, 3 and 4 trips fails 61, 60, 59 and 61 of the 98 rows; 1 and 2 trips pick the same move on
  92 of 98. Each extra trip lowers the median confidence (0.84, 0.75, 0.56, 0.42) without changing the picks. So at
  this data size the extra trips buy nothing at play time. Whether training with the loop helped is a separate
  question that needs plain against loop on one recipe, two seeds each.

## Evidence (research pass of 11-29: web, Exa, X; receipts are links)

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
  at the multi-fact flip families and the held-out family (the round-7 student passed `louis_passive_armour`; the family is `louis_armour_hp`).

## Other sources read (less useful)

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
