"""python -I cloud_effort_slice.py [n]: a slice of n quiz questions (every 98/n-th, so clash and multi-fact both
appear) asked through Nexus auto with the Fact School primer at reasoning effort none and low; engine-graded against
loop-head's picks. Results: local-results/cloud-effort-slice.json."""
import json, re, sys, time, urllib.request, urllib.error
from pathlib import Path
src = open(Path(__file__).with_name("cloud_compare.py"), encoding="utf8").read()
exec(src.split("def ask")[0])  # ROOT, KEY, FACTS, primer
n = int(sys.argv[1]) if len(sys.argv) > 1 else 16
rows = [json.loads(l) for f in ("clash-probes.jsonl", "multifact-probes.jsonl") for l in open(ROOT / "neon-plan/data-t5" / f, encoding="utf8")]
rows = rows[::max(1, len(rows) // n)][:n]
student = {r["id"]: r for r in json.load(open(ROOT / "neon-plan/scratch-r7/local-results/cheap-check-loop-head-s100.json"))}
out = []
for r in rows:
    q = r["questions"]["action"]; s = r["state"]
    names = {(s.get("me") or {}).get("name")} | {t.get("name") for t in s.get("threats") or []}
    prompt = ("You control a fighter in Little Fighter 2.\n\n" + primer(names) + "The game state now:\n" + json.dumps(s, ensure_ascii=False)
              + "\n\n" + q["instructions"] + "\nOptions:\n" + "\n".join(f"- {k}: {v}" for k, v in q["options"].items())
              + "\n\nAnswer with exactly one option name and nothing else.")
    row = {"id": r["id"], "student": student[r["id"]]["pred"], "student_fail": student[r["id"]]["fail"]}
    for effort in ("none", "low"):
        b = {"model": "auto", "messages": [{"role": "user", "content": prompt}], "max_tokens": 12000, "temperature": 0,
             "reasoning_effort": effort}
        req = urllib.request.Request("https://api.fireworks.ai/inference/v1/chat/completions", json.dumps(b).encode(),
                                     {"Authorization": f"Bearer {KEY}", "Content-Type": "application/json"})
        t0 = time.perf_counter()
        d = json.load(urllib.request.urlopen(req, timeout=300))
        text = (d["choices"][0]["message"].get("content") or "").strip()
        pick = next((k for k in sorted(q["options"], key=len, reverse=True) if re.search(rf"\b{re.escape(k)}\b", text)), None)
        grade = None if pick is None else "fail" if pick in r["fails"] else "ungraded" if pick in (r.get("ungraded") or []) else "pass"
        u = d.get("usage") or {}
        row[effort] = {"pick": pick, "grade": grade, "ms": round((time.perf_counter() - t0) * 1000), "model": d.get("model"),
                       "reasoning": (u.get("completion_tokens_details") or {}).get("reasoning_tokens"), "cost": u.get("cost")}
    out.append(row)
    print(r["id"][-28:], "| student", row["student"], "fail" if row["student_fail"] else "ok",
          "| none", row["none"]["pick"], row["none"]["grade"], row["none"]["ms"], "| low", row["low"]["pick"], row["low"]["grade"], row["low"]["ms"], flush=True)
(ROOT / "neon-plan/scratch-r7/local-results/cloud-effort-slice.json").write_text(json.dumps(out, indent=1), encoding="utf8")
for e in ("none", "low"):
    g = [x[e]["grade"] for x in out]; ms = sorted(x[e]["ms"] for x in out)
    print(e, {k: g.count(k) for k in ("pass", "ungraded", "fail", None)}, "median ms", ms[len(ms) // 2],
          "models", sorted({x[e]["model"] for x in out}))
print("student fails", sum(x["student_fail"] for x in out), "of", len(out), "| cost", round(sum((x[e]["cost"] or 0) for x in out for e in ("none", "low")), 3))
