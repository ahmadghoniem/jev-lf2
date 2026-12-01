#!/usr/bin/env bash
# Watches one Colab session's training (r8b, or r8c from r8_second.sh). The owner (2026-12-01): keep the students on
# Drive and download only what is needed ("instead of downloading and wasting my Te.eg WE qouta"; "they all need to be
# copied so if the session got wiped or the download got stuck or we wanted to add touchups we wouldnt need to uplaod
# again"). Each finished arm goes from the VM to Google Drive (gdrive:lf2-r8/models/, Google to Google), checked with
# rclone check; only its reports come to the laptop (slice-report, best_meta, log.jsonl, train.log), marked .drive.
# The VM uses the laptop's rclone login, gone with the VM. Stops the session once the VM's run has ended and every arm it
# finished is on Drive; leaves it running (and says so) if one is not.
#   bash r8_watch.sh <session> <arm>...
set -u
S=$1; shift; ARMS="$*"
R=C:/LF2-Remastered/neon-plan/r4; LOG=$R/pipeline-$S-watch.log
PROG=$R/$([ "$S" = r8b ] && echo r8 || echo $S)-progress.txt
RCONF="C:/Users/Ahmed Ibrahim/AppData/Roaming/rclone/rclone.conf"
REPORTS="slice-report.json slice-report.md best_meta.json log.jsonl train.log"
export MSYS_NO_PATHCONV=1
log() { echo "$(date '+%m-%d %H:%M') $*" >> "$LOG"; }
sshs() { timeout ${T:-300} ssh -o "ProxyCommand=colab ssh --proxy-mode -s $S" -o StrictHostKeyChecking=no \
  -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o ServerAliveInterval=30 root@colab-runtime "$@"; }
saved() { [ -f "$R/models/r8-$1-bf16/.drive" ]; }
# An arm this VM trained itself (r8_second.sh marks the arms it takes as DONE on r8b, with no model there).
trained() { sshs "[ -f /content/save/$1/DONE ] && [ -f /content/r8-$1-bf16/model.safetensors ]" 2>/dev/null; }
save() {
  local a=$1 M=$R/models/r8-$1-bf16
  T=2400 sshs "rm -rf /content/r8-$a-bf16/__pycache__; rclone copy /content/r8-$a-bf16 gdrive:lf2-r8/models/r8-$a-bf16 --drive-upload-cutoff 64M -q && rclone check /content/r8-$a-bf16 gdrive:lf2-r8/models/r8-$a-bf16 --one-way -q && echo SAVED" 2>> "$LOG" | grep -q SAVED || return 1
  mkdir -p "$M"
  for f in $REPORTS; do sshs "cat /content/r8-$a-bf16/$f" > "$M/$f" 2>/dev/null || return 1; done
  touch "$M/.drive"
}
log "watch start: $S, arms: $ARMS"
ok=""
for t in $(seq 1 15); do
  if T=600 sshs "command -v rclone > /dev/null || (cd /tmp && curl -fsSL https://downloads.rclone.org/rclone-current-linux-amd64.zip -o rc.zip && unzip -oq rc.zip && cp rclone-*-linux-amd64/rclone /usr/local/bin/); mkdir -p /root/.config/rclone && chmod 700 /root/.config/rclone" > /dev/null 2>&1 \
    && sshs "umask 077; cat > /root/.config/rclone/rclone.conf" < "$RCONF" 2>/dev/null \
    && sshs "rclone lsd gdrive: --max-depth 1 2>/dev/null | grep -q lf2-r8 && echo DRIVE_OK" 2>/dev/null | grep -q DRIVE_OK; then ok=1; break; fi
  sleep 20
done
[ -n "$ok" ] || { log "could not set up rclone on $S; nothing saved to Drive"; exit 1; }
log "rclone on $S reaches Drive"
for i in $(seq 1 720); do  # up to 24 h
  ex=$(sshs 'cat /content/r8.exit 2>/dev/null || echo running' 2>/dev/null)
  if [ -z "$ex" ]; then miss=$(( ${miss:-0} + 1 )); [ $miss -ge 10 ] && { log "$S unreachable for 20 min; stopping the watch"; break; }; sleep 120; continue; fi
  miss=0
  for a in $ARMS; do
    saved $a && continue
    # A failed arm has no model: its log comes home before anything else (12-02: the loop arm failed and the log
    # was lost with the VM, because this check sat behind `trained`).
    if sshs "[ -f /content/save/$a/FAILED ]" 2>/dev/null && ! grep -q "arm $a FAILED" "$LOG"; then
      log "arm $a FAILED:"; sshs "tail -c 3000 /content/save/$a/FAILED" >> "$LOG" 2>&1
      mkdir -p "$R/models/r8-$a-bf16" && sshs "cat /content/r8-$a.log" > "$R/models/r8-$a-bf16/failed-train.log" 2>/dev/null
    fi
    trained $a || continue
    if save $a; then log "arm $a on Drive (checked) and its reports on the laptop"; else log "arm $a: Drive copy failed, retrying"; fi
  done
  sshs 'tail -c 400 /content/r8.out' > "$PROG" 2>/dev/null
  if [ "$ex" != running ]; then
    left=""; for a in $ARMS; do saved $a || { trained $a && left="$left $a"; }; done
    if [ -z "$left" ]; then
      log "colab_r8.sh on $S exited $ex; every arm it trained is on Drive:"; sshs 'tail -8 /content/r8.out' >> "$LOG" 2>&1
      timeout 120 colab stop -s $S >> "$LOG" 2>&1; log "session $S stopped"; exit 0
    fi
    log "run on $S ended ($ex) but not on Drive yet:$left; retrying"
  fi
  sleep 120
done
log "watch on $S ended without stopping the session; check it by hand"
