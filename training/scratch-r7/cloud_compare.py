"""python -I cloud_compare.py [n_game]: the owner's 12-05 test. Asks a big cloud model (Fireworks Nexus `auto`; the
Nexus key refuses named models such as DeepSeek) the same questions loop-head step 100 answered, and compares:
- the 98 quiz questions (clash + multi-fact), graded by the game engine's fails/ungraded lists;
- n_game low-confidence moments (under 40%) from the 25 games, where it records both picks for review.
Offline only: no games, nothing is trained on it. Results: local-results/cloud-compare.json."""
import json, sys, time, random, re, urllib.request, urllib.error
from pathlib import Path

ROOT = Path("C:/LF2-Remastered")
KEY = [l.split("=", 1)[1].strip() for l in open(ROOT / "neon-plan/.env") if l.startswith("FIREWORKS_API_KEY=")][0]
OUT = ROOT / "neon-plan/scratch-r7/local-results/cloud-compare-primed.json"
N_GAME = int(sys.argv[1]) if len(sys.argv) > 1 else 150

# The owner, 12-05: the cloud model "doesn't have the full context as the trained local model". So each question
# carries what the student learned from Fact School's training split: the general rules, plus every fact about the
# two fighters in the fight (each fact once, as question and answer). The game examples it learned from are not given.
FACTS = {}
for l in open(ROOT / "neon-plan/data-t5/facts/train.jsonl", encoding="utf8"):
    r = json.loads(l); q = r["questions"]["fact"]; t = q.get("target") or {}
    if t:
        FACTS.setdefault(re.sub(r"/w\d+/v\d+$", "", r["id"]), (r["character"], q["instructions"], max(t, key=t.get)))


def primer(names):
    rules = [f"- {q} {a}" for c, q, a in FACTS.values() if c == "rules"]
    per = [f"- {q} {a}" for c, q, a in sorted(FACTS.values()) if c in names]
    return ("Game facts (true in this game; use them):\n" + "\n".join(rules) + "\n\nFacts about the fighters in this "
            "fight:\n" + "\n".join(per) + "\n\n")


def ask(state, instructions, options):
    names = {((state or {}).get("me") or {}).get("name")} | {t.get("name") for t in (state or {}).get("threats") or []}
    prompt = ("You control a fighter in Little Fighter 2.\n\n" + primer(names) + "The game state now:\n"
              + json.dumps(state, ensure_ascii=False)
              + "\n\n" + instructions + "\nOptions:\n" + "\n".join(f"- {k}: {v}" for k, v in options.items())
              + "\n\nAnswer with exactly one option name and nothing else.")
    body = json.dumps({"model": "auto", "messages": [{"role": "user", "content": prompt}], "max_tokens": 12000,
                       "temperature": 0}).encode()
    for attempt in range(3):
        req = urllib.request.Request("https://api.fireworks.ai/inference/v1/chat/completions", body,
                                     {"Authorization": f"Bearer {KEY}", "Content-Type": "application/json"})
        t0 = time.perf_counter()
        try:
            d = json.load(urllib.request.urlopen(req, timeout=180))
        except (urllib.error.URLError, TimeoutError) as e:
            err = str(e); time.sleep(5); continue
        text = (d["choices"][0]["message"].get("content") or "").strip()
        pick = next((k for k in sorted(options, key=len, reverse=True) if re.search(rf"\b{re.escape(k)}\b", text)), None)
        return {"pick": pick, "text": text[:80], "ms": round((time.perf_counter() - t0) * 1000), "model": d.get("model"),
                "cost": (d.get("usage") or {}).get("cost")}
    return {"pick": None, "error": err}


student = {r["id"]: r for r in json.load(open(ROOT / "neon-plan/scratch-r7/local-results/cheap-check-loop-head-s100.json"))}
out = {"quiz": [], "game": []}
for f in ("clash-probes.jsonl", "multifact-probes.jsonl"):
    for l in open(ROOT / "neon-plan/data-t5" / f, encoding="utf8"):
        r = json.loads(l); q = r["questions"]["action"]
        a = ask(r["state"], q["instructions"], q["options"])
        grade = None if a["pick"] is None else "fail" if a["pick"] in r["fails"] else \
            "ungraded" if a["pick"] in (r.get("ungraded") or []) else "pass"
        s = student.get(r["id"], {})
        out["quiz"].append({"file": f, "id": r["id"], "kind": r.get("kind"), **a, "grade": grade,
                            "student": s.get("pred"), "student_fail": s.get("fail")})
        print("quiz", r["id"], a.get("model"), a.get("ms"), a["pick"], grade, "| student", s.get("pred"), flush=True)

runs = ROOT / "jev-harness/runs"
moments = []
for g in (json.loads(l) for l in open(runs / "paired-t5-loop.jsonl")):
    if not g.get("run"):
        continue
    schemas = {}
    for l in open(runs / g["run"] / "judgements.jsonl", encoding="utf-8"):
        j = json.loads(l); a = (j.get("answers") or {}).get("action") or {}
        if a.get("confidence") is None or a["confidence"] >= 0.4:
            continue
        sid = j["schema"]
        schemas.setdefault(sid, json.loads((runs / g["run"] / f"schema-{sid}.json").read_text(encoding="utf8")))
        q = {**schemas[sid]["action"], **((j.get("questions") or {}).get("action") or {})}
        moments.append({"game": g["run"], "who": f"{g['fighter']} v {g['vs']}", "tick": j["tick"], "state": j.get("state"),
                        "instructions": q.get("instructions", ""), "options": q.get("criteria") or {},
                        "student": a["choice"], "confidence": a["confidence"], "probs": a.get("probabilities") or {}})
random.Random(0).shuffle(moments)
for m in moments[:N_GAME]:
    a = ask(m["state"], m["instructions"], m["options"])
    out["game"].append({k: m[k] for k in ("game", "who", "tick", "student", "confidence")} | a
                       | {"student_prob_of_cloud_pick": m["probs"].get(a["pick"])})
    print("game", m["game"], m["tick"], a.get("ms"), a["pick"], "| student", m["student"], round(m["confidence"], 2), flush=True)

OUT.write_text(json.dumps(out, indent=1), encoding="utf8")
qz = [x for x in out["quiz"] if x["grade"]]
print("quiz cloud fails", sum(x["grade"] == "fail" for x in qz), "of", len(qz),
      "| student fails", sum(bool(x["student_fail"]) for x in out["quiz"]), "of", len(out["quiz"]))
gm = out["game"]
print("game same pick", sum(x["pick"] == x["student"] for x in gm), "of", len(gm))
ms = sorted(x["ms"] for x in out["quiz"] + gm if x.get("ms"))
print("ms median", ms[len(ms) // 2], "p90", ms[int(len(ms) * .9)], "cost", round(sum(x.get("cost") or 0 for x in out["quiz"] + gm), 3))
