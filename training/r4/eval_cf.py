"""One-fact-changed pairs (neon-plan/counterfactuals-r4.jsonl) on a local vela3 model folder, as the student reads asks:
fighters' names in front, the taught enemy's move list left out (Fact School taught it). Same judge as
jev-harness/scratch/cf-models.mjs.
  .venv/Scripts/python.exe -I eval_cf.py <model folder> [--out results.jsonl] [--list]
"""
import json, re, sys, collections
from pathlib import Path

model = sys.argv[1]; out = sys.argv[sys.argv.index("--out") + 1] if "--out" in sys.argv else None
keep_list = "--list" in sys.argv
sys.path.insert(0, model)
from vela3_encoder import DecisionEncoder  # noqa: E402

TAUGHT = {"Henry", "Woody", "Davis", "Louis", "Firen", "Freeze", "Dennis", "Deep", "John", "Rudolf"}
ATTACK = re.compile(r"punch|attack|special|shoot|kick|rush|dash|grab|throw|lift")
m = DecisionEncoder.load(model)
# the student's copy of every half (cf_student.mjs: studentCopy), so student() below leaves them as they are
pairs = [json.loads(l) for l in open(r"C:/LF2-Remastered/neon-plan/counterfactuals-r4-student.jsonl", encoding="utf8")]
MARGIN = 0.05  # Neon's review: a pass needs a real move, not floating-point noise


def student(state, names):
    if not isinstance(state, dict) or not names or isinstance(state.get("me"), dict) and "name" in state["me"]:
        return state
    s = dict(state)
    if isinstance(s.get("me"), dict):
        s["me"] = {"name": names.get("me"), **s["me"]}
    th = []
    for i, t in enumerate(s.get("threats") or []):
        nm = (names.get("threats") or [None])[i] if i < len(names.get("threats") or []) else None
        t = {"name": nm, **t} if nm else dict(t)
        if not keep_list and nm in TAUGHT:
            t.pop("special_moves", None)
        th.append(t)
    if "threats" in s:
        s["threats"] = th
    return s


def probs(half, names):
    a = m.predict(student(half["state"], names), {"action": {"type": "choice", "instructions": half["instructions"], "criteria": half["options"]}})
    a = a[0] if isinstance(a, tuple) else a
    return a["action"]["probabilities"]


def judge(p, pa, pb, margin=0.0):
    """-> True/False/None: the named options' probability must be lower on the side the fact says, by > margin."""
    e = p["expect"]; s = lambda d, ks: sum(d.get(k, 0) for k in ks)
    if "drop_prob_sum" in e: return s(pa, e["drop_prob_sum"]) - s(pb, e["drop_prob_sum"]) > margin
    if "drop_prob_in_A" in e: return s(pb, e["drop_prob_in_A"]) - s(pa, e["drop_prob_in_A"]) > margin
    if "drop_prob_in_B" in e: return s(pa, e["drop_prob_in_B"]) - s(pb, e["drop_prob_in_B"]) > margin
    if e.get("check") == "attack_prob_shifts_up_when_guard_22":
        ks = [k for k in p["A"]["options"] if ATTACK.search(k)]; return s(pb, ks) - s(pa, ks) > margin
    return None


def blunder(p, pa, pb):
    """The bad half's top pick is the move the fact rules out (e.g. defend with a broken guard)."""
    e = p["expect"]
    for key, side in (("drop_prob_sum", pb), ("drop_prob_in_A", pa), ("drop_prob_in_B", pb)):
        if key in e:
            return max(side, key=side.get) in e[key]
    return None


res = collections.defaultdict(lambda: [0, 0, 0, 0]); rows = []
for p in pairs:
    names = p.get("names") or {"me": p.get("me"), "threats": [p.get("foe")]}
    pa, pb = probs(p["A"], names), probs(p["B"], names)
    ok, okm, bl = judge(p, pa, pb), judge(p, pa, pb, MARGIN), blunder(p, pa, pb)
    rows.append({"family": p["family"], "id": p["id"], "ok": ok, "ok_margin": okm, "blunder": bl, "pa": pa, "pb": pb})
    if ok is not None:
        r = res[p["family"]]; r[0] += 1; r[1] += int(ok); r[2] += int(okm); r[3] += int(bool(bl))
tot = [sum(v[i] for v in res.values()) for i in range(4)]
summary = {"model": model, "list": keep_list,
           "families (right way / by >0.05 / top pick is the ruled-out move)": {f: f"{v[1]}/{v[0]}  {v[2]}/{v[0]}  {v[3]}/{v[0]}" for f, v in sorted(res.items())},
           "all": f"{tot[1]}/{tot[0]} ({100 * tot[1] / max(1, tot[0]):.0f}%), by margin {tot[2]}/{tot[0]} ({100 * tot[2] / max(1, tot[0]):.0f}%), blunders {tot[3]}"}
print(json.dumps(summary, indent=1))
if out:
    Path(out).write_text("".join(json.dumps(r) + "\n" for r in rows) + json.dumps({"summary": summary}) + "\n", encoding="utf8")
