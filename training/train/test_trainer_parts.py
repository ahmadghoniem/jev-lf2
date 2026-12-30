"""python -I train/test_trainer_parts.py"""
import ast, sys, types
from pathlib import Path

import torch
import torch.nn.functional as F

TRAIN_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(TRAIN_DIR))
from pick_reason import passes_blunders, block_top_groups
fails = []


def check(name, ok, detail=""):
    print(("ok   " if ok else "FAIL ") + name + (f"  ({detail})" if detail else ""))
    if not ok:
        fails.append(name)


src = (TRAIN_DIR / "train.py").read_text(encoding="utf8")
tree = ast.parse(src)
want = {"flip_recs", "flip_loss", "flip_parts", "probe_credit", "probe_score", "hard_blunders", "probe_pick",
        "flip_margin_of", "only_ours_differs", "flip_good_loss", "hold_loss", "eval_flips", "report_scenarios", "batched_logits", "micro_batches"}
logged = []
ns = {"passes_blunders": passes_blunders, "block_top_groups": block_top_groups, "torch": torch, "F": F, "WASTEFUL_CREDIT": 0.5,
      "args": types.SimpleNamespace(flip_loss="push_down", flip_margin=1.0, token_budget=1 << 20),
      "log": lambda **kw: logged.append(kw), "HOLD_WEIGHT": 0.5}
exec(compile(ast.Module([n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name in want], []), "train", "exec"), ns)

names = ["punch", "defend", "special_energy_blast", "wait"]
recs = [{"names": names}, {"names": names}]
pr = {"ruled_out": ["special_energy_blast"], "bad_side": "B", "diff": ["state.me.mp"]}
# A multi-option pair (three kept moves): the two-board contrast now runs for every family (owner 12-12,
# council lf2-reach D4), so the good half is no longer frozen when alternatives exist (the defend collapse).
good = torch.tensor([0.5, 0.2, 2.0, -0.3], requires_grad=True)
bad = torch.tensor([0.4, 0.1, 1.5, -0.2], requires_grad=True)
loss = ns["flip_loss"](pr, recs, [good, bad])
loss.backward()
check("D4 the ruled-out move is pushed down in the bad half", float(bad.grad[2]) > 0, f"bad grad {bad.grad.tolist()}")
check("D4 the bad-board loss still leaves the good half detached (its gradient is the separate flip_good_loss pass)",
      good.grad is None, f"good grad {None if good.grad is None else good.grad.tolist()}")
bad2 = torch.tensor([0.5, 0.2, 2.0, -0.3], requires_grad=True)
ns["flip_loss"](pr, recs, [good.detach(), bad2]).backward()
g = bad2.grad[[0, 1, 3]]
check("D4 no replacement move named (the kept moves keep one sign, none singled out)",
      float(g.max() - g.min()) < 1e-6 or all(v <= 0 for v in g.tolist()), f"{g.tolist()}")

# 12-30 (F70): no pair lesson may gain from lowering every score at once, a one-sided pair looks at its own board only and
# goes quiet once learned; and the moves other than the tested one are only held alike where nothing but our own numbers
# differs (it used to run on two different fights when a pair named no boards).
low_pr = {**pr, "bad_only": True, "diff": ["state.threats[0].doing"]}
up_pr = {**pr, "good_only": True}
low = torch.tensor([0.4, 0.1, 1.5, -0.2], requires_grad=True)
low_l = ns["flip_loss"](low_pr, recs, [good.detach(), low]); low_l.backward()
rest_g = low.grad[[0, 1, 3]]
check("a lower-only pair moves the other moves as one block", float(low.grad[2]) > 0 and float(rest_g.max() - rest_g.min()) < 1e-6, f"{low.grad.tolist()}")
check("a lower-only pair doesn't look at its untaught board and goes quiet once learned",
      abs(low_l.item() - ns["flip_loss"](low_pr, recs, [good.detach() * 9, low.detach()]).item()) < 1e-6
      and ns["flip_loss"](low_pr, recs, [good.detach(), torch.tensor([0.4, 0.1, -9.0, -0.2])]).item() < 1e-3)
up = torch.tensor([0.4, 0.1, -1.5, -0.2], requires_grad=True)
up_l = ns["flip_good_loss"](up_pr, recs, up, torch.tensor(-9.0)); up_l.backward()
check("a raise-only pair doesn't look at its untaught board and goes quiet once learned",
      float(up.grad[2]) < 0 and abs(up_l.item() - ns["flip_good_loss"](up_pr, recs, up.detach(), torch.tensor(9.0)).item()) < 1e-6
      and ns["flip_good_loss"](up_pr, recs, torch.tensor([0.4, 0.1, 12.0, -0.2]), torch.tensor(9.0)).item() < 1e-3)
two = torch.tensor([0.4, 0.1, 1.5, -0.2], requires_grad=True)
ns["flip_loss"](pr, recs, [good.detach(), two]).backward()
gg = torch.tensor([0.4, 0.1, 1.5, -0.2], requires_grad=True)
ns["flip_good_loss"](pr, recs, gg, torch.tensor(0.0)).backward()
check("no pair lesson gains from moving every score together", all(abs(float(x.grad.sum())) < 1e-6 for x in (low, up, two, gg)),
      f"{[float(x.grad.sum()) for x in (low, up, two, gg)]}")
at0 = float(ns["flip_margin_of"](pr, recs, torch.tensor([0.4, 0.1, 1.5, -0.2])))
held = lambda p, v: ns["hold_loss"](p, recs, torch.tensor([0.4, 0.1, v, -0.2]), at0).item()
check("the untaught board: a raised move may not rise there, a lowered one may not fall; the other way is free",
      held(up_pr, 3.0) > 0 and held(up_pr, 0.5) == 0 and held(low_pr, 0.5) > 0 and held(low_pr, 3.0) == 0 and held(up_pr, 1.5) < 1e-6)
alike = ns["only_ours_differs"]
check("the other moves are held alike only where our own numbers differ",
      alike({"diff": ["state.me.mp", "options.wait"]}) and not alike({"diff": ["state.me.hp", "state.threats[0].name"]})
      and not alike({"diff": ["options.grab"]}) and not alike({}))

# 3a: a paid cancel that works is full credit (owner 12-11); an old "wasteful" key is ignored; fail stays 0.0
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
check("3a paid cancel = clean pass = 1.0 > fail", s_clean["score"] == s_mixed["score"] == s_waste["score"] == 1.0 > s_fail["score"],
      f"clean={s_clean['score']} mixed={s_mixed['score']} waste={s_waste['score']} fail={s_fail['score']}")
check("3a no wasteful_rate", "wasteful_rate" not in s_waste and bool(logged) and "wasteful_rate" not in logged[-1],
      f"{s_waste}")
# Backward compatibility when wasteful key is absent, and fail precedence
ns["evaluate"] = lambda rows_, name, **kw: ({}, [
    {"row": {"id": "old", "fails": ["wait"]}, "pred": "defend"},
    {"row": {"id": "both", "fails": ["special_energy_blast"], "wasteful": ["special_energy_blast"]}, "pred": "special_energy_blast"},
])
s_compat = ns["probe_score"]([{"id": "old"}, {"id": "both"}], "compat")
check("3a backward compat + fail overrides wasteful", s_compat["score"] == 0.5 and s_compat["fail_rate"] == 0.5,
      f"{s_compat}")

# C13: mixed fixture (one pass, one paid cancel, one fail, one ungraded) -> 2/3 over 3 graded picks, 25% ungraded
mixed_rows = [
    {"id": "m1", "fails": ["wait"], "wasteful": ["special_energy_blast"], "ungraded": ["special_shadow_clones"], "clash_split": "val", "reflex_kind": "none"},
    {"id": "m2", "fails": ["wait"], "wasteful": ["special_energy_blast"], "ungraded": ["special_shadow_clones"], "clash_split": "val", "reflex_kind": "none"},
    {"id": "m3", "fails": ["wait"], "wasteful": ["special_energy_blast"], "ungraded": ["special_shadow_clones"], "clash_split": "in", "reflex_kind": "block_thrown"},
    {"id": "m4", "fails": ["punch"], "wasteful": [], "ungraded": ["wait", "special_shadow_clones"], "clash_split": "in", "reflex_kind": "none"},
]
ns["evaluate"] = lambda rows_, name, **kw: ({}, [
    {"row": mixed_rows[0], "pred": "defend"},                 # pass (1.0)
    {"row": mixed_rows[1], "pred": "special_energy_blast"},   # paid cancel that works (1.0)
    {"row": mixed_rows[2], "pred": "wait"},                   # fail (0.0)
    {"row": mixed_rows[3], "pred": "special_shadow_clones"},  # ungraded (excluded)
])
s_mix = ns["probe_score"](mixed_rows, "mixed")
check("C13 mixed fixture scores 2/3 over 3 graded picks with 25% ungraded",
      s_mix["score"] == round(2 / 3, 4) and s_mix["graded_n"] == 3 and s_mix["n"] == 4 and s_mix["ungraded_rate"] == 0.25,
      f"{s_mix}")
check("C13 ungraded leaves wait_only and slice denominators",
      s_mix["wait_only"] == 0.0 and s_mix["wait_graded_n"] == 3
      and s_mix["held_val_score"] == 1.0 and s_mix["held_val_graded_n"] == 2
      and s_mix["reflex_none_score"] == 1.0 and s_mix["reflex_none_graded_n"] == 2 and s_mix["reflex_none_n"] == 3,
      f"{s_mix}")

# C13: all-ungraded suite gives no score
ns["evaluate"] = lambda rows_, name, **kw: ({}, [
    {"row": r, "pred": "special_shadow_clones"} for r in mixed_rows
])
s_all_ungraded = ns["probe_score"](mixed_rows, "all_ungraded")
check("C13 all-ungraded suite gives no score",
      s_all_ungraded["score"] is None and s_all_ungraded["graded_n"] == 0 and s_all_ungraded["ungraded_rate"] == 1.0,
      f"{s_all_ungraded}")

# C13: checkpoint selection requires a score, regardless of the ungraded share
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
check("C13 probe_pick accepts high ungraded share but needs a graded score",
      pk_ok["eligible"] is True and pk_ok["gate_probes"] is True
      and pk_high_ungraded["eligible"] and pk_high_ungraded["clash"]["ungraded_rate"] == 0.25
      and pk_zero_graded["eligible"] is False and pk_zero_graded["gate_probes"] is False,
      f"ok={pk_ok['eligible']} high={pk_high_ungraded['eligible']} zero={pk_zero_graded['eligible']}")


for pred, blocked, me in [("special_ball", ["special_ball"], {}), ("defend", [], {"guard_state": "broken"}),
                          ("special_transform", [], {"name": "Louis", "hp": "150 of 500"})]:
    bad = {"row": {"rk": "pos", "state": {"me": me}}, "hit": 0, "blocked": blocked, "names": [pred], "pred": pred}
    pk = ns["probe_pick"](10, {}, {"action": {"top1": 0, "kl": 1}},
                          [bad, bad], {"groups": {"test": {"top_picks": [["defend", 1]]}}})
    check(f"hard blunder blocks {pred}", not pk["gate_blunder"] and not pk["eligible"] and pk["block_top_groups"] == 1)


# Every pair is trained on or the build fails: flip_recs (what check-data.py
# mirrors) rejects a pair whose sides offer different option names or whose
# ruled-out move is not among side A's names. The lying_filter_off pairs fail
# both: B replays the moment with the hide off, so its menu differs and its
# ruled-out attacks are not offered on side A.
import random as _random


class _Unsupported(Exception):
    pass


class _FakeEnc:
    def encode(self, state, ask, sort_options=True):
        # `ids` gives batched_logits/micro_batches a length to group by (the real encoder returns real ids).
        return {"names": list(ask["criteria"]), "ids": [1] * (1 + len(ask["criteria"]))}


ns["random"] = _random
ns["Unsupported"] = _Unsupported
ns["m"] = _FakeEnc()
_mkhalf = lambda opts: {"options": dict(opts), "state": {}, "instructions": "i"}
_opts_ab = {"wait": "w", "defend": "d", "punch": "p"}
pr_match = {"A": _mkhalf(_opts_ab), "B": _mkhalf(_opts_ab), "ruled_out": ["punch"]}
pr_subset = {"A": _mkhalf(_opts_ab), "B": _mkhalf({"wait": "w", "defend": "d"}), "ruled_out": ["punch"]}
pr_outside = {"A": _mkhalf(_opts_ab), "B": _mkhalf(_opts_ab), "ruled_out": ["shoot"]}
pr_lying = {"A": _mkhalf({"wait": "w", "defend": "d"}),
            "B": _mkhalf({"wait": "w", "defend": "d", "shoot": "s", "punch": "p"}),
            "ruled_out": ["shoot", "punch"]}
check("pairs flip_recs trains matching sides", ns["flip_recs"](pr_match, False) is not None, "same menu, ruled-out offered")
try:
    _subset_recs = ns["flip_recs"](pr_subset, False)
    _subset_ok = _subset_recs is None
except KeyError:
    # Side B is missing a side-A name: the trainer would crash building the
    # batch, so the build check must fail the pair first.
    _subset_ok = True
check("pairs flip_recs rejects different menus", _subset_ok, "side B drops punch")
check("pairs flip_recs rejects ruled-out not offered", ns["flip_recs"](pr_outside, False) is None, "shoot ruled out but not offered")
check("pairs lying_filter_off trains on nothing", ns["flip_recs"](pr_lying, False) is None, "hide-off replay, ruled-out only in B")

# The flip loss is a mean over the pairs actually used, not over every sampled
# pair: dividing by the sample count would shrink the gradient whenever a pair
# is rejected (today all 360 lying_filter_off pairs), under-teaching the pairs
# that remain.
check("pairs flip loss divides by live pairs used",
      "/ len(prs)" not in src and "max(1, len(live))" in src,
      "loss still diluted by rejected pairs")

# The checkpoint tie-break means over every planned family with at least 20 dev
# pairs, text-only families included: joint_pass/top_ruled_out are defined for
# all pairs, while so_joint covers state-only pairs only (old bar: so_n >= 25,
# which kept 5 of 11 families and shut out the text-only lying and flip-up rows).
_fam = lambda n, so_n, joint, top: {"n": n, "pass": joint, "rel_pass": joint, "joint_pass": joint,
                                     "mean_drop": 0.1, "top_ruled_out": top, "mean_p_ruled_out": 0.1,
                                     "so_n": so_n, "so_joint": joint if so_n else None,
                                     "so_top_ruled_out": top if so_n else None}
fl_mixed = {"fam_state": _fam(40, 40, 0.9, 0.0), "fam_text": _fam(60, 0, 0.6, 0.0)}
ns.update(BLUNDER_FILES=[], blunder_rows={}, HELD=set(), PLANNED_FAMILIES={"fam_state", "fam_text"},
          clash_probes=mixed_rows, multifact_probes=mixed_rows[:1])
_def_row = {"id": "d", "fails": ["wait"], "wasteful": [], "ungraded": [], "clash_split": "val", "reflex_kind": "none"}
ns["evaluate"] = lambda rows_, name, **kw: ({}, [{"row": _def_row, "pred": "defend"} for _ in rows_] \
    if name in ("clash_probes", "multifact_probes")
    else ({"action": {"top1": 1.0, "kl": 0.0}}, [{"row": {"rk": "pos", "state": {"me": {"hp": 500}}},
                                                         "hit": 1, "blocked": [], "names": [], "pred": "defend"}]))
_pk_fam = ns["probe_pick"](10, fl_mixed, {"action": {"top1": 1.0, "kl": 0.0}},
                             [{"row": {"rk": "pos", "state": {"me": {"hp": 500}}}, "hit": 1,
                               "blocked": [], "names": [], "pred": "defend"}])
check("pick family_mean counts text-only families with n >= 20",
      _pk_fam["family_mean"] == round((0.9 + 0.6) / 2, 4)
      and _pk_fam["unsupported_families"] == [],
      f"family_mean={_pk_fam['family_mean']} unsupported={_pk_fam['unsupported_families']}")

# D20/D4: every pair family contrasts the boards (flip at the edge): bad board pushed down, good board pulled
# up, and the good-board half goes quiet once it clears the bad board by the margin.
two_names = ["flip_up", "stay_down"]
two_recs = [{"names": two_names}, {"names": two_names}]
two_pr = {"ruled_out": ["flip_up"], "bad_side": "B", "diff": ["state.me.room_behind"]}
g2 = torch.tensor([0.3, 0.0], requires_grad=True)
b2 = torch.tensor([0.3, 0.0], requires_grad=True)
ns["flip_loss"](two_pr, two_recs, [g2, b2]).backward()
check("D20 bad board: flip_up pushed down", float(b2.grad[0]) > 0 and float(b2.grad[1]) < 0, f"{b2.grad.tolist()}")
g3 = torch.tensor([0.3, 0.0], requires_grad=True)
bm = ns["flip_margin_of"](two_pr, two_recs, torch.tensor([0.3, 0.0]))
gl = ns["flip_good_loss"](two_pr, two_recs, g3, bm); gl.backward()
check("D20 good board: flip_up pulled up", float(g3.grad[0]) < 0 and float(g3.grad[1]) > 0, f"{g3.grad.tolist()}")
far = ns["flip_good_loss"](two_pr, two_recs, torch.tensor([5.0, 0.0]), bm)
check("D20 good-board half small once the boards differ by the margin", float(far) < 0.05, f"{float(far):.4f}")

# D4: the contrast's good half (flip_good_loss) runs on a multi-option pair's good board too -- this is what
# the training step now does for every live pair, not only two-option ones. The good board is pulled up (the
# ruled-out move), the kept moves down, until its margin clears the bad board's by --flip-margin, then it fades.
bad_margin_multi = ns["flip_margin_of"](pr, recs, torch.tensor([0.4, 0.1, 1.5, -0.2])).detach()
g4 = torch.tensor([2.0, 0.2, 0.5, -0.3], requires_grad=True)
ml = ns["flip_good_loss"](pr, recs, g4, bad_margin_multi); ml.backward()
check("D4 multi-option good board pulled up: ruled-out move up, kept moves down",
      float(g4.grad[2]) < 0 and float(g4.grad[0]) > 0, f"{g4.grad.tolist()}")
far_multi = ns["flip_good_loss"](pr, recs, torch.tensor([0.5, 0.2, 9.0, -0.3]), bad_margin_multi)
check("D4 multi-option good half small once the boards differ by the margin", float(far_multi) < 0.05,
      f"{float(far_multi):.4f}")

# D3: a shared-options pair (the melee_out_of_reach menu changes across the reach line) is encoded on the
# `shared_options` names only, each side with its own option text, and the ruled-out move trains.
shared_pr = {
    "A": {"options": {"punch": "in reach", "wait": "w"}, "state": {}, "instructions": "i"},
    "B": {"options": {"punch": "out of reach", "wait": "w", "run_in": "run in"}, "state": {}, "instructions": "i"},
    "ruled_out": ["punch"], "bad_side": "B", "shared_options": ["punch", "wait"], "diff": ["state.threats[0].distance"],
}
shared_recs = ns["flip_recs"](shared_pr, False)
check("D3 shared-options pair encodes both sides on the shared names",
      shared_recs is not None and shared_recs[0]["names"] == ["punch", "wait"] == shared_recs[1]["names"],
      f"{None if shared_recs is None else shared_recs[0]['names']}")
sb = torch.tensor([2.0, -1.0], requires_grad=True)
ns["flip_loss"](shared_pr, shared_recs, [torch.tensor([2.0, -1.0]), sb]).backward()
check("D3 shared-options pair trains: ruled-out move pushed down on the bad board",
      float(sb.grad[0]) > 0, f"bad {sb.grad.tolist()}")
sg = torch.tensor([1.0, 0.0], requires_grad=True)
sbm = ns["flip_margin_of"](shared_pr, shared_recs, torch.tensor([2.0, -1.0])).detach()
ns["flip_good_loss"](shared_pr, shared_recs, sg, sbm).backward()
check("D3 shared-options pair trains: the good board pulls the same move up (its half of the contrast)",
      float(sg.grad[0]) < 0 and float(sg.grad[1]) > 0, f"good {sg.grad.tolist()}")
# An unshared difference (an option not on both sides) is still rejected, whatever the shared list says.
unshared_pr = {
    "A": {"options": {"punch": "a", "wait": "w"}, "state": {}, "instructions": "i"},
    "B": {"options": {"punch": "b", "shoot": "s"}, "state": {}, "instructions": "i"},
    "ruled_out": ["punch"], "bad_side": "B", "shared_options": ["punch", "wait"],
}
check("D3 a shared_options pair naming an option a side does not offer is rejected",
      ns["flip_recs"](unshared_pr, False) is None, "the shared list must name options both sides offer")

# D3 tracking: eval_flips logs, per family, the mean probability the model leaves on the ruled-out move on
# the good board (mean_p_good) next to the bad-board number, so a family that drags its move down everywhere
# shows. Eval reads are order/name only; stub logits_of and the model's eval/train.
_ef_names = ["punch", "defend", "wait"]
_ef_opts = {"punch": "a punch", "defend": "block", "wait": "hold still"}
_ef_pair = {"family": "melee_out_of_reach", "ruled_out": ["punch"], "bad_side": "B",
            "diff": ["state.threats[0].distance"],
            "A": {"options": dict(_ef_opts), "state": {}, "instructions": "i"},
            "B": {"options": dict(_ef_opts), "state": {}, "instructions": "i"}}


class _EvalEnc(_FakeEnc):
    def eval(self): pass
    def train(self): pass


ns["m"] = _EvalEnc()
ns["set_eval_loop"] = lambda: None
ns["logits_of"] = lambda recs: [torch.tensor([1.0, 0.5, 0.5]) if i == 0 else torch.tensor([0.0, 0.5, 0.5])
                                 for i in range(len(recs))]
logged.clear()
_ef = ns["eval_flips"]([_ef_pair], "flips_dev")
_ef_fam = _ef["melee_out_of_reach"]
_p_good = float(torch.softmax(torch.tensor([1.0, 0.5, 0.5]), -1)[0])
_p_bad = float(torch.softmax(torch.tensor([0.0, 0.5, 0.5]), -1)[0])
check("D3 eval_flips logs mean_p_good next to the bad-board probability",
      _ef_fam["mean_p_good"] == round(_p_good, 4) and _ef_fam["mean_p_ruled_out"] == round(_p_bad, 4),
      f"good={_ef_fam['mean_p_good']} bad={_ef_fam['mean_p_ruled_out']}")
# A `good_only` pair (five arrows against several enemies, 12-25): the move works on both boards, so picking it on the
# other one is no mistake, and the training step pushes nothing down there.
_go = ns["eval_flips"]([{**_ef_pair, "good_only": True}], "flips_dev")["melee_out_of_reach"]
check("good_only pair: never counted as a wrong pick, passes when rated higher where taught",
      _go["top_ruled_out"] == 0 and _go["joint_pass"] == 1, f"{_go}")
_step = src[src.index("bad_m = {}"):src.index("got_ = len(live)")]
check("one-sided pairs: the training step only holds the board they don't teach",
      _step.index('if pr.get("good_only"):') < _step.index("hold_loss(") < _step.index("flip_loss(pr, recs, [")
      and _step.index('if pr.get("bad_only"):') < _step.rindex("hold_loss(") < _step.index("flip_good_loss(pr, recs, lgs"))
check("D3 mean_p_good is logged in the eval_flips event",
      any(e.get("event") == "eval_flips" and e.get("melee_out_of_reach", {}).get("mean_p_good") is not None
          for e in logged),
      f"{[e.get('event') for e in logged]}")

# Scenario eval report: per group boards, pick rates of works / fails / ungraded, top picks, and step 0.
# Report only: the return value never feeds the checkpoint pick (train.py report_scenarios).
import collections as _collections, json as _json, tempfile as _tempfile
_scen_dir = Path(_tempfile.mkdtemp())
_scen_rows = [
    {"id": "r1/10#gA", "group": "gA", "run": "r1", "tick": 10, "edited": False, "edit": None,
     "state": {}, "questions": {"action": {"instructions": "i", "options": {"a": "A", "b": "B"},
     "blocked": [], "target": {"a": 0.5, "b": 0.5}}},
     "grades": {"a": {"value": "works"}, "b": {"value": "fails"}}},
    {"id": "r1/30#gA", "group": "gA", "run": "r1", "tick": 30, "edited": False, "edit": None,
     "state": {}, "questions": {"action": {"instructions": "i", "options": {"a": "A", "b": "B"},
     "blocked": [], "target": {"a": 0.5, "b": 0.5}}},
     "grades": {"a": {"value": "ungraded"}, "b": {"value": "works"}}},
    {"id": "r2/10#gB", "group": "gB", "run": "r2", "tick": 10, "edited": True,
     "edit": {"field": "mp"}, "state": {},
     "questions": {"action": {"instructions": "i", "options": {"a": "A", "b": "B"},
     "blocked": [], "target": {"a": 0.5, "b": 0.5}}},
     "grades": {"a": {"value": "fails"}, "b": {"value": "fails"}}},
]
(_scen_dir / "scenarios.jsonl").write_text("\n".join(_json.dumps(r) for r in _scen_rows) + "\n", encoding="utf8")
ns["args"].data = str(_scen_dir)  # every stub board is one small rec: micro_batches keeps them in one group
ns["OUT"] = _scen_dir
ns["SAVE_DIR"] = None
ns["DEV"] = "cpu"
ns["collections"] = _collections
ns["json"] = _json
ns["Path"] = Path


class _FakeM:
    def eval(self): pass
    def train(self): pass
    def state_dict(self): return {}
    def load_state_dict(self, *a, **k): pass


ns["m"] = _FakeM()
ns["set_eval_loop"] = lambda: None
# Scenario boards go through batched_logits now: each rec needs an `ids` length for micro_batches, and the
# stub logits must return one tensor per rec in the group, in the group's order.
ns["items"] = lambda row, train=False, list_on=True: [(({"names": ["a", "b"], "ids": [1]}), None, None, 1.0, "action")]
# Route the stubbed pick per row in file order: a(works), b(works), a(fails).
_pick_order = [0, 1, 0]
_call = {"i": 0}


def _fake_logits(recs):
    out = []
    for _ in recs:
        i = _call["i"]
        _call["i"] += 1
        pick = _pick_order[i]
        out.append(torch.tensor([3.0, 0.0]) if pick == 0 else torch.tensor([0.0, 3.0]))
    return out


ns["logits_of"] = _fake_logits
logged.clear()
_rep = ns["report_scenarios"](0)
_gA, _gB = _rep["groups"]["gA"], _rep["groups"]["gB"]
check("scenarios per-group boards counted", _gA["boards"] == 2 and _gB["boards"] == 1, f"{_rep['groups']}")
check("scenarios pick rates split works/fails/ungraded",
      _gA["works_rate"] == 1.0 and _gA["fails_rate"] == 0.0 and _gA["ungraded_rate"] == 0.0
      and _gB["fails_rate"] == 1.0,
      f"gA={_gA} gB={_gB}")
check("scenarios top picks listed", _gA["top_picks"] == [["a", 1], ["b", 1]], f"{_gA['top_picks']}")
check("scenarios step 0 reported alongside", _rep["step0"]["gA"]["boards"] == 2 and _rep["step0"]["gB"]["boards"] == 1,
      f"{(_rep['step0'] or {}).keys()}")
check("scenarios logged the report event",
      any(e.get("event") == "scenarios" and e.get("step") == 0 and "groups" in e and "step0" in e for e in logged),
      f"{[e.get('event') for e in logged]}")
# Missing file: reported, never a crash, never a pick.
(_scen_dir / "scenarios.jsonl").unlink()
logged.clear()
check("scenarios missing file returns None", ns["report_scenarios"](40) is None
      and any(e.get("event") == "scenarios" and "error" in e for e in logged), f"{logged}")


print(f"\n{len(fails)} failed" if fails else "\nall ok")
sys.exit(1 if fails else 0)
