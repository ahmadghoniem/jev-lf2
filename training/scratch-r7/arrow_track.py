"""Tracks each deep_ball / davis_ball meeting with henry_arrow1: the gap (ball dx - arrow dx) tick by tick, so a sign change
means they passed through each other, and the arrow's dx motion shows whether it was knocked back."""
import json, glob
for man in glob.glob("C:/LF2-Remastered/jev-harness/runs/*/manifest.json"):
    try: m = json.load(open(man, encoding="utf8"))
    except Exception: continue
    if "Henry" not in (m.get("character"), m.get("vs")): continue
    ticks = []
    for l in open(man.replace("manifest.json", "ticks.jsonl"), encoding="utf8"):
        try: t = json.loads(l)
        except Exception: continue
        if t.get("me"): ticks.append(t)
    seen = set()
    for i, t in enumerate(ticks):
        for a in [x for x in t.get("items") or [] if x.get("name") == "henry_arrow1" and x.get("state") == "flying"]:
            for b in [e for e in t.get("energy") or [] if e.get("name") in ("deep_ball",) and e.get("side") != a.get("side")]:
                if abs(b["dx"] - a["dx"]) > 40 or abs(b["dz"] - a["dz"]) > 15 or (a["slot"], b["slot"]) in seen: continue
                seen.add((a["slot"], b["slot"])); row = []
                for u in ticks[i:i + 8]:
                    ia = next((x for x in u.get("items") or [] if x["slot"] == a["slot"]), None)
                    eb = next((x for x in u.get("energy") or [] if x["slot"] == b["slot"]), None)
                    row.append(f"{u['tick']}: arrow {ia['dx'] if ia else '-'}/{ia['state'][:3] if ia else ''} ball {eb['dx'] if eb else '-'} hp {eb.get('hp') if eb else ''}")
                print(man.split("runs")[1][1:20], m.get("character"), "v", m.get("vs")); print("   " + " | ".join(row))
