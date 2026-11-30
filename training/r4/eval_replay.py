"""Natural replay check (Muse round 3, item c), before any games: held-out moments from games on/after Nov 22 (none in
training rows, baselines or pairs), each in the student's copy (data-r4/val.jsonl), read by a model in two option orders.
Reports: share of top picks per move vs the logged play; top-1 on known-bad contexts (defend with our guard broken, a
special we cannot pay for while an affordable option exists); agreement with clearly good logged moves (rk=pos);
pair concordance; how often the top pick changes when the option order is reversed.
  .venv/Scripts/python.exe -I eval_replay.py <model folder> [--limit 1500]
"""
import json, sys, random, collections

model = sys.argv[1]; limit = int(sys.argv[sys.argv.index("--limit") + 1]) if "--limit" in sys.argv else 1500
sys.path.insert(0, model)
from vela3_encoder import DecisionEncoder  # noqa: E402

m = DecisionEncoder.load(model)
rows = [json.loads(l) for l in open(r"C:/LF2-Remastered/neon-plan/data-r4/val.jsonl", encoding="utf8")]
random.Random(0).shuffle(rows); rows = rows[:limit]


def top(state, q, order):
    crit = {n: q["options"][n] for n in order}
    a = m.predict(state, {"action": {"type": "choice", "instructions": q["instructions"], "criteria": crit}})
    a = a[0] if isinstance(a, tuple) else a
    p = a["action"]["probabilities"]; return max(p, key=p.get), p


share_model, share_log = collections.Counter(), collections.Counter()
bad = collections.Counter(); bad_n = collections.Counter(); flips = pos_hit = pos_n = conc = conc_n = 0
for r in rows:
    q = r["questions"]["action"]; names = list(q["options"])
    t1, p = top(r["state"], q, names); t2, _ = top(r["state"], q, names[::-1])
    flips += int(t1 != t2); share_model[t1] += 1; share_log[r["outcome"]["action"]] += 1
    me = r["state"].get("me", {}) if isinstance(r["state"], dict) else {}
    if str(me.get("guard_state")) == "broken" and "defend" in names:
        bad_n["defend, guard broken"] += 1; bad["defend, guard broken"] += int(t1 == "defend")
    blocked = set(q.get("blocked") or [])
    if blocked and len(blocked) < len(names):
        bad_n["special it cannot pay for"] += 1; bad["special it cannot pay for"] += int(t1 in blocked)
    if r.get("rk") == "pos":
        pos_n += 1; pos_hit += int(t1 == r["outcome"]["action"])
    if r.get("rk") == "pair":
        conc_n += 1; conc += int(p.get(r["pair"][0], 0) > p.get(r["pair"][1], 0))
n = len(rows)
out = {
    "model": model, "moments": n,
    "top pick changes when the option order is reversed": f"{flips}/{n} ({100 * flips / n:.1f}%)",
    "bad picks": {k: f"{bad[k]}/{bad_n[k]}" for k in bad_n},
    "agrees with clearly good logged moves": f"{pos_hit}/{pos_n}",
    "pair concordance": f"{conc}/{conc_n}",
    "top picks: model vs logged (share %)": {k: f"{100 * share_model[k] / n:.1f} vs {100 * share_log[k] / n:.1f}"
                                            for k, _ in (share_model + share_log).most_common(14)},
}
print(json.dumps(out, indent=1))
