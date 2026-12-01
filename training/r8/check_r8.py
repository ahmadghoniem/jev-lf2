"""Part 2 data check (lf2-s10): per copy (learned, shown), no game in two of train / val / sealed holdout, through every
input: outcome and rule rows (a synthetic row counts as its source game), flip pairs, and Fact School's state rows; the
rule rows' counts by fighter; the copies hold the same moments; learned rows say no MP cost or damage, shown rows do.
    python -I r8/check_r8.py C:/LF2-Remastered/neon-plan"""
import collections, json, pathlib, re, sys

N = pathlib.Path(sys.argv[1])
rd = lambda p: [json.loads(l) for l in open(p, encoding="utf8") if l.strip()] if p.exists() else []
run_of = lambda r: r.get("run") or r["id"].split("/")[0]
out, bad, ids = {}, [], {}
for v in ("learned", "shown"):
    d = N / f"data-r8-{v}"
    split = json.loads((d / "split.json").read_text()); val, sealed = set(split["val"]), set(split["sealed"])
    train, vrows, hold = rd(d / "train.jsonl"), rd(d / "val.jsonl"), rd(d / "holdout.jsonl")
    ft, fd = rd(d / "flips-train-all.jsonl"), rd(d / "flips-dev-all.jsonl")
    facts = rd(d / "facts/train.jsonl") + rd(d / "facts/test.jsonl")
    leaks = {
        "train rows from val/sealed games": sum(run_of(r) in val | sealed for r in train),
        "val rows from non-val games": sum(run_of(r) not in val for r in vrows),
        "holdout rows from non-sealed games": sum(run_of(r) not in sealed for r in hold),
        "train pairs from val/sealed games": sum(run_of(r) in val | sealed for r in ft),
        "dev pairs from sealed games": sum(run_of(r) in sealed for r in fd),
        "fact rows from val/sealed games": sum(r.get("run") in val | sealed for r in facts),
    }
    if any(leaks.values()): bad.append(f"{v}: leak {leaks}")
    fighters = sorted({r["character"] for r in hold})
    if len([f for f in fighters if f != "LouisEX"]) < 10: bad.append(f"{v}: holdout fighters {fighters}")
    text = lambda rows: " ".join(t for r in rows for t in r["questions"]["action"]["options"].values() if isinstance(t, str))
    sample = train[:3000]
    mp_said, dmg_said = len(re.findall(r"MP cost \d+", text(sample))), len(re.findall(r"Damage is \d+", text(sample)))
    if v == "learned" and (mp_said or dmg_said): bad.append(f"learned rows still say MP cost {mp_said} / damage {dmg_said} times")
    if v == "shown" and not (mp_said and dmg_said): bad.append(f"shown rows lack MP cost {mp_said} / damage {dmg_said}")
    rules = [r for r in train if r.get("cat") == "rule"]
    out[v] = {"train": len(train), "val": len(vrows), "holdout": len(hold), "flips_train": len(ft), "flips_dev": len(fd),
              "facts": len(facts), "leaks": leaks, "holdout_fighters": fighters,
              "rule_rows": dict(sorted(collections.Counter(f"{r.get('rule')} {r['character']}" for r in rules).items())),
              "kinds": dict(collections.Counter(r["rk"] for r in train))}
    ids[v] = {r["id"] for r in train + vrows + hold}
if ids.get("learned") != ids.get("shown"):
    bad.append(f"copies differ in moments: {len(ids['learned'] ^ ids['shown'])} ids")
out["bad"] = bad
print(json.dumps(out, indent=1))
sys.exit(1 if bad else 0)
