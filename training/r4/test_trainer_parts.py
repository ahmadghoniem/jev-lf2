"""python -I r4/test_trainer_parts.py"""
import ast, sys, types
from pathlib import Path

import torch
import torch.nn.functional as F

R4 = Path(__file__).resolve().parent
enc_tree = ast.parse((R4 / "vela3_encoder.py").read_text(encoding="utf8"))
HEAD_CLASSES = ast.literal_eval(next(
    n.value for n in enc_tree.body
    if isinstance(n, ast.Assign) and any(isinstance(t, ast.Name) and t.id == "HEAD_CLASSES" for t in n.targets)
))
fails = []


def check(name, ok, detail=""):
    print(("ok   " if ok else "FAIL ") + name + (f"  ({detail})" if detail else ""))
    if not ok:
        fails.append(name)


src = (R4 / "train_r4.py").read_text(encoding="utf8")
tree = ast.parse(src)
want = {"flip_loss", "flip_parts", "head_loss"}
ns = {"torch": torch, "F": F, "args": types.SimpleNamespace(flip_loss="push_down", flip_margin=1.0)}
exec(compile(ast.Module([n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name in want], []), "train_r4", "exec"), ns)

names = ["punch", "defend", "special_ball1", "wait"]
recs = [{"names": names}, {"names": names}]
pr = {"ruled_out": ["special_ball1"], "bad_side": "B"}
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

class Stub:
    def head_logits(self, H, recs):
        n = sum(len(r["names"]) for r in recs)
        out = {}
        for i, (k, v) in enumerate(HEAD_CLASSES.items()):
            torch.manual_seed(i)
            out[k] = torch.randn(max(n, 8), len(v))[:n]
        return out


ns["m"] = Stub()
r1 = {"names": ["a", "b"], "head_t": {"meet_ours": [1, -1], "meet_theirs": [-1, -1], "us": [0, -1], "enemy": [-1, -1]}}
r1m = {"names": ["a", "b", "c", "d"], "head_t": {"meet_ours": [1, -1, -1, -1], "meet_theirs": [-1] * 4, "us": [0, -1, -1, -1], "enemy": [-1] * 4}}
H = torch.zeros(1, 1, 1)
l1 = ns["head_loss"]([r1], H)
check("E5 masked readouts and unlabelled options add nothing", abs(float(ns["head_loss"]([r1m], H)) - float(l1)) < 1e-5)

print(f"\n{len(fails)} failed" if fails else "\nall ok")
sys.exit(1 if fails else 0)
