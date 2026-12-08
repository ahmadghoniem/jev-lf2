#!/usr/bin/env bash
set -u
ROOT=/c/LF2-Remastered; N=$ROOT/neon-plan
NAME=${1:?usage: rebuild-touchup.sh <build name, e.g. data-t4> [split.json]}; S=${2:-$N/data-t4/split.json}
PY=${PY:-python}
D=$N/$NAME.building
cd "$ROOT/jev-harness" || exit 1
if [ -n "$(git status --porcelain -- src)" ]; then echo "jev-harness src/ has uncommitted changes: commit them first (the build records the commit)"; exit 1; fi
COMMIT=$(git rev-parse --short HEAD)
[ -e "$N/$NAME" ] && { echo "$N/$NAME exists: a build is written once; pick another name"; exit 1; }
rm -rf "$D"; mkdir -p "$D/facts"
L=$D/rebuild.log; : > "$L"
run() { echo "=== $(date +%T) $*" >> "$L"; "$@" >> "$L" 2>&1 || { echo "FAILED $*" >> "$L"; echo "FAILED: $* (log $L)"; exit 1; }; }
cp "$S" "$D/split.json"
run node --max-old-space-size=10240 ../neon-plan/score-r4.mjs --out "$D/scored.jsonl"
run node --max-old-space-size=10240 ../neon-plan/export-r4.mjs --out "$D" --split "$S"
export BUILD_DIR=$D
run node --max-old-space-size=10240 ../neon-plan/build-flips.mjs --split "$S"
run node --max-old-space-size=10240 ../neon-plan/build-flips-extra.mjs --split "$S"
run node --max-old-space-size=10240 ../neon-plan/build-flips-extra2.mjs --split "$S"
run node --max-old-space-size=10240 ../neon-plan/build-flips-paid-cancel.mjs --split "$S"
cat "$D/flips-train.jsonl" "$D/flips-train-extra.jsonl" "$D/flips-train-extra2.jsonl" "$D/flips-train-paid-cancel.jsonl" > "$D/flips-train-all.jsonl"
cat "$D/flips-dev.jsonl" "$D/flips-dev-extra.jsonl" "$D/flips-dev-extra2.jsonl" "$D/flips-dev-paid-cancel.jsonl" > "$D/flips-dev-all.jsonl"
run $PY -I ../neon-plan/r4/select_flips.py "$D"
run $PY -I ../neon-plan/factschool_gen.py --out "$D/factschool.jsonl" --split "$S"
run $PY -I - "$D" <<'PYEOF'
import json, sys, pathlib
d = pathlib.Path(sys.argv[1]); rows = [json.loads(l) for l in open(d / "factschool.jsonl", encoding="utf8") if l.strip()]
for s in ("train", "test"):
    with open(d / "facts" / f"{s}.jsonl", "w", encoding="utf8", newline="\n") as f:
        f.writelines(json.dumps(r, ensure_ascii=False) + "\n" for r in rows if r["split"] == s)
print("facts", {s: sum(r["split"] == s for r in rows) for s in ("train", "test")})
PYEOF
run node ../neon-plan/scripts/check-landing-parity.mjs "$S" 100000
run node ../neon-plan/scripts/check-engine-targets.mjs
run $PY -I ../neon-plan/r4/filter_r4b.py "$D"
run node --max-old-space-size=10240 ../neon-plan/build-probes-d9.mjs "$D"
run $PY -I ../neon-plan/scripts/check-data.py "$D"
run $PY -I ../neon-plan/r4/seal_build.py "$D" "$COMMIT"
echo "=== $(date +%T) BUILD DONE" >> "$L"
mv "$D" "$N/$NAME"
echo "BUILD DONE: $N/$NAME"
