"""Logged games: an energy ball and Henry's flying plain arrow (henry_arrow1, items state 'flying') on opposite sides
whose x order flips between two ticks (they crossed, or met), split by their height gap (|dy diff|) and depth gap at
the last tick before the flip, and what each was doing on the tick after: still flying, gone, or another state.
  python -I arrow_ball_cross.py [runs_glob]"""
import json, glob, sys
from collections import Counter
pat = sys.argv[1] if len(sys.argv) > 1 else "C:/LF2-Remastered/jev-harness/runs/*/manifest.json"
out = Counter(); ex = {}
for man in glob.glob(pat):
    try: m = json.load(open(man, encoding="utf8"))
    except Exception: continue
    if "Henry" not in (m.get("character"), m.get("vs")): continue
    ticks = []
    try:
        for l in open(man.replace("manifest.json", "ticks.jsonl"), encoding="utf8"):
            try: t = json.loads(l)
            except Exception: continue
            if t.get("me"): ticks.append(t)
    except Exception: continue
    run = man.replace("\\", "/").split("/")[-2]
    for p, q in zip(ticks, ticks[1:]):
        if q["tick"] != p["tick"] + 1: continue
        for a in [x for x in p.get("items") or [] if x.get("name") == "henry_arrow1" and x.get("state") == "flying"]:
            for b in p.get("energy") or []:
                if b.get("side") == a.get("side") or b.get("dx") is None or a.get("dx") is None: continue
                a2 = next((x for x in q.get("items") or [] if x.get("slot") == a.get("slot")), None)
                b2 = next((x for x in q.get("energy") or [] if x.get("slot") == b.get("slot")), None)
                gap0 = b["dx"] - a["dx"]
                if abs(gap0) > 120: continue
                # crossed: both still there and the x order flipped; met: one or both gone within 70 in x
                crossed = a2 and b2 and (b2["dx"] - a2["dx"]) * gap0 <= 0
                met = (not a2 or not b2 or (a2.get("state") != "flying")) and abs(gap0) <= 70
                if not (crossed or met): continue
                dy = abs((b.get("dy") or 0) - (a.get("dy") or 0)); dz = abs((b.get("dz") or 0) - (a.get("dz") or 0))
                band = ("dz>15" if dz > 15 else "dy<=20" if dy <= 20 else "dy 21-40" if dy <= 40 else "dy>40")
                fa = "gone" if not a2 else a2.get("state"); fb = "gone" if not b2 else (b2.get("state") or "flying")
                k = (band, b["name"] == "deep_ball", fa, fb); out[k] += 1
                ex.setdefault(k, (run, p["tick"], b["name"], dy, dz))
for k, v in sorted(out.items(), key=lambda kv: (kv[0][0], -kv[1])):
    print(f"{v:4d}  {k[0]:9s} {'deep' if k[1] else 'other'}  arrow next tick: {k[2]:8s} ball next tick: {k[3]:8s}  e.g. {ex[k]}")
