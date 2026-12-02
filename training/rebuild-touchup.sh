#!/usr/bin/env bash
# The touch-up's data build (housekeeping-1202.md phase 4; touchup-plan.md), on the laptop (the owner, 12-02: "we can build
# the data locally if it woudl be faster"; the r8 build took 2.5 minutes here). Shown copy only, one build for both
# students. In dependency order:
#   score-r4.mjs (attribution, D2/D8) -> export-r4.mjs (attacks that dealt HP only; val and holdout with blunders and
#   their prior rows apart) -> the three flip builders -> r4/select_flips.py (can't-work families only, D3) ->
#   factschool_gen.py (D4, D13) -> r4/filter_r4b.py -> r4/seal_build.py (sealed.json, the holdout digest, the manifest
#   with every input's hash, D12).
#   bash rebuild-touchup.sh [out dir name, default data-t1] [split, default data-r8/split.json]
set -u
ROOT=/c/LF2-Remastered; N=$ROOT/neon-plan
NAME=${1:-data-t1}; S=${2:-$N/data-r8/split.json}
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
cat "$D/flips-train.jsonl" "$D/flips-train-extra.jsonl" "$D/flips-train-extra2.jsonl" > "$D/flips-train-all.jsonl"
cat "$D/flips-dev.jsonl" "$D/flips-dev-extra.jsonl" "$D/flips-dev-extra2.jsonl" > "$D/flips-dev-all.jsonl"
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
run node ../neon-plan/scripts/check-head-targets.mjs
run node --max-old-space-size=10240 ../neon-plan/head-targets.mjs --build "$D"
run $PY -I ../neon-plan/r4/filter_r4b.py "$D"
run $PY -I ../neon-plan/r4/seal_build.py "$D" "$COMMIT"
echo "=== $(date +%T) BUILD DONE" >> "$L"
mv "$D" "$N/$NAME"
echo "BUILD DONE: $N/$NAME"
