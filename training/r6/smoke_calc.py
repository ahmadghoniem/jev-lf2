"""Round 6 smoke test: r5E with a fresh calc head gives the same probabilities as without it (both start at zero), and a
backward pass reaches the calc head. CPU, one dev pair."""
import json, sys
sys.path.insert(0, "C:/LF2-Remastered/neon-plan/r4/models/r5E-bf16"); sys.path.insert(0, "C:/LF2-Remastered/neon-plan/r4")
import torch
from vela3_encoder import DecisionEncoder
M = "C:/LF2-Remastered/neon-plan/r4/models/r5E-bf16"
pr = next(json.loads(l) for l in open("C:/LF2-Remastered/neon-plan/data-r5/flips-dev-all.jsonl", encoding="utf-8")
          if json.loads(l)["family"] == "mp_unaffordable_special")
half = pr["A"]
q = {"type": "choice", "instructions": half["instructions"], "criteria": half["options"],
     "calc": {"special_fly_crash": {"mp": -35}, "special_ball1": {"mp": 40, "gap": 250}}}
base = DecisionEncoder.load(M, device="cpu")
p0 = base.forward_recs([base.encode(half["state"], q)])[0]
m = DecisionEncoder.load(M, device="cpu", calc=True)
r = m.encode(half["state"], q)
p1 = m.forward_recs([r])[0]
print("calc on:", m.calc, "max |dp| fresh head:", float(abs(p0 - p1).max()))
m.train()
x = torch.tensor([r["ids"]]); msk = torch.ones_like(x)
lg = m._logits(m.hidden(x, msk, [r]), [r])[0]
lg[r["names"].index("special_fly_crash")].backward()
print("grad calc_inj:", float(m.calc_inj.weight.grad.abs().sum()), "grad calc_out:", float(m.calc_out[2].weight.grad.abs().sum()))
