"""Checks of the touch-up's trainer parts (housekeeping E3, E5, E6), on the CPU with a saved student:
  E3  the loop: K=1 equals the model without the loop; one pass over K=1-4 (layers before the block once) equals four
      separate passes, in outputs and in gradients;
  E6  the push-down flip loss gives no gradient to the half where the move works, and raises no single option over the
      others' good-half shape;
  E5  the head loss: masked readouts add nothing; an ask's loss does not grow with its menu.
  python -I r4/test_trainer_parts.py [model dir, default r4/models/r8-plain-shown-bf16]
"""
import ast, sys, types
from pathlib import Path

import torch
import torch.nn.functional as F

R4 = Path(__file__).resolve().parent
sys.path.insert(0, str(R4))
MODEL = Path(sys.argv[1]) if len(sys.argv) > 1 else R4 / "models" / "r8-plain-shown-bf16"
sys.path.append(str(MODEL))  # ub_d3_common and the schema ship with every model folder
from vela3_encoder import DecisionEncoder, HEAD_CLASSES  # noqa: E402

MODEL = Path(sys.argv[1]) if len(sys.argv) > 1 else R4 / "models" / "r8-plain-shown-bf16"
fails = []


def check(name, ok, detail=""):
    print(("ok   " if ok else "FAIL ") + name + (f"  ({detail})" if detail else ""))
    if not ok:
        fails.append(name)


# The loss functions as train_r4.py defines them (that script trains on import, so its functions are read from source).
src = (R4 / "train_r4.py").read_text(encoding="utf8")
tree = ast.parse(src)
want = {"flip_loss", "flip_parts", "head_loss"}
ns = {"torch": torch, "F": F, "args": types.SimpleNamespace(flip_loss="push_down", flip_margin=1.0)}
exec(compile(ast.Module([n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name in want], []), "train_r4", "exec"), ns)

# ---- E6 ----------------------------------------------------------------------------------------------------------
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
# With the others already in the good half's shape, the push-down raises them together (their softmax shape unchanged):
bad2 = torch.tensor([0.5, 0.2, 2.0, -0.3], requires_grad=True)
ns["flip_loss"](pr, recs, [good.detach(), bad2]).backward()
g = bad2.grad[[0, 1, 3]]
check("E6 no replacement move named (equal push on the others' logits)", float(g.max() - g.min()) < 1e-6, f"{g.tolist()}")

# ---- E5 head loss ----------------------------------------------------------------------------------------------------
class Stub:
    def head_logits(self, H, recs):
        n = sum(len(r["names"]) for r in recs)
        torch.manual_seed(0)
        return {k: torch.randn(n, len(v)) for k, v in HEAD_CLASSES.items()}


ns["m"] = Stub()
r1 = {"names": ["a", "b"], "head_t": {"meet_ours": [1, -1], "meet_theirs": [-1, -1], "us": [0, -1], "enemy": [-1, -1]}}
r1m = {"names": ["a", "b", "c", "d"], "head_t": {"meet_ours": [1, -1, -1, -1], "meet_theirs": [-1] * 4, "us": [0, -1, -1, -1], "enemy": [-1] * 4}}
H = torch.zeros(1, 1, 1)
l1 = ns["head_loss"]([r1], H)
# same first option, two more unlabelled options: the loss is the first option's alone either way
hl = Stub().head_logits(None, [r1m])
exp = (F.cross_entropy(hl["meet_ours"][:1], torch.tensor([1])) + F.cross_entropy(hl["us"][:1], torch.tensor([0]))) / 2
check("E5 masked readouts and unlabelled options add nothing", abs(float(ns["head_loss"]([r1m], H)) - float(exp)) < 1e-5)
check("E5 an ask's loss is a mean (finite, positive)", float(l1) > 0)

# ---- E3 loop ----------------------------------------------------------------------------------------------------------
m = DecisionEncoder.load(str(MODEL), device="cpu", loop={"start": 9, "end": 17, "k": 2}).float()
plain = DecisionEncoder.load(str(MODEL), device="cpu", loop={}).float()
torch.manual_seed(0)
x = torch.randint(10, 1000, (2, 48)); msk = torch.ones_like(x); msk[1, 40:] = 0
with torch.no_grad():
    m.loop.multi = None; m.loop.k = 1
    h1 = m.encoder(input_ids=x, attention_mask=msk).last_hidden_state
    h0 = plain.encoder(input_ids=x, attention_mask=msk).last_hidden_state
    check("E3 K=1 equals the model without the loop", float((h1 - h0).abs().max()) < 1e-4, f"max diff {float((h1 - h0).abs().max()):.2e}")
    m.loop.multi = (1, 2, 3, 4)
    hm = m.encoder(input_ids=x, attention_mask=msk).last_hidden_state
    sep = []
    m.loop.multi = None
    for k in (1, 2, 3, 4):
        m.loop.k = k
        sep.append(m.encoder(input_ids=x, attention_mask=msk).last_hidden_state)
    d = float((hm - torch.cat(sep, 0)).abs().max())
    check("E3 one pass over K=1-4 equals four passes", d < 1e-4, f"max diff {d:.2e}")
# gradients: the mean over K of a loss, one pass against four
w = torch.randn(m.encoder.config.hidden_size)
p_ = m.encoder.layers[3].attn.Wqkv.weight if hasattr(m.encoder.layers[3], "attn") else next(m.encoder.layers[3].parameters())
m.zero_grad(); m.loop.multi = (1, 2, 3, 4)
(m.encoder(input_ids=x, attention_mask=msk).last_hidden_state @ w).pow(2).mean().backward()
g1 = p_.grad.clone()
m.zero_grad(); m.loop.multi = None
for k in (1, 2, 3, 4):
    m.loop.k = k
    ((m.encoder(input_ids=x, attention_mask=msk).last_hidden_state @ w).pow(2).mean() / 4).backward()
g2 = p_.grad.clone()
rel = float((g1 - g2).abs().max() / g2.abs().max().clamp(min=1e-12))  # g1: the mean over all K x rows = the mean over K
check("E3 loop gradients equal independent forwards (layer 3, before the block)", rel < 1e-3, f"rel diff {rel:.2e}")

print(f"\n{len(fails)} failed" if fails else "\nall ok")
sys.exit(1 if fails else 0)
