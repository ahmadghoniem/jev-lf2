"""Round 6 diagnosis (2026-11-25): why the calc student fails the three weak flip families.
Per dev pair of mp_unaffordable_special / louis_armour_hp / ball_overlap_miss: the ruled-out option's probability in the
good and bad half, its calc values, and (calc model) the same with calc zeroed / swapped between halves.
  python diag_calc.py MODEL DATA_DIR OUT.jsonl"""
import json, sys, copy
from pathlib import Path
import torch, torch.nn.functional as F
model, data, out = sys.argv[1:4]
sys.path.insert(0, str(Path(model).resolve()))  # the model folder's own encoder and ub_d3_common
from vela3_encoder import DecisionEncoder, Unsupported  # noqa: E402

FAM = {"mp_unaffordable_special", "louis_armour_hp", "ball_overlap_miss"}
m = DecisionEncoder.load(model, device="cuda")
DEV = "cuda"


def recs_of(pr, calc_override=None):
    names = list(pr["A"]["options"]); rs = []
    for h in "AB":
        half = pr[h]
        c = half.get("calc") if calc_override is None else calc_override[h]
        rs.append(m.encode(half["state"], {"type": "choice", "instructions": half["instructions"], "calc": c,
                                           "criteria": {n: half["options"][n] for n in names}}))
    return rs


@torch.no_grad()
def probs(rs):
    w = max(len(r["ids"]) for r in rs)
    x = torch.full((len(rs), w), m.tok.pad_token_id, dtype=torch.long); msk = torch.zeros_like(x)
    for i, r in enumerate(rs):
        x[i, :len(r["ids"])] = torch.tensor(r["ids"]); msk[i, :len(r["ids"])] = 1
    with torch.autocast("cuda", dtype=torch.bfloat16):
        H = m.hidden(x.to(DEV), msk.to(DEV), rs)
    return [F.softmax(lg.float(), -1).cpu() for lg in m._logits(H, rs)]


def side(pr, ps, rs):
    idx = [rs[0]["names"].index(r) for r in pr["ruled_out"]]
    good, bad = ("A", "B") if pr["bad_side"] == "B" else ("B", "A")
    p = {"A": ps[0][idx].sum().item(), "B": ps[1][idx].sum().item()}
    top = {h: rs[0]["names"][int(ps[i].argmax())] for i, h in enumerate("AB")}
    return dict(p_good=round(p[good], 4), p_bad=round(p[bad], 4), drop=round(p[good] - p[bad], 4),
                top_good=top[good], top_bad=top[bad])


with open(out, "w", encoding="utf8") as fo:
    for line in open(Path(data) / "flips-dev-all.jsonl", encoding="utf8"):
        pr = json.loads(line)
        if pr["family"] not in FAM:
            continue
        try:
            rs = recs_of(pr)
        except Unsupported:
            continue
        rec = dict(family=pr["family"], id=pr["id"], ruled_out=pr["ruled_out"], bad_side=pr["bad_side"],
                   diff=pr.get("diff"), **side(pr, probs(rs), rs))
        if m.calc:
            ca, cb = pr["A"].get("calc") or {}, pr["B"].get("calc") or {}
            rec["calc_A"] = {r: ca.get(r) for r in pr["ruled_out"]}; rec["calc_B"] = {r: cb.get(r) for r in pr["ruled_out"]}
            z = recs_of(pr, {"A": {}, "B": {}}); rec["zeroed"] = side(pr, probs(z), z)
            s = recs_of(pr, {"A": cb, "B": ca}); rec["swapped"] = side(pr, probs(s), s)
        fo.write(json.dumps(rec) + "\n")
print("done", out)
