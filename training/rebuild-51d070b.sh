#!/usr/bin/env bash
# Rebuild every ask-bearing file through harness 51d070b (edge_behind, punch-back text), in dependency order.
cd /c/LF2-Remastered/jev-harness || exit 1
L=../neon-plan/data-r4/rebuild-51d070b.log; : > $L
run() { echo "=== $(date +%T) $*" >> $L; node --max-old-space-size=12288 "$@" >> $L 2>&1 || { echo "FAILED $*" >> $L; exit 1; }; }
run ../neon-plan/build-counterfactuals.mjs --out ../neon-plan/counterfactuals-r4.jsonl
run ../neon-plan/r4/cf_student.mjs
run ../neon-plan/export-r4.mjs --out ../neon-plan/data-r4
run ../neon-plan/build-flips.mjs
run ../neon-plan/build-flips-extra.mjs
run ../neon-plan/build-flips-extra2.mjs
cd ../neon-plan/data-r4
cat flips-train.jsonl flips-train-extra.jsonl flips-train-extra2.jsonl > flips-train-all.jsonl
cat flips-dev.jsonl flips-dev-extra.jsonl flips-dev-extra2.jsonl > flips-dev-all.jsonl
wc -l train.jsonl val.jsonl flips-train-all.jsonl flips-dev-all.jsonl ../counterfactuals-r4.jsonl >> $L
echo "=== $(date +%T) REBUILD DONE" >> $L
