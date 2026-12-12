"""python -I score_picks.py <probe dir> <picks.json> [picks.json ...]

Scores recorded picks (rescore_checkpoint.py) against one set of probe files, the way train.py's
probe_score does: a pick in `fails` earns 0, a pick in `ungraded` leaves the score, anything else
earns 1; probe mean = mean of the clash and multi-fact scores; eligible when each suite's ungraded
share is at most 15%. Also prints the most common picks and the ungraded picks by option.
"""
import json, sys, collections
from pathlib import Path

probe_dir = Path(sys.argv[1])
suites = {}
for name in ("clash-probes.jsonl", "multifact-probes.jsonl"):
    suites[name] = {r["id"]: r for r in (json.loads(l) for l in (probe_dir / name).read_text(encoding="utf8").splitlines() if l.strip())}

for path in sys.argv[2:]:
    data = json.loads(Path(path).read_text(encoding="utf8"))
    line, scores, eligible = [], [], True
    for name, rows in suites.items():
        picks = data["picks"][name]
        credit, ungraded, n = [], collections.Counter(), 0
        top = collections.Counter()
        for rid, row in rows.items():
            if rid not in picks:
                continue
            pick = picks[rid]["pick"]; n += 1; top[pick] += 1
            if pick in (row.get("fails") or ()):
                credit.append(0.0)
            elif pick in (row.get("ungraded") or ()):
                ungraded[pick] += 1
            else:
                credit.append(1.0)
        share = sum(ungraded.values()) / max(1, n)
        score = sum(credit) / len(credit) if credit else None
        scores.append(score or 0.0)
        eligible &= share <= 0.15 and bool(credit)
        line.append(f"{name.split('-')[0]} {score:.3f} on {len(credit)}/{n} graded, ungraded {share:.1%} {dict(ungraded.most_common(4))}; top picks {dict(top.most_common(5))}")
    print(f"{Path(path).stem}: probe mean {sum(scores) / len(scores):.4f} {'ELIGIBLE' if eligible else 'not eligible'}")
    for x in line:
        print("   ", x)
