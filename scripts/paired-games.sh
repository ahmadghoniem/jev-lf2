#!/usr/bin/env bash
# One student at a time (the owner, 12-05): the challenger's 40 games with only its server up, then the control's.
set -u
CH=$1; CO=$2; LABEL=${3:-touchup}
H=C:/LF2-Remastered/jev-harness; B=C:/LF2-Remastered/neon-plan/serve; M=C:/LF2-Remastered/neon-plan/r4/models
LOG=$H/runs/paired-games-$LABEL.log; mkdir -p $H/runs
log() { echo "$(date '+%m-%d %H:%M') $*" | tee -a "$LOG"; }
stop() { for p in 8090 8091; do for pid in $(netstat -ano | grep -E "127.0.0.1:$p .*LISTENING" | awk '{print $NF}' | sort -u); do taskkill //F //PID $pid > /dev/null 2>&1; done; done; }
trap 'stop; log "servers stopped"' EXIT
cat > "$H/runs/arms-$LABEL.json" <<EOF
[{"name": "challenger", "url": "http://127.0.0.1:8090", "model": "$CH"},
 {"name": "control", "url": "http://127.0.0.1:8091", "model": "$CO"}]
EOF
play() {
  stop
  (cd $B && .venv/Scripts/python.exe -I scripts/vela_server.py --model "$M/$1" --port $2 > "$H/runs/server-$1.log" 2>&1) &
  for i in $(seq 1 120); do grep -q "listening on" "$H/runs/server-$1.log" 2>/dev/null && break; sleep 10; done
  grep -q "listening on" "$H/runs/server-$1.log" || { log "$1's server did not start"; tail -5 "$H/runs/server-$1.log" >> "$LOG"; exit 1; }
  log "$1 served alone"
  (cd $H && node scripts/paired-series.mjs --arms "runs/arms-$LABEL.json" --label "$LABEL" >> "$LOG" 2>&1)
  log "series exited $? ($1)"
}
play "$CH" 8090
play "$CO" 8091
cd $H && node scripts/paired-report.mjs --label "$LABEL" >> "$LOG" 2>&1
log "report written (exit $?; not valid until the notes are read): runs/paired-$LABEL-report.json"
