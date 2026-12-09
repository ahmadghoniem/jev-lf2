import hashlib
from pathlib import Path

NOT_INFERENCE = {"log.jsonl", "train.log", "best_meta.json", "slice-report.json", "slice-report.md", ".drive"}


def sha256_of(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def model_digest(model_dir):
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
    if not DIGESTS.exists():
        return set()
    return {ln.split()[0] for ln in DIGESTS.read_text(encoding="utf8").splitlines() if ln.strip() and not ln.startswith("#")}


def sealed_ids(folder):
    f = Path(folder) / "sealed.json"
    if not f.exists():
        return set()
    import json
    d = json.loads(f.read_text(encoding="utf8"))
    return set(d.get("ids", [])) | set(d.get("runs", []))


def is_sealed(path, holdout, ids=frozenset()):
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
        run_pat = re.compile(r'"run": ?"([^"]+)"')
        with open(path, encoding="utf8") as f:
            for ln in f:
                m = pat.search(ln)
                if m and (m.group(1) in ids or m.group(1).split("/")[0] in ids):
                    return True
                r = run_pat.search(ln)
                if r and r.group(1) in ids:
                    return True
    return False
