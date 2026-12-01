#!/usr/bin/env bash
# The part 2 game test, unattended (council lf2-s10): serve the locked challenger and r7Y side by side (--bf16
# --compile, ports 8090 and 8091), wait for both, run the paired series (40 pairs, 80 CRAZY games) and the report.
# The game window must be open on the desktop. Stops both servers at the end.
#   bash scripts/p2-games.sh <challenger folder name under neon-plan/r4/models> <its numbers: learned|shown> [label]
set -u
CH=$1; NUM=$2; LABEL=${3:-p2-final}
H=C:/LF2-Remastered/jev-harness; B=C:/LF2-Remastered/local-model-bench; M=C:/LF2-Remastered/neon-plan/r4/models
LOG=$H/runs/p2-games-$LABEL.log; mkdir -p $H/runs
log() { echo "$(date '+%m-%d %H:%M') $*" | tee -a "$LOG"; }
serve() {  # folder port
  (cd $B && .venv/Scripts/python.exe -I scripts/vela_server.py --model "$M/$1" --port $2 --record "" --max-batch 1 --bf16 --compile > "$H/runs/server-$1.log" 2>&1) &
}
serve "$CH" 8090; P1=$!
serve r7Y-bf16 8091; P2=$!
# The servers are Windows processes: stop them by the port they listen on.
stop() { for p in 8090 8091; do for pid in $(netstat -ano | grep -E "127.0.0.1:$p .*LISTENING" | awk '{print $NF}' | sort -u); do taskkill //F //PID $pid > /dev/null 2>&1; done; done; }
trap 'stop; log "servers stopped"' EXIT
for i in $(seq 1 120); do  # compiling both: up to 20 min
  grep -q "listening on" "$H/runs/server-$CH.log" 2>/dev/null && grep -q "listening on" "$H/runs/server-r7Y-bf16.log" 2>/dev/null && break
  sleep 10
done
grep -q "listening on" "$H/runs/server-$CH.log" && grep -q "listening on" "$H/runs/server-r7Y-bf16.log" || { log "a server did not start"; tail -5 $H/runs/server-*.log >> "$LOG"; exit 1; }
log "both servers up"
VAR=calc
cat > "$H/runs/arms-$LABEL.json" <<EOF
[{"name": "challenger", "url": "http://127.0.0.1:8090", "model": "$CH", "variant": "$VAR", "numbers": "$NUM"},
 {"name": "r7Y", "url": "http://127.0.0.1:8091", "model": "r7Y-bf16", "variant": "calc", "numbers": "legacy", "baseline": true}]
EOF
cd $H && node scripts/paired-series.mjs --arms "runs/arms-$LABEL.json" --label "$LABEL" >> "$LOG" 2>&1
log "series exited $?"
node scripts/paired-report.mjs --label "$LABEL" >> "$LOG" 2>&1
log "report written: runs/paired-$LABEL-report.json"
