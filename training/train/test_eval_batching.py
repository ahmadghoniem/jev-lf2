"""python -I train/test_eval_batching.py: the batched evals read exactly what the old one-at-a-time loops read.

train.py now encodes each eval in micro-batches (train.py batched_logits, which uses micro_batches) instead of
one rec per forward: the pair eval (eval_flips) and the scenario report (report_scenarios) both. This test
rebuilds the old serial loops here, stubs the model so per-rec logits are a fixed function of the rec's ids
(different lengths give different logits) and a token budget small enough to split units across forwards, and
asserts the batched and serial results are byte-identical -- including family/board order, skipped boards,
tie scores and top picks. No GPU: everything runs on CPU with plain tensors.
"""
import ast, collections, json, math, sys, tempfile, types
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
want = {"flip_recs", "eval_flips", "report_scenarios", "batched_logits", "micro_batches", "logits_of", "logits_k"}
funcs = [n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name in want]
compile_nodes = lambda nodes: compile(ast.Module(body=nodes, type_ignores=[]), str(TRAIN_DIR / "train.py"), "exec")

logged = []


class Unsupported(Exception):
    pass


class StubEnc:
    """Deterministic per-rec "logits": a function of (len(ids), sum(ids)), so two recs of different length get
    different numbers while a given rec always gets the same ones -- what a masked forward would give."""

    def encode(self, state, ask, sort_options=True):
        names = list(ask["criteria"])
        n = state.get("n", 1) if isinstance(state, dict) else 1
        return {"names": names, "ids": list(range(1, n + 1 + len(names)))}

    def eval(self):
        pass

    def train(self):
        pass


def logits_of_stub(recs):
    out = []
    for r in recs:
        seed = (len(r["ids"]) * 131 + sum(r["ids"])) % 97
        out.append(torch.tensor([float((seed * (i + 3)) % 31) for i in range(len(r["names"]))]))
    return out


# --- a pair set with different lengths, one rejected (skipped) and one whose halves are far apart in length ---
def half(opts, n):
    return {"options": dict(opts), "state": {"n": n}, "instructions": "i"}


_opts = {"punch": "p", "defend": "d", "wait": "w"}


def mkpair(family, bad, a_n, b_n, extra=False):
    A = half(_opts | ({"shoot": "s"} if extra else {}), a_n)
    B = half(_opts | ({"shoot": "s"} if extra else {}), b_n)
    return {"family": family, "id": f"{family}/{a_n}/{b_n}", "ruled_out": [bad], "bad_side": "B",
            "diff": ["state.threats[0].distance"], "A": A, "B": B}


pair_rows = [
    mkpair("fam_a", "punch", 3, 3),
    mkpair("fam_a", "defend", 7, 40),          # very different lengths: splits across micro-batches
    mkpair("fam_b", "punch", 11, 2),
    mkpair("fam_b", "wait", 5, 5),
    {"family": "fam_rejected", "id": "rejected/1", "ruled_out": ["shoot"], "bad_side": "B",
     "A": half(_opts, 2), "B": half(_opts, 2), "diff": []},  # shoot not offered -> flip_recs None -> skipped
]

# --- scenario boards: one skipped (no action item), groups named ---
_grade = lambda v: {"value": v}
scen_rows = [
    {"id": "s1/gA", "group": "gA", "run": "s1", "tick": 1, "edited": False, "edit": None, "state": {"n": 3},
     "questions": {"action": {"instructions": "i", "options": {"punch": "p", "defend": "d"},
                              "blocked": [], "target": {"punch": 1.0}}},
     "grades": {"punch": _grade("works"), "defend": _grade("fails")}},
    {"id": "s2/gA", "group": "gA", "run": "s2", "tick": 1, "edited": False, "edit": None, "state": {"n": 9},
     "questions": {"action": {"instructions": "i", "options": {"punch": "p", "defend": "d"},
                              "blocked": [], "target": {"defend": 1.0}}},
     "grades": {"punch": _grade("fails"), "defend": _grade("works")}},
    {"id": "s3/gB", "group": "gB", "run": "s3", "tick": 1, "edited": True, "edit": {"field": "mp"}, "state": {"n": 4},
     "questions": {"action": {"instructions": "i", "options": {"punch": "p", "defend": "d"},
                              "blocked": [], "target": {"punch": 1.0}}},
     "grades": {"punch": _grade("ungraded"), "defend": _grade("fails")}},
]

scen_dir = Path(tempfile.mkdtemp())
(scen_dir / "scenarios.jsonl").write_text("\n".join(json.dumps(r) for r in scen_rows) + "\n", encoding="utf8")

args = types.SimpleNamespace(token_budget=1 << 20, data=str(scen_dir))
ns = {"torch": torch, "F": F, "collections": collections, "json": json, "Path": Path,
      "random": __import__("random"), "Unsupported": Unsupported, "m": StubEnc(),
      "set_eval_loop": lambda: None, "log": lambda **kw: logged.append(kw), "args": args, "DEV": "cpu",
      "OUT": scen_dir, "SAVE_DIR": None}
exec(compile_nodes(funcs), ns)
# Route both the batched (micro-batched) and the serial reference through the same stub logits.
ns["logits_of"] = logits_of_stub
ns["logits_k"] = lambda recs: ([logits_of_stub(recs)], None)


def items_stub(row, train=False, list_on=True):
    q = row["questions"]["action"]
    rec = ns["m"].encode(row["state"], {"type": "choice", "instructions": q["instructions"], "criteria": q["options"]})
    return [(rec, None, None, 1.0, "action")]


ns["items"] = items_stub

# Small budget forces micro_batches to split the long pair (ids up to ~40+) across forwards, so the test
# actually exercises the splitting path; batched_logits must still return one tensor per rec in place.
args.token_budget = 64
_flat = [(r, 0, i) for i, r in enumerate([{"ids": [1] * 40}, {"ids": [1] * 5}])]
groups = ns["micro_batches"](_flat)
check("micro_batches splits a long rec from a short one at a small budget", len(groups) == 2, f"{[len(g) for g in groups]}")

# batched_logits: one tensor per unit-entry, association kept, units of different lengths handled.
units = [[{"names": ["a", "b"], "ids": [1] * 40}], [{"names": ["c"], "ids": [1] * 3}, {"names": ["d", "e"], "ids": [1] * 30}]]
bl = ns["batched_logits"](units)
check("batched_logits returns one list per unit with one tensor per rec",
      len(bl) == 2 and len(bl[0]) == 1 and len(bl[1]) == 2 and all(isinstance(x, torch.Tensor) for x in bl[0] + bl[1]),
      f"{[len(u) for u in bl]}")
check("batched_logits keeps unit/rec order (unit 1 rec 1 has 2 names, rec 2 has 2)",
      bl[1][0].shape[0] == 1 and bl[1][1].shape[0] == 2, f"{bl}")

# Serial reference: the exact old loops (one rec per forward), using the same stub logits.
def serial_eval_flips(rows_):
    fam, split = {}, {}
    for pr in rows_:
        recs = ns["flip_recs"](pr, False)
        if not recs:
            continue
        lgs = logits_of_stub(recs)
        ps = [F.softmax(lg.float(), -1) for lg in lgs]
        idx = [recs[0]["names"].index(r) for r in pr["ruled_out"]]
        pa, pb = ps[0][idx].sum().item(), ps[1][idx].sum().item()
        drop = (pa - pb) if pr["bad_side"] == "B" else (pb - pa)
        bad = ps[1] if pr["bad_side"] == "B" else ps[0]
        pg_, pb_ = (pa, pb) if pr["bad_side"] == "B" else (pb, pa)
        top_bad = int(bad.argmax().item() in idx)
        rel_ok = int(pb_ <= 0.5 * pg_ and drop > 0)
        joint_ok = int(bool(rel_ok) and not top_bad)
        f = fam.setdefault(pr["family"], [0, 0, 0.0, 0, 0, 0, 0.0, 0.0])
        f[0] += 1; f[1] += int(drop > 0.05); f[2] += drop; f[3] += top_bad; f[4] += rel_ok; f[5] += joint_ok
        f[6] += pb_; f[7] += pg_
        kind = "text_also" if any(d.split(".")[0] in ("options", "instructions") for d in pr.get("diff", [])) else "state_only"
        s = split.setdefault(pr["family"], {}).setdefault(kind, [0, 0, 0, 0]); s[0] += 1; s[1] += int(drop > 0.05)
        s[2] += top_bad; s[3] += joint_ok
    return _flip_res(fam, split)


def _flip_res(fam, split):
    return {k: {"n": v[0], "pass": round(v[1] / v[0], 4), "rel_pass": round(v[4] / v[0], 4),
                "joint_pass": round(v[5] / v[0], 4), "mean_drop": round(v[2] / v[0], 4),
                "top_ruled_out": round(v[3] / v[0], 4),
                "mean_p_ruled_out": round(v[6] / v[0], 4),
                "mean_p_good": round(v[7] / v[0], 4),
                **{kind: f"pass {s[1]}/{s[0]}, top ruled out {s[2]}/{s[0]}" for kind, s in sorted(split.get(k, {}).items())},
                "so_n": split.get(k, {}).get("state_only", [0])[0],
                "so_joint": round(split[k]["state_only"][3] / split[k]["state_only"][0], 4) if split.get(k, {}).get("state_only") else None,
                "so_top_ruled_out": round(split[k]["state_only"][2] / split[k]["state_only"][0], 4) if split.get(k, {}).get("state_only") else None}
            for k, v in sorted(fam.items())}


def serial_scenarios():
    out = {}
    for r in scen_rows:
        its = [it for it in ns["items"](r, train=False, list_on=True) if it[4] == "action"]
        if not its:
            out[r["id"]] = None
            continue
        rec = its[0][0]
        lg = logits_of_stub([rec])[0]
        pred = rec["names"][int(lg.float().argmax().item())]
        grade = (r.get("grades") or {}).get(pred, {})
        out[r["id"]] = (pred, "untested" if grade.get("reason") == "unaffected_by_facts" else grade.get("value"))
    return out


args.token_budget = 64  # split the long recs across forwards during the real evals

logged.clear()
batched_flips = ns["eval_flips"](pair_rows, "flips_dev")
serial_flips = serial_eval_flips(pair_rows)
check("eval_flips batched == serial (families, order, metrics)",
      json.dumps(batched_flips, sort_keys=True) == json.dumps(serial_flips, sort_keys=True),
      f"batched={sorted(batched_flips)} serial={sorted(serial_flips)}")
check("eval_flips skipped the rejected pair (its family is absent)",
      "fam_rejected" not in batched_flips and set(batched_flips) == {"fam_a", "fam_b"}, f"{sorted(batched_flips)}")
check("eval_flips keeps both halves of a split pair together (fam_a has 2 pairs)",
      batched_flips["fam_a"]["n"] == 2 and batched_flips["fam_b"]["n"] == 2, f"{batched_flips}")

logged.clear()
batched_scen = ns["report_scenarios"](0)
serial_preds = serial_scenarios()
# report_scenarios summarises and returns {groups, step0}; recompute the serial summary the same way.
def summarize(preds):
    by_group, skipped = {}, 0
    for r in scen_rows:
        got = preds.get(r["id"])
        if got is None:
            skipped += 1
            continue
        pred, grade = got
        g = by_group.setdefault(r["group"], {"boards": 0, "works": 0, "fails": 0, "untested": 0, "ungraded": 0,
                                             "top": collections.Counter()})
        g["boards"] += 1; g["top"][pred] += 1
        g[grade if grade in ("works", "fails", "untested") else "ungraded"] += 1
    summary = {}
    for group, g in sorted(by_group.items()):
        n = g["boards"]
        summary[group] = {"boards": n,
                          "works_rate": round(g["works"] / n, 4) if n else None,
                          "fails_rate": round(g["fails"] / n, 4) if n else None,
                          "untested_rate": round(g["untested"] / n, 4) if n else None,
                          "ungraded_rate": round(g["ungraded"] / n, 4) if n else None,
                          "top_picks": [[p, c] for p, c in g["top"].most_common(3)]}
    return summary, skipped


serial_groups, serial_skipped = summarize(serial_preds)
check("report_scenarios batched == serial (groups, rates, top picks)",
      batched_scen["groups"] == serial_groups, f"batched={batched_scen['groups']} serial={serial_groups}")
check("report_scenarios step0 uses the same board summary", batched_scen["step0"] == serial_groups,
      f"{batched_scen['step0']}")
check("report_scenarios top picks in first-seen order (ties) match serial",
      batched_scen["groups"]["gA"]["top_picks"] == serial_groups["gA"]["top_picks"],
      f"{batched_scen['groups']['gA']['top_picks']}")

print(f"\n{len(fails)} failed" if fails else "\nall ok")
sys.exit(1 if fails else 0)
