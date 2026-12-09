"""python -I cheap_check.py <port> <label> [probe files...]: asks a running student the D9 quiz rows and sorts its
failing picks (the owner, 12-05: are the step-100 models' failed picks attacks where waiting was right?)."""
import json, sys, urllib.request, collections
from pathlib import Path

port, label = sys.argv[1], sys.argv[2]
files = sys.argv[3:] or ["C:/LF2-Remastered/jev-harness/training/data-t5/clash-probes.jsonl",
                         "C:/LF2-Remastered/jev-harness/training/data-t5/multifact-probes.jsonl"]
NOT_ATTACK = {"wait", "defend", "roll_away", "jump_up", "jump_over", "run_in", "run_out", "close_distance",
              "close_in", "flip_up", "stay_down", "pick_up", "drop", "turn_around"}
is_attack = lambda a: a not in NOT_ATTACK
out = []
for f in files:
    rows = [json.loads(l) for l in open(f, encoding="utf-8")]
    c = collections.Counter(); picks = collections.Counter()
    for r in rows:
        qs = {k: {"type": "choice", "instructions": v["instructions"], "criteria": v["options"]} for k, v in r["questions"].items()}
        body = json.dumps({"state": r["state"], "questions": qs}).encode()
        req = urllib.request.Request(f"http://127.0.0.1:{port}/v1/systemone", data=body, headers={"content-type": "application/json"})
        res = json.load(urllib.request.urlopen(req, timeout=60))
        a = res["answers"]["action"]; pred = a["choice"]
        fails = set(r.get("fails") or []); ung = set(r.get("ungraded") or [])
        opts = set(a.get("probabilities", {}).keys())
        wait_ok = "wait" in opts and "wait" not in fails
        c["n"] += 1
        if pred in fails:
            c["fail"] += 1; picks[pred] += 1
            if is_attack(pred):
                c["fail_attack"] += 1
                if wait_ok: c["fail_attack_wait_ok"] += 1
                if "wait" in opts and "wait" not in fails and "wait" not in ung: c["fail_attack_wait_verified"] += 1
        elif pred in ung:
            c["ungraded"] += 1
        else:
            c["ok"] += 1
        if is_attack(pred): c["picked_attack"] += 1
        out.append({"file": f.rsplit("/", 1)[-1], "id": r["id"], "pred": pred, "conf": round(a.get("confidence", 0), 3),
                    "fail": pred in fails, "attack": is_attack(pred), "wait_ok": wait_ok})
    print(label, f.rsplit("/", 1)[-1], dict(c), "failing picks:", picks.most_common(8))
output = Path(__file__).resolve().parent / "local-results" / f"cheap-check-{label}.json"
output.parent.mkdir(parents=True, exist_ok=True)
with output.open("w", encoding="utf8") as file:
    json.dump(out, file, indent=0)
