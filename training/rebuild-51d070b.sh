#!/usr/bin/env bash
cd /c/LF2-Remastered/jev-harness || exit 1
L=training/data-r4/rebuild-51d070b.log; : > $L
run() { echo "=== $(date +%T) $*" >> $L; node --max-old-space-size=12288 "$@" >> $L 2>&1 || { echo "FAILED $*" >> $L; exit 1; }; }
run training/build-counterfactuals.mjs --out training/counterfactuals-r4.jsonl
run training/r4/cf_student.mjs
run training/export-r4.mjs --out training/data-r4
run training/build-flips.mjs
run training/build-flips-extra.mjs
run training/build-flips-extra2.mjs
cd training/data-r4
cat flips-train.jsonl flips-train-extra.jsonl flips-train-extra2.jsonl > flips-train-all.jsonl
cat flips-dev.jsonl flips-dev-extra.jsonl flips-dev-extra2.jsonl > flips-dev-all.jsonl
wc -l train.jsonl val.jsonl flips-train-all.jsonl flips-dev-all.jsonl ../counterfactuals-r4.jsonl >> $L
echo "=== $(date +%T) REBUILD DONE" >> $L
