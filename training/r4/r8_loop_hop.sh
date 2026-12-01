#!/usr/bin/env bash
# The loop arm got an L4 (r8l) while the probes held the A100. The owner (2026-12-01): "the search for a100 needs to
# continue even after securing an l4". Once the probe session has stopped, ask for an A100 as r8m every 5 minutes; when
# one comes and the L4 run has not finished, stop the L4 (its watch first) and run the arm on the A100 from the start.
#   "C:/Program Files/Git/bin/bash.exe" C:/LF2-Remastered/neon-plan/r4/r8_loop_hop.sh
set -u
R=C:/LF2-Remastered/neon-plan/r4; LOG=$R/pipeline-r8l.log
done_() { [ -f "$R/models/r8-plain-shown-loop-bf16/.drive" ]; }
log() { echo "$(date '+%m-%d %H:%M') $*" >> "$LOG"; }
until grep -q "session r8p stopped" "$R/pipeline-r8p.log" 2>/dev/null; do sleep 60; done
log "probes done; searching for an A100 for the loop arm"
for round in $(seq 1 60); do  # up to 5 hours
  done_ && { log "the loop arm finished on the L4; no hop"; exit 0; }
  if timeout 600 colab new -s r8m --gpu A100 >> "$LOG" 2>&1; then
    done_ && { timeout 120 colab stop -s r8m >> "$LOG" 2>&1; exit 0; }
    log "A100 found as r8m; stopping the L4 run"
    for p in $(ps -ef | grep "[r]8_watch.sh r8l" | awk '{print $2}'); do kill -9 $p; done
    timeout 120 colab stop -s r8l >> "$LOG" 2>&1
    exec env ATTACH=r8m "C:/Program Files/Git/bin/bash.exe" "$R/r8_loop_a100.sh"
  fi
  timeout 120 colab stop -s r8m >> "$LOG" 2>&1
  sleep 300
done
log "no A100 for the loop arm in 5 hours; the L4 run goes on"
