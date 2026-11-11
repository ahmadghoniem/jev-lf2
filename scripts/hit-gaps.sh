#!/bin/sh
# Every standing melee move of the base fighters against a held-still Henry (Henry's own Attack is a shot, so he
# is not in the list). Output: scratch/hit-gaps.jsonl, a log in scratch/hit-gaps.log. See scripts/hit-gap.mjs.
out=scratch/hit-gaps.jsonl
: > "$out"
setup() { node scripts/menu.mjs --setup --fighter "$1" --vs Henry --difficulty easy > /dev/null 2>&1 || echo "setup $1 failed"; }
gap() { echo "== $*"; timeout 300 node scripts/hit-gap.mjs "$@" "$out"; }
setup Woody;  gap punch A 20 100; gap super_punch_Ua D,U,A 30 120; gap cleg D,N,A 60 280
setup Davis;  gap punch A 20 100; gap many_punch D,N,A 60 240
setup Deep;   gap punch A 20 100; gap jump_sword_Da D,N,A 40 160
setup Dennis; gap punch A 20 100; gap many_foot D,N,A 40 180
for f in Firen Freeze John Louis Rudolf; do setup $f; gap punch A 20 100; done
