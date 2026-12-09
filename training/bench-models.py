"""python neon-plan/bench-models.py --model LiquidAI/d1-2B --quant 4bit
python neon-plan/bench-models.py --model LiquidAI/LFM2.5-Encoder-350M --quant bf16"""
import argparse, statistics, time
import torch
from transformers import AutoModel, AutoTokenizer

parser = argparse.ArgumentParser()
parser.add_argument("--model", required=True, help="HF repo id or local folder")
parser.add_argument("--quant", choices=["bf16", "8bit", "4bit"], default="bf16")
parser.add_argument("--lengths", default="300,1000,1500")
parser.add_argument("--warmup", type=int, default=5)
parser.add_argument("--iters", type=int, default=50)
args = parser.parse_args()

assert torch.cuda.is_available(), "CUDA GPU required"
lengths = [int(x) for x in args.lengths.split(",")]

kwargs = {"trust_remote_code": True}
if args.quant == "bf16":
    kwargs["torch_dtype"] = torch.bfloat16
    kwargs["device_map"] = "cuda"
elif args.quant == "8bit":
    kwargs["load_in_8bit"] = True
    kwargs["device_map"] = "auto"
elif args.quant == "4bit":
    kwargs["load_in_4bit"] = True
    kwargs["device_map"] = "auto"

tok = AutoTokenizer.from_pretrained(args.model, trust_remote_code=True)
model = AutoModel.from_pretrained(args.model, **kwargs).eval()

print(f"Model: {args.model} ({args.quant}) on {torch.cuda.get_device_name(0)}")
for L in lengths:
    ids = torch.randint(100, min(10000, getattr(tok, "vocab_size", 32000)), (1, L), device="cuda")
    mask = torch.ones_like(ids)
    torch.cuda.reset_peak_memory_stats()
    with torch.no_grad():
        for _ in range(args.warmup):
            _ = model(input_ids=ids, attention_mask=mask)
        torch.cuda.synchronize()
        times = []
        for _ in range(args.iters):
            t0 = time.perf_counter()
            _ = model(input_ids=ids, attention_mask=mask)
            torch.cuda.synchronize()
            times.append((time.perf_counter() - t0) * 1000.0)
    times.sort()
    p50 = statistics.median(times)
    p90 = times[int(0.9 * len(times))]
    gb = torch.cuda.max_memory_allocated() / (1024 ** 3)
    print(f"  tokens={L:4d}  median={p50:6.1f} ms  p90={p90:6.1f} ms  peak_vram={gb:.2f} GB")
