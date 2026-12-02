"""P0.3 check (housekeeping-1202.md): the trainer refuses a sealed read that is not an eval of a locked model, and the
compile check refuses a holdout file. Every case exits before a model loads, so it runs on the laptop in seconds:
  local-model-bench/.venv/Scripts/python.exe -I neon-plan/r4/test_sealed_guard.py
"""
import json, subprocess, sys, tempfile
from pathlib import Path

R = Path(__file__).resolve().parent
TRAIN = R / "train_r4.py"
CC = R.parent.parent / "local-model-bench" / "scripts" / "compile_check.py"
tmp = Path(tempfile.mkdtemp())
model, data = tmp / "m", tmp / "d"
model.mkdir(); data.mkdir()
(model / "model.safetensors").write_bytes(b"weights")
(data / "holdout.jsonl").write_text("{}\n")


def run(args):
    p = subprocess.run([sys.executable, "-I", *map(str, args)], capture_output=True, text=True, timeout=300)
    return p.returncode, (p.stdout + p.stderr).strip().splitlines()[-1:] or [""]


def lock(**kw):
    f = tmp / f"lock{len(list(tmp.glob('lock*')))}.json"
    f.write_text(json.dumps(kw)); return f


import hashlib
sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
good = lock(model_sha256=sha(model / "model.safetensors"), holdout_sha256=sha(data / "holdout.jsonl"))
base = [TRAIN, "--model", model, "--data", data, "--out", tmp / "o"]
cases = [
    ("training run with --sealed end", base + ["--sealed", "end"], "only for --eval-only"),
    ("eval with --sealed end and no lock", base + ["--eval-only", "--sealed", "end"], "needs --lock"),
    ("lock for other weights", base + ["--eval-only", "--sealed", "end", "--lock",
                                       lock(model_sha256="0" * 64, holdout_sha256=sha(data / "holdout.jsonl"))], "does not match"),
    ("lock for another holdout", base + ["--eval-only", "--sealed", "end", "--lock",
                                         lock(model_sha256=sha(model / "model.safetensors"), holdout_sha256="0" * 64)], "does not match"),
    ("compile check on a holdout file", [CC, model, data / "holdout.jsonl", "4"], "never the sealed holdout"),
]
bad = 0
for name, args, want in cases:
    code, last = run(args)
    ok = code != 0 and want in last[0]
    bad += not ok
    print(f"{'ok ' if ok else 'BAD'} {name}: exit {code}, {last[0][:140]}")
# The matching lock passes the guard (it then fails later, at loading the fake model, which is past the check).
code, last = run(base + ["--eval-only", "--sealed", "end", "--lock", good])
ok = "P0.3" not in last[0]
bad += not ok
print(f"{'ok ' if ok else 'BAD'} matching lock passes the guard: exit {code}, {last[0][:140]}")
sys.exit(1 if bad else 0)
