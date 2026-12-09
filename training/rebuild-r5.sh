#!/usr/bin/env bash
set -u
ROOT=${1:-/c/LF2-Remastered}; COMMIT=${2:-unknown}
cd "$ROOT/jev-harness" || exit 1
D=training/data-r5; mkdir -p $D/facts
L=$D/rebuild-r5.log; : > $L
run() { echo "=== $(date +%T) $*" >> $L; node --max-old-space-size=10240 "$@" >> $L 2>&1 || { echo "FAILED $*" >> $L; exit 1; }; }
run training/make-split.mjs --out $D/split.json
cp training/data-r4/scored.jsonl $D/scored.jsonl
cp training/data-r4/facts/train.jsonl training/data-r4/facts/test.jsonl $D/facts/
run training/export-r4.mjs --out $D --split $D/split.json --transform-rows
cp $D/val.jsonl $D/holdout.jsonl
run training/build-flips.mjs --split $D/split.json
run training/build-flips-extra.mjs --split $D/split.json
run training/build-flips-extra2.mjs --split $D/split.json
cat $D/flips-train.jsonl $D/flips-train-extra.jsonl $D/flips-train-extra2.jsonl > $D/flips-train-all.jsonl
cat $D/flips-dev.jsonl $D/flips-dev-extra.jsonl $D/flips-dev-extra2.jsonl > $D/flips-dev-all.jsonl
wc -l $D/train.jsonl $D/val.jsonl $D/flips-train-all.jsonl $D/flips-dev-all.jsonl training/counterfactuals-r4.jsonl >> $L
echo "{\"harness_commit\":\"$COMMIT\",\"built_on\":\"$(hostname), node $(node -v)\",\"built_at\":\"$(date -u +%FT%TZ)\"}" > $D/build-info.json
echo "=== $(date +%T) REBUILD DONE" >> $L
