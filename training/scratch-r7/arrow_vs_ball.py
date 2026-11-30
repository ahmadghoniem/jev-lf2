"""Logged games: what happens when an energy ball and Henry's plain arrow (henry_arrow1, a flying item) meet.
For each run with Henry in it, find ticks where a flying henry_arrow1 and an opposing energy ball are within 40 of each
other on the same line (|dz| <= 15), then report each one's fate over the next 6 ticks: still flying / gone / lying."""
import json, glob, sys
from collections import Counter

out = Counter(); examples = []
for man in glob.glob("C:/LF2-Remastered/jev-harness/runs/*/manifest.json"):
    try:
        m = json.load(open(man, encoding="utf8"))
    except Exception:
        continue
    if "Henry" not in (m.get("character"), m.get("vs")) and "Henry" not in str(m.get("vs")):
        continue
    ticks = []
    try:
        for l in open(man.replace("manifest.json", "ticks.jsonl"), encoding="utf8"):
            t = json.loads(l)
            if t.get("me"):
                ticks.append(t)
    except Exception:
        continue
    seen = set()
    for i, t in enumerate(ticks):
        arrows = [x for x in t.get("items") or [] if x.get("name") == "henry_arrow1" and x.get("state") == "flying"]
        balls = t.get("energy") or []
        for a in arrows:
            for b in balls:
                if b.get("side") == a.get("side"):
                    continue
                if abs((b.get("dx") or 0) - (a.get("dx") or 0)) > 40 or abs((b.get("dz") or 0) - (a.get("dz") or 0)) > 15:
                    continue
                key = (a.get("slot"), b.get("slot"))
                if key in seen:
                    continue
                seen.add(key)
                fa = fb = "flying"
                for u in ticks[i + 1:i + 7]:
                    ia = next((x for x in u.get("items") or [] if x.get("slot") == a.get("slot")), None)
                    eb = next((x for x in u.get("energy") or [] if x.get("slot") == b.get("slot")), None)
                    fa = "gone" if ia is None else ia.get("state")
                    fb = "gone" if eb is None else (eb.get("state") or "flying")
                out[(b.get("name"), fa, fb)] += 1
                if len(examples) < 12:
                    examples.append((man.split("runs")[1][1:20], t["tick"], b.get("name"), fa, fb))
for k, v in out.most_common():
    print(v, "ball", k[0], "| arrow after:", k[1], "| ball after:", k[2])
for e in examples:
    print("  e.g.", e)
