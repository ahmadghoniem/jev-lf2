"""python -I train/test_trainer_parts.py"""
import ast, sys, types
from pathlib import Path

import torch
import torch.nn.functional as F

TRAIN_DIR = Path(__file__).resolve().parent
fails = []


def check(name, ok, detail=""):
    print(("ok   " if ok else "FAIL ") + name + (f"  ({detail})" if detail else ""))
    if not ok:
        fails.append(name)


src = (TRAIN_DIR / "train.py").read_text(encoding="utf8")
tree = ast.parse(src)
want = {"flip_loss", "flip_parts", "probe_credit", "probe_score", "hard_blunders", "probe_pick"}
logged = []
ns = {"torch": torch, "F": F, "WASTEFUL_CREDIT": 0.5,
      "args": types.SimpleNamespace(flip_loss="push_down", flip_margin=1.0),
      "log": lambda **kw: logged.append(kw)}
exec(compile(ast.Module([n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name in want], []), "train", "exec"), ns)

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

# C13: mixed fixture (one pass, one wasteful, one fail, one ungraded) -> 0.50 over 3 graded picks, 25% ungraded
mixed_rows = [
    {"id": "m1", "fails": ["wait"], "wasteful": ["special_energy_blast"], "ungraded": ["special_shadow_clones"], "clash_split": "val", "reflex_kind": "none"},
    {"id": "m2", "fails": ["wait"], "wasteful": ["special_energy_blast"], "ungraded": ["special_shadow_clones"], "clash_split": "val", "reflex_kind": "none"},
    {"id": "m3", "fails": ["wait"], "wasteful": ["special_energy_blast"], "ungraded": ["special_shadow_clones"], "clash_split": "in", "reflex_kind": "block_thrown"},
    {"id": "m4", "fails": ["punch"], "wasteful": [], "ungraded": ["wait", "special_shadow_clones"], "clash_split": "in", "reflex_kind": "none"},
]
ns["evaluate"] = lambda rows_, name, **kw: ({}, [
    {"row": mixed_rows[0], "pred": "defend"},                 # pass (1.0)
    {"row": mixed_rows[1], "pred": "special_energy_blast"},   # wasteful (0.5)
    {"row": mixed_rows[2], "pred": "wait"},                   # fail (0.0)
    {"row": mixed_rows[3], "pred": "special_shadow_clones"},  # ungraded (excluded)
])
s_mix = ns["probe_score"](mixed_rows, "mixed")
check("C13 mixed fixture scores 0.50 over 3 graded picks with 25% ungraded",
      s_mix["score"] == 0.5 and s_mix["graded_n"] == 3 and s_mix["n"] == 4 and s_mix["ungraded_rate"] == 0.25,
      f"{s_mix}")
check("C13 ungraded leaves wait_only and slice denominators",
      s_mix["wait_only"] == 0.0 and s_mix["wait_graded_n"] == 3
      and s_mix["held_val_score"] == 0.75 and s_mix["held_val_graded_n"] == 2
      and s_mix["reflex_none_score"] == 0.75 and s_mix["reflex_none_graded_n"] == 2 and s_mix["reflex_none_n"] == 3,
      f"{s_mix}")

# C13: all-ungraded suite gives no score
ns["evaluate"] = lambda rows_, name, **kw: ({}, [
    {"row": r, "pred": "special_shadow_clones"} for r in mixed_rows
])
s_all_ungraded = ns["probe_score"](mixed_rows, "all_ungraded")
check("C13 all-ungraded suite gives no score",
      s_all_ungraded["score"] is None and s_all_ungraded["graded_n"] == 0 and s_all_ungraded["ungraded_rate"] == 1.0,
      f"{s_all_ungraded}")

# C13: checkpoint selection rejects suite with ungraded_rate > 0.15 or zero graded picks
def run_probe_pick(pred_by_suite):
    ns.update(BLUNDER_FILES=[], blunder_rows={}, HELD=set(), PLANNED_FAMILIES=set(),
              clash_probes=mixed_rows, multifact_probes=mixed_rows[:1])
    def fake_eval(rows_, name, **kw):
        if name == "clash_probes":
            return {}, [{"row": r, "pred": pr} for r, pr in zip(rows_, pred_by_suite["clash"])]
        if name == "multifact_probes":
            return {}, [{"row": r, "pred": pr} for r, pr in zip(rows_, pred_by_suite["multi"])]
        return {"action": {"top1": 1.0, "kl": 0.0}}, [{"row": {"rk": "pos", "state": {"me": {"hp": 500}}}, "hit": 1, "blocked": [], "names": [], "pred": "defend"}]
    ns["evaluate"] = fake_eval
    return ns["probe_pick"](10, {}, {"action": {"top1": 1.0, "kl": 0.0}},
                              [{"row": {"rk": "pos", "state": {"me": {"hp": 500}}}, "hit": 1, "blocked": [], "names": [], "pred": "defend"}])

pk_ok = run_probe_pick({"clash": ["defend", "defend", "defend", "defend"], "multi": ["defend"]})
pk_high_ungraded = run_probe_pick({"clash": ["defend", "defend", "defend", "special_shadow_clones"], "multi": ["defend"]})
pk_zero_graded = run_probe_pick({"clash": ["special_shadow_clones"] * 4, "multi": ["defend"]})
check("C13 probe_pick accepts <=0.15 ungraded and rejects >0.15 or 0 graded",
      pk_ok["eligible"] is True and pk_ok["gate_probes"] is True
      and pk_high_ungraded["eligible"] is False and pk_high_ungraded["gate_probes"] is False
      and pk_zero_graded["eligible"] is False and pk_zero_graded["gate_probes"] is False,
      f"ok={pk_ok['eligible']} high={pk_high_ungraded['eligible']} zero={pk_zero_graded['eligible']}")


print(f"\n{len(fails)} failed" if fails else "\nall ok")
sys.exit(1 if fails else 0)
