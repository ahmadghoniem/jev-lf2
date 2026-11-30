#!/usr/bin/env bash
# Round 6 data build (2026-11-25): the round-5 build (rebuild-r5.sh, unchanged) run once per student copy, on an
# instabox. STUDENT_VARIANT (jev-harness student.mjs) picks the copy: calc = round 5's text plus each option's calc
# record; said = the MP you have, Louis's "only works below N HP" and the enemy's distance beside a dead zone kept as
# text. Each build lands in data-r5 (the path the builders know) and is moved to data-r6-<variant>.
#   bash rebuild-r6.sh <lf2 root, e.g. /data/lf2> <harness commit>
set -u
ROOT=${1:-/c/LF2-Remastered}; COMMIT=${2:-unknown}
N=$ROOT/neon-plan
for v in calc said; do
  rm -rf "$N/data-r5" "$N/data-r6-$v"
  STUDENT_VARIANT=$v bash "$N/rebuild-r5.sh" "$ROOT" "$COMMIT"
  grep -q "REBUILD DONE" "$N/data-r5/rebuild-r5.log" || { echo "FAILED variant $v"; mv "$N/data-r5" "$N/data-r6-$v"; exit 1; }
  echo "{\"variant\":\"$v\"}" > "$N/data-r5/variant.json"
  mv "$N/data-r5" "$N/data-r6-$v"
done
echo "R6 REBUILD DONE"
