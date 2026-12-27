# join.sh <out dir>: join the pair files of build.sh again and run the selector (after one builder was rerun).
cd "$(dirname "$0")/../.." || exit 1
D=$PWD/$1
for s in train dev; do { cat "$D/flips-$s.jsonl"; for p in projectiles elements paid-cancel knowledge falls reverse-field reverse-balls edge reach landing loop offscreen hold count timing; do cat "$D/flips-$s-$p.jsonl"; done; } > "$D/flips-$s-all.jsonl" || echo "MISSING $s"; done
python -I training/train/select_flips.py "$D" > "$D/log/select.txt" 2>&1; echo "select $?"
