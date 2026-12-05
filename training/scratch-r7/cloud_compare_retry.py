"""python -I cloud_compare_retry.py: re-asks the questions cloud_compare.py got no pick for (DeepSeek through Nexus auto
returned empty content: its reasoning used up the 1,500-token cap), with a 12,000-token cap, and updates the results."""
import json, re, time, urllib.request
from pathlib import Path
ROOT = Path("C:/LF2-Remastered")
KEY = [l.split("=", 1)[1].strip() for l in open(ROOT / "neon-plan/.env") if l.startswith("FIREWORKS_API_KEY=")][0]
P = ROOT / "neon-plan/scratch-r7/local-results/cloud-compare.json"
d = json.loads(P.read_text(encoding="utf8"))
probes = {json.loads(l)["id"]: json.loads(l) for f in ("clash-probes.jsonl", "multifact-probes.jsonl")
          for l in open(ROOT / "neon-plan/data-t5" / f, encoding="utf8")}
runs = ROOT / "jev-harness/runs"
def game_q(x):
    for l in open(runs / x["game"] / "judgements.jsonl", encoding="utf-8"):
        j = json.loads(l)
        if j["tick"] == x["tick"]:
            s = json.loads((runs / x["game"] / f"schema-{j['schema']}.json").read_text(encoding="utf8"))
            q = {**s["action"], **((j.get("questions") or {}).get("action") or {})}
            return j.get("state"), q.get("instructions", ""), q.get("criteria") or {}
def ask(state, instructions, options):
    prompt = ("You control a fighter in Little Fighter 2. The game state:\n" + json.dumps(state, ensure_ascii=False)
              + "\n\n" + instructions + "\nOptions:\n" + "\n".join(f"- {k}: {v}" for k, v in options.items())
              + "\n\nAnswer with exactly one option name and nothing else.")
    body = json.dumps({"model": "auto", "messages": [{"role": "user", "content": prompt}], "max_tokens": 12000,
                       "temperature": 0}).encode()
    req = urllib.request.Request("https://api.fireworks.ai/inference/v1/chat/completions", body,
                                 {"Authorization": f"Bearer {KEY}", "Content-Type": "application/json"})
    t0 = time.perf_counter(); r = json.load(urllib.request.urlopen(req, timeout=300))
    c = r["choices"][0]; text = (c["message"].get("content") or "").strip()
    pick = next((k for k in sorted(options, key=len, reverse=True) if re.search(rf"\b{re.escape(k)}\b", text)), None)
    u = r.get("usage") or {}
    return {"pick": pick, "text": text[:80], "ms": round((time.perf_counter() - t0) * 1000), "model": r.get("model"),
            "cost": u.get("cost"), "finish": c.get("finish_reason"),
            "reasoning_tokens": (u.get("completion_tokens_details") or {}).get("reasoning_tokens")}
for x in d["quiz"]:
    if x["pick"] is None:
        r = probes[x["id"]]; q = r["questions"]["action"]
        x.update(ask(r["state"], q["instructions"], q["options"]))
        x["grade"] = None if x["pick"] is None else "fail" if x["pick"] in r["fails"] else \
            "ungraded" if x["pick"] in (r.get("ungraded") or []) else "pass"
        print("quiz", x["id"], x["model"], x["ms"], x["finish"], x["reasoning_tokens"], x["pick"], x["grade"], flush=True)
for x in d["game"]:
    if x["pick"] is None:
        x.update(ask(*game_q(x)))
        print("game", x["game"], x["tick"], x["model"], x["ms"], x["finish"], x["pick"], "| student", x["student"], flush=True)
P.write_text(json.dumps(d, indent=1), encoding="utf8")
print("still no pick", sum(x["pick"] is None for x in d["quiz"] + d["game"]))
