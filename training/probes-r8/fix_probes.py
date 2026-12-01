"""Round 7 fixes to the round 6 probes (lf2-s10; all three seats checked the built rows), applied to both copies in
probes-r8/{learned,shown}, from the files build-probes-r8.mjs and the val rule rows wrote:
  - fire_run: John's force field is cast after walking in (actions.mjs needReach) and its student text is stripped
    (student.mjs:106), so it is not a counter as played: rows whose only target is the field go, the field leaves the
    others' targets (Seats A, B, C). Tied targets are scored with --tie-credit (Seats A, C).
  - fire_run_normal_ball: rush_attack is a melee move, not a normal ball (Seat A, build-probes-r8.mjs:387): out of
    ruled_out; a pair left with nothing ruled out goes.
  - fire_run_counter_mp: 150 against 149 MP can refill during the reply (Seat C): the family is left out tonight.
  - our_guard_broken stays, marked provisional in the report: the pose has 9 ticks left and whether a hit arrives
    inside them is not checked (Seat C: 52 of 60 fail the builder's own timing test).
  - probe_dizzy_d9 stays as the trained label's fidelity (the D9 defect), renamed so it is not read as the owner's rule.
    python -I probes-r8/fix_probes.py   (from neon-plan)"""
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
        t.pop("special_force_field", None)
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
