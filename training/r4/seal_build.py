"""D12 (housekeeping-1202.md): seals a finished build folder and writes its manifest.
  - sealed.json: the row ids of holdout.jsonl and holdout_prior.jsonl, so train_r4.py refuses any file holding one
    (sealed_lock.sealed_ids), and both files' sha256 appended to r4/sealed_digests.txt;
  - manifest.json: both source commits, the hash of the split, of jev-harness's build/ tables, and of every file in the
    folder with its row count (D10: the counts are the files'), and the source-game isolation audit: no sealed game in any
    training or val file, flips or Fact School;
  - bundle.txt: the files a training run uploads, every one but the sealed ones.
Exit 1 when the audit finds a sealed game outside the sealed files.
  python -I r4/seal_build.py <build dir> <harness commit>
"""
import hashlib, json, subprocess, sys
from pathlib import Path

D, COMMIT = Path(sys.argv[1]), sys.argv[2]
R4 = Path(__file__).resolve().parent
sys.path.insert(0, str(R4))
from sealed_lock import sha256_of  # noqa: E402

SEALED = ("holdout.jsonl", "holdout_prior.jsonl", "head-holdout.jsonl")  # D6: the head's sealed asks too


def rows(p):
    return [json.loads(l) for l in open(p, encoding="utf8") if l.strip()]


def run_of(r):
    return r.get("run") or str(r.get("id", "")).split("/")[0]


ids = sorted({r["id"] for f in SEALED if (D / f).exists() for r in rows(D / f)})
(D / "sealed.json").write_text(json.dumps({"ids": ids}), encoding="utf8")
with open(R4 / "sealed_digests.txt", "a", encoding="utf8", newline="\n") as f:
    for name in SEALED:
        if (D / name).exists():
            f.write(f"{sha256_of(D / name)} {D.name.removesuffix('.building')}/{name}\n")

split = json.loads((D / "split.json").read_text(encoding="utf8"))
sealed_runs = set(split.get("sealed", []))
leaks = {}
for p in sorted(D.rglob("*.jsonl")):
    rel = p.relative_to(D).as_posix()
    # filter_r4b.py's backups of the sealed files (pre-council-final/) are sealed files too, never bundled
    if Path(rel).name in SEALED or rel == "scored.jsonl":
        continue
    bad = sum(1 for r in rows(p) if run_of(r) in sealed_runs)
    if bad:
        leaks[rel] = bad

H = Path("C:/LF2-Remastered/jev-harness/build")
tables = hashlib.sha256()
for p in sorted(H.glob("*.json")):
    tables.update(p.name.encode())
    tables.update(p.read_bytes())
neon = subprocess.run(["git", "-C", str(R4.parent), "rev-parse", "--short", "HEAD"], capture_output=True, text=True).stdout.strip()
files = {}
for p in sorted(D.rglob("*")):
    if p.is_file() and p.name not in ("manifest.json", "bundle.txt"):
        rel = p.relative_to(D).as_posix()
        files[rel] = {"sha256": sha256_of(p), **({"rows": sum(1 for l in open(p, encoding="utf8") if l.strip())} if p.suffix == ".jsonl" else {})}
manifest = {"harness_commit": COMMIT, "neon_plan_commit": neon, "split_sha256": sha256_of(D / "split.json"),
            "frame_tables_sha256": tables.hexdigest(), "sealed_rows": len(ids), "sealed_games": len(sealed_runs),
            "isolation_leaks": leaks, "files": files}
(D / "manifest.json").write_text(json.dumps(manifest, indent=1), encoding="utf8")
bundle = [rel for rel in files if Path(rel).name not in SEALED and rel not in ("scored.jsonl", "sealed.json") and not rel.startswith("pre-council-final/")]
(D / "bundle.txt").write_text("\n".join(bundle + ["manifest.json", "sealed.json"]) + "\n", encoding="utf8")
print(json.dumps({"sealed_rows": len(ids), "isolation_leaks": leaks, "files": len(files), "bundle": len(bundle) + 2}, indent=1))
sys.exit(1 if leaks else 0)
