#!/usr/bin/env bash
# Round 6 (2026-11-25, the owner: "let's give 1. a try ... do both 1 & 2 two diff models"): two students, calc head (C)
# and said text (S), from one harness. Stages, each logged to overnight-r6.log; a failed stage stops the run:
#   1 build   data-r6-calc and data-r6-said on an instabox (rebuild-r6.sh), pulled back, box deleted
#   2 filter  r4/filter_r4b.py on each, rebuild-info.json
#   3 check   per variant: counts, split leakage (stops on a leak); across: the same pairs in both, calc on the C pairs
#   4 train   r4/r6_pipeline.sh: Colab, both runs, 16-bit downloads to r4/models/r6C-bf16 and r6S-bf16
# No games: the owner plays them.   bash overnight-r6.sh [first stage, default 1]
set -u
N=C:/LF2-Remastered/neon-plan; T="C:/Users/Ahmed Ibrahim/tmp-rebuild"; BOX=lf2-r6; FROM=${1:-1}
LOG=$N/overnight-r6.log
PY=C:/LF2-Remastered/local-model-bench/.venv/Scripts/python.exe
log() { echo "$(date '+%m-%d %H:%M') $*" >> "$LOG"; }
die() { log "STOPPED: $*"; exit 1; }
export MSYS_NO_PATHCONV=1 INSTABOX_NO_UPDATE_CHECK=1
export INSTABOX_API_KEY=$(grep -o 'ibk_[a-z0-9]*' "C:/Users/Ahmed Ibrahim/Desktop/instabox.md" | head -1)
ib() { for i in 1 2 3; do instabox "$@" && return 0; sleep 20; done; return 1; }
COMMIT=$(git -C C:/LF2-Remastered/jev-harness rev-parse --short HEAD)
log "start at stage $FROM, harness $COMMIT"

if [ "$FROM" -le 1 ]; then
  instabox rm $BOX --yes >/dev/null 2>&1 || true
  ib create --name $BOX --delete-after 8h >> "$LOG" 2>&1 || die "instabox create"
  ib push $BOX "$T/lf2.tgz" /data/lf2.tgz >> "$LOG" 2>&1 || die "push"
  ib exec $BOX --timeout 600 -- "set -e; mkdir -p /data/lf2 && cd /data/lf2 && tar -xzf /data/lf2.tgz && rm /data/lf2.tgz
    cd neon-plan && sed -i 's#file:///C:/LF2-Remastered#file:///data/lf2#g; s#C:/LF2-Remastered#/data/lf2#g' *.mjs
    swapon --show | grep -q . || { sudo fallocate -l 4G /data/swapfile && sudo chmod 600 /data/swapfile && sudo mkswap /data/swapfile && sudo swapon /data/swapfile; } || true
    node -v; free -g | head -2" >> "$LOG" 2>&1 || die "unpack"
  ib exec --background $BOX -- "bash /data/lf2/neon-plan/rebuild-r6.sh /data/lf2 $COMMIT > /data/lf2/rebuild-r6.out 2>&1; touch /data/lf2/DONE" >> "$LOG" 2>&1 || die "start build"
  log "build started"
  for i in $(seq 1 180); do
    sleep 60
    instabox exec $BOX --timeout 60 -- 'test -f /data/lf2/DONE' >/dev/null 2>&1 && break
  done
  ib exec $BOX --timeout 120 -- 'cat /data/lf2/rebuild-r6.out | tail -5; for v in calc said; do grep -E "^===|FAILED" /data/lf2/neon-plan/data-r6-$v/rebuild-r5.log; done' >> "$LOG" 2>&1
  instabox exec $BOX --timeout 60 -- 'grep -q "R6 REBUILD DONE" /data/lf2/rebuild-r6.out' >/dev/null 2>&1 || die "build failed (box $BOX kept for a look)"
  ib exec $BOX --timeout 300 -- 'cd /data/lf2/neon-plan && tar -czf /data/out.tgz --exclude=scored.jsonl data-r6-calc data-r6-said' >> "$LOG" 2>&1 || die "pack"
  rm -f "$T/out.tgz"; ib pull $BOX /data/out.tgz "$T/" >> "$LOG" 2>&1 || die "pull"
  # Windows tar reads "C:" as a host name; --force-local, from the folder (round 5's untar stop)
  (cd "$N" && tar --force-local -xzf "$T/out.tgz") || die "untar"
  for v in calc said; do cp $N/data-r4/scored.jsonl $N/data-r6-$v/scored.jsonl; done
  ib rm $BOX --yes >> "$LOG" 2>&1 || log "box $BOX not removed (it deletes itself after 8 h)"
  log "build pulled: calc $(wc -l < $N/data-r6-calc/train.jsonl) rows, said $(wc -l < $N/data-r6-said/train.jsonl) rows"
fi

if [ "$FROM" -le 2 ]; then
  for v in calc said; do
    D=$N/data-r6-$v
    $PY -I $N/r4/filter_r4b.py "$D" >> "$LOG" 2>&1 || die "filter $v"
    $PY -I - "$D" "$COMMIT" "$v" >> "$LOG" 2>&1 <<'EOF' || die "rebuild-info $v"
import json, sys, pathlib
d = pathlib.Path(sys.argv[1]); b = json.loads((d / "build-info.json").read_text())
b["harness_commit"] = sys.argv[2]; b["filters"] = json.loads((d / "council-final-filter.json").read_text())
b["script"] = "rebuild-r6.sh + r4/filter_r4b.py data-r6-" + sys.argv[3]; b["variant"] = sys.argv[3]
(d / "rebuild-info.json").write_text(json.dumps(b)); print("rebuild-info written", sys.argv[3])
EOF
  done
fi

if [ "$FROM" -le 3 ]; then
  $PY -I $N/r6/check_r6.py $N >> "$LOG" 2>&1 || die "check failed"
  log "check passed"
fi

if [ "$FROM" -le 4 ]; then
  log "training (r4/r6_pipeline.sh, its own log r4/pipeline-r6.log)"
  bash $N/r4/r6_pipeline.sh
  for v in C S; do [ -f $N/r4/models/r6$v-bf16/.done ] || die "no r6$v model downloaded (see r4/pipeline-r6.log)"; done
  log "models downloaded: r4/models/r6C-bf16, r4/models/r6S-bf16"
fi
log "ALL DONE"
