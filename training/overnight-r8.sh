#!/usr/bin/env bash
# Part 2 (2026-12-01, council lf2-s10): stage 1 builds the learned and shown data on an instabox (rebuild-r8.sh) and
# checks it here (r8/check_r8.py). Stages: 1 pack and push, 2 unpack and start the build, 3 wait and pull, 4 check.
# A failed stage stops the run.   bash overnight-r8.sh [first stage, default 1]
set -u
N=C:/LF2-Remastered/neon-plan; R=C:/LF2-Remastered; T="C:/Users/Ahmed Ibrahim/tmp-rebuild"; BOX=lf2-r8; FROM=${1:-1}
LOG=$N/overnight-r8.log
PY=C:/LF2-Remastered/local-model-bench/.venv/Scripts/python.exe
log() { echo "$(date '+%m-%d %H:%M') $*" >> "$LOG"; }
die() { log "STOPPED: $*"; exit 1; }
export MSYS_NO_PATHCONV=1 INSTABOX_NO_UPDATE_CHECK=1
export INSTABOX_API_KEY=$(grep -o 'ibk_[a-z0-9]*' "C:/Users/Ahmed Ibrahim/Desktop/instabox.md" | head -1)
ib() { for i in 1 2 3; do instabox "$@" && return 0; sleep 20; done; return 1; }
COMMIT=$(git -C $R/jev-harness rev-parse --short HEAD); NCOMMIT=$(git -C $N rev-parse --short HEAD)
log "start at stage $FROM, harness $COMMIT, neon-plan $NCOMMIT"

if [ "$FROM" -le 1 ]; then
  # The bundle: the harness code and tables, every run's logs, and the build's scripts and inputs.
  (cd $R && { echo jev-harness/build; echo jev-harness/package.json; echo jev-harness/src
    for d in jev-harness/runs/*/; do for f in judgements.jsonl manifest.json ticks.jsonl; do [ -f "$d$f" ] && echo "$d$f"; done; done
    for f in build-flips.mjs build-flips-extra.mjs build-flips-extra2.mjs counterfactuals-r4.jsonl export-r4.mjs history.mjs \
      make-split.mjs rule-rows.mjs factschool_gen.py factschool-additions.jsonl rebuild-r8.sh r4/filter_r4b.py r8/check_r8.py \
      data-r8/scored.jsonl data-r8/split.json; do [ -e "neon-plan/$f" ] && echo "neon-plan/$f"; done; } > "$T/files-r8.txt")
  rm -f "$T/lf2-r8.tgz"; (cd $R && tar --force-local -czf "$T/lf2-r8.tgz" -T "$T/files-r8.txt") || die "pack"
  log "bundle $(stat -c %s "$T/lf2-r8.tgz") bytes, $(wc -l < "$T/files-r8.txt") paths"
  instabox rm $BOX --yes >/dev/null 2>&1 || true
  ib create --name $BOX --delete-after 8h >> "$LOG" 2>&1 || die "instabox create"
  ib push $BOX "$T/lf2-r8.tgz" /data/lf2.tgz >> "$LOG" 2>&1 || die "push"
fi

if [ "$FROM" -le 2 ]; then
  ib exec $BOX --timeout 600 -- "set -e; mkdir -p /data/lf2 && cd /data/lf2 && tar -xzf /data/lf2.tgz && rm /data/lf2.tgz
    cd neon-plan && sed -i 's#file:///C:/LF2-Remastered#file:///data/lf2#g; s#C:/LF2-Remastered#/data/lf2#g' *.mjs *.py r4/*.py r8/*.py
    swapon --show | grep -q . || { sudo fallocate -l 4G /data/swapfile && sudo chmod 600 /data/swapfile && sudo mkswap /data/swapfile && sudo swapon /data/swapfile; } || true
    node -v; python3 --version; free -g | head -2" >> "$LOG" 2>&1 || die "unpack"
  ib exec --background $BOX -- "bash /data/lf2/neon-plan/rebuild-r8.sh /data/lf2 $COMMIT > /data/lf2/rebuild-r8.out 2>&1; touch /data/lf2/DONE" >> "$LOG" 2>&1 || die "start build"
  log "build started"
fi

if [ "$FROM" -le 3 ]; then
  for i in $(seq 1 240); do
    sleep 60
    instabox exec $BOX --timeout 60 -- 'test -f /data/lf2/DONE' >/dev/null 2>&1 && break
  done
  ib exec $BOX --timeout 120 -- 'tail -5 /data/lf2/rebuild-r8.out; for v in learned shown; do grep -E "^===|FAILED" /data/lf2/neon-plan/data-r8-$v/rebuild-r8.log; done' >> "$LOG" 2>&1
  instabox exec $BOX --timeout 60 -- 'grep -q "R8 REBUILD DONE" /data/lf2/rebuild-r8.out' >/dev/null 2>&1 || die "build failed (box $BOX kept for a look)"
  ib exec $BOX --timeout 600 -- 'cd /data/lf2/neon-plan && tar -czf /data/out.tgz --exclude=scored.jsonl data-r8-learned data-r8-shown' >> "$LOG" 2>&1 || die "pack out"
  rm -f "$T/out-r8.tgz"; ib pull $BOX /data/out.tgz "$T/out-r8.tgz" >> "$LOG" 2>&1 || die "pull"
  (cd "$N" && rm -rf data-r8-learned data-r8-shown && tar --force-local -xzf "$T/out-r8.tgz") || die "untar"
  ib rm $BOX --yes >> "$LOG" 2>&1 || log "box $BOX not removed (it deletes itself after 8 h)"
  log "build pulled: learned $(wc -l < $N/data-r8-learned/train.jsonl) rows, shown $(wc -l < $N/data-r8-shown/train.jsonl) rows"
fi

if [ "$FROM" -le 4 ]; then
  $PY -I $N/r8/check_r8.py $N >> "$LOG" 2>&1 || die "check failed"
  log "check passed"
fi
log "STAGE 1 DONE"
