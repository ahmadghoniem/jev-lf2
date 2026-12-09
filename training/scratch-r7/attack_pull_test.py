"""python -I attack_pull_test.py: a refutable check of the attack-pull explanation (the owner, 12-05: "i'd want
refutable proof"). Prediction: in the natural training rows where a threat is on the way, the move shown as good is
mostly an attack, and the probe fails are the moves training showed most for that fighter under threat."""
import json, collections, sys
sys.path.insert(0, "C:/LF2-Remastered/jev-harness/training/scratch-r7")
NOT_ATTACK = {"wait", "defend", "roll_away", "jump_up", "jump_over", "run_in", "run_out", "close_distance", "close_in",
              "flip_up", "stay_down", "pick_up", "drop", "turn_around"}
rows = [json.loads(l) for l in open("C:/LF2-Remastered/jev-harness/training/data-t5/train.jsonl", encoding="utf-8")]
def threat(r, horizon=12):
    return any((d.get("arrives_in_ticks") is not None and d["arrives_in_ticks"] <= horizon) for d in r["state"].get("danger") or [])
c = collections.Counter(); per = collections.defaultdict(collections.Counter); allc = collections.Counter()
for r in rows:
    a = r["outcome"]["action"]; me = r["state"]["me"]["name"]
    t = threat(r)
    c["threat" if t else "calm", "attack" if a not in NOT_ATTACK else "other"] += 1
    if t: per[me][a] += 1
    allc[a] += 1
print("natural training rows (all shown as good moves):", len(rows))
for k in ("threat", "calm"):
    n = c[k, "attack"] + c[k, "other"]
    print(f"  {k}: {n} rows, attack {c[k, 'attack']} ({c[k, 'attack'] / max(n, 1):.0%}), not attack {c[k, 'other']}")
print("most shown moves under threat, per fighter:")
for me, cc in sorted(per.items(), key=lambda x: -sum(x[1].values())):
    print(f"  {me} ({sum(cc.values())}): {cc.most_common(5)}")
fl = [json.loads(l) for l in open("C:/LF2-Remastered/jev-harness/training/data-t5/flips-train.jsonl", encoding="utf-8")]
print("flip rows:", len(fl), "keys:", list(fl[0].keys())[:12])
