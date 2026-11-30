"""Logged games against Firen: every time our fighter is in the block pose (frames 110-111) with Firen in his fire run
(frames 257-261, the frames with the run's hit box) within 60 in x and 15 in depth, what our fighter is doing over the
next W ticks (argv 1, default 8): did the block hold (frame 111, a blocked hit, then 110 or standing) or did the hit go through (burning,
falling)? Also HP lost.  python -I block_vs_firerun.py [W]"""
import json, glob
from collections import Counter
import sys
W = int(sys.argv[1]) if len(sys.argv) > 1 else 8
out = Counter(); ex = {}
for man in glob.glob("C:/LF2-Remastered/jev-harness/runs/*/manifest.json"):
    try: m = json.load(open(man, encoding="utf8"))
    except Exception: continue
    if "Firen" not in str(m.get("vs")): continue
    run = man.replace("\\", "/").split("/")[-2]
    ticks = []
    try:
        for l in open(man.replace("manifest.json", "ticks.jsonl"), encoding="utf8"):
            try: t = json.loads(l)
            except Exception: continue
            if t.get("me") and t.get("threats"): ticks.append(t)
    except Exception: continue
    last = -99
    for i, t in enumerate(ticks):
        f = next((x for x in t["threats"] if x.get("name") == "Firen"), t["threats"][0])
        if not (257 <= (f.get("frame") or 0) <= 261 and t["me"].get("frame") in (110, 111)): continue
        if abs(f.get("dx") or 999) > 60 or abs(f.get("dz") or 99) > 15 or t["tick"] - last < 20: continue
        last = t["tick"]
        nxt = ticks[i + 1:i + 1 + W]
        doings = [u["me"].get("doing") for u in nxt]
        frames = [u["me"].get("frame") for u in nxt]
        hp = t["me"]["hp"] - min([u["me"]["hp"] for u in nxt] or [t["me"]["hp"]])
        res = ("went through: burning" if "burning" in doings else "went through: falling" if any(d in ("falling", "knocked_down") for d in doings)
               else "broke guard" if "broken_guard" in doings else "held (111 blocked hit)" if 111 in frames else "no contact seen")
        out[res] += 1; ex.setdefault(res, []).append((run, t["tick"], hp))
for k, v in out.most_common():
    print(f"{v:4d}  {k}   e.g. {ex[k][:4]}")
