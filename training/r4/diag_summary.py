"""Summarises diag_calc.py output: per family, how the ruled-out option's probability moves, and (calc model) how much
of that comes from the calc numbers (zeroed / swapped between halves).  python diag_summary.py diag-r6C.jsonl [...]"""
import json, sys, statistics as st
from collections import defaultdict

for path in sys.argv[1:]:
    rows = [json.loads(l) for l in open(path, encoding="utf8")]
    fam = defaultdict(list)
    for r in rows:
        fam[r["family"]].append(r)
    print(f"== {path}")
    for f, rs in sorted(fam.items()):
        n = len(rs)
        def agg(key=None):
            g = [(x[key] if key else x) for x in rs]
            return dict(pass_=sum(x["drop"] > 0.05 for x in g), right_dir=sum(x["drop"] > 0 for x in g),
                        bad_top=sum(x["top_bad"] in r["ruled_out"] for x, r in zip(g, rs)),
                        p_good=st.median(x["p_good"] for x in g), p_bad=st.median(x["p_bad"] for x in g),
                        low_good=sum(x["p_good"] < 0.05 for x in g))
        a = agg()
        print(f"  {f:26s} n={n:3d} pass={a['pass_']:3d} right_dir={a['right_dir']:3d} ruled_out_top_in_bad={a['bad_top']:3d} "
              f"median p_good={a['p_good']:.3f} p_bad={a['p_bad']:.3f} p_good<0.05={a['low_good']}")
        if "zeroed" in rs[0]:
            for k in ("zeroed", "swapped"):
                b = agg(k)
                print(f"    {k:8s} pass={b['pass_']:3d} right_dir={b['right_dir']:3d} ruled_out_top_in_bad={b['bad_top']:3d} "
                      f"median p_good={b['p_good']:.3f} p_bad={b['p_bad']:.3f}")
            # calc sign consistency: bad side should be negative for the deciding key
            key = {"mp_unaffordable_special": "mp", "louis_armour_hp": "hp", "ball_overlap_miss": "gap"}.get(f)
            if key:
                ok = 0; tot = 0
                for r in rs:
                    bad, good = (r["calc_B"], r["calc_A"]) if r["bad_side"] == "B" else (r["calc_A"], r["calc_B"])
                    for o in r["ruled_out"]:
                        vb, vg = (bad.get(o) or {}).get(key), (good.get(o) or {}).get(key)
                        if vb is not None and vg is not None:
                            tot += 1; ok += int(vb < 0 <= vg if key != "hp" else vb <= 0 < vg)
                print(f"    calc sign right on {ok}/{tot} ruled-out options ({key})")
