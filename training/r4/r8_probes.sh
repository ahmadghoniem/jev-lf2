#!/usr/bin/env bash
# The round 6 probes on all five part 2 students, on Colab with the students from Drive (the owner, 2026-12-01: keep
# them on Drive, download only what is needed). Opens a GPU session r8p (A100, else L4, else T4; every 5 minutes for up
# to 3 hours), sends the probe sets (neon-plan/probes-r8/{learned,shown}), train_r4.py, probe_run.sh and the laptop's
# rclone login, runs probe_run.sh, brings home only the logs (probes-r8/out-<arm>.log), stops the session.
#   "C:/Program Files/Git/bin/bash.exe" C:/LF2-Remastered/neon-plan/r4/r8_probes.sh
set -u
R=C:/LF2-Remastered/neon-plan/r4; P=C:/LF2-Remastered/neon-plan/probes-r8; S=r8p; LOG=$R/pipeline-r8p.log
RCONF="C:/Users/Ahmed Ibrahim/AppData/Roaming/rclone/rclone.conf"
export MSYS_NO_PATHCONV=1
log() { echo "$(date '+%m-%d %H:%M') $*" >> "$LOG"; }
sshs() { timeout ${T:-300} ssh -o "ProxyCommand=colab ssh --proxy-mode -s $S" -o StrictHostKeyChecking=no \
  -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o ServerAliveInterval=30 root@colab-runtime "$@"; }
trap 'timeout 120 colab stop -s $S >> "$LOG" 2>&1; log "session $S stopped; probes end"' EXIT
for c in learned shown; do
  for f in train.jsonl val.jsonl flips-probe-all.jsonl; do [ -s "$P/$c/$f" ] || { log "missing $P/$c/$f"; exit 1; }; done
done
tar --force-local -czf "$R/probes.tgz" -C "$P" learned shown || { log "probe bundle failed"; exit 1; }
log "probe bundle $(stat -c %s "$R/probes.tgz") bytes"
GPU=""
for round in $(seq 1 36); do
  for g in A100 L4 T4; do
    if timeout 600 colab new -s $S --gpu $g >> "$LOG" 2>&1; then GPU=$g; break; fi
    timeout 120 colab stop -s $S >> "$LOG" 2>&1; sleep 10
  done
  [ -n "$GPU" ] && break
  log "no GPU for $S (try $round)"; sleep 300
done
[ -n "$GPU" ] || { log "no GPU session for the probes"; exit 1; }
log "probe session on $GPU"
for f in probes.tgz train_r4.py sealed_lock.py sealed_digests.txt vela3_encoder.py probe_run.sh; do
  timeout 900 colab upload -s $S "$R/$f" "/content/$f" >> "$LOG" 2>&1 || { log "upload $f failed"; exit 1; }
done
ok=""
for t in $(seq 1 10); do
  if T=600 sshs "cd /tmp && curl -fsSL https://downloads.rclone.org/rclone-current-linux-amd64.zip -o rc.zip && unzip -oq rc.zip && cp rclone-*-linux-amd64/rclone /usr/local/bin/ && mkdir -p /root/.config/rclone && chmod 700 /root/.config/rclone" > /dev/null 2>&1 \
    && sshs "umask 077; cat > /root/.config/rclone/rclone.conf" < "$RCONF" 2>/dev/null; then ok=1; break; fi
  sleep 20
done
[ -n "$ok" ] || { log "rclone setup failed"; exit 1; }
sshs "cd /content && (ONLY='${ONLY:-}' nohup bash probe_run.sh > /content/probe.out 2>&1 &) ; sleep 3; echo launched" > "$R/launch-p.txt" 2>&1
grep -q launched "$R/launch-p.txt" || { log "launch failed"; exit 1; }
log "probes started"
for i in $(seq 1 120); do  # up to 4 h
  sleep 120
  sshs 'tail -c 600 /content/probe.out' > "$R/r8p-progress.txt" 2>/dev/null
  grep -q PROBES_DONE "$R/r8p-progress.txt" && break
done
for a in ${ONLY:-plain-learned plain-shown calc-learned calc-shown plain-shown-loop}; do
  sshs "cat /content/out/$a.log" > "$P/out-$a.log" 2>/dev/null && [ -s "$P/out-$a.log" ] && log "probe log $a home" || { rm -f "$P/out-$a.log"; log "no probe log for $a"; }
done
log "probes done: $(tail -c 300 "$R/r8p-progress.txt" | tr '\n' ' ')"
