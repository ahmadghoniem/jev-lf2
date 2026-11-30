"""For each block against Firen's run (as block_vs_firerun.py picks them), the ticks up to our first burning frame
(203-204) within W ticks (argv 1, default 40): our frame on the tick before the burn, Firen's frame and side (dx sign
against our facing), and who held the keys (source, reflexKind, action) on the 3 ticks before. Tells whether the burn
began while the block pose was up, after it ended, or after the guard broke, and from the run's body (Firen 257-261)
or not.   python -I firerun_burn_path.py [W]"""
import json, glob, sys
from collections import Counter
W = int(sys.argv[1]) if len(sys.argv) > 1 else 40
summary = Counter(); rows = []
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
        nxt = ticks[i:i + 1 + W]
        b = next((k for k, u in enumerate(nxt) if u["me"].get("frame") in (203, 204)), None)
        if b is None or b == 0: summary["no burn in window" if b is None else "burning at start"] += 1; continue
        pre = nxt[b - 1]; fu = next((x for x in pre["threats"] if x.get("name") == "Firen"), pre["threats"][0])
        fr = pre["me"].get("frame")
        pose = "blocking (110-111)" if fr in (110, 111) else "guard broken (112-114)" if fr in (112, 113, 114) else f"frame {fr}"
        ahead = (fu.get("dx") or 0) * (1 if pre["me"].get("facing") == "right" else -1)
        body = "Firen in run frames" if 257 <= (fu.get("frame") or 0) <= 261 else f"Firen frame {fu.get('frame')}"
        side = "in front" if ahead > 0 else "behind"
        summary[(pose, body, side)] += 1
        keys = [(u.get("source"), u.get("reflexKind"), u.get("action")) for u in nxt[max(0, b - 3):b]]
        rows.append((run, t["tick"], nxt[b]["tick"], pose, body, f"dx {fu.get('dx')} {side}", keys))
for k, v in summary.most_common(): print(f"{v:3d}  {k}")
for r in rows[:40]: print(*r)
