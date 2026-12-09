"""python -I loop_k_check.py <model dir> [k ...]: the owner's cheap loop test (12-05, "great let's do it").
Loads the looped student once (bf16, uncompiled), then scores the 98 D9 quiz rows with the loop run k times.
k=2 is how it is served, so its scores must match cheap-check-loop (29 of 70 clash, 9 of 28 several-facts)."""
import json, sys, collections
from pathlib import Path
import torch

model_dir = sys.argv[1]
ks = [int(k) for k in sys.argv[2:]] or [1, 2, 3, 4]
sys.path.insert(0, model_dir)
import vela3_encoder as VE

m = VE.DecisionEncoder.load(model_dir)
m.encoder.to(torch.bfloat16)
assert m.loop is not None, "not a looped model"
FILES = ["C:/LF2-Remastered/jev-harness/training/data-t5/clash-probes.jsonl", "C:/LF2-Remastered/jev-harness/training/data-t5/multifact-probes.jsonl"]
rows = [(f.rsplit("/", 1)[-1], json.loads(l)) for f in FILES for l in open(f, encoding="utf-8")]
recs = []
for _, r in rows:
    v = r["questions"]["action"]
    recs.append(m.encode(r["state"], {"type": "choice", "instructions": v["instructions"], "criteria": v["options"]}))

out = {}
for k in ks:
    m.loop.k = k
    c = collections.Counter(); picks = []; conf = []
    with torch.inference_mode():
        for (f, r), rec in zip(rows, recs):
            p = m.forward_recs([rec])[0]
            names = rec["names"]; i = int(p.argmax()); pred = names[i]
            picks.append(pred); conf.append(float(p[i]))
            fails, ung = set(r.get("fails") or []), set(r.get("ungraded") or [])
            c[f, "n"] += 1
            c[f, "fail" if pred in fails else "ungraded" if pred in ung else "pass"] += 1
    out[k] = picks
    conf.sort()
    print(f"k={k}: " + "; ".join(f"{f.split('-')[0]} pass {c[f, 'pass']} of {c[f, 'n']} (fail {c[f, 'fail']}, ungraded {c[f, 'ungraded']})"
                                 for f in dict.fromkeys(x for x, _ in rows)) + f"; median confidence {conf[len(conf) // 2]:.2f}", flush=True)
for a in ks:
    for b in ks:
        if a < b:
            print(f"k={a} vs k={b}: same pick on {sum(x == y for x, y in zip(out[a], out[b]))} of {len(rows)}")
output = Path(__file__).resolve().parent / "local-results" / "loop-k-check.json"
output.parent.mkdir(parents=True, exist_ok=True)
with output.open("w", encoding="utf8") as file:
    json.dump({str(k): v for k, v in out.items()}, file)
