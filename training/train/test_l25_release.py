"""python -I train/test_l25_release.py: the 129 retired-test games are released to train (L25).

The 129 "test" games of `training/split-final.json` held the 360 moments of a retired
counterfactual test (`training/test-moments.jsonl`). Nothing grades them any more, so
they were released to train by hand (the owner 12-19 "agreed", ledger L25): `test` is
emptied, the 129 run ids are listed in `moved_to_train`, and `make-split.mjs`,
`train/filter.py`, the `build-flips*.mjs` builders and `scripts/check-data.py` no longer
exclude them. The val and sealed lists are untouched, and every val/sealed guard still
fires -- that is the part that must never weaken, so it is what this test pins.

The split edit is never the seeded `make-split.mjs` run (which could shift `sealed`), so
this test also checks the file was edited in place: val and sealed are byte-for-byte the
same as before the release (commit 873fae2, the last with the 129 test games set aside).
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
TRAIN = REPO / "training"
fails = []


def check(name, ok, detail=""):
    print(("ok   " if ok else "FAIL ") + name + (f"  ({detail})" if detail else ""))
    if not ok:
        fails.append(name)


def head_json(path):
    return json.loads(subprocess.check_output(["git", "-C", str(REPO), "show", f"873fae2:{path}"],
                                              stderr=subprocess.DEVNULL).decode("utf8"))


# --- the split: test emptied, the 129 games moved to train, val and sealed untouched ----------
old = head_json("training/split-final.json")
new = json.loads((TRAIN / "split-final.json").read_text(encoding="utf8"))
later = new["val"][len(old["val"]):]
check("the split's val list is 873fae2's, plus only games listed in moved_to_val",
      new["val"][:len(old["val"])] == old["val"] and set(later) <= set(new["moved_to_val"]["runs"]),
      f"{len(old['val'])} -> {len(new['val'])}")
check("the split's sealed list is byte-identical to 873fae2", json.dumps(old["sealed"]) == json.dumps(new["sealed"]),
      f"{len(old['sealed'])} -> {len(new['sealed'])}")
check("the split's test list is now empty", not new.get("test"), f"{len(old['test'])} -> {len(new.get('test') or {})}")
moved = set(new.get("moved_to_train", {}).get("runs", []))
check("all 129 retired-test games are listed in moved_to_train", moved == set(old["test"]),
      f"{len(moved)} listed, {len(old['test'])} were test")
check("every released game is now a training game (in no val/sealed list)",
      not (moved & (set(new["val"]) | set(new["sealed"]))))
check("the per-day test counts are gone", all("test" not in d for d in new["days"].values()))
check("train games went up by exactly 129",
      sum(d["games"] for d in new["days"].values()) == sum(d["games"] for d in old["days"].values()))

# --- the excluders no longer name the retired test ------------------------------------------
EXCLUDERS = ["training/make-split.mjs", "training/train/filter.py", "training/scripts/check-data.py"] + \
            [str(p.relative_to(REPO)) for p in (TRAIN.glob("build-flips*.mjs"))]
BAD = ("test-moments.jsonl", "TEST_CF_PATH", "TEST_RUNS", "testRuns", "tm_ticks", "testDistinctRuns")
for rel in EXCLUDERS:
    text = (REPO / rel).read_text(encoding="utf8")
    code = "\n".join(l for l in text.splitlines()
                     if not l.lstrip().startswith(("//", "#", "*")) and "counterfactual" not in l)
    hits = [b for b in BAD if b in code]
    check(f"{rel} no longer excludes the retired test", not hits, f"{hits}")

# --- the guards still fire on a val / sealed game, and do not on a released one ---------------
def row(run):
    return {"id": f"{run}/1", "run": run,
            "state": {"me": {"name": "Freeze", "hp": "100 of 500"},
                      "threats": [{"name": "Henry", "hp": "100 of 500"}]},
            "outcome": {"action": "defend"},
            "questions": {"action": {"instructions": "i", "options": {"defend": "x"}, "target": {"defend": 1.0}}}}


VAL = old["val"][0]
SEALED = old["sealed"][0]
RETIRED = sorted(old["test"])[0]


def check_data_with(run, extra_split=None):
    d = Path(tempfile.mkdtemp())
    split = {"val": [VAL], "sealed": [SEALED]}
    if extra_split:
        split.update(extra_split)
    (d / "split.json").write_text(json.dumps(split), encoding="utf8")
    (d / "train.jsonl").write_text(json.dumps(row(run)) + "\n", encoding="utf8")
    p = subprocess.run([sys.executable, "-I", str(TRAIN / "scripts" / "check-data.py"), str(d)],
                       capture_output=True, text=True)
    return p.returncode, p.stdout + p.stderr


rc, out = check_data_with(VAL)
check("check-data fails a val game in train", rc == 1 and "references held-out game" in out)
rc, out = check_data_with(SEALED)
check("check-data fails a sealed game in train", rc == 1 and "references held-out game" in out)
rc, out = check_data_with(RETIRED, {"excluded": [RETIRED]})
check("check-data fails a game on the split's excluded list", rc == 1 and "references held-out game" in out)
rc, out = check_data_with(RETIRED)
check("check-data no longer calls a released game held-out", "references held-out game" not in out,
      f"rc {rc}, other complaints only")

# --- train.py still refuses the sealed holdout by name/content -------------------------------
GUARD = TRAIN / "train" / "test_sealed_guard.py"
p = subprocess.run([sys.executable, "-I", str(GUARD)], capture_output=True, text=True)
check("the sealed-read guard suite still passes end to end", p.returncode == 0 and "BAD" not in p.stdout,
      ((p.stdout.strip().splitlines() or [""])[-1] or p.stderr.strip()[-160:]))

print(f"\n{len(fails)} failed" if fails else "\nall ok")
sys.exit(1 if fails else 0)
