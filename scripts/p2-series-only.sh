#!/usr/bin/env bash
# The second half of p2-games.sh, for when both servers are already up on 8090 and 8091 (12-02: the series was stopped
# after a harness crash, fixed in loop.mjs, and restarted without recompiling the servers). Runs the paired series from
# its journal, writes the report, then stops both servers.
#   bash scripts/p2-series-only.sh [label]
set -u
LABEL=${1:-p2-final}
H=C:/LF2-Remastered/jev-harness; LOG=$H/runs/p2-games-$LABEL.log
log() { echo "$(date '+%m-%d %H:%M') $*" | tee -a "$LOG"; }
stop() { for p in 8090 8091; do for pid in $(netstat -ano | grep -E "127.0.0.1:$p .*LISTENING" | awk '{print $NF}' | sort -u); do taskkill //F //PID $pid > /dev/null 2>&1; done; done; }
trap 'stop; log "servers stopped"' EXIT
log "series (re)started on the running servers"
cd $H && node scripts/paired-series.mjs --arms "runs/arms-$LABEL.json" --label "$LABEL" >> "$LOG" 2>&1
log "series exited $?"
node scripts/paired-report.mjs --label "$LABEL" >> "$LOG" 2>&1
log "report written: runs/paired-$LABEL-report.json"
