"""Model-free baselines on the flipped-fact dev pairs, same three numbers as eval_flips.py:
  random       - every option equally likely (the same in both halves, so it never passes; top pick drawn at random)
  most_common  - always the move picked most often in the training rows that is on this menu
A trained model has to clear both clearly for a family's score to mean anything.
  python -I r4/baselines_flips.py
"""
import json, collections, random

D = "C:/LF2-Remastered/neon-plan/data-r4"
HELD = {"flute_lift", "louis_armour_hp", "block_from_behind", "flip_air_invulnerable", "mp_unaffordable_special",
        "charge_into_standing_field"}
freq = collections.Counter()
for l in open(f"{D}/train.jsonl", encoding="utf-8"):
    r = json.loads(l)
    if r["rk"] in ("pos", "prior"):
        freq[next(iter(r["questions"]["action"]["target"]))] += 1
rng = random.Random(0)
res = {"random": collections.defaultdict(lambda: [0, 0]), "most_common": collections.defaultdict(lambda: [0, 0])}
for l in open(f"{D}/flips-dev-all.jsonl", encoding="utf-8"):
    pr = json.loads(l)
    bad = pr["B"] if pr["bad_side"] == "B" else pr["A"]
    names = list(bad["options"])
    kind = "text_also" if any(d.split(".")[0] in ("options", "instructions") for d in pr["diff"]) else "state_only"
    group = "ALL held out" if pr["family"] in HELD else "ALL trained"
    picks = {"random": rng.choice(names), "most_common": max(names, key=lambda n: freq[n])}
    for b, pick in picks.items():
        for key in (pr["family"], f"{group} [{kind}]"):
            v = res[b][key]; v[0] += 1; v[1] += int(pick in pr["ruled_out"])
out = {b: {k: f"pass 0/{v[0]}, top pick ruled out {v[1]}/{v[0]}" for k, v in sorted(t.items())} for b, t in res.items()}
print(json.dumps(out, indent=1))
