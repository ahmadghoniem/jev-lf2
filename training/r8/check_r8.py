"""Part 2 data check (lf2-s10; round 2 asked for more, Seats A and C). Per copy (learned, shown): every expected file is
there; no game in two of train / val / sealed holdout through every input: outcome and rule rows (a synthetic row
counts as its source game), flip pairs (dev only from val games), and Fact School's rows built from logged states (their
game is in the row id); the holdout covers the ten fighters; the learned copy says no damage or MP cost in any of the
ways the menu says them, the shown copy does. Across the copies: per split, the same moments with the same targets,
weights, blocked sets and option keys. Exit 1 on any failure.
    python -I r8/check_r8.py C:/LF2-Remastered/neon-plan"""
import collections, json, pathlib, re, sys

N = pathlib.Path(sys.argv[1])
NEEDED = ["train.jsonl", "val.jsonl", "holdout.jsonl", "flips-train-all.jsonl", "flips-dev-all.jsonl", "facts/train.jsonl",
          "facts/test.jsonl", "split.json", "build-info.json", "rules.jsonl", "rules-report.json", "export-summary.json"]
RUN = re.compile(r"(20\d\d-\d\d-\d\dT\d\d-\d\d-\d\d)")
DAMAGE = re.compile(r"Damage is \d|hits for \d|\d+ a punch|\(damage \d+\)|shots? of \d+|drops with distance: \d|\d+ on landing|\d+ each,")
MP = re.compile(r"MP cost \d|Costs \d+ MP|\d+ MP\)")


def rd(p):
    return [json.loads(l) for l in open(p, encoding="utf8") if l.strip()]


def tick_of(r):
    """The game tick a row comes from: fight and flip ids are `<game>/<tick>...`, Fact School's `..._t<tick>/...`."""
    i = str(r.get("id", ""))
    m = re.search(r"_t(\d+)", i) or re.match(r"20\d\d-[^/]+/(\d+)", i)
    return int(m.group(1)) if m else None


def near_test(r, split):
    """Inside a counterfactual test moment's window (export-r4.mjs nearTest; lf2-s10 round 3, Seat C)."""
    ts, t = split.get("test", {}).get(run_of(r)), tick_of(r)
    return bool(ts) and t is not None and any(abs(x - t) <= split["testWindow"] for x in ts)


def run_of(r):
    if r.get("run") and RUN.match(str(r["run"])):
        return r["run"]
    m = RUN.search(str(r.get("id", "")))
    return m.group(1) if m else None


out, bad, sig = {}, [], {}
for v in ("learned", "shown"):
    d = N / f"data-r8-{v}"
    missing = [f for f in NEEDED if not (d / f).exists()]
    if missing:
        bad.append(f"{v}: missing {missing}")
        continue
    split = json.loads((d / "split.json").read_text()); val, sealed = set(split["val"]), set(split["sealed"])
    info = json.loads((d / "build-info.json").read_text())
    if info.get("numbers") != v or info.get("variant") != "calc":
        bad.append(f"{v}: build-info says {info}")
    train, vrows, hold = rd(d / "train.jsonl"), rd(d / "val.jsonl"), rd(d / "holdout.jsonl")
    ft, fd = rd(d / "flips-train-all.jsonl"), rd(d / "flips-dev-all.jsonl")
    facts = rd(d / "facts/train.jsonl") + rd(d / "facts/test.jsonl")
    logged_facts = [r for r in facts if r.get("group") == "state_reading"]
    leaks = {
        "train rows from val/sealed games": sum(run_of(r) in val | sealed for r in train),
        "train rows with no game": sum(run_of(r) is None for r in train),
        "val rows from non-val games": sum(run_of(r) not in val for r in vrows),
        "holdout rows from non-sealed games": sum(run_of(r) not in sealed for r in hold),
        "train pairs from val/sealed games": sum(run_of(r) in val | sealed for r in ft),
        "dev pairs from non-val games": sum(run_of(r) not in val for r in fd),
        "logged fact rows from val/sealed games": sum(run_of(r) in val | sealed for r in logged_facts),
        # factschool_gen.py builds a few price states from no game at all (`synth_N`, synthState): not a leak.
        "logged fact rows with no game": sum(run_of(r) is None and "/synth_" not in r["id"] for r in logged_facts),
        "train rows in a test window": sum(near_test(r, split) for r in train),
        "train pairs in a test window": sum(near_test(r, split) for r in ft),
        "fact rows in a test window": sum(near_test(r, split) for r in logged_facts),
    }
    if any(leaks.values()):
        bad.append(f"{v}: leak {leaks}")
    fighters = sorted({r["character"] for r in hold})
    if len([f for f in fighters if f != "LouisEX"]) < 10:
        bad.append(f"{v}: holdout fighters {fighters}")
    texts = [t for r in train + vrows + hold for t in r["questions"]["action"]["options"].values() if isinstance(t, str)]
    dmg = sum(bool(DAMAGE.search(t)) for t in texts); mp = sum(bool(MP.search(t)) for t in texts)
    if v == "learned" and (dmg or mp):
        bad.append(f"learned: {dmg} options say damage, {mp} say an MP cost")
    if v == "shown" and not (dmg and mp):
        bad.append(f"shown: damage in {dmg}, MP cost in {mp} options")
    rules = [r for r in train if r.get("cat") == "rule"]
    out[v] = {"train": len(train), "val": len(vrows), "holdout": len(hold), "flips_train": len(ft), "flips_dev": len(fd),
              "facts": len(facts), "leaks": leaks, "holdout_fighters": fighters, "kinds": dict(collections.Counter(r["rk"] for r in train)),
              "holdout_kinds": dict(collections.Counter(r["rk"] for r in hold)),
              "rule_rows": dict(sorted(collections.Counter(f"{r.get('rule')} {r['character']}" for r in rules).items())),
              "damage_options": dmg, "mp_options": mp}
    sig[v] = {s: sorted((r["id"], json.dumps(r["questions"]["action"]["target"], sort_keys=True), r.get("weight"),
                         tuple(sorted(r["questions"]["action"].get("blocked") or [])), tuple(sorted(r["questions"]["action"]["options"])))
                        for r in rows) for s, rows in (("train", train), ("val", vrows), ("holdout", hold))}
if len(sig) == 2:
    for s in ("train", "val", "holdout"):
        if sig["learned"][s] != sig["shown"][s]:
            diff = len(set(sig["learned"][s]) ^ set(sig["shown"][s]))
            bad.append(f"copies differ on {s}: {diff} rows differ in id, target, weight, blocked set or option keys")
out["bad"] = bad
print(json.dumps(out, indent=1))
sys.exit(1 if bad else 0)
