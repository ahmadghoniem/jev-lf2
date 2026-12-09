"""python -I probes-r8/fix_probes.py"""
import json, pathlib

P = pathlib.Path(__file__).resolve().parent
rd = lambda p: [json.loads(l) for l in open(p, encoding="utf8") if l.strip()]


def wr(p, rows):
    with open(p, "w", encoding="utf8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")


for c in ("learned", "shown"):
    d = P / c
    fire, kept = rd(P / f"fire_run-{c}.jsonl"), []
    for r in fire:
        t = dict(r["questions"]["action"]["target"])
        t.pop("special_energy_shield", None)
        if not t:
            continue
        r["questions"]["action"]["target"] = {k: 1 / len(t) for k in t}
        kept.append(r)
    wr(d / "fire_run.jsonl", kept)
    flips, out = rd(P / f"flips-probe-{c}.jsonl"), []
    for x in flips:
        if x["family"] == "fire_run_counter_mp":
            continue
        if x["family"] == "fire_run_normal_ball":
            x["ruled_out"] = [o for o in x["ruled_out"] if o != "rush_attack"]
            if not x["ruled_out"]:
                continue
        out.append(x)
    wr(d / "flips-probe-all.jsonl", rd(d / "flips-guard.jsonl") + out)
    old = d / "probe_dizzy_d9.jsonl"
    if old.exists():
        old.replace(d / "probe_dizzy_d9_trained_label.jsonl")
    print(c, "fire_run", len(fire), "->", len(kept), "| flips", len(flips), "->", len(out), "+ guard 60")
