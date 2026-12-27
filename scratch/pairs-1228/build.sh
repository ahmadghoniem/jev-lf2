# build.sh <out dir>: only the pair files of a data build (training/build-data.sh without facts, probes and the seal), 3 at a time, then the selector.
cd "$(dirname "$0")/../.." || exit 1
D=$PWD/$1; S=training/split-final.json; mkdir -p "$D/timing" "$D/log"; export BUILD_DIR=$D
run() { local t=$1; shift; while [ "$(jobs -rp | wc -l)" -ge 3 ]; do wait -n; done; { node --max-old-space-size=6144 "$@" > "$D/log/$t.txt" 2>&1 && echo "$(date +%T) $t ok" || echo "$(date +%T) $t FAILED"; } & }
run reverse-balls training/build-flips-reverse-balls.mjs --split $S
run flips training/build-flips.mjs --split $S
run projectiles training/build-flips-projectiles.mjs --split $S
for b in elements paid-cancel knowledge falls reverse-field edge reach landing loop-stop; do run $b training/build-flips-$b.mjs --split $S; done
for b in offscreen hold count; do run $b training/build-flips-$b.mjs --out "$D" --split $S; done
for n in 0 1 2 3; do run timing-$n training/build-flips-timing.mjs --out "$D/timing" --shard $n/4 --split $S; done
wait
node training/build-flips-timing.mjs --merge "$D/timing" > "$D/log/merge.txt" 2>&1; mv "$D"/timing/flips-*-timing.jsonl "$D/"
for s in train dev; do { cat "$D/flips-$s.jsonl"; for p in projectiles elements paid-cancel knowledge falls reverse-field reverse-balls edge reach landing loop offscreen hold count timing; do cat "$D/flips-$s-$p.jsonl"; done; } > "$D/flips-$s-all.jsonl" || echo "MISSING $s"; done
python -I training/train/select_flips.py "$D" > "$D/log/select.txt" 2>&1; echo "select $?"
