#!/usr/bin/env bash
set -u
ROOT=${1:-/c/LF2-Remastered}; COMMIT=${2:-unknown}
N=$ROOT/neon-plan; S=$N/data-r8/split.json
PY=${PY:-python3}
cd "$ROOT/jev-harness" || exit 1
for v in shown; do
  D=$N/data-r5; rm -rf "$D" "$N/data-r8-$v"; mkdir -p "$D/facts"
  L=$D/rebuild-r8.log; : > "$L"
  run() { echo "=== $(date +%T) $*" >> "$L"; "$@" >> "$L" 2>&1 || { echo "FAILED $*" >> "$L"; mv "$D" "$N/data-r8-$v"; exit 1; }; }
  cp "$S" "$D/split.json"; cp "$N/data-r8/scored.jsonl" "$D/scored.jsonl"
  run node --max-old-space-size=10240 ../neon-plan/rule-rows.mjs --split "$S" --scored "$D/scored.jsonl" --out "$D"
  run node --max-old-space-size=10240 ../neon-plan/export-r4.mjs --out "$D" --split "$S" --transform-rows --rules "$D/rules.jsonl"
  run node --max-old-space-size=10240 ../neon-plan/build-flips.mjs --split "$S"
  run node --max-old-space-size=10240 ../neon-plan/build-flips-extra.mjs --split "$S"
  run node --max-old-space-size=10240 ../neon-plan/build-flips-extra2.mjs --split "$S"
  cat "$D/flips-train.jsonl" "$D/flips-train-extra.jsonl" "$D/flips-train-extra2.jsonl" > "$D/flips-train-all.jsonl"
  cat "$D/flips-dev.jsonl" "$D/flips-dev-extra.jsonl" "$D/flips-dev-extra2.jsonl" > "$D/flips-dev-all.jsonl"
  run $PY -I ../neon-plan/factschool_gen.py --out "$D/factschool.jsonl" --split "$S"
  run $PY -I - "$D" <<'PYEOF'
import json, sys, pathlib
d = pathlib.Path(sys.argv[1]); rows = [json.loads(l) for l in open(d / "factschool.jsonl", encoding="utf8") if l.strip()]
for s in ("train", "test"):
    with open(d / "facts" / f"{s}.jsonl", "w", encoding="utf8", newline="\n") as f:
        f.writelines(json.dumps(r, ensure_ascii=False) + "\n" for r in rows if r["split"] == s)
print("facts", {s: sum(r["split"] == s for r in rows) for s in ("train", "test")})
PYEOF
  run $PY -I ../neon-plan/r4/filter_r4b.py "$D"
  echo "{\"variant\":\"calc\",\"numbers\":\"$v\",\"harness_commit\":\"$COMMIT\",\"built_on\":\"$(hostname), node $(node -v)\",\"built_at\":\"$(date -u +%FT%TZ)\"}" > "$D/build-info.json"
  echo "=== $(date +%T) REBUILD DONE" >> "$L"
  mv "$D" "$N/data-r8-$v"
done
echo "R8 REBUILD DONE"
