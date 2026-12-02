"""Writes the lock a sealed read needs (housekeeping-1202.md P0.3): a digest of the chosen model's folder (everything that
changes an answer: sealed_lock.model_digest) and the holdout's sha256. Run it when the candidate is locked
(touchup-plan.md section 3), before the sealed read:
  python -I lock_sealed.py <model dir> <holdout.jsonl> <lock.json>
then  train_r4.py --eval-only --sealed end --lock <lock.json> ...  refuses if either changed, and once the read is done it
writes <lock.json>.used beside the lock, after which the lock is refused. Copy the .used receipt home with the results.
"""
import json, sys, time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from sealed_lock import model_digest, sha256_of  # noqa: E402

model, holdout, out = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
if out.exists():
    sys.exit(f"{out} exists: a candidate is locked once")
enc = Path(__file__).resolve().parent / "vela3_encoder.py"
lock = {"model": str(model), "model_sha256": model_digest(model),
        "holdout": str(holdout), "holdout_sha256": sha256_of(holdout),
        # The encoder train_r4.py imports first (its own folder's); the sealed read refuses another (sol's review, 12-02).
        **({"encoder_sha256": sha256_of(enc)} if enc.exists() else {}),
        "locked_at": time.strftime("%Y-%m-%dT%H:%M:%S")}
out.write_text(json.dumps(lock, indent=1), encoding="utf8")
print(json.dumps(lock, indent=1))
