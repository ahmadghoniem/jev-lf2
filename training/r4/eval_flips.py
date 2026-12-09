""".venv/Scripts/python.exe -I eval_flips.py <model folder> [--no-state] [files...]"""
import json, sys, collections
args = [a for a in sys.argv[1:] if a != "--no-state"]; NO_STATE = "--no-state" in sys.argv
model = args[0]
files = args[1:] or [r"C:/LF2-Remastered/jev-harness/training/data-r4/flips-dev-all.jsonl"]
HELD = {"sonata_lift", "louis_armour_hp", "block_from_behind", "flip_air_invulnerable", "mp_unaffordable_special",
        "charge_into_standing_field"}
sys.path.insert(0, model)
from vela3_encoder import DecisionEncoder
m = DecisionEncoder.load(model)


def probs(h, names):
    a = m.predict({} if NO_STATE else h["state"], {"action": {"type": "choice", "instructions": h["instructions"], "criteria": {n: h["options"][n] for n in names}}})
    a = a[0] if isinstance(a, tuple) else a
    return a["action"]["probabilities"]


fam = collections.defaultdict(lambda: [0, 0, 0.0, 0, False])
split = collections.defaultdict(lambda: [0, 0, 0])
for f in files:
    for line in open(f, encoding="utf8"):
        pr = json.loads(line); names = list(pr["A"]["options"])
        pa, pb = probs(pr["A"], names), probs(pr["B"], names)
        sa, sb = sum(pa[r] for r in pr["ruled_out"]), sum(pb[r] for r in pr["ruled_out"])
        bad = pb if pr["bad_side"] == "B" else pa
        drop = (sa - sb) if pr["bad_side"] == "B" else (sb - sa)
        v = fam[pr["family"]]; v[0] += 1; v[1] += int(drop > 0.05); v[2] += drop; v[3] += int(max(bad, key=bad.get) in pr["ruled_out"])
        v[4] = v[4] or bool(pr.get("held_out")) or pr["family"] in HELD
        kind = "text_also" if any(d.split(".")[0] in ("options", "instructions") for d in pr.get("diff", [])) else "state_only"
        for key in ((pr["family"], kind), ("ALL trained" if pr["family"] not in HELD else "ALL held out", kind)):
            s = split[key]; s[0] += 1; s[1] += int(drop > 0.05); s[2] += int(max(bad, key=bad.get) in pr["ruled_out"])
out = {k: f"{'held out  ' if v[4] else ''}pass {v[1]}/{v[0]}, mean drop {v[2] / v[0]:+.3f}, top pick ruled out {v[3]}/{v[0]}" for k, v in sorted(fam.items())}
by_kind = {f"{f} [{k}]": f"pass {s[1]}/{s[0]}, top pick ruled out {s[2]}/{s[0]}" for (f, k), s in sorted(split.items())}
print(json.dumps({"model": model, "no_state": NO_STATE, "families": out, "by_kind": by_kind}, indent=1))
