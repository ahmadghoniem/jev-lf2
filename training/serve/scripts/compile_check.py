""".venv/Scripts/python.exe -I scripts/compile_check.py <model dir> <asks.jsonl> [n]"""
import json, sys, time
from pathlib import Path
import torch

model_dir, asks, n = sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 400
TRAINING = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(TRAINING / "train"))
from sealed_lock import is_sealed, sealed_ids
_holdouts = sorted(TRAINING.glob("data-*/holdout.jsonl")) or [Path("holdout.jsonl")]
_ids = set().union(*(sealed_ids(h.parent) for h in _holdouts))
if any(is_sealed(asks, h, _ids) for h in _holdouts):
    sys.exit(f"{asks}: compile checks read val asks, never the sealed holdout (P0.3)")
sys.path.insert(0, model_dir)
sys.path.insert(0, str(Path(__file__).resolve().parent))
import vela3_encoder as VE
from vela_server import Compiled

m = VE.DecisionEncoder.load(model_dir)
if (getattr(m, "decision_cfg", {}) or {}).get("calc"):
    sys.exit(f"{model_dir} has a calc head, removed on 2026-12-04")
m.encoder.to(torch.bfloat16)
m.eval()
rows = []
for line in open(asks, encoding="utf8"):
    r = json.loads(line)
    a = r["questions"]["action"]
    q = {"type": "choice", "instructions": a.get("instructions"), "criteria": a.get("criteria") or a["options"]}
    try:
        rows.append(m.encode(r["state"], q))
    except VE.Unsupported:
        continue
    if len(rows) >= n:
        break


def run(label):
    out, ms = [], []
    with torch.inference_mode():
        for _ in range(3):
            m.forward_recs([rows[0]])
        for rec in rows:
            torch.cuda.synchronize(); t = time.perf_counter()
            out.append(m.forward_recs([rec])[0])
            torch.cuda.synchronize(); ms.append((time.perf_counter() - t) * 1000)
    ms.sort()
    print(f"{label}: {len(rows)} asks, median {ms[len(ms) // 2]:.1f} ms, slowest tenth {ms[int(len(ms) * 0.9)]:.1f} ms", flush=True)
    return out


plain = run("plain bf16")
m.encoder = Compiled(m.encoder, m.tok.pad_token_id)
t = time.perf_counter()
m.encoder.warm_up(m.device)
print(f"warm-up {time.perf_counter() - t:.0f} s", flush=True)
comp = run("compiled")
diff = sum(int(a.argmax() != b.argmax()) for a, b in zip(plain, comp))
big = max(float(abs(a - b).max()) for a, b in zip(plain, comp))
print(f"top pick differs on {diff} of {len(rows)}; largest probability change {big:.4f}", flush=True)
