"""python -I train/seal_build.py <build dir> <harness commit>"""
import hashlib, json, subprocess, sys
from pathlib import Path

D, COMMIT = Path(sys.argv[1]), sys.argv[2]
TRAIN_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(TRAIN_DIR))
from sealed_lock import sha256_of

SEALED = ("holdout.jsonl", "holdout_prior.jsonl", "head-holdout.jsonl")


def rows(p):
    return [json.loads(l) for l in open(p, encoding="utf8") if l.strip()]


def run_of(r):
    return r.get("run") or str(r.get("id", "")).split("/")[0]


split = json.loads((D / "split.json").read_text(encoding="utf8"))
sealed_runs = set(split.get("sealed", []))
ids = sorted({r["id"] for f in SEALED if (D / f).exists() for r in rows(D / f)})
(D / "sealed.json").write_text(json.dumps({"ids": ids, "runs": sorted(sealed_runs)}), encoding="utf8")
DIG = TRAIN_DIR / "sealed_digests.txt"
have = set(DIG.read_text(encoding="utf8").splitlines()) if DIG.exists() else set()
with open(DIG, "a", encoding="utf8", newline="\n") as f:
    for name in SEALED:
        if (D / name).exists():
            line = f"{sha256_of(D / name)} {D.name.removesuffix('.building')}/{name}"
            if line not in have:
                f.write(line + "\n")
leaks = {}
for p in sorted(D.rglob("*.jsonl")):
    rel = p.relative_to(D).as_posix()
    if Path(rel).name in SEALED or rel == "scored.jsonl":
        continue
    bad = sum(1 for r in rows(p) if run_of(r) in sealed_runs)
    if bad:
        leaks[rel] = bad

H = TRAIN_DIR.parents[1] / "build"
tables = hashlib.sha256()
for p in sorted(H.glob("*.json")):
    tables.update(p.name.encode())
    tables.update(p.read_bytes())
neon = subprocess.run(["git", "-C", str(TRAIN_DIR.parents[1]), "rev-parse", "--short", "HEAD"], capture_output=True, text=True).stdout.strip()
files = {}
for p in sorted(D.rglob("*")):
    if p.is_file() and p.name not in ("manifest.json", "bundle.txt"):
        rel = p.relative_to(D).as_posix()
        files[rel] = {"sha256": sha256_of(p), **({"rows": sum(1 for l in open(p, encoding="utf8") if l.strip())} if p.suffix == ".jsonl" else {})}
manifest = {"harness_commit": COMMIT, "neon_plan_commit": neon, "split_sha256": sha256_of(D / "split.json"),
            "frame_tables_sha256": tables.hexdigest(), "sealed_rows": len(ids), "sealed_games": len(sealed_runs),
            "isolation_leaks": leaks, "files": files}
(D / "manifest.json").write_text(json.dumps(manifest, indent=1), encoding="utf8")
# The upload set: only files the trainer or the run reads with run.sh's flags
# (train.py read(): train/val/select, flips-*-all, facts/train+test, clash/multifact
# probes, val_prior blunders, flip-families planned set, manifest data_version,
# sealed.json sealed_ids; run.sh checks manifest + both probe files and hashes
# manifest for RUN_ID). Everything else stays in the build dir but is not
# uploaded: the per-builder flips shards already concatenated into flips-*-all,
# the retired families select_flips.py kept out of the run, factschool.jsonl
# (only facts/train|test.jsonl are read), scored.jsonl, the holdout files,
# summaries and logs.
BUNDLE_KEEP = {"train.jsonl", "val.jsonl", "val_prior.jsonl",
               "flips-train-all.jsonl", "flips-dev-all.jsonl",
               "facts/train.jsonl", "facts/test.jsonl",
               "clash-probes.jsonl", "multifact-probes.jsonl", "scenarios.jsonl", "habit-exam.jsonl", "habit-exam-base.json",
               "flip-families.json", "split.json"}
bundle = sorted(rel for rel in files if rel in BUNDLE_KEEP)
(D / "bundle.txt").write_text("\n".join(bundle + ["manifest.json", "sealed.json"]) + "\n", encoding="utf8")
print(json.dumps({"sealed_rows": len(ids), "isolation_leaks": leaks, "files": len(files), "bundle": len(bundle) + 2}, indent=1))
sys.exit(1 if leaks else 0)
