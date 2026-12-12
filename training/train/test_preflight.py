"""python -I train/test_preflight.py: the pre-upload build checks and the encoder acceptance pass.

Builds tiny fake builds in a temp dir (no model, no network) and checks that preflight.py:
- accepts a well-formed build;
- fails on a changed upload file, a bundle that lists a holdout or an unlisted file, an empty
  isolation_leaks, a missing sealed.json, and an upload file that references a sealed game;
- runs the real flip_recs name-set rule in acceptance() (its own pair loop), dropping exactly the
  pairs train.py would drop and failing when a planned dev family has no accepted pair.

The encoder acceptance is exercised with a stub `encode` (no torch, no model) so the test runs anywhere.
"""
import json, shutil, sys, tempfile
from pathlib import Path

TRAIN_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(TRAIN_DIR))
import preflight
from sealed_lock import sha256_of

fails = []


def check(name, ok, detail=""):
    print(("ok   " if ok else "FAIL ") + name + (f"  ({detail})" if detail else ""))
    if not ok:
        fails.append(name)


def write_jsonl(path, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf8")


def seal(D, bundle):
    """Write sealed.json, then manifest.json + bundle.txt, the way seal_build.py does; return D.
    sealed.json is written first so it is itself hashed into manifest.files (as in the real seal)."""
    (D / "sealed.json").write_text(json.dumps({"ids": ["2026-01-01T00-00-00/g"], "runs": ["2026-01-01T00-00-00"]}),
                                   encoding="utf8")
    files = {}
    for p in sorted(D.rglob("*")):
        if p.is_file() and p.name not in ("manifest.json", "bundle.txt"):
            files[p.relative_to(D).as_posix()] = {"sha256": sha256_of(p),
                                                  **({"rows": sum(1 for l in open(p, encoding="utf8") if l.strip())}
                                                     if p.suffix == ".jsonl" else {})}
    manifest = {"harness_commit": "test", "split_sha256": "0", "frame_tables_sha256": "0",
                "sealed_rows": 1, "sealed_games": 1, "isolation_leaks": {}, "files": files}
    (D / "manifest.json").write_text(json.dumps(manifest), encoding="utf8")
    (D / "bundle.txt").write_text("\n".join(bundle + ["manifest.json", "sealed.json"]) + "\n", encoding="utf8")


def mini_build():
    D = Path(tempfile.mkdtemp())
    write_jsonl(D / "train.jsonl", [{"id": "g/1", "run": "game1"}])
    write_jsonl(D / "val.jsonl", [{"id": "v/1", "run": "vrun"}])
    write_jsonl(D / "val_prior.jsonl", [{"id": "v/2", "run": "vrun"}])
    write_jsonl(D / "flips-train-all.jsonl", [{"family": "fam_a", "id": "game1/1", "run": "game1",
                                               "ruled_out": ["punch"], "bad_side": "B",
                                               "A": {"options": {"punch": "p", "wait": "w"}, "state": {}, "instructions": "i"},
                                               "B": {"options": {"punch": "p", "wait": "w"}, "state": {}, "instructions": "i"}}])
    write_jsonl(D / "flips-dev-all.jsonl", [{"family": "fam_a", "id": "vrun/1", "run": "vrun",
                                             "ruled_out": ["punch"], "bad_side": "B",
                                             "A": {"options": {"punch": "p", "wait": "w"}, "state": {}, "instructions": "i"},
                                             "B": {"options": {"punch": "p", "wait": "w"}, "state": {}, "instructions": "i"}}])
    write_jsonl(D / "facts" / "train.jsonl", [{"id": "f1", "questions": {"fact": {"instructions": "i", "options": {"a": "A"}}}}])
    write_jsonl(D / "facts" / "test.jsonl", [{"id": "f2", "questions": {"fact": {"instructions": "i", "options": {"a": "A"}}}}])
    write_jsonl(D / "clash-probes.jsonl", [{"id": "c1", "questions": {"action": {"instructions": "i", "options": {"x": "X"}}}}])
    write_jsonl(D / "multifact-probes.jsonl", [{"id": "m1", "questions": {"action": {"instructions": "i", "options": {"x": "X"}}}}])
    write_jsonl(D / "scenarios.jsonl", [{"id": "s1", "group": "gA", "run": "vrun",
                                         "questions": {"action": {"instructions": "i", "options": {"x": "X"}}}}])
    (D / "flip-families.json").write_text(json.dumps({"dev": {"fam_a": {"state_only": 1}}}), encoding="utf8")
    (D / "split.json").write_text("{}", encoding="utf8")
    (D / "holdout.jsonl").write_text('{"id": "2026-01-01T00-00-00/g"}\n', encoding="utf8")
    seal(D, list(preflight.REQUIRED))
    return D


good = mini_build()
try:
    summary = preflight.check_build(good)
    check("a well-formed build passes", summary["bundle"] >= len(preflight.REQUIRED), f"{summary}")
except preflight.Problem as e:
    check("a well-formed build passes", False, str(e))

archive = mini_build()
(archive / "bundle.txt").unlink()
try:
    preflight.check_build(archive)
    check("unexpected holdout in archive fails", False, "accepted")
except preflight.Problem as e:
    check("unexpected holdout in archive fails", "sealed file" in str(e), str(e))
(archive / "holdout.jsonl").unlink()
check("packed archive omits its input list", preflight.check_build(archive)["hashed"] == len(preflight.REQUIRED) + 1)
# Changed upload file after the seal.
D = mini_build()
with (D / "train.jsonl").open("a", encoding="utf8") as f:
    f.write(json.dumps({"id": "g/2", "run": "game1"}) + "\n")
try:
    preflight.check_build(D); check("a changed upload file fails", False, "accepted")
except preflight.Problem as e:
    check("a changed upload file fails", "sha256 mismatch" in str(e), str(e)[:120])

# Bundle lists a holdout.
D = mini_build()
(D / "bundle.txt").write_text("\n".join(list(preflight.REQUIRED) + ["holdout.jsonl", "manifest.json", "sealed.json"]) + "\n",
                              encoding="utf8")
try:
    preflight.check_build(D); check("a bundle listing a holdout fails", False, "accepted")
except preflight.Problem as e:
    check("a bundle listing a holdout fails", "sealed file holdout.jsonl" in str(e), str(e)[:140])

# Bundle lists a file absent from manifest.files.
D = mini_build()
(D / "extra.jsonl").write_text('{"id": "x/1"}\n', encoding="utf8")
(D / "bundle.txt").write_text("\n".join(list(preflight.REQUIRED) + ["extra.jsonl", "manifest.json", "sealed.json"]) + "\n",
                              encoding="utf8")
try:
    preflight.check_build(D); check("an unlisted upload file fails", False, "accepted")
except preflight.Problem as e:
    check("an unlisted upload file fails", "absent from manifest.files" in str(e), str(e)[:140])

# Non-empty isolation_leaks.
D = mini_build()
m = json.loads((D / "manifest.json").read_text(encoding="utf8"))
m["isolation_leaks"] = {"train.jsonl": 3}
(D / "manifest.json").write_text(json.dumps(m), encoding="utf8")
try:
    preflight.check_build(D); check("a non-empty isolation_leaks fails", False, "accepted")
except preflight.Problem as e:
    check("a non-empty isolation_leaks fails", "isolation_leaks" in str(e), str(e)[:140])

# A required file missing.
D = mini_build()
(D / "scenarios.jsonl").unlink()
(D / "bundle.txt").write_text("\n".join([n for n in preflight.REQUIRED if n != "scenarios.jsonl"] + ["manifest.json", "sealed.json"]) + "\n",
                              encoding="utf8")
try:
    preflight.check_build(D); check("a missing required file fails", False, "accepted")
except preflight.Problem as e:
    check("a missing required file fails", "missing required file scenarios.jsonl" in str(e), str(e)[:140])

# An upload file that references a sealed game (the leak rule).
D = mini_build()
write_jsonl(D / "train.jsonl", [{"id": "g/1", "run": "2026-01-01T00-00-00"}])
seal(D, list(preflight.REQUIRED))
try:
    preflight.check_build(D); check("an upload file referencing a sealed game fails", False, "accepted")
except preflight.Problem as e:
    check("an upload file referencing a sealed game fails", "references sealed game" in str(e), str(e)[:160])

# --- encoder acceptance (stub encode, no torch) ---


class Unsupported(Exception):
    pass


def stub_encode(state, instructions, options):
    if instructions == "reject":
        raise Unsupported("stub refuses")
    return {"names": list(options)}


def accept_build(pairs, fams_dev, fact_test_instr="i", scen_instr="i"):
    D = Path(tempfile.mkdtemp())
    write_jsonl(D / "facts" / "train.jsonl", [{"id": "f1", "questions": {"fact": {"instructions": "i", "options": {"a": "A"}}}}])
    write_jsonl(D / "facts" / "test.jsonl", [{"id": "f2", "questions": {"fact": {"instructions": fact_test_instr, "options": {"a": "A"}}}}])
    write_jsonl(D / "flips-train-all.jsonl", [])
    write_jsonl(D / "flips-dev-all.jsonl", pairs)
    write_jsonl(D / "clash-probes.jsonl", [{"id": "c1", "state": {}, "questions": {"action": {"instructions": "i", "options": {"x": "X"}}}}])
    write_jsonl(D / "multifact-probes.jsonl", [])
    write_jsonl(D / "scenarios.jsonl", [{"id": "s1", "group": "gA", "run": "vrun", "state": {},
                                         "questions": {"action": {"instructions": scen_instr, "options": {"x": "X"}}}}])
    (D / "flip-families.json").write_text(json.dumps({"dev": fams_dev}), encoding="utf8")
    (D / "split.json").write_text("{}", encoding="utf8")
    return preflight.acceptance(D, stub_encode)


def pair(fam, ruled, opts, shared=None):
    p = {"family": fam, "id": f"{fam}/1", "run": "game1", "ruled_out": [ruled], "bad_side": "B",
         "A": {"options": dict(opts), "state": {}, "instructions": "i"},
         "B": {"options": dict(opts), "state": {}, "instructions": "i"}}
    if shared:
        p["shared_options"] = shared
    return p


opts = {"punch": "p", "defend": "d", "wait": "w"}
counts, problems, tested = accept_build([pair("fam_a", "punch", opts)], {"fam_a": {"state_only": 1}})
# fact counts both facts/train and facts/test (one each in the fixture).
check("acceptance counts a clean family", counts["pair:fam_a"] == 1 and counts["fact"] == 2 and counts["probe"] == 1
      and counts["scenario"] == 1 and not problems, f"{dict(counts)} {problems}")

# A pair that flip_recs would drop (ruled-out move not offered) is reported and not counted.
counts, problems, tested = accept_build([pair("fam_a", "shoot", opts)], {"fam_a": {"state_only": 1}})
check("acceptance fails a pair the encoder rejects", counts.get("pair:fam_a", 0) == 0
      and any("would train on nothing" in p for p in problems), f"{dict(counts)} {problems[:1]}")

# A shared_options pair encodes on the shared names only.
shared_pair = pair("melee", "punch", {"punch": "in", "wait": "w"}, shared=["punch", "wait"])
counts, problems, tested = accept_build([shared_pair], {"melee": {"state_only": 1}})
check("acceptance uses shared_options names", counts.get("pair:melee", 0) == 1 and not problems, f"{problems[:1]}")

# A planned dev family with no accepted pair fails (nothing disappears silently).
counts, problems, tested = accept_build([pair("fam_a", "punch", opts)], {"fam_a": {"state_only": 1}, "fam_b": {"state_only": 3}})
check("acceptance fails a planned dev family with no accepted pair",
      any("family fam_b has dev pairs" in p for p in problems), f"{problems}")

# The per-group reject path: a fact/probe/scenario with a refusing encoder fails.
counts, problems, tested = accept_build([pair("fam_a", "punch", opts)], {"fam_a": {"state_only": 1}},
                                       fact_test_instr="reject")
check("acceptance reports the stub refusal on the fact test row", any("facts/test.jsonl" in p for p in problems), f"{problems}")
counts, problems, tested = accept_build([pair("fam_a", "punch", opts)], {"fam_a": {"state_only": 1}},
                                       scen_instr="reject")
check("acceptance reports the stub refusal on a scenario board", any("scenarios.jsonl" in p for p in problems), f"{problems}")

print(f"\n{len(fails)} failed" if fails else "\nall ok")
sys.exit(1 if fails else 0)
