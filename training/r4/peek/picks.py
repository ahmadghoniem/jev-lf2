"""Per-pair top picks for a few flip families. python -I picks.py <model> <family,...>"""
import json, sys, collections
model, fams = sys.argv[1], set(sys.argv[2].split(","))
sys.path.insert(0, model)
from vela3_encoder import DecisionEncoder
m = DecisionEncoder.load(model)
def probs(h, names):
    a = m.predict(h["state"], {"action": {"type": "choice", "instructions": h["instructions"], "criteria": {n: h["options"][n] for n in names}}})
    a = a[0] if isinstance(a, tuple) else a
    return a["action"]["probabilities"]
c = collections.defaultdict(collections.Counter)
for line in open("C:/LF2-Remastered/neon-plan/data-r4/flips-dev-all.jsonl", encoding="utf8"):
    pr = json.loads(line)
    if pr["family"] not in fams: continue
    names = list(pr["A"]["options"])
    for side in "AB":
        p = probs(pr[side], names); top = max(p, key=p.get)
        tag = "bad" if side == pr["bad_side"] else "good"
        c[(pr["family"], tag)][top + ("*" if top in pr["ruled_out"] else "")] += 1
for k, v in sorted(c.items()): print(k, dict(v.most_common()))
