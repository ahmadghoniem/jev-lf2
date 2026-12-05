"""python -I cloud_reword_slice.py [n]: n quiz questions through Nexus auto at reasoning effort low, each asked twice:
the original wording (raw JSON state) and a reworded one (the rules as a system message, the state as plain sentences,
the clock spelt out, a short reason before the answer). Engine-graded, against loop-head's picks.
Results: local-results/cloud-reword-slice.json."""
import json, re, sys, time, urllib.request
from pathlib import Path
exec(open(Path(__file__).with_name("cloud_compare.py"), encoding="utf8").read().split("def ask")[0])  # ROOT, KEY, primer
n = int(sys.argv[1]) if len(sys.argv) > 1 else 40
rows = [json.loads(l) for f in ("clash-probes.jsonl", "multifact-probes.jsonl") for l in open(ROOT / "neon-plan/data-t5" / f, encoding="utf8")]
rows = rows[1::max(1, len(rows) // n)][:n]
student = {r["id"]: r for r in json.load(open(ROOT / "neon-plan/scratch-r7/local-results/cheap-check-loop-head-s100.json"))}


def words(d, skip=("name",)):
    return "; ".join(f"{k.replace('_', ' ')} {v}" for k, v in d.items() if k not in skip and v not in (None, "", []))


def scene(s):
    me = s.get("me") or {}
    lines = [f"You are {me.get('name')}: {words(me)}."]
    for t in s.get("threats") or []:
        lines.append(f"Enemy {t.get('name')}: {words(t)}.")
    for a in s.get("allies") or []:
        lines.append(f"Ally {a.get('name')}: {words(a)}.")
    for d in s.get("danger") or []:
        lines.append(f"Incoming: {d.get('what')}, {words(d, ('what',))}.")
    if not s.get("danger"):
        lines.append("Nothing is flying at you.")
    if s.get("phase"):
        lines.append(f"Fight: {words(s['phase'])}.")
    return "\n".join(lines)


def call(messages, options, effort="low", keep=300):
    b = {"model": "auto", "messages": messages, "max_tokens": 12000, "temperature": 0, "reasoning_effort": effort}
    req = urllib.request.Request("https://api.fireworks.ai/inference/v1/chat/completions", json.dumps(b).encode(),
                                 {"Authorization": f"Bearer {KEY}", "Content-Type": "application/json"})
    t0 = time.perf_counter(); d = json.load(urllib.request.urlopen(req, timeout=300))
    text = (d["choices"][0]["message"].get("content") or "").strip()
    last = text.splitlines()[-1] if text else ""
    m = re.search(r"ANSWER:\s*([\w]+)", text)
    pick = m.group(1) if m and m.group(1) in options else next(
        (k for k in sorted(options, key=len, reverse=True) if re.search(rf"\b{re.escape(k)}\b", last)), None)
    return pick, round((time.perf_counter() - t0) * 1000), d.get("model"), (d.get("usage") or {}).get("cost"), text[-keep:]


def messages(r):
    q = r["questions"]["action"]; s = r["state"]; opts = q["options"]
    names = {(s.get("me") or {}).get("name")} | {t.get("name") for t in s.get("threats") or []}
    menu = "\n".join(f"- {k}: {v}" for k, v in opts.items())
    original = [{"role": "user", "content": "You control a fighter in Little Fighter 2.\n\n" + primer(names)
                 + "The game state now:\n" + json.dumps(s, ensure_ascii=False) + "\n\n" + q["instructions"]
                 + "\nOptions:\n" + menu + "\n\nAnswer with exactly one option name and nothing else."}]
    reworded = [{"role": "system", "content": "You are an expert Little Fighter 2 player choosing your fighter's next "
                 "move. The game runs at 30 ticks a second. These facts about the game are exact; rely on them:\n\n"
                 + primer(names)},
                {"role": "user", "content": "The fight right now:\n" + scene(s) + "\n\nYour moves (each says what it does "
                 "and when, counted in ticks from now):\n" + menu + "\n\nWork out what each serious candidate leads to "
                 "against what is happening now (what is incoming and when it arrives, what the enemy is doing, your "
                 "MP and guard), in at most three short sentences. Then give the move on the last line as "
                 "ANSWER: <move name>."}]
    return (("original", original), ("reworded", reworded))


def grade(r, pick):
    return None if pick is None else "fail" if pick in r["fails"] else "ungraded" if pick in (r.get("ungraded") or []) else "pass"


out = []  # cloud_effort_failures.py runs everything above this line for its helpers
for r in rows:
    opts = r["questions"]["action"]["options"]
    row = {"id": r["id"], "student": student[r["id"]]["pred"], "student_fail": student[r["id"]]["fail"]}
    for name, msgs in messages(r):
        pick, ms, model, cost, tail = call(msgs, opts)
        row[name] = {"pick": pick, "grade": grade(r, pick), "ms": ms, "model": model, "cost": cost, "tail": tail}
    out.append(row)
    print(r["id"][-26:], "| student", row["student"], "FAIL" if row["student_fail"] else "ok", "| orig", row["original"]["pick"],
          row["original"]["grade"], "| reword", row["reworded"]["pick"], row["reworded"]["grade"], row["reworded"]["ms"], flush=True)
(ROOT / "neon-plan/scratch-r7/local-results/cloud-reword-slice.json").write_text(json.dumps(out, indent=1), encoding="utf8")
for e in ("original", "reworded"):
    g = [x[e]["grade"] for x in out]; ms = sorted(x[e]["ms"] for x in out)
    print(e, {k: g.count(k) for k in ("pass", "ungraded", "fail", None)}, "median ms", ms[len(ms) // 2])
print("student fails", sum(x["student_fail"] for x in out), "of", len(out),
      "| cost", round(sum((x[e]["cost"] or 0) for x in out for e in ("original", "reworded")), 3))
