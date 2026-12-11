#!/usr/bin/env bash
set -u
N=$(cd "$(dirname "$0")" && pwd); REPO=$(cd "$N/.." && pwd)
NAME=${1:?usage: build-data.sh <build name, e.g. data-t4> [split.json]}; S=${2:-$N/data-t5/split.json}
PY=${PY:-python}
D=$N/$NAME.building
cd "$REPO" || exit 1
if [ -n "$(git status --porcelain -- src)" ]; then echo "src/ has uncommitted changes: commit them first (the build records the commit)"; exit 1; fi
COMMIT=$(git rev-parse --short HEAD)
[ -e "$N/$NAME" ] && { echo "$N/$NAME exists: a build is written once; pick another name"; exit 1; }
rm -rf "$D"; mkdir -p "$D/facts"
L=$D/rebuild.log; : > "$L"
run() { echo "=== $(date +%T) $*" >> "$L"; "$@" >> "$L" 2>&1 || { echo "FAILED $*" >> "$L"; echo "FAILED: $* (log $L)"; exit 1; }; }
cp "$S" "$D/split.json"
run node --max-old-space-size=6144 training/score.mjs --out "$D/scored.jsonl"
run node --max-old-space-size=6144 training/export.mjs --out "$D" --split "$S"
export BUILD_DIR=$D
run node --max-old-space-size=6144 training/build-flips.mjs --split "$S"
run node --max-old-space-size=6144 training/build-flips-projectiles.mjs --split "$S"
run node --max-old-space-size=6144 training/build-flips-elements.mjs --split "$S"
run node --max-old-space-size=6144 training/build-flips-paid-cancel.mjs --split "$S"
run node --max-old-space-size=6144 training/build-flips-knowledge.mjs --split "$S"
cat "$D/flips-train.jsonl" "$D/flips-train-projectiles.jsonl" "$D/flips-train-elements.jsonl" "$D/flips-train-paid-cancel.jsonl" "$D/flips-train-knowledge.jsonl" > "$D/flips-train-all.jsonl"
cat "$D/flips-dev.jsonl" "$D/flips-dev-projectiles.jsonl" "$D/flips-dev-elements.jsonl" "$D/flips-dev-paid-cancel.jsonl" "$D/flips-dev-knowledge.jsonl" > "$D/flips-dev-all.jsonl"
run $PY -I training/train/select_flips.py "$D"
run $PY -I training/factschool_gen.py --out "$D/factschool.jsonl" --split "$S"
run $PY -I - "$D" <<'PYEOF'
import json, sys, pathlib
d = pathlib.Path(sys.argv[1]); rows = [json.loads(l) for l in open(d / "factschool.jsonl", encoding="utf8") if l.strip()]
for s in ("train", "test"):
    with open(d / "facts" / f"{s}.jsonl", "w", encoding="utf8", newline="\n") as f:
        f.writelines(json.dumps(r, ensure_ascii=False) + "\n" for r in rows if r["split"] == s)
print("facts", {s: sum(r["split"] == s for r in rows) for s in ("train", "test")})
PYEOF
run node training/scripts/check-landing-parity.mjs "$S" 100000
run node training/scripts/check-engine-targets.mjs
run $PY -I training/train/filter.py "$D"
run node --max-old-space-size=6144 training/build-probes.mjs "$D"
run node --max-old-space-size=6144 training/build-scenarios.mjs "$D"
run $PY -I training/train/seal_build.py "$D" "$COMMIT"
# After the seal, so bundle.txt exists and the holdout-in-bundle check actually runs.
run $PY -I training/scripts/check-data.py "$D"
echo "=== $(date +%T) BUILD DONE" >> "$L"
mv "$D" "$N/$NAME"
echo "BUILD DONE: $N/$NAME"
