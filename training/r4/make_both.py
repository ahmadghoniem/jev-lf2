"""Round 7 hill-climb (2026-11-25): data-r6-both = the said student's text plus the calc student's numbers.
The two copies are built from the same moments in the same order (checked row by row on id/family), so each said row
takes the calc row's `calc` records: questions.<qid>.calc for rows, A.calc / B.calc for flip pairs.
  python make_both.py DATA_ROOT   (reads DATA_ROOT/data-r6-said and data-r6-calc, writes DATA_ROOT/data-r6-both)"""
import json, shutil, sys
from pathlib import Path

root = Path(sys.argv[1]); S, C, B = root / "data-r6-said", root / "data-r6-calc", root / "data-r6-both"
if B.exists():
    shutil.rmtree(B)
shutil.copytree(S, B)
(B / "variant.json").write_text(json.dumps({"variant": "both"}), encoding="utf8")
for f in ("train", "val", "holdout", "flips-train-all", "flips-dev-all"):
    sa = [json.loads(l) for l in open(S / f"{f}.jsonl", encoding="utf8")]
    ca = [json.loads(l) for l in open(C / f"{f}.jsonl", encoding="utf8")]
    assert len(sa) == len(ca), f
    n = 0
    for s, c in zip(sa, ca):
        assert (s["id"], s.get("family")) == (c["id"], c.get("family")), (f, s["id"], c["id"])
        if "questions" in s:
            for q, cq in c["questions"].items():
                if cq.get("calc"):
                    s["questions"][q]["calc"] = cq["calc"]; n += 1
        else:
            for h in "AB":
                if c[h].get("calc"):
                    s[h]["calc"] = c[h]["calc"]; n += 1
    with open(B / f"{f}.jsonl", "w", encoding="utf8") as fo:
        for s in sa:
            fo.write(json.dumps(s, ensure_ascii=False) + "\n")
    print(f, len(sa), "rows,", n, "calc records")
