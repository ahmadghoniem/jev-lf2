#!/usr/bin/env bash
# Round 5 data build (2026-11-25), in dependency order, through today's harness (thrown fall, Louis's armour). Same steps
# as the round 4 build on instabox lf2-rebuild (rebuild-51d070b.sh, 2026-11-24), plus the shared game split, run on an
# instabox (the owner, 2026-11-23: "don't build stuff on my laptop"). Paths are rewritten for the box as in round 4:
#   sed -i "s#file:///C:/LF2-Remastered#file:///data/lf2#g; s#C:/LF2-Remastered#/data/lf2#g" on the .mjs/.py scripts.
#   bash rebuild-r5.sh <lf2 root, e.g. /data/lf2> <harness commit>
set -u
ROOT=${1:-/c/LF2-Remastered}; COMMIT=${2:-unknown}
cd "$ROOT/jev-harness" || exit 1
D=../neon-plan/data-r5; mkdir -p $D/facts
L=$D/rebuild-r5.log; : > $L
run() { echo "=== $(date +%T) $*" >> $L; node --max-old-space-size=10240 "$@" >> $L 2>&1 || { echo "FAILED $*" >> $L; exit 1; }; }
# The test pairs (counterfactuals-r4.jsonl, harness 51d070b) are kept as they are, not rebuilt: a rebuild could pick
# other moments, and r4D and the old student were scored on these. Only the Louis-enemy pairs lack the new armour line.
run ../neon-plan/make-split.mjs --out $D/split.json
# outcome scores do not depend on the harness text: round 4's, as they are; Fact School as filtered for round 4
cp ../neon-plan/data-r4/scored.jsonl $D/scored.jsonl
cp ../neon-plan/data-r4/facts/train.jsonl ../neon-plan/data-r4/facts/test.jsonl $D/facts/
run ../neon-plan/export-r4.mjs --out $D --split $D/split.json --transform-rows
cp $D/val.jsonl $D/holdout.jsonl
run ../neon-plan/build-flips.mjs --split $D/split.json
run ../neon-plan/build-flips-extra.mjs --split $D/split.json
run ../neon-plan/build-flips-extra2.mjs --split $D/split.json
cat $D/flips-train.jsonl $D/flips-train-extra.jsonl $D/flips-train-extra2.jsonl > $D/flips-train-all.jsonl
cat $D/flips-dev.jsonl $D/flips-dev-extra.jsonl $D/flips-dev-extra2.jsonl > $D/flips-dev-all.jsonl
wc -l $D/train.jsonl $D/val.jsonl $D/flips-train-all.jsonl $D/flips-dev-all.jsonl ../neon-plan/counterfactuals-r4.jsonl >> $L
echo "{\"harness_commit\":\"$COMMIT\",\"built_on\":\"$(hostname), node $(node -v)\",\"built_at\":\"$(date -u +%FT%TZ)\"}" > $D/build-info.json
# r4/filter_r4b.py runs after the pull, on the PC (overnight-r5.sh), and writes rebuild-info.json
echo "=== $(date +%T) REBUILD DONE" >> $L
