import json, sys, time, random
from pathlib import Path
import torch
md = sys.argv[1]; files = sys.argv[2:]
sys.path.insert(0, md); sys.path.insert(0, "C:/LF2-Remastered/local-model-bench/scripts")
import vela3_encoder as VE
from vela_server import Compiled
m = VE.DecisionEncoder.load(md); m.encoder.to(torch.bfloat16); m.eval()
sets = {}
for f in files:
    L = open(f, encoding="utf8").read().splitlines()
    idx = sorted(random.Random(0).sample(range(len(L)), 400)); rows = []
    for i in idx:
        a = json.loads(L[i]); q = a["questions"]["action"]
        rows.append(m.encode(a["state"], {"type": "choice", "instructions": q.get("instructions"), "criteria": q["options"], "calc": None}))
    sets[f] = rows
def run(label, rows):
    ms = []
    with torch.inference_mode():
        for _ in range(3): m.forward_recs([rows[0]])
        for rec in rows:
            torch.cuda.synchronize(); t = time.perf_counter(); m.forward_recs([rec]); torch.cuda.synchronize(); ms.append((time.perf_counter()-t)*1000)
    ms.sort(); n = len(ms)
    print(f"{label}: median {ms[n//2]:.1f} p90 {ms[int(n*.9)]:.1f} max {ms[-1]:.1f} over100 {sum(x>100 for x in ms)/n:.1%}", flush=True)
for f, r in sets.items(): run("plain bf16 uncompiled " + Path(f).name, r)
enc = m.encoder
for cap in (1536, 2048):
    m.encoder = Compiled(enc, m.tok.pad_token_id, max_len=cap, max_rows=1)
    m.encoder.warm_up(m.device)
    for rep in (1, 2):
        for f, r in sets.items(): run(f"compiled cap {cap} rep{rep} " + Path(f).name, r)
