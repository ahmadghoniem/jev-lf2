"""python -I train/preflight.py <build dir> [--model <pinned local model dir>] [--n <rows per group>]

Pre-upload checks for one data build, before anything is uploaded to the GPU box or the trainer is
started. Two layers:

1. Always (no model, no network, no writes): the build is what run.sh is about to use.
   - the required upload files exist and are non-empty;
   - the local bundle.txt (or the fixed upload set on the GPU) includes manifest.json and sealed.json, excludes each holdout file
     (holdout.jsonl, holdout_prior.jsonl, head-holdout.jsonl), and every listed data file's on-disk
     sha256 matches the manifest's recorded sha256 (a file changed after the seal is caught here);
   - manifest's isolation_leaks is empty;
   - sealed.json carries ids and runs, and no upload file references a sealed run or a sealed row id
     (the leak rule "a definite NO"; the full per-reference scan is scripts/check-data.py, run by the
     build -- this is the pre-upload spot check, and it never opens a holdout file).
   The local build dir legitimately holds the holdout files (seal_build.py hashes them); the check is
   that they are not in the upload set, not that they are absent from disk.

2. With --model: the real encoder accepts every ask the run will build (the "actual encoder
   acceptance" gate).
   - facts/train.jsonl and facts/test.jsonl: every fact question encodes;
   - flips-train-all.jsonl and flips-dev-all.jsonl: every pair encodes on the names train.py's
     flip_recs uses (its `shared_options` when present, else side A's option names), both halves on
     one name set, every ruled-out move offered -- a pair the encoder cannot build trains on nothing,
     so it fails here rather than silently skipping;
   - clash-probes.jsonl and multifact-probes.jsonl: every probe encodes;
   - scenarios.jsonl: every board's action question encodes;
   - every dev family in flip-families.json has at least one accepted pair (nothing disappears
     silently, AGENTS.md rule 8).
   The model is a pinned local copy (the revision colab_setup.sh pins, e.g. train/models/t5-plain-bf16):
   nothing is downloaded, so the pin is decided before the run, not by a moving HF head.

Exit 1 on any problem; otherwise prints the counts. This replaces the manual "check a new model the same
way before games" step for the *data* side; the served-model compile check stays compile_check.py.

Invocation (Git Bash, from the repo root; the pinned local model is optional but recommended):
  python -I training/train/preflight.py training/data-t7
  .../serve/.venv/Scripts/python.exe -I training/train/preflight.py training/data-t7 \\
      --model training/train/models/t5-plain-bf16
run.sh runs the first form (no model) before setup, so a missing build or a changed upload file stops
the job before the GPU is touched.
"""
import argparse, hashlib, json, re, sys
from collections import Counter
from pathlib import Path

TRAIN_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(TRAIN_DIR))
from sealed_lock import sha256_of

# Order matters only for the message: run.sh checks these in the same spirit before setup.
REQUIRED = ("train.jsonl", "val.jsonl", "val_prior.jsonl",
            "flips-train-all.jsonl", "flips-dev-all.jsonl",
            "facts/train.jsonl", "facts/test.jsonl",
            "clash-probes.jsonl", "multifact-probes.jsonl", "scenarios.jsonl",
            "flip-families.json", "split.json")
# In builds from data-t10 on.
OPTIONAL = ("habit-exam.jsonl", "habit-exam-base.json")
HOLDOUT_FILES = ("holdout.jsonl", "holdout_prior.jsonl", "head-holdout.jsonl")
RUN_RE = re.compile(r"20\d\d-\d\d-\d\dT\d\d-\d\d-\d\d")


class Problem(Exception):
    pass


def rows(path):
    with open(path, encoding="utf8") as f:
        for line in f:
            if line.strip():
                yield json.loads(line)


def read_build_hashes(D):
    """(manifest, bundle): the seal manifest and the upload list. The packer uses bundle.txt as its input list and omits it from the archive."""
    mp, bp = D / "manifest.json", D / "bundle.txt"
    if not mp.is_file():
        raise Problem(f"{mp} is missing: the build was never sealed (seal_build.py)")
    manifest = json.loads(mp.read_text(encoding="utf8"))
    if not bp.is_file():
        # Mirror seal_build.BUNDLE_KEEP plus its two metadata files.
        if any((D / name).exists() for name in HOLDOUT_FILES):
            raise Problem("upload without bundle.txt contains a sealed file")
        return manifest, [*REQUIRED, *(n for n in OPTIONAL if n in (manifest.get("files") or {})), "manifest.json", "sealed.json"]
    bundle = [ln.strip() for ln in bp.read_text(encoding="utf8").splitlines() if ln.strip()]
    if not bundle:
        raise Problem(f"{bp} is empty")
    return manifest, bundle


def check_build(D):
    """The no-model checks. Returns a summary dict."""
    if not D.is_dir():
        raise Problem(f"no build directory at {D}")
    problems = []
    for name in REQUIRED:
        p = D / name
        if not p.is_file():
            problems.append(f"missing required file {name}")
        elif p.stat().st_size == 0:
            problems.append(f"empty required file {name}")
    manifest, bundle = read_build_hashes(D)
    if manifest.get("isolation_leaks"):
        problems.append(f"manifest isolation_leaks is not empty: {manifest['isolation_leaks']}")
    if manifest.get("sealed_rows", 0) <= 0 or manifest.get("sealed_games", 0) <= 0:
        problems.append("manifest has no sealed_rows/sealed_games: the seal did not record the holdout")
    bundle_set = set(bundle)
    for must in (*REQUIRED, "manifest.json", "sealed.json"):
        if must not in bundle_set:
            problems.append(f"bundle.txt does not list {must}")
    files = manifest.get("files") or {}
    changed, unlisted = [], []
    for name in bundle:
        # The holdout files are hashed in manifest.files (seal_build.py hashes the whole build) but must never be
        # listed in the upload set; manifest.json is listed in bundle.txt but intentionally not in files.
        if Path(name).name in HOLDOUT_FILES:
            problems.append(f"bundle.txt lists the sealed file {name}")
            continue
        if name not in (*REQUIRED, *OPTIONAL, "manifest.json", "sealed.json"):
            problems.append(f"unexpected upload path or absent from manifest.files: {name}")
            continue
        p = D / name
        if not p.is_file():
            problems.append(f"bundle lists {name}, which is not in the build")
            continue
        if name == "manifest.json":
            continue
        if name not in files:
            unlisted.append(name)
            continue
        if sha256_of(p) != files[name].get("sha256"):
            changed.append(name)
    if changed:
        problems.append(f"upload file(s) changed after the seal (manifest sha256 mismatch): {changed}")
    if unlisted:
        problems.append(f"upload file(s) absent from manifest.files: {unlisted}")

    sealed = json.loads((D / "sealed.json").read_text(encoding="utf8"))
    ids, runs = set(sealed.get("ids") or []), set(sealed.get("runs") or [])
    if not ids or not runs:
        problems.append("sealed.json has no ids/runs: the leak scan has nothing to exclude")
    # Upload files must not reference a sealed game. Run ids are matched anywhere on the line (the
    # same reason check-data uses a regex: nested provenance carries donor run ids), and a row id
    # whose game half is sealed is caught too.
    for name in (*REQUIRED, *OPTIONAL):
        p = D / name
        if not p.is_file() or Path(name).name in HOLDOUT_FILES or p.suffix != ".jsonl":
            continue
        with open(p, encoding="utf8") as f:
            for n_line, line in enumerate(f, 1):
                hit = next((r for r in RUN_RE.findall(line) if r in runs), None)
                if hit:
                    problems.append(f"{name}:{n_line} references sealed game {hit}")
                    break
                m = re.search(r'"id": ?"([^"]+)"', line)
                if m and m.group(1).split("/")[0] in ids:
                    problems.append(f"{name}:{n_line} carries sealed row id {m.group(1)}")
                    break
    if problems:
        raise Problem("\n".join(problems))
    return {"bundle": len(bundle), "hashed": len([n for n in bundle if n in files]),
            "sealed_runs": len(runs), "sealed_ids": len(ids)}


# --- actual encoder acceptance -------------------------------------------------

def _flip_names(pr):
    """The name set train.py's flip_recs encodes a pair on (its own first line of logic)."""
    return list(pr["shared_options"] if pr.get("shared_options") else pr["A"]["options"])


def check_pair(pr, encode):
    """Mirror train.py flip_recs: both halves on one name set, every name offered on both sides,
    every ruled-out move among them. `encode(state, instructions, criteria)` returns a rec with `names`
    (raising `Unsupported` when the encoder refuses). Returns the two recs, or None when the pair is dropped."""
    names = _flip_names(pr)
    if not all(n in pr["A"]["options"] and n in pr["B"]["options"] for n in names):
        return None
    recs = []
    for h in ("A", "B"):
        half = pr[h]
        recs.append(encode(half["state"], half["instructions"], {n: half["options"][n] for n in names}))
    if recs[0]["names"] != recs[1]["names"] or not all(r in recs[0]["names"] for r in pr["ruled_out"]):
        return None
    return recs


def acceptance(D, encode, n_limit=0):
    """Run the encoder over every ask the run will build. Returns (counts, problems, tested)."""
    counts = Counter()
    problems = []
    tested = Counter()
    for name, group in (("facts/train.jsonl", "fact"), ("facts/test.jsonl", "fact")):
        for r in rows(D / name):
            if group not in (r.get("questions") or {}):
                continue
            q = r["questions"][group]
            try:
                encode(r.get("state") or "", q.get("instructions"), q["options"])
            except Exception as e:
                problems.append(f"{name} {r.get('id')}: {type(e).__name__}: {e}")
            counts[group] += 1
    accepted = Counter()
    for split in ("train", "dev"):
        name = f"flips-{split}-all.jsonl"
        for pr in rows(D / name):
            tested[pr["family"]] += 1
            if n_limit and accepted[split, pr["family"]] >= n_limit:
                continue
            try:
                recs = check_pair(pr, encode)
            except Exception as e:
                problems.append(f"{name} {pr['family']} {pr['id']}: {type(e).__name__}: {e}")
                recs = None
            if recs is None:
                problems.append(f"{name} {pr['family']} {pr['id']}: the encoder rejects the pair (it would train on nothing)")
            else:
                accepted[split, pr["family"]] += 1
                counts[f"pair:{pr['family']}"] += 1
    for name in ("clash-probes.jsonl", "multifact-probes.jsonl"):
        for r in rows(D / name):
            q = r["questions"]["action"]
            try:
                encode(r["state"], q.get("instructions"), q["options"])
            except Exception as e:
                problems.append(f"{name} {r.get('id')}: {type(e).__name__}: {e}")
            counts["probe"] += 1
    for r in rows(D / "scenarios.jsonl"):
        q = r["questions"]["action"]
        try:
            encode(r["state"], q.get("instructions"), q["options"])
        except Exception as e:
            problems.append(f"scenarios.jsonl {r.get('id')}: {type(e).__name__}: {e}")
        counts["scenario"] += 1
    if (D / "habit-exam.jsonl").is_file():
        for r in rows(D / "habit-exam.jsonl"):
            q = r["questions"]["action"]
            try:
                encode(r["state"], q.get("instructions"), q["options"])
            except Exception as e:
                problems.append(f"habit-exam.jsonl {r.get('id')}: {type(e).__name__}: {e}")
            counts["exam"] += 1
    fams = json.loads((D / "flip-families.json").read_text(encoding="utf8"))
    for split in ("train", "dev"):
        for fam, tally in (fams.get(split) or {}).items():
            if sum(tally.values()) and not accepted[split, fam]:
                problems.append(f"family {fam} has {split} pairs in flip-families.json but none the encoder accepts")
    return counts, problems, tested


def load_model(model_dir):
    """Load a pinned local copy of the decision encoder. No network: a missing file is an error."""
    model_dir = Path(model_dir)
    for f in ("config.json", "model.safetensors", "tokenizer.json", "ub_d3_common.py"):
        if not (model_dir / f).is_file():
            raise Problem(f"{model_dir}/{f} is missing: preflight uses a pinned local model, never a download")
    sys.path.insert(0, str(model_dir))
    from vela3_encoder import DecisionEncoder, Unsupported
    m = DecisionEncoder.load(str(model_dir), device="cpu")

    def encode(state, instructions, options):
        return m.encode(state, {"type": "choice", "instructions": instructions,
                                "criteria": dict(options)})
    return encode, Unsupported


def main(argv=None):
    ap = argparse.ArgumentParser(description="pre-upload checks for one data build (no downloads)")
    ap.add_argument("data", help="the build dir (e.g. training/data-t7)")
    ap.add_argument("--model", default="", help="pinned local model dir for the encoder acceptance pass; "
                                               "omitted: only the manifest/leak checks run")
    ap.add_argument("--n", type=int, default=0, help="with --model: cap pairs tested per family (0 = all)")
    args = ap.parse_args(argv)
    D = Path(args.data)
    try:
        summary = check_build(D)
    except Problem as e:
        print("preflight FAILED:\n" + str(e), file=sys.stderr)
        return 1
    print(f"build checks ok: {summary['bundle']} upload files, {summary['hashed']} hashed against manifest, "
          f"{summary['sealed_runs']} sealed games / {summary['sealed_ids']} sealed rows excluded")
    if not args.model:
        print("encoder acceptance skipped (pass --model <pinned local dir> to run it)")
        return 0
    try:
        encode, unsupported = load_model(args.model)
    except Problem as e:
        print("preflight FAILED:\n" + str(e), file=sys.stderr)
        return 1
    counts, problems, tested = acceptance(D, encode, args.n)
    for group in ("fact", "probe", "scenario", "exam"):
        print(f"  {group}: {counts[group]} asked, all accepted" if counts[group] else f"  {group}: 0 asked")
    for fam in sorted(tested):
        print(f"  pair {fam}: {counts.get('pair:' + fam, 0)}/{tested[fam]} pairs accepted")
    if problems:
        print("encoder acceptance FAILED:", file=sys.stderr)
        for p in problems[:50]:
            print("  " + p, file=sys.stderr)
        if len(problems) > 50:
            print(f"  ... and {len(problems) - 50} more", file=sys.stderr)
        return 1
    print("encoder acceptance ok: every fact, pair, probe and scenario board encodes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
