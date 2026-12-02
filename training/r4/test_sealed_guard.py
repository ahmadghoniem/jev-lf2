"""P0.3 check (housekeeping-1202.md): the trainer reads the sealed holdout only in an eval of a locked model, once, and
under no other name; the compile check refuses it by name or content. Every case stops at the guard before a model loads
(a matching lock passes the guard and then fails at loading the fake model), so it runs on the laptop in seconds:
  local-model-bench/.venv/Scripts/python.exe -I neon-plan/r4/test_sealed_guard.py
Cases B1-B4 are the bypasses muse found in review (12-02).
"""
import json, shutil, subprocess, sys, tempfile
from pathlib import Path

R = Path(__file__).resolve().parent
sys.path.insert(0, str(R))
from sealed_lock import model_digest, sha256_of  # noqa: E402

TRAIN = R / "train_r4.py"
CC = R.parent.parent / "local-model-bench" / "scripts" / "compile_check.py"
tmp = Path(tempfile.mkdtemp())
model, data = tmp / "m", tmp / "d"
model.mkdir(); data.mkdir()
(model / "model.safetensors").write_bytes(b"weights")
(model / "config.json").write_text("{}")
(data / "holdout.jsonl").write_text('{"sealed": 1}\n')
shutil.copy(data / "holdout.jsonl", data / "asks.jsonl")  # the holdout under another name
(data / "val.jsonl").write_text('{"val": 1}\n')


def run(args):
    p = subprocess.run([sys.executable, "-I", *map(str, args)], capture_output=True, text=True, timeout=300)
    return p.returncode, ((p.stdout + p.stderr).strip().splitlines() or [""])[-1]


n = 0
def lock(**kw):
    global n
    n += 1
    f = tmp / f"lock{n}.json"
    f.write_text(json.dumps(kw)); return f


good = dict(model_sha256=model_digest(model), holdout_sha256=sha256_of(data / "holdout.jsonl"))
base = [TRAIN, "--model", model, "--data", data, "--out", tmp / "o"]
end = base + ["--eval-only", "--sealed", "end"]
cases = [
    ("training run with --sealed end", base + ["--sealed", "end"], "only for --eval-only"),
    ("eval with --sealed end and no lock", end, "needs --lock"),
    ("lock for other weights", end + ["--lock", lock(**{**good, "model_sha256": "0" * 64})], "does not match"),
    ("lock for another holdout", end + ["--lock", lock(**{**good, "holdout_sha256": "0" * 64})], "does not match"),
    ("B1: --select holdout with --sealed off", base + ["--eval-only", "--select", "holdout"], "is the sealed holdout"),
    ("B1: --select a renamed copy of the holdout", base + ["--eval-only", "--select", "asks"], "is the sealed holdout"),
    ("B1: --extra holdout in training", base + ["--extra", "holdout"], "is the sealed holdout"),
    ("compile check on a holdout file", [CC, model, data / "holdout.jsonl", "4"], "never the sealed holdout"),
]
bad = 0
for name, args, want in cases:
    code, last = run(args)
    ok = code != 0 and want in last
    bad += not ok
    print(f"{'ok ' if ok else 'BAD'} {name}: exit {code}, {last[:150]}")

# B2: the compile check on a renamed copy of a real holdout under neon-plan/data-*/.
real = sorted((R.parent).glob("data-*/holdout.jsonl"))
if real:
    copy = tmp / "asks-copy.jsonl"
    shutil.copy(real[0], copy)
    code, last = run([CC, model, copy, "4"])
    ok = code != 0 and "never the sealed holdout" in last
    bad += not ok
    print(f"{'ok ' if ok else 'BAD'} B2: compile check on a renamed copy of {real[0].parent.name}/holdout.jsonl: exit {code}, {last[:120]}")

# B3: the lock covers the model's config and code, not only its weights.
lk = lock(**good)
(model / "config.json").write_text('{"changed": true}')
code, last = run(end + ["--lock", lk])
ok = code != 0 and "does not match the lock's model_sha256" in last
bad += not ok
print(f"{'ok ' if ok else 'BAD'} B3: config changed after the lock: exit {code}, {last[:120]}")
(model / "config.json").write_text("{}")

# Overrides of the locked model's loop or calc head are refused (sol's review, 12-02).
code, last = run(end + ["--lock", lk, "--loop", "9,17,2"])
ok = code != 0 and "--loop and --calc are refused" in last
bad += not ok
print(f"{'ok ' if ok else 'BAD'} a --loop override at the sealed read: exit {code}, {last[:120]}")

# The matching lock passes the guard and stops only at loading the fake model; it leaves the marker, so a second run
# with the same lock is refused (B4: one read per lock, the marker made before the read).
code, last = run(end + ["--lock", lk])
ok = "P0.3" not in last and ("ub_d3_common" in last or "safetensors" in last.lower() or "Error" in last)
bad += not ok
print(f"{'ok ' if ok else 'BAD'} matching lock passes the guard, stops at the fake model: exit {code}, {last[:120]}")
ok = Path(str(lk) + ".used").exists()
bad += not ok
print(f"{'ok ' if ok else 'BAD'} the first sealed read left its marker")
code, last = run(end + ["--lock", lk])
ok = code != 0 and "read is done" in last
bad += not ok
print(f"{'ok ' if ok else 'BAD'} B4: the second read with the same lock is refused: exit {code}, {last[:120]}")

# A copy of a real holdout in a folder with no holdout beside it (a Colab bundle), refused by the known digests; and a
# bundle's sealed row ids refuse a file holding any of them, cut or reordered.
if real:
    d2 = tmp / "d2"; d2.mkdir()
    shutil.copy(real[0], d2 / "val.jsonl")
    code, last = run([TRAIN, "--model", model, "--data", d2, "--out", tmp / "o2", "--eval-only"])
    ok = code != 0 and "is the sealed holdout" in last
    bad += not ok
    print(f"{'ok ' if ok else 'BAD'} a copy of {real[0].parent.name}/holdout.jsonl as val, no holdout beside it: exit {code}, {last[:100]}")
d3 = tmp / "d3"; d3.mkdir()
(d3 / "sealed.json").write_text(json.dumps({"ids": ["g/7"]}))
(d3 / "val.jsonl").write_text('{"id": "g/1"}\n{"id": "g/7"}\n')
code, last = run([TRAIN, "--model", model, "--data", d3, "--out", tmp / "o3", "--eval-only"])
ok = code != 0 and "is the sealed holdout" in last
bad += not ok
print(f"{'ok ' if ok else 'BAD'} a val holding one of the bundle's sealed row ids: exit {code}, {last[:100]}")
sys.exit(1 if bad else 0)
