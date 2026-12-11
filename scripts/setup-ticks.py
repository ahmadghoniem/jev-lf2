"""Ticks from a keyed special's pick (exec start) to its first action key (defend/attack/jump), per saved run.
python -I scripts/setup-ticks.py <runs dir> [N newest student runs]"""
import json, sys, os, collections
root = sys.argv[1]; N = int(sys.argv[2]) if len(sys.argv) > 2 else 80
runs = []
for r in sorted(os.listdir(root), reverse=True):
    m = os.path.join(root, r, "manifest.json")
    if not os.path.exists(m): continue
    try: man = json.load(open(m, encoding="utf8"))
    except Exception: continue
    if man.get("policy") != "student": continue
    runs.append((r, man))
    if len(runs) >= N: break
lat = collections.Counter(); outcome = collections.Counter(); by_move = collections.defaultdict(list)
for r, man in runs:
    k = man.get("keys", {}); act = {k.get("defend"), k.get("attack"), k.get("jump")} - {None}
    cur = None
    def close(c, how):
        if c is None: return
        outcome[how] += 1
    for line in open(os.path.join(root, r, "ticks.jsonl"), encoding="utf8"):
        try: t = json.loads(line)
        except Exception: continue
        ex = t.get("exec") or {}
        eid, a = ex.get("id"), ex.get("action") or ""
        if cur and eid != cur["id"]:
            if not cur["done"]:
                outcome["same special re-picked" if a == cur["a"] else ("replaced by other pick" if (ex.get("by") not in ("idle", None) and not t.get("reflex")) else "reflex/idle took over")] += 1
            cur = None
        if cur is None and a.startswith("special_") and ex.get("by") not in ("idle", None):
            cur = {"id": eid, "a": a, "t0": t["tick"], "done": False}
        if cur and not cur["done"] and act & set(t.get("pressed") or []):
            d = t["tick"] - cur["t0"]; cur["done"] = True
            outcome["pressed"] += 1; lat[min(d, 40)] += 1; by_move[cur["a"]].append(d)
print(f"runs {len(runs)} ({runs[-1][0]} .. {runs[0][0]})")
print("outcomes", dict(outcome))
tot = sum(lat.values()); acc = 0
for d in sorted(lat):
    acc += lat[d]
    if d in (0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 30, 40): print(f"  first key within {d:>2} ticks: {acc/tot:.0%} ({acc}/{tot})")
for a, v in sorted(by_move.items(), key=lambda x: -len(x[1]))[:12]:
    v.sort(); print(f"  {a:32} n={len(v):4} median {v[len(v)//2]} p90 {v[int(len(v)*.9)]}")
