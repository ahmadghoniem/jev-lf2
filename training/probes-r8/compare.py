"""Side by side, the five part 2 students (lf2-s10 round 6, Seat A's Tier A item 1): from each student's own log (the
picked checkpoint's evals) and the probe runs (probes-r8/out-<arm>.log): val top-1, blunders, avoidance, the gates,
every flip family's joint pass, Fact School overall and its weakest kinds, and each probe's top-1.
    python -I probes-r8/compare.py   (from neon-plan) -> probes-r8/compare.md"""
import json, pathlib, re

N = pathlib.Path(__file__).resolve().parent.parent
ARMS = ["plain-learned", "plain-shown", "calc-learned", "calc-shown", "plain-shown-loop"]


def events(p):
    return [json.loads(l) for l in open(p, encoding="utf8") if l.strip().startswith("{")] if p.exists() else []


rows, fams, kinds, probes = {}, {}, {}, {}
for a in ARMS:
    ev = events(N / "r4" / "models" / f"r8-{a}-bf16" / "log.jsonl")
    if not ev:
        continue
    pick = next((e for e in reversed(ev) if e.get("event") == "checkpoint_pick"), {})
    sel = next((e for e in reversed(ev) if e.get("event") == "select_score" and e.get("step") == pick.get("step")), {})
    fl = next((e for e in reversed(ev) if e.get("event") == "eval_flips"), {})
    fk = next((e for e in reversed(ev) if e.get("split") == "facts_test_by_kind"), {})
    rows[a] = {"step": pick.get("step"), "eligible": pick.get("eligible"), "score": sel.get("score"),
               "val top-1": sel.get("val_top1"), "blunder": sel.get("blunder_rate"), "avoid bad": sel.get("val_avoidance"),
               "flip joint": sel.get("flip_joint_pass"), "facts": (fk.get("fact") or {}).get("top1")}
    fams[a] = {k: v["joint_pass"] for k, v in fl.items() if isinstance(v, dict) and "joint_pass" in v}
    kinds[a] = fk.get("by", {})
    log = N / "probes-r8" / f"out-{a}.log"
    for e in events(log):
        if e.get("event") == "eval" and str(e.get("split", "")).startswith(("probe", "fire_run")) and e.get("lean"):
            probes.setdefault(a, {})[e["split"]] = (e["action"]["top1"], e["action"]["n"])
        if e.get("event") == "eval_flips":
            for k, v in e.items():
                if isinstance(v, dict) and "joint_pass" in v:
                    probes.setdefault(a, {})[f"flip:{k}"] = (v["joint_pass"], v["n"])

arms = list(rows)
fmt = lambda x: "-" if x is None else (f"{100 * x:.1f}%" if isinstance(x, float) and x <= 1 else str(x))
out = ["# The five part 2 students side by side", "", "| | " + " | ".join(arms) + " |", "|---|" + "---:|" * len(arms)]
for k in ["step", "eligible", "score", "val top-1", "blunder", "avoid bad", "flip joint", "facts"]:
    out.append(f"| {k} | " + " | ".join(fmt(rows[a][k]) for a in arms) + " |")
out += ["", "## Flip families (joint pass; the gate is the mean >= 85%)", "", "| family | " + " | ".join(arms) + " |",
        "|---|" + "---:|" * len(arms)]
for f in sorted({f for a in arms for f in fams[a]}):
    out.append(f"| {f} | " + " | ".join(fmt(fams[a].get(f)) for a in arms) + " |")
out += ["", "## Fact School, the 12 weakest kinds (by the first student's order)", "", "| kind | " + " | ".join(arms) + " |",
        "|---|" + "---:|" * len(arms)]
for k in sorted(kinds[arms[0]], key=lambda k: kinds[arms[0]][k])[:12] if arms else []:
    out.append(f"| {k} | " + " | ".join(fmt(kinds[a].get(k)) for a in arms) + " |")
if probes:
    names = sorted({p for a in probes for p in probes[a]})
    out += ["", "## Probes (round 6; val games and synthetic arenas on them)", "", "| probe (n) | " + " | ".join(arms) + " |",
            "|---|" + "---:|" * len(arms)]
    for p in names:
        n = next((probes[a][p][1] for a in probes if p in probes[a]), "")
        out.append(f"| {p} ({n}) | " + " | ".join(fmt(probes.get(a, {}).get(p, (None,))[0]) for a in arms) + " |")
(N / "probes-r8" / "compare.md").write_text("\n".join(out) + "\n", encoding="utf8")
print("\n".join(out))
