#!/usr/bin/env bash
# ARCHIVED 12-02 (housekeeping C3): part 2 one-off; it predates P0.3 (no --lock) and C2 (p2-games.sh is now paired-games.sh). Kept as a record, not to rerun.
# Finishes the sealed test after r8_sealed.sh's 2-hour ssh timeout proved too short on a T4 (12-02): the eval is six
# passes over ~3,900 rows (val, then val reversed and menu-only for the slice report, then the same three on holdout),
# about 40 minutes each with the T4's allocator retries. The script was killed with -9 at 11:57 so its EXIT trap would
# not stop the session; the eval kept running on r8s. This polls the VM log through `colab download` (no second ssh:
# Colab allows one), brings home the log and slice report when the slice_report line appears, and stops r8s.
set -u
R=C:/LF2-Remastered/neon-plan/r4; S=r8s; LOG=$R/pipeline-r8s.log; A=plain-shown
export MSYS_NO_PATHCONV=1
log() { echo "$(date '+%m-%d %H:%M') $*" >> "$LOG"; }
mkdir -p "$R/sealed-$A"
done=""
for i in $(seq 1 72); do  # up to 6 hours
  timeout 180 colab download -s $S /content/sealed.log "$R/sealed-$A.log" > /dev/null 2>&1
  if grep -q '"event": "slice_report"' "$R/sealed-$A.log" 2>/dev/null; then done=1; break; fi
  if grep -q 'Traceback' "$R/sealed-$A.log" 2>/dev/null; then log "sealed eval crashed; see sealed-$A.log"; break; fi
  sleep 300
done
if [ -n "$done" ]; then
  for f in slice-report.json slice-report.md; do timeout 300 colab download -s $S /content/sealed/$f "$R/sealed-$A/$f" > /dev/null 2>&1; done
  log "sealed: $(grep -o '"event": "slice_report".*' "$R/sealed-$A.log" | cut -c1-500)"
fi
timeout 120 colab stop -s $S >> "$LOG" 2>&1; log "session $S stopped; sealed finish ${done:-incomplete}"
grep -v '^\[colab\]' "$LOG" | tail -3
