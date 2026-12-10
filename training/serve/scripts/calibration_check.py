""".venv/Scripts/python.exe -I scripts/calibration_check.py <model dir> <asks.jsonl> [n] [--dump out.jsonl]"""
import json, sys
from pathlib import Path
import torch

DUMP = sys.argv[sys.argv.index("--dump") + 1] if "--dump" in sys.argv else None
argv = [a for i, a in enumerate(sys.argv) if a != "--dump" and (i == 0 or sys.argv[i - 1] != "--dump")]
model_dir, asks, n = argv[1], argv[2], int(argv[3]) if len(argv) > 3 else 10**9
TRAINING = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(TRAINING / "train"))
from sealed_lock import is_sealed, sealed_ids
_holdouts = sorted(TRAINING.glob("data-*/holdout.jsonl")) or [Path("holdout.jsonl")]
_ids = set().union(*(sealed_ids(h.parent) for h in _holdouts))
if any(is_sealed(asks, h, _ids) for h in _holdouts):
    sys.exit(f"{asks}: calibration checks read val asks, never the sealed holdout (P0.3)")
sys.path.insert(0, model_dir)
import vela3_encoder as VE

m = VE.DecisionEncoder.load(model_dir)
if (getattr(m, "decision_cfg", {}) or {}).get("calc"):
    sys.exit(f"{model_dir} has a calc head, removed on 2026-12-04")
m.encoder.to(torch.bfloat16)
m.eval()
recs, targets, meta = [], [], []
for line in open(asks, encoding="utf8"):
    r = json.loads(line)
    a = r["questions"]["action"]
    if not a.get("target"):
        continue
    q = {"type": "choice", "instructions": a.get("instructions"), "criteria": a["options"]}
    try:
        recs.append(m.encode(r["state"], q)); targets.append(set(a["target"]))
        meta.append({"id": r["id"], "character": r.get("character"), "cat": r.get("cat"), "rk": r.get("rk")})
    except VE.Unsupported:
        continue
    if len(recs) >= n:
        break
with torch.inference_mode():
    probs = m.forward_recs(recs)
bins = [(0, .3), (.3, .4), (.4, .5), (.5, .6), (.6, .7), (.7, .8), (.8, .9), (.9, 1.01)]
rows, brier, hits = {b: [0, 0, 0.0] for b in bins}, 0.0, 0
second, dump = [], []
for rec, p, t, mt in zip(recs, probs, targets, meta):
    order = p.argsort()[::-1]
    top, conf = rec["names"][order[0]], float(p[order[0]])
    hit = top in t
    dump.append({**mt, "top": top, "p": round(conf, 3), "second": rec["names"][order[1]] if len(order) > 1 else None,
                 "p2": round(float(p[order[1]]), 3) if len(order) > 1 else None, "good": sorted(t), "hit": hit})
    hits += hit; brier += (conf - hit) ** 2
    if len(order) > 1:
        second.append(float(p[order[1]]) / conf)
    for b in bins:
        if b[0] <= conf < b[1]:
            rows[b][0] += 1; rows[b][1] += hit; rows[b][2] += conf
N = len(recs)
print(f"{N} asks; top pick a good move {hits} ({hits / N:.1%}); Brier of the top pick {brier / N:.3f}")
print("confidence | asks | said (mean) | top pick good")
for b, (c, h, s) in rows.items():
    if c:
        print(f"{b[0]:.1f}-{min(b[1], 1):.1f} | {c} | {s / c:.2f} | {h / c:.2f}")
second.sort()
if DUMP:
    with open(DUMP, "w", encoding="utf8") as f:
        for d in dump:
            f.write(json.dumps(d) + "\n")
print(f"second choice's probability over the top's: median {second[len(second) // 2]:.2f}; "
      f"at least 0.5 (a close call for the setup hold) in {sum(x >= .5 for x in second)} of {len(second)}")
