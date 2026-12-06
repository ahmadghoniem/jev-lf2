"""python -I r4/test_trainer_parts.py"""
import ast, sys, types
from pathlib import Path

import torch
import torch.nn.functional as F

R4 = Path(__file__).resolve().parent
fails = []


def check(name, ok, detail=""):
    print(("ok   " if ok else "FAIL ") + name + (f"  ({detail})" if detail else ""))
    if not ok:
        fails.append(name)


src = (R4 / "train_r4.py").read_text(encoding="utf8")
tree = ast.parse(src)
want = {"flip_loss", "flip_parts", "probe_credit", "probe_score"}
logged = []
ns = {"torch": torch, "F": F, "WASTEFUL_CREDIT": 0.5,
      "args": types.SimpleNamespace(flip_loss="push_down", flip_margin=1.0),
      "log": lambda **kw: logged.append(kw)}
exec(compile(ast.Module([n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name in want], []), "train_r4", "exec"), ns)

names = ["punch", "defend", "special_energy_blast", "wait"]
recs = [{"names": names}, {"names": names}]
pr = {"ruled_out": ["special_energy_blast"], "bad_side": "B"}
good = torch.tensor([0.5, 0.2, 2.0, -0.3], requires_grad=True)
bad = torch.tensor([0.4, 0.1, 1.5, -0.2], requires_grad=True)
loss = ns["flip_loss"](pr, recs, [good, bad])
loss.backward()
check("E6 no gradient on the half where the move works", good.grad is None or float(good.grad.abs().max()) == 0.0,
      f"good grad {None if good.grad is None else good.grad.tolist()}")
check("E6 the ruled-out move is pushed down in the bad half", float(bad.grad[2]) > 0, f"bad grad {bad.grad.tolist()}")
bad2 = torch.tensor([0.5, 0.2, 2.0, -0.3], requires_grad=True)
ns["flip_loss"](pr, recs, [good.detach(), bad2]).backward()
g = bad2.grad[[0, 1, 3]]
check("E6 no replacement move named (equal push on the others' logits)", float(g.max() - g.min()) < 1e-6, f"{g.tolist()}")

# 3a: probe_score grades clean pass (1.0) > wasteful (0.5) > fail (0.0) and logs wasteful_rate
rows_p = [
    {"id": "p1", "fails": ["wait"], "wasteful": ["special_energy_blast"], "ungraded": [], "clash_split": "val", "reflex_kind": "none"},
    {"id": "p2", "fails": ["wait"], "wasteful": ["special_fire_ball"], "ungraded": [], "clash_split": "in", "reflex_kind": "block_thrown"},
]
def run_probe(pred_list):
    logged.clear()
    ns["evaluate"] = lambda rows_, name, **kw: ({}, [{"row": r, "pred": pr} for r, pr in zip(rows_, pred_list)])
    return ns["probe_score"](rows_p, "test_probes")

s_clean = run_probe(["defend", "roll_away"])
s_waste = run_probe(["special_energy_blast", "special_fire_ball"])
s_mixed = run_probe(["defend", "special_fire_ball"])
s_fail = run_probe(["wait", "wait"])
check("3a clean pass > wasteful > fail", s_clean["score"] > s_mixed["score"] > s_waste["score"] > s_fail["score"],
      f"clean={s_clean['score']} mixed={s_mixed['score']} waste={s_waste['score']} fail={s_fail['score']}")
check("3a wasteful_rate logged", s_waste["wasteful_rate"] == 1.0 and s_mixed["wasteful_rate"] == 0.5 and s_clean["wasteful_rate"] == 0.0,
      f"waste={s_waste['wasteful_rate']} mixed={s_mixed['wasteful_rate']} clean={s_clean['wasteful_rate']}")
check("3a event logged with wasteful_rate", bool(logged) and "wasteful_rate" in logged[-1], f"{logged[-1] if logged else None}")
# Backward compatibility when wasteful key is absent, and fail precedence over wasteful
ns["evaluate"] = lambda rows_, name, **kw: ({}, [
    {"row": {"id": "old", "fails": ["wait"]}, "pred": "defend"},
    {"row": {"id": "both", "fails": ["special_energy_blast"], "wasteful": ["special_energy_blast"]}, "pred": "special_energy_blast"},
])
s_compat = ns["probe_score"]([{"id": "old"}, {"id": "both"}], "compat")
check("3a backward compat + fail overrides wasteful", s_compat["score"] == 0.5 and s_compat["wasteful_rate"] == 0.0 and s_compat["fail_rate"] == 0.5,
      f"{s_compat}")


print(f"\n{len(fails)} failed" if fails else "\nall ok")
sys.exit(1 if fails else 0)
