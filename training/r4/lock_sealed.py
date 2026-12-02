"""Writes the lock a sealed read needs (housekeeping-1202.md P0.3): the chosen model's model.safetensors and the holdout,
by sha256. Run it when the candidate is locked (touchup-plan.md section 3), before the sealed read:
  python -I lock_sealed.py <model dir> <holdout.jsonl> <lock.json>
then  train_r4.py --eval-only --sealed end --lock <lock.json> ...  refuses if either file changed.
"""
import hashlib, json, sys, time
from pathlib import Path


def sha256_of(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


model, holdout, out = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
if out.exists():
    sys.exit(f"{out} exists: a candidate is locked once")
lock = {"model": str(model), "model_sha256": sha256_of(model / "model.safetensors"),
        "holdout": str(holdout), "holdout_sha256": sha256_of(holdout),
        "locked_at": time.strftime("%Y-%m-%dT%H:%M:%S")}
out.write_text(json.dumps(lock, indent=1), encoding="utf8")
print(json.dumps(lock, indent=1))
