"""The sealed read's lock (housekeeping-1202.md P0.3), shared by lock_sealed.py and train_r4.py: a digest of everything in a
model folder that changes what it answers (weights, config, tokenizer, model code), and a test for "this file is the sealed
holdout" by name, path or content, so a renamed or copied holdout is still refused.
"""
import hashlib
from pathlib import Path

# Files written after training that do not change an answer (logs, reports, the pick's note, Drive markers).
NOT_INFERENCE = {"log.jsonl", "train.log", "best_meta.json", "slice-report.json", "slice-report.md", ".drive"}


def sha256_of(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def model_digest(model_dir):
    """One sha256 over (relative path, sha256) of every file in the folder that changes an answer."""
    root = Path(model_dir)
    parts = []
    for p in sorted(root.rglob("*")):
        if not p.is_file() or "__pycache__" in p.parts or p.name in NOT_INFERENCE:
            continue
        parts.append(f"{p.relative_to(root).as_posix()} {sha256_of(p)}")
    if not any(s.startswith("model.safetensors ") for s in parts):
        raise SystemExit(f"{root} has no model.safetensors")
    return hashlib.sha256("\n".join(parts).encode()).hexdigest()


DIGESTS = Path(__file__).resolve().parent / "sealed_digests.txt"


def known_digests():
    """The sha256 of every sealed holdout (sealed_digests.txt, beside this file), so a copy is refused even where the
    holdout itself is absent (a Colab bundle without it; sol's review, 12-02)."""
    if not DIGESTS.exists():
        return set()
    return {ln.split()[0] for ln in DIGESTS.read_text(encoding="utf8").splitlines() if ln.strip() and not ln.startswith("#")}


def sealed_ids(folder):
    """Row ids of the bundle's sealed holdout, from `sealed.json` in the data folder ({"ids": [...]}), written by the
    bundle build; empty if the folder has none. A file holding any of them is sealed data, reordered or cut or not."""
    f = Path(folder) / "sealed.json"
    if not f.exists():
        return set()
    import json
    return set(json.loads(f.read_text(encoding="utf8")).get("ids", []))


def is_sealed(path, holdout, ids=frozenset()):
    """True when `path` is the sealed holdout: by name, by resolved path, by its bytes (against the holdout beside it and
    every known holdout's digest), or by holding any of the bundle's sealed row ids."""
    import re
    path, holdout = Path(path), Path(holdout)
    if any(w in path.name.lower() for w in ("holdout", "sealed")):
        return True
    if not path.exists():
        return False
    if holdout.exists() and path.resolve() == holdout.resolve():
        return True
    digest = sha256_of(path)
    if digest in known_digests() or (holdout.exists() and digest == sha256_of(holdout)):
        return True
    if ids:
        pat = re.compile(r'"id": ?"([^"]+)"')
        with open(path, encoding="utf8") as f:
            for ln in f:
                m = pat.search(ln)
                if m and m.group(1) in ids:
                    return True
    return False
