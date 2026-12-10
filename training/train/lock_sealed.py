"""python -I lock_sealed.py <model dir> <holdout.jsonl> <lock.json>"""
import json, sys, time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from sealed_lock import model_digest, sha256_of

model, holdout, out = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
if out.exists():
    sys.exit(f"{out} exists: a candidate is locked once")
enc = Path(__file__).resolve().parent / "vela3_encoder.py"
lock = {"model": str(model), "model_sha256": model_digest(model),
        "holdout": str(holdout), "holdout_sha256": sha256_of(holdout),
        **({"encoder_sha256": sha256_of(enc)} if enc.exists() else {}),
        "locked_at": time.strftime("%Y-%m-%dT%H:%M:%S")}
out.write_text(json.dumps(lock, indent=1), encoding="utf8")
print(json.dumps(lock, indent=1))
