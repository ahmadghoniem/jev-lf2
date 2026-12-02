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


def is_sealed(path, holdout):
    """True when `path` is the sealed holdout: by name, by resolved path, or by its bytes (a copy under another name)."""
    path, holdout = Path(path), Path(holdout)
    if any(w in path.name.lower() for w in ("holdout", "sealed")):
        return True
    if not holdout.exists() or not path.exists():
        return False
    if path.resolve() == holdout.resolve():
        return True
    return path.stat().st_size == holdout.stat().st_size and sha256_of(path) == sha256_of(holdout)
