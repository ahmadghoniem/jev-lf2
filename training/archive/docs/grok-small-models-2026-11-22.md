**Short answer:** the closest match to a local “System One” move picker is **Liquid AI’s open d1 decision models**, which already return a probability for each named option in one pass. For this laptop, **d1-2B** is the strongest decision-shaped pick, and **LFM2.5-Encoder-350M** is the safest speed match to the current 380M encoder. **Bonsai** is PrismML’s 1-bit / ternary compression of Qwen models, not a separate fighting-game lab.

I did not create or change any files. I did not run these models on an RTX 4050. Every speed number is either **measured** (with source) or **estimated**.

---

## What the job actually needs

The game asks for a **menu of 8–12 named moves**, a **probability for each**, and **no long written reasoning**. That is a **classifier / scorer**, not a chatbot.

A text-writing model still has to **read** ~1,000 tokens, then **write** an answer. Writing even a short JSON list often costs more time than the read. A decision model or an encoder with a small “move head” does the read once and **writes nothing**. That is why Liquid’s d1 line is a better shape for this bot than Qwen/Gemma chat models of the same size.

The current **vela3-fast 380M encoder at ~55 ms** on this laptop is the real speed bar. Anything that needs **~100 ms** at ~1,000 input tokens is already tight.

---

## 1. Candidate models (0.3B–about 4B, 2026)

| Model | Maker | Size | Architecture (plain words) | Released | Licence | Context | Link |
|---|---|---|---|---|---|---|---|
| **LFM2.5-Encoder-230M** | Liquid AI | **229.7M** (measured, model card) | Bidirectional **encoder** on Liquid’s hybrid backbone (short convolutions + attention). Built to be fine-tuned as a classifier. | **28 Jul 2026** | LFM Open License v1.0 (free commercial use **until $10M yearly revenue**) | **8,192** tokens | [HF](https://huggingface.co/LiquidAI/LFM2.5-Encoder-230M), [blog](https://www.liquid.ai/blog/lfm2-5-encoders) |
| **LFM2.5-Encoder-350M** | Liquid AI | **354.5M** | Same encoder family, slightly larger | **28 Jul 2026** | same | **8,192** | [HF](https://huggingface.co/LiquidAI/LFM2.5-Encoder-350M) |
| **LFM2.5-350M** | Liquid AI | **~350M** | Tiny **text-writing** hybrid (convolutions + attention) | **31 Mar 2026** | same | **32K** | [blog](https://www.liquid.ai/blog/lfm2-5-350m-no-size-left-behind) |
| **d1-omni-600M** | Liquid AI | **587M** | **Decision model** on the 350M encoder, plus vision/audio adapters. Returns probabilities, **zero written tokens**. | **7 Oct 2026** | same | encoder-scale (built on 8K encoder; card details vary) | [HF](https://huggingface.co/LiquidAI/d1-omni-600M), [blog](https://www.liquid.ai/blog/d1-open) |
| **MiniCPM5-1B** | OpenBMB | **1.08B** (679M without word tables) | Ordinary Llama-style **decoder** (writes text). Think/no-think switch. | **May 2026** | **Apache 2.0** | **131K** | [HF](https://huggingface.co/openbmb/MiniCPM5-1B) |
| **LFM3-1.7B** | Liquid AI | **1.73B** | **Tri-hybrid decoder**: 13 convolution layers, 5 sliding-window attention, 6 full attention. Fast on phones/laptops. | **27 Oct 2026** | LFM Open License v1.0 | **256K** | [HF](https://huggingface.co/LiquidAI/LFM3-1.7B), [blog](https://www.liquid.ai/blog/lfm3) |
| **Ternary Bonsai 2 2B** | **PrismML** (Caltech-origin lab; **not** Liquid) | **~1.88B** language weights, ternary {−1,0,+1} | Compressed **Qwen3.5-2B**. Same architecture, much smaller file. | **15 Oct 2026** | **Apache 2.0** | **262K** | [PrismML post](https://prismml.com/news/bonsai-2-family), [GGUF](https://huggingface.co/prism-ml/Ternary-Bonsai-2-2B-gguf) |
| **d1-2B** | Liquid AI | **1.92B** | **Decision model** on LFM3-VL-2B. Named options → probabilities in **one pass**. Liquid tags this **system-one**. | **24–27 Oct 2026** (HF / LFM3 launch) | LFM Open License v1.0 | **128K** | [HF](https://huggingface.co/LiquidAI/d1-2B) |
| **Qwen3.5-0.8B** | Alibaba (Qwen) | **0.8B** | Hybrid **Gated DeltaNet + attention**, vision-capable, Apache | **2 Mar 2026** | **Apache 2.0** | **262K** | [Qwen announcement](https://x.com/Alibaba_Qwen/status/2028460046510965160) |
| **Qwen3.5-2B** | Alibaba | **~2.3B** | Same family, stronger | **2 Mar 2026** | **Apache 2.0** | **262K** | same |
| **Gemma 4 E2B** | Google DeepMind | **2.3B effective / 5.1B with embeddings** | Hybrid sliding-window + full attention; text/image/audio in | **Apr 2026** (card **2 Apr 2026**) | **Apache 2.0** | **128K** | [google/gemma-4-E2B-it](https://huggingface.co/google/gemma-4-E2B-it) |
| **Ternary Bonsai 2 4B** | PrismML | **~4.21B** ternary | Compressed Qwen3.5-4B | **15 Oct 2026** | **Apache 2.0** | **262K** | [GGUF](https://huggingface.co/prism-ml/Ternary-Bonsai-2-4B-gguf) |

**Bonsai, identified:** PrismML. They take existing Qwen models and store almost every weight as **−1, 0, or +1** (ternary, about 1.6 bits) or **−1 / +1** (1-bit). Bonsai 2 2B/4B/9B launched **15 Oct 2026**; Bonsai 2 27B in **Sep 2026**. The 27B ternary file is **~5.9 GB**, which is the whole 6 GB card with almost no room left for working memory, so it is a poor fit here.

**Also noted, not in the table:** IBM **Granite 4.2 3B** (25 Aug 2026, Apache 2.0) thinks in `<think>` tags by default, which fights the “no long reasoning” rule. Hosted **d1.2 / d1.2-ultra** (16 Nov 2026) are **API-only**; weights are not public.

---

## 2. Speed and whether it fits 6 GB

**How to read this:** “Fits” means the **weights** plus a short ~1,000-token working buffer. Prefill = time to **read** the fight. Decode = time to **write** words. This bot wants prefill + a tiny head, **not** a paragraph of thoughts.

**Measured on other machines (not your 4050):**

- **d1-3B** (older 3.12B decision model, same job shape as d1-2B), **one short question**, bf16: **8 ms on RTX 4090**, **50 ms on Jetson Orin Nano**, **26 ms on Jetson AGX Orin**, **102 ms for a 3,400-token state on RTX 4090**. Source: [Liquid open-d1 blog](https://www.liquid.ai/blog/d1-open) and [d1-3B card](https://huggingface.co/LiquidAI/d1-3B).
- **d1-2B**, **5,000-token state**, bf16 after compile: **52 ms on H100**, **753 ms on Apple M5 Pro**. Short question: **5.7 ms H100**, **18.6 ms M5 Pro**. Source: [d1-2B card](https://huggingface.co/LiquidAI/d1-2B).
- Community (Nov 2026): **d1-2B ~86 ms on AMD Radeon 8060S** (input length not stated) ([X, @jetha, 19 Nov](https://x.com/jetha/status/2123421251939254759)); **~66–67 ms on M5 Max** ([X, @ivanfioravanti, 16 Nov](https://x.com/ivanfioravanti/status/)).
- **LFM3-1.7B** Q4, llama.cpp, **32K context allocated**, **prefill tok/s**: **3,771** on Ryzen AI Max+ 395 iGPU, **8,028** on M5 Max, **1,061** on iPhone 17 Pro. Source: Liquid’s LFM3 card / [secondary write-up of that table](https://www.bestfreewebresources.com/lfm3-local-guide). That means **reading 1,000 tokens** is about **265 ms** on that Ryzen iGPU (**measured prefill rate**, not your GPU).
- **LFM2.5-350M** Q4: **5,300 prefill tok/s** on Galaxy S25 Ultra GPU (**measured**, Liquid 350M blog) → **~190 ms** to read 1,000 tokens **on that phone GPU**.
- **LFM2.5-Encoder-230M**: **~28 s per pass at 8,192 tokens on CPU** vs ~90 s for ModernBERT (**measured**, Liquid encoder blog). **No published 1,000-token GPU millisecond number.**
- **Bonsai 2 4B**: a reviewer said **~1 GB VRAM** and “runs very fast” with a speed chart ([X, @net_termina, 16 Oct 2026](https://x.com/net_termina/status/2111121942136643844)). Chart numbers were in images; I did not extract tok/s from them.

**Estimated on RTX 4050 Laptop 6 GB** (bandwidth ~192 GB/s, similar ballpark to Jetson AGX Orin 64 GB at 204 GB/s). Scaling from Liquid’s **d1-3B 3.4K-token 560 ms on AGX Orin** and **102 ms on 4090**:

| Model | Fits 6 GB? | One pass over ~1,000 tokens on this laptop |
|---|---|---|
| Encoder 230M / 350M | **Yes in bf16** (~0.5–0.8 GB weights) | **Estimated 25–70 ms**. Current 380M encoder is **~55 ms measured on this machine**, so this size class is the only one with a local anchor. |
| d1-omni-600M | **Yes in bf16** | **Estimated 40–90 ms** text-only. **Not measured** on NVIDIA laptops. |
| LFM2.5-350M (writer) | **Yes in bf16** | Read: **estimated 20–60 ms**. If it then **writes** 8–20 tokens: **add ~30–80 ms**. Total often **60–140 ms**. |
| MiniCPM5-1B | **Yes in bf16** (~2 GB) | **Estimated 80–200 ms** if it writes a short answer. Over 100 ms if it “thinks”. |
| Qwen3.5-0.8B | **Yes in bf16** (~1.6 GB) | **Estimated 80–200 ms** with a short answer, thinking off. |
| LFM3-1.7B | **Yes in bf16** (HF GGUF BF16 **3.47 GB**) | Read 1,000 tokens: **estimated 80–200 ms**. Writing a JSON list of 12 moves can **double that**. Thinking mode is a problem. |
| d1-2B | **Yes in bf16** (repo ~3.85 GB; ~4 GB class). **Yes in 8-bit / 4-bit** with room. | **Estimated 80–180 ms** at 1,000 tokens. Short prompts should be **well under 100 ms** (Orin Nano did 50 ms for d1-3B on a **short** question). **The 1,000-token case is the risk.** |
| Qwen3.5-2B / Bonsai 2 2B | Qwen **tight in bf16** (~4+ GB); **comfortable in 8-bit/4-bit**. Bonsai 2 2B file **0.43–0.55 GB**. | Qwen writer: **estimated 150–400 ms**. Bonsai **could** be faster on CUDA if kernels are good; **I could not verify 4050 numbers**. |
| Gemma 4 E2B | **No in bf16** (embeddings ~10 GB class). **Yes in 8-bit** (borderline). **Yes in 4-bit** (~3 GB). | **Estimated 150–400 ms**. Liquid’s own LFM3 chart shows Gemma 4 **E4B** much slower to read than LFM3. |
| Bonsai 2 4B | Weights **0.95–1.21 GB**, **yes**. | **Estimated 150–400 ms** as a writer; ternary CUDA speed is **unverified** on 4050. |
| Bonsai 2 27B | Weights **5.9 GB** — **fits on paper, fails in practice** once activations are added. | Too slow and too tight. Skip. |

**I could not verify:** any millisecond number on **RTX 4050 6 GB** itself; encoder GPU latency at 1,000 tokens; d1-2B at exactly 1,000 tokens on a laptop NVIDIA GPU.

---

## 3. Who can juggle many facts, and who likes a move menu

**Better at holding many facts at once (for their size):**

- **Qwen3.5-4B** (too big/slow for the 100 ms bar, but the reasoning champ in this size): **MMLU-Pro 79.1**, **GPQA Diamond 76.2** (**vendor-reported**, widely repeated). Qwen3.5-2B is the usable step down (**GPQA 51.6**, **IFEval 78.6**, **BFCL-v4 43.6** — aggregator figures, treat as vendor/third-party, not my re-run).
- **LFM3-1.7B**: Liquid’s own suite average **49.37** vs **Qwen3.5-4B 39.27** and **Qwen3.5-9B 47.24** on **their** mix. Strong on **instruction following** (IFEval **96.66**, IFBench **73.03**) and **tool/agent** tasks (BFCL V4 **71.39**, WebArena-Verified **38.42**). Weaker than Qwen 4B/9B on **knowledge** (GPQA Diamond **63.4** vs Qwen3.5-4B **75.8**). **All Liquid-reported.**
- **d1-2B**: built to read a **state** and several **named questions** together. Decision Index public v0.3 **51.1** vs d1-3B **49.0** and d1-omni-600M **18.3** (**Liquid-reported** on the same sheet).
- **LFM2.5-Encoder-350M**: after fine-tune, **4th of 14** on a GLUE/SuperGLUE/multilingual suite, mean **81.02**, beating ModernBERT-base (**Liquid-reported**). That is “classify a document,” not GPQA-style trivia.

**Best shape for a move menu (classifier / scorer, not a writer):**

1. **d1-2B / d1-omni-600M / d1-3B** — native `choice` type: you pass `{"punch": "fast mid", "jump": "..."}` and get a probability for each. Liquid’s API for this is literally called `system_one`.
2. **LFM2.5-Encoder-230M/350M** — attach an 8–12 way **classification head** (a small extra layer). Same pattern as today’s 380M encoder. Liquid already demos **zero-shot prompt routing** this way.
3. **Any decoder (LFM3, Qwen, MiniCPM, Gemma, Bonsai)** — possible if you **replace the writing head** with a move head, or force a one-token answer. Using them as chat models is the slow path.

**Poor fit without extra work:** Granite 4.2 and Qwen/LFM “thinking” checkpoints, because they want to write a chain of thought first.

---

## 4. Small models trained with game results (2025–2026)

The useful lesson: **the actual controller can be tiny**. Language is only needed if the bot reads **text**.

- **Faynt** (Frisson Labs, [arXiv:2610.02144](https://arxiv.org/abs/2610.02144), Oct 2026): **10M and 75M** transformers play Super Smash Bros. Melee from **game state**, not a 1,000-token story. Trained on **~840,000** human replays, then **RL**. After RL the 10M won **240/244** same-character games vs other public bots (**paper-reported**; opponents had 21–24 frame delay, Faynt did not). **Measured 5.2 ms / 8.7 ms per decision on an NVIDIA T4.** Live Melee is 60 fps (**16.7 ms** budget).
- **Reyn** (same lab, [11 Nov 2026](https://www.frisson-labs.com/reyn)): language **steering** on top of Faynt. They used a **0.6B text encoder** plus a **frozen 10M** play policy, then PPO on ~2.2M extra parameters.
- **Mind of Tashi** (HF community, Jun 2026): **~0.4B MoE, ~200M active**, SFT then **GRPO** with HP/win rewards, as a fighting-game opponent.
- **LLM Dogfight**: local **Qwen3-0.6B / SmolLM2-360M** giving orders **about once a second**; the README claims **~0.1 s** decisions on CUDA for the smallest pair. Hobby project, not a paper.
- **Sakana “Digital Red Queen”** (2025): LLMs rewrite Core War programs from win/loss, not real-time fighting.
- **Diambra / Tekken-style** GitHub arenas: classic **PPO** still beats small chat LLMs when the LLM has to write moves in English every frame.

I did not find a 2026 paper that fine-tunes a **1–2B language model** with RL to play **Little Fighter 2** specifically.

---

## 5. Top 3 for this laptop bot

### 1. Liquid **d1-2B** (first pick for the *job shape*)

**Why:** It is already a System One model: fight description in, **named moves with short descriptions** as `choice` options, **probability vector out**, **no written reasoning**. It is the current open d1 leader on Liquid’s decision board (**51.1** Decision Index v0.3, Liquid-reported). **1.92B**, **128K** context, GGUF exists, Colab can LoRA or full-tune a 2B. Fine-tuning from later match results maps cleanly onto “was this move good?”

**Main risk:** **Speed at 1,000 tokens is unverified on a 6 GB 4050.** Scaling from Orin/4090/H100 suggests **roughly 80–180 ms**. Short states should be fine; long move menus plus a fat state might miss 100 ms unless you use 8-bit/4-bit, `torch.compile`, and keep the prompt near the low end (300–800 tokens). Licence is **not Apache**; commercial use stops at **$10M revenue**. Custom `trust_remote_code` stack.

### 2. Liquid **LFM2.5-Encoder-350M** (first pick for *speed and training simplicity*)

**Why:** Same **size class as vela3-fast (380M)**, same **encoder + classifier head** idea, hybrid layers that stay cheap as the prompt grows, **8K** context (enough for 1,500 tokens). Fine-tune on Colab is ordinary BERT-style work. Should stay in the **~55 ms** neighbourhood **if** your current 380M number is honest for this GPU (**that 55 ms is the only on-target measurement we have**).

**Main risk:** It is **not** as strong at multi-fact reasoning as a 2B model. You must **train the 8–12 move head** (and later RL) yourself. Same **$10M** licence.

### 3. Liquid **d1-omni-600M** (compromise: decision API, encoder size)

**Why:** Decision interface like d1-2B, backbone like the 350M encoder (**587M**). If d1-2B is too slow at 1,000 tokens, this is the size that should still feel like the current bot. Open weights, Oct 2026.

**Main risk:** **Much weaker** on Liquid’s decision index (**15.95** vs **48.57** for d1-3B on v0.2.1; **18.3** vs **51.1** for d1-2B on v0.3). Liquid calls it experimental. Text+image **or** text+audio, not a general chat brain. Speed **not published** on RTX.

**If you need Apache 2.0 at all costs:** train a **classification head on Qwen3.5-0.8B or MiniCPM5-1B**, thinking **off**, or use **Bonsai 2 2B only for inference** after you fine-tune full-precision Qwen3.5-2B. Do not start from ternary weights if you plan Colab full fine-tunes.

---

## Practical recommendation

Keep **vela3-fast** as the live 55 ms path. Prototype **d1-2B** with a real 300 / 1,000 / 1,500 token fight dump on the 4050 and time **one forward pass** (no generation). If it stays under ~100 ms, that is the new System One. If it does not, put a **12-way head on LFM2.5-Encoder-350M** and use d1-2B (or LFM3-1.7B) only as a **teacher** on Colab.

Do **not** use LFM3-1.7B, Qwen, or Gemma as chat models that “think then answer” inside a 33 ms tick. Even a fast 1.7B still spends the budget **writing**.

---

## What I could not verify

- Any timing on **your** RTX 4050 6 GB.
- Encoder **GPU** milliseconds at 1,000 tokens.
- Independent (non-Liquid) Decision Index scores for d1-2B.
- Whether PrismML ternary **fine-tunes cleanly** with ordinary LoRA on Colab.
- Exact Hugging Face filenames for Qwen3.5-0.8B/2B beyond the Mar 2026 Qwen announcement (cards exist; I did not re-open every file).
- That LFM3 “thinking” can be fully disabled with a guaranteed short output in llama.cpp on Windows.

**Sources used:** Liquid blogs/cards (LFM3 27 Oct 2026, encoders 28 Jul 2026, open d1 7 Oct 2026, d1.2 16 Nov 2026), PrismML posts and HF GGUFs (Oct 2026), Qwen 3.5 small-series post (2 Mar 2026), Gemma 4 E2B card, OpenBMB MiniCPM5-1B, IBM Granite 4.2 (25 Aug 2026), Faynt arXiv 2610.02144, Reyn (11 Nov 2026), and Oct–Nov 2026 posts from @liquidai, @PrismML, and local-inference accounts.
