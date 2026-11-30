"""
Times one single-pass decision call (0 generated tokens) on the laptop's RTX 4050 6 GB
at 300, 1000, and 1500 input tokens for local candidate models:
  - local vela3-fast (C:/LF2-Remastered/local-model-bench/models/drex-student-Fx-bf16)
  - LiquidAI/LFM2.5-Encoder-350M (or any Hugging Face encoder + scoring head)
  - LiquidAI/d1-2B (or any Hugging Face causal reader, scored on the first answer token)

Usage (run when the laptop is free; do not run during a light-load review session):
  python C:/LF2-Remastered/neon-plan/argon/time_models.py --model C:/LF2-Remastered/local-model-bench/models/drex-student-Fx-bf16
  python C:/LF2-Remastered/neon-plan/argon/time_models.py --model LiquidAI/LFM2.5-Encoder-350M
  python C:/LF2-Remastered/neon-plan/argon/time_models.py --model LiquidAI/d1-2B --load-in-4bit
"""

import argparse
import sys
import time
from pathlib import Path

import torch
from transformers import AutoConfig, AutoModel, AutoModelForCausalLM, AutoTokenizer

BENCH_DIR = Path("C:/LF2-Remastered/local-model-bench")
if str(BENCH_DIR) not in sys.path:
    sys.path.insert(0, str(BENCH_DIR))


def build_dummy_inputs(vocab_size: int, seq_len: int, device: str):
    input_ids = torch.randint(10, min(vocab_size, 5000), (1, seq_len), device=device, dtype=torch.long)
    attention_mask = torch.ones((1, seq_len), device=device, dtype=torch.long)
    return input_ids, attention_mask


def time_forward(fn, warmup: int = 5, runs: int = 25):
    for _ in range(warmup):
        fn()
    if torch.cuda.is_available():
        torch.cuda.synchronize()
    times_ms = []
    for _ in range(runs):
        t0 = time.perf_counter()
        fn()
        if torch.cuda.is_available():
            torch.cuda.synchronize()
        times_ms.append((time.perf_counter() - t0) * 1000.0)
    times_ms.sort()
    median = times_ms[len(times_ms) // 2]
    p90 = times_ms[int(len(times_ms) * 0.9)]
    return median, p90


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", required=True, help="Local directory or Hugging Face repo id")
    parser.add_argument("--lengths", type=int, nargs="+", default=[300, 1000, 1500])
    parser.add_argument("--load-in-4bit", action="store_true")
    args = parser.parse_args()

    device = "cuda" if torch.cuda.is_available() else "cpu"
    cfg = AutoConfig.from_pretrained(args.model, trust_remote_code=True)
    vocab_size = getattr(cfg, "vocab_size", 32000)

    if getattr(cfg, "model_type", "") == "vela3_encoder":
        from vela3_encoder import Vela3ForMultipleChoice
        model = Vela3ForMultipleChoice.from_pretrained(args.model, torch_dtype=torch.bfloat16).to(device).eval()
        is_mc = True
    else:
        kwargs = {"trust_remote_code": True, "torch_dtype": torch.bfloat16}
        if args.load_in_4bit:
            from transformers import BitsAndBytesConfig
            kwargs["quantization_config"] = BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_compute_dtype=torch.bfloat16)
        try:
            model = AutoModelForCausalLM.from_pretrained(args.model, **kwargs)
        except Exception:
            model = AutoModel.from_pretrained(args.model, **kwargs)
        if not args.load_in_4bit:
            model = model.to(device)
        model.eval()
        is_mc = False

    if torch.cuda.is_available():
        vram_mb = torch.cuda.max_memory_allocated() / (1024 * 1024)
    else:
        vram_mb = 0.0

    print(f"Model: {args.model} | device: {device} | weights VRAM: {vram_mb:.1f} MB")
    print(f"{'Tokens':>8} | {'Median (ms)':>12} | {'p90 (ms)':>10} | {'Ticks @ 30Hz':>13}")
    print("-" * 52)

    with torch.inference_mode():
        for seq_len in args.lengths:
            input_ids, attention_mask = build_dummy_inputs(vocab_size, seq_len, device)
            if is_mc:
                option_spans = torch.tensor([[[10, 25], [26, 40], [41, 55], [56, 70], [71, 85], [86, 100], [101, 115], [116, 130]]], device=device, dtype=torch.long)
                option_mask = torch.ones((1, 8), device=device, dtype=torch.bool)
                fn = lambda: model(input_ids=input_ids, attention_mask=attention_mask, option_spans=option_spans, option_mask=option_mask)
            else:
                fn = lambda: model(input_ids=input_ids, attention_mask=attention_mask)
            median, p90 = time_forward(fn)
            print(f"{seq_len:>8} | {median:>12.1f} | {p90:>10.1f} | {median / 33.33:>13.2f}")


if __name__ == "__main__":
    main()
