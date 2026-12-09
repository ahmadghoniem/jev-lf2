# LFM2.5-Encoder-350M vs vela3-fast (our current student's base), researched 2026-11-22

Sources: the two model cards (huggingface.co/LiquidAI/LFM2.5-Encoder-350M, huggingface.co/vllm-sr/vela3-fast), Liquid's encoder blog (liquid.ai/blog/lfm2-5-encoders), the Vela 3.0 blog (vllm-sr.ai/blog/vela-3-0-name-it-vela-finds-it), the UltraBERT-380M card (huggingface.co/dmis-lab/UltraBERT-380M), Liquid's open d1 blog and the d1-omni-600M card, Instavar's independent LFM vs ModernBERT test (instavar.com/research/ocr/lfm2-5-encoder-vs-modernbert-cpu-gpu-legal-benchmark-2026), Liquid's license guide (docs.liquid.ai/lfm/help/model-license), and our own `models/drex-student-FxC-bf16/config.json`.

| | vela3-fast (UltraBERT-380M inside) | LFM2.5-Encoder-350M |
|---|---|---|
| Size | 380M | 354M |
| What it already knows how to do | Pick from named options: distilled from the d3 decision models before we touched it; highest public Decision Index up to 500M (50.36, edition 0.3) | Fill in blanked-out words (general reading). No decision training; we would build and train the option-scoring part ourselves |
| Layers | 24: 16 see about 128 tokens either side, 8 see the whole ask | 16: 10 "short convolution" layers that mix only immediate neighbours, 6 that see the whole ask |
| Scoring of options | One averaged summary of the state against each option (the "blur") | None shipped; Liquid's own tutorial head also averages everything into one summary |
| Longest input | 32,768 tokens | 8,192 tokens (our asks: about 1,660 tokens by elephant's count) |
| Vocabulary | 49,152 (English) | 65,536 (15 languages) |
| Speed, published | 14 ms at 200 tokens, 15 ms at 1K, 31 ms at 3K (one MI325X datacentre GPU); 55 ms measured in our games on the RTX 4050 | Slower than ModernBERT-base below about 1K tokens on GPU, faster from about 2K (Liquid); 134 ms at 8,192 tokens on an RTX 3090 Ti (Instavar). No RTX 4050 or ~1.7K-token figure anywhere |
| General quality (UltraBERT authors' table, fine-tuned per task) | GLUE 91.0, SQuAD 90.9, Reward-Bench 78.8, RARb code 47.0 / math 61 | GLUE 89.2, SQuAD 87.2, Reward-Bench 68.5, RARb code 38.6 / math 50.2 |
| Liquid's own 17-task table | not included | 81.02, 4th of 14 (behind ModernBERT-large 81.68) |
| Decision model built on it | (it is one) | d1-omni-600M (Liquid): 15.95 on Decision Index 0.2.1; prism-system-one (independent, on the 230M size, preview) |
| Number format | We run it in bf16 | Liquid's d1-omni card: avoid bf16 (changed the top answer on 0.8% of text rows), use fp16 |
| Licence | Apache-2.0 | LFM Open License v1.0: free, including commercial use, while annual revenue is under $10M |
| Our tooling | train_vela.py, Fact School, the student server and asks all built around it | New tokenizer, new option markers, new scoring head, all to write |

Caveats: the quality table comes from UltraBERT's own authors; the Decision Index scores are from different editions (0.2.1 vs 0.3) and are not directly comparable; no speed figure exists at our ask length on our card.
