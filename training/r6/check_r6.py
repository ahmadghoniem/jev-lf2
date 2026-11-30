"""Round 6 data check (overnight-r6.sh stage 3): per student copy, round 5's leak checks; across the two, that both hold
the same moments and pairs, that the calc copy carries calc records where the three comparisons decide a pair (and the
said copy carries the sentences), and nothing of either leaks into the other.
    python -I check_r6.py C:/LF2-Remastered/neon-plan"""
import collections, json, pathlib, sys

N = pathlib.Path(sys.argv[1])
rd = lambda d, f: [json.loads(l) for l in open(N / d / f, encoding="utf8") if l.strip()]
KEY = {"mp_unaffordable_special": "mp", "louis_armour_hp": "hp", "ball_overlap_miss": "gap"}
out, bad = {}, []
data = {}
for v in ("calc", "said"):
    d = f"data-r6-{v}"
    split = json.loads((N / d / "split.json").read_text()); val = set(split["val"])
    train, vrows, ft, fd = rd(d, "train.jsonl"), rd(d, "val.jsonl"), rd(d, "flips-train-all.jsonl"), rd(d, "flips-dev-all.jsonl")
    data[v] = (train, vrows, ft, fd)
    leaks = {"train rows from val games": sum(r["run"] in val for r in train),
             "train pairs from val games": sum(r["run"] in val for r in ft),
             "dev pairs from train-only games": sum(r["run"] not in val for r in fd)}
    if leaks["train rows from val games"] or leaks["train pairs from val games"]:
        bad.append(f"{v}: leak {leaks}")
    calc_rows = sum(bool(r["questions"]["action"].get("calc")) for r in train)
    out[v] = {"train": len(train), "val": len(vrows), "leaks": leaks, "rows_with_calc": calc_rows,
              "flips_train": dict(sorted(collections.Counter(r["family"] for r in ft).items())),
              "flips_dev": dict(sorted(collections.Counter(r["family"] for r in fd).items()))}
    if v == "said" and calc_rows:
        bad.append(f"said rows carry calc: {calc_rows}")
    if v == "calc" and calc_rows < 0.5 * len(train):
        bad.append(f"calc rows with calc only {calc_rows} of {len(train)}")

# the same moments and pairs in both copies
for i, name in enumerate(("train", "val", "flips_train", "flips_dev")):
    ids = [collections.Counter((r.get("family"), r["id"]) for r in data[v][i]) for v in ("calc", "said")]
    if ids[0] != ids[1]:
        diff = (ids[0] - ids[1]) + (ids[1] - ids[0])
        bad.append(f"{name}: the two copies differ in {sum(diff.values())} items, e.g. {list(diff)[:3]}")

# the three comparisons: calc carries the number on the ruled-out options, on the two sides of its threshold between
# the halves (mp, gap: below 0 does not work; hp: 0 or below does not work); the said copy carries the sentence; neither
# copy carries the other's
import re
SAID_RE = {"mp": re.compile(r" MP you have \d+\."), "hp": re.compile(r"It only works below \d+ HP\."),
           "gap": re.compile(r"; the enemy is \d+ away")}
decides = lambda k, b, g: (b <= 0 < g) if k == "hp" else (b < 0 <= g)
texts = lambda h: [str(t) for t in h["options"].values()]
cov = {}
for fam, k in KEY.items():
    n = good = sentence = leak_text = leak_calc = 0
    for pairs_c, pairs_s in ((data["calc"][2], data["said"][2]), (data["calc"][3], data["said"][3])):
        said_by = {p["id"]: p for p in pairs_s if p["family"] == fam}
        for p in pairs_c:
            if p["family"] != fam:
                continue
            n += 1
            bad_h, good_h = (p["A"], p["B"]) if p["bad_side"] == "A" else (p["B"], p["A"])
            vals = [((bad_h.get("calc") or {}).get(r, {}).get(k), (good_h.get("calc") or {}).get(r, {}).get(k)) for r in p["ruled_out"]]
            vals = [x for x in vals if None not in x]
            good += bool(vals) and all(decides(k, b, g) for b, g in vals)
            leak_text += any(rx.search(t) for rx in SAID_RE.values() for h in (p["A"], p["B"]) for t in texts(h))
            s = said_by.get(p["id"])
            if s:
                sentence += any(SAID_RE[k].search(str(s[h]["options"].get(r, ""))) for r in s["ruled_out"] for h in ("A", "B"))
                leak_calc += bool(s["A"].get("calc") or s["B"].get("calc"))
    cov[fam] = {"pairs": n, "calc_decides": good, "said_has_sentence": sentence, "calc_copy_has_said_text": leak_text,
                "said_copy_has_calc": leak_calc}
    if n and good < 0.9 * n:
        bad.append(f"{fam}: calc decides only {good} of {n} pairs")
    if n and sentence < 0.9 * n:
        bad.append(f"{fam}: said sentence on only {sentence} of {n} pairs")
    if leak_text or leak_calc:
        bad.append(f"{fam}: copies mixed ({leak_text} calc pairs with said text, {leak_calc} said pairs with calc)")
out["three_comparisons"] = cov
print(json.dumps(out, indent=1))
for b in bad:
    print("PROBLEM:", b)
sys.exit(1 if bad else 0)
