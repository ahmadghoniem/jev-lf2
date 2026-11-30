"""Scan runs: games where Louis is the enemy, and our own special_transform picks (+ HP)."""
import json, os, collections, sys
R = "C:/LF2-Remastered/jev-harness/runs"
vsLouis = collections.Counter(); trans = []; diag = collections.Counter(); dash = collections.Counter()
for run in sorted(os.listdir(R)):
    p = f"{R}/{run}/judgements.jsonl"
    if not os.path.exists(p): continue
    day = run[:10]; enemies = set(); me = None
    for line in open(p, encoding="utf8", errors="replace"):
        try: j = json.loads(line, strict=False)
        except Exception: continue
        a = j.get("arena") or {}
        me = (a.get("me") or {}).get("name", me)
        for e in a.get("threats") or []:
            if isinstance(e, dict) and e.get("name"): enemies.add(e["name"])
        act = j.get("action")
        if act == "special_transform": trans.append((run, me, (a.get("me") or {}).get("hp")))
        crit = (j.get("criteria") or {}).get("action") or {}
        if "dash_attack" in crit and "diagonal" in crit["dash_attack"].lower():
            diag[(day, "offered")] += 1
            if act == "dash_attack": diag[(day, "picked")] += 1
    if "Louis" in enemies: vsLouis[(day, me)] += 1
print("games vs enemy Louis:", sum(vsLouis.values())); print(sorted(vsLouis.items())[-15:])
print("our transform picks:", len(trans)); print(trans[-15:])
print("diagonal dash by day:", sorted(diag.items()))
