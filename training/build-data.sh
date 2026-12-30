#!/usr/bin/env bash
set -u
N=$(cd "$(dirname "$0")" && pwd); REPO=$(cd "$N/.." && pwd)
NAME=${1:?usage: build-data.sh <build name, e.g. data-t4> [split.json]}; S=${2:-$N/split-final.json}
PY=${PY:-python}
D=$N/$NAME.building
cd "$REPO" || exit 1
if [ -n "$(git status --porcelain -- src)" ]; then echo "src/ has uncommitted changes: commit them first (the build records the commit)"; exit 1; fi
COMMIT=$(git rev-parse --short HEAD)
[ -e "$N/$NAME" ] && { echo "$N/$NAME exists: a build is written once; pick another name"; exit 1; }
rm -rf "$D"; mkdir -p "$D/facts"
L=$D/rebuild.log; : > "$L"
run() { echo "=== $(date +%T) $*" >> "$L"; "$@" >> "$L" 2>&1 || { echo "FAILED $*" >> "$L"; echo "FAILED: $* (log $L)"; exit 1; }; }
# Independent steps run side by side, at most $JOBS at once (owner 12-12: "do both"; each builder measured at about
# 0.3-0.4 GB on 12-12, far under its 6 GB heap cap). Each keeps its own log, appended to $L in start order at the end.
JOBS=${JOBS:-3}; TAGS=()
prun() { local tag=$1; shift; TAGS+=("$tag")
  while [ "$(jobs -rp | wc -l)" -ge "$JOBS" ]; do wait -n; done
  { echo "=== $(date +%T) $*"; "$@"; } > "$D/log-$tag.txt" 2>&1 || echo "$*" > "$D/fail-$tag.txt" &
}
pwait() { wait; local t bad=0
  for t in "${TAGS[@]}"; do cat "$D/log-$t.txt" >> "$L"; rm -f "$D/log-$t.txt"
    [ -e "$D/fail-$t.txt" ] && { echo "FAILED: $(cat "$D/fail-$t.txt") (log $L)"; echo "FAILED $(cat "$D/fail-$t.txt")" >> "$L"; bad=1; }; done
  TAGS=(); [ $bad = 0 ] || exit 1; }
cp "$S" "$D/split.json"
export BUILD_DIR=$D
# The ball builder is the longest step (32 of data-t7's 47 minutes, alone from 09:42 to 10:00), and it reads only the
# split and runs/, never score.mjs or export.mjs output, so it starts first and runs
# alongside them (owner 12-12: "do 1").
prun reverse-balls node --max-old-space-size=6144 training/build-flips-reverse-balls.mjs --split "$S"
run node --max-old-space-size=6144 training/score.mjs --out "$D/scored.jsonl"
run node --max-old-space-size=6144 training/export.mjs --out "$D" --split "$S"
prun flips node --max-old-space-size=6144 training/build-flips.mjs --split "$S"
prun projectiles node --max-old-space-size=6144 training/build-flips-projectiles.mjs --split "$S"
prun elements node --max-old-space-size=6144 training/build-flips-elements.mjs --split "$S"
prun knowledge node --max-old-space-size=6144 training/build-flips-knowledge.mjs --split "$S"
prun falls node --max-old-space-size=6144 training/build-flips-falls.mjs --split "$S"
prun reverse-field node --max-old-space-size=6144 training/build-flips-reverse-field.mjs --split "$S"
prun edge node --max-old-space-size=6144 training/build-flips-edge.mjs --split "$S"
prun reach node --max-old-space-size=6144 training/build-flips-reach.mjs --split "$S"
prun landing node --max-old-space-size=6144 training/build-flips-landing.mjs --split "$S"
prun offscreen node --max-old-space-size=6144 training/build-flips-offscreen.mjs --out "$D" --split "$S"
prun hold node --max-old-space-size=6144 training/build-flips-hold.mjs --out "$D" --split "$S"
prun count node training/build-flips-count.mjs --out "$D" --split "$S"
prun links node --max-old-space-size=6144 training/build-flips-links.mjs --out "$D" --split "$S"
mkdir -p "$D/timing"
for n in 0 1 2 3; do prun "timing-$n" node --max-old-space-size=6144 training/build-flips-timing.mjs --out "$D/timing" --shard "$n/4" --split "$S"; done
prun factschool $PY -I training/factschool_gen.py --out "$D/factschool.jsonl" --split "$S"
prun landing-parity node training/scripts/check-landing-parity.mjs "$S" 100000
prun engine-targets node training/scripts/check-engine-targets.mjs
pwait
run node training/build-flips-timing.mjs --merge "$D/timing"
mv "$D/timing/flips-train-timing.jsonl" "$D/timing/flips-dev-timing.jsonl" "$D/"; rm -rf "$D/timing"
PARTS="projectiles elements knowledge falls reverse-field reverse-balls edge reach landing offscreen hold count links timing"
for s in train dev; do
  { cat "$D/flips-$s.jsonl"; for p in $PARTS; do cat "$D/flips-$s-$p.jsonl"; done; } > "$D/flips-$s-all.jsonl" || { echo "FAILED: a flips-$s part is missing"; exit 1; }
done
run $PY -I training/train/select_flips.py "$D"
run $PY -I - "$D" <<'PYEOF'
import json, sys, pathlib
d = pathlib.Path(sys.argv[1]); rows = [json.loads(l) for l in open(d / "factschool.jsonl", encoding="utf8") if l.strip()]
for s in ("train", "test"):
    with open(d / "facts" / f"{s}.jsonl", "w", encoding="utf8", newline="\n") as f:
        f.writelines(json.dumps(r, ensure_ascii=False) + "\n" for r in rows if r["split"] == s)
print("facts", {s: sum(r["split"] == s for r in rows) for s in ("train", "test")})
PYEOF
run $PY -I training/train/filter.py "$D"
run node --max-old-space-size=6144 training/build-probes.mjs "$D"
run node --max-old-space-size=6144 training/build-scenarios.mjs "$D"
# The habit exam (train/habit_exam.py): saved moments per bad habit and what the model that plays today does on them. Its questions carry
# today's menu texts, so rebuild it (habit-exam/build.mjs) after a change in src/ or build/.
EXAM=${EXAM:-$N/habit-exam}
run cp "$EXAM/habit-exam.jsonl" "$EXAM/habit-exam-base.json" "$D/"
run $PY -I training/train/seal_build.py "$D" "$COMMIT"
# After the seal, so bundle.txt exists and the holdout-in-bundle check actually runs.
run $PY -I training/scripts/check-data.py "$D"
echo "=== $(date +%T) BUILD DONE" >> "$L"
mv "$D" "$N/$NAME"
echo "BUILD DONE: $N/$NAME"
