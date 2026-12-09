"""python -I cloud_effort_failures.py: the owner, 12-05: "let's also try the failures and see if med effort or high can
answer them better". Every question of the 40-question slice (cloud-reword-slice.json) that the cloud model failed or
left empty in either wording is asked again in both wordings at reasoning effort medium and high, through Nexus auto,
keeping the full reply so each verdict can be checked by hand. Results: local-results/cloud-effort-failures.json."""
import json
from pathlib import Path

HERE = Path(__file__).parent
exec(open(HERE / "cloud_reword_slice.py", encoding="utf8").read().split("\nout = []")[0])  # rows, messages, call, grade
prev = {x["id"]: x for x in json.loads((HERE / "local-results/cloud-reword-slice.json").read_text(encoding="utf8"))}
todo = [r for r in rows if {prev[r["id"]][w]["grade"] for w in ("original", "reworded")} & {"fail", None}]
out = []
for r in todo:
    opts = r["questions"]["action"]["options"]
    row = {"id": r["id"], "student": prev[r["id"]]["student"], "fails": r["fails"], "ungraded": r.get("ungraded") or [],
           "low": {w: {"pick": prev[r["id"]][w]["pick"], "grade": prev[r["id"]][w]["grade"]} for w in ("original", "reworded")}}
    for effort in ("medium", "high"):
        for name, msgs in messages(r):
            pick, ms, model, cost, text = call(msgs, opts, effort, keep=6000)
            row.setdefault(effort, {})[name] = {"pick": pick, "grade": grade(r, pick), "ms": ms, "model": model,
                                                "cost": cost, "text": text}
            print(r["id"][-40:], effort, name, pick, grade(r, pick), ms, model, flush=True)
    out.append(row)
(HERE / "local-results/cloud-effort-failures.json").write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding="utf8")
for effort in ("low", "medium", "high"):
    for w in ("original", "reworded"):
        g = [x[effort][w]["grade"] for x in out]
        print(effort, w, {k: g.count(k) for k in ("pass", "ungraded", "fail", None)})
print("cost", round(sum((x[e][w]["cost"] or 0) for x in out for e in ("medium", "high") for w in ("original", "reworded")), 3))
