"""Logged games: how long our block pose lasts. For each stretch of consecutive ticks in frame 110 entered from outside
110/111 and left without a blocked hit (no 111 in it), its length in ticks, what frame follows, and how many ticks pass
before the next block (110) when the keys held Defend again within 6 ticks.  python -I block_length.py [run_prefix]"""
import json, glob, sys
from collections import Counter
pre = sys.argv[1] if len(sys.argv) > 1 else "2026-11-25T2"
lens = Counter(); after = Counter(); regap = Counter()
for man in glob.glob(f"C:/LF2-Remastered/jev-harness/runs/{pre}*/manifest.json"):
    ticks = []
    for l in open(man.replace("manifest.json", "ticks.jsonl"), encoding="utf8"):
        try: t = json.loads(l)
        except Exception: continue
        if t.get("me"): ticks.append(t)
    i = 0
    while i < len(ticks):
        if ticks[i]["me"].get("frame") == 110 and i > 0 and ticks[i - 1]["me"].get("frame") not in (110, 111) \
                and ticks[i]["tick"] == ticks[i - 1]["tick"] + 1:
            j = i
            while j + 1 < len(ticks) and ticks[j + 1]["me"].get("frame") == 110 and ticks[j + 1]["tick"] == ticks[j]["tick"] + 1: j += 1
            if j + 1 < len(ticks) and ticks[j + 1]["me"].get("frame") != 111 and ticks[j + 1]["tick"] == ticks[j]["tick"] + 1:
                lens[j - i + 1] += 1; after[ticks[j + 1]["me"].get("frame")] += 1
                # next block within 6 ticks, with Defend among the keys meanwhile
                for k in range(j + 1, min(j + 8, len(ticks))):
                    if ticks[k]["me"].get("frame") == 110:
                        regap[ticks[k]["tick"] - ticks[j]["tick"] - 1] += 1; break
            i = j + 1
        else: i += 1
print("ticks in frame 110 (no blocked hit):", sorted(lens.items()))
print("frame after it:", after.most_common(5))
print("ticks out of the block before the next one (when within 6):", sorted(regap.items()))
