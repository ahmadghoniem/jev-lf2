"""python -I rescore_checkpoint.py <model dir> <out.json> [build dir] [k]

Local re-scoring of one kept eval checkpoint (owner 12-12: re-score the saved checkpoints with the
regraded quiz, no retraining). Loads the looped student once (bf16, uncompiled, loop run k times,
k=2 as served) and records its top pick on every clash probe, multi-fact probe and scenario board
of the build (default training/data-t8). The picks do not depend on the grades, so one pass serves
both the original probe files and a regraded copy (score_picks.py reads them).
"""
import json, sys
from pathlib import Path
import torch

model_dir = Path(sys.argv[1])
out_path = Path(sys.argv[2])
build = Path(sys.argv[3]) if len(sys.argv) > 3 else Path(__file__).resolve().parents[1] / "data-t8"
k = int(sys.argv[4]) if len(sys.argv) > 4 else 2
sys.path.insert(0, str(model_dir))
import vela3_encoder as VE

m = VE.DecisionEncoder.load(str(model_dir))
m.encoder.to(torch.bfloat16)
assert m.loop is not None, "not a looped model"
m.loop.k = k

picks = {}
for name in ("clash-probes.jsonl", "multifact-probes.jsonl", "scenarios.jsonl"):
    rows = [json.loads(line) for line in (build / name).read_text(encoding="utf8").splitlines() if line.strip()]
    got = {}
    with torch.inference_mode():
        for r in rows:
            v = r["questions"].get("action")
            if not v:
                continue
            rec = m.encode(r["state"], {"type": "choice", "instructions": v["instructions"], "criteria": v["options"]})
            p = m.forward_recs([rec])[0]
            i = int(p.argmax())
            got[r["id"]] = {"pick": rec["names"][i], "p": round(float(p[i]), 4)}
    picks[name] = got
    print(f"{name}: {len(got)} picks", flush=True)
out_path.parent.mkdir(parents=True, exist_ok=True)
out_path.write_text(json.dumps({"model": str(model_dir), "k": k, "build": str(build), "picks": picks}), encoding="utf8")
print("wrote", out_path)
