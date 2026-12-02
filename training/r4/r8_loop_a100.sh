#!/usr/bin/env bash
# Copy of r8_loop.sh that can attach to an A100 session already open (ATTACH=<session>, from r8_loop_hop.sh).
# The loop arm again (12-02: plain-shown-loop failed 3 minutes into its run on the A100, after the four core arms; its
# log was lost with the VM). Same recipe, plus --checkpointing (memory only: the loop runs layers 9-17 up to three
# times, and without checkpointing a 16,384-token batch may not fit). Opens r8l (A100, else L4 with the L4 budget),
# sends the bundle and scripts, trains the one arm, then r8_watch.sh saves it to Drive (reports home) and stops r8l.
#   "C:/Program Files/Git/bin/bash.exe" C:/LF2-Remastered/neon-plan/r4/r8_loop.sh
set -u
R=C:/LF2-Remastered/neon-plan/r4; S=${ATTACH:-r8l}; LOG=$R/pipeline-r8l.log; A=plain-shown-loop
export MSYS_NO_PATHCONV=1
log() { echo "$(date '+%m-%d %H:%M') $*" >> "$LOG"; }
sshs() { timeout ${T:-300} ssh -o "ProxyCommand=colab ssh --proxy-mode -s $S" -o StrictHostKeyChecking=no \
  -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o ServerAliveInterval=30 root@colab-runtime "$@"; }
trap 'timeout 120 colab stop -s $S >> "$LOG" 2>&1; log "session $S stopped (before the watch)"' EXIT
GPU=""; [ -n "${ATTACH:-}" ] && GPU=A100
for round in $(seq 1 72); do  # up to 6 hours
  [ -n "$GPU" ] && break
  for g in A100 L4; do
    if timeout 600 colab new -s $S --gpu $g >> "$LOG" 2>&1; then GPU=$g; break; fi
    timeout 120 colab stop -s $S >> "$LOG" 2>&1; sleep 10
  done
  [ -n "$GPU" ] && break
  log "no GPU for $S (try $round)"; sleep 300
done
[ -n "$GPU" ] || { log "no GPU session for the loop arm"; exit 1; }
log "loop arm session on $GPU"
EXTRA="--checkpointing"; [ "$GPU" = L4 ] && EXTRA="--token-budget 6144 --checkpointing"
sed 's#^DRIVE=/content/drive/MyDrive/lf2-r8#DRIVE=${DRIVE:-/content/save}#' "$R/colab_r8.sh" > "$R/colab_r8_l.sh"
for a in plain-learned plain-shown calc-learned calc-shown; do sed -i "/^  \"$a|/d" "$R/colab_r8_l.sh"; done
grep -q -- '--sealed off' "$R/colab_r8_l.sh" && grep -q "\"$A|" "$R/colab_r8_l.sh" || { log "bad VM script"; exit 1; }
timeout 1800 colab upload -s $S "$R/bundle-r8.tgz" /content/bundle.tgz >> "$LOG" 2>&1 || { log "upload bundle failed"; exit 1; }
# The trainer as the other four ran it (the --tie-credit flag added later is off by default).
for f in train_r4.py sealed_lock.py sealed_digests.txt vela3_encoder.py to_bf16.py colab_setup.sh; do
  timeout 900 colab upload -s $S "$R/$f" "/content/$f" >> "$LOG" 2>&1 || { log "upload $f failed"; exit 1; }
done
timeout 900 colab upload -s $S "$R/colab_r8_l.sh" /content/colab_r8.sh >> "$LOG" 2>&1 || { log "upload colab_r8.sh failed"; exit 1; }
sshs "cd /content && (EXTRA_ALL='$EXTRA' nohup bash colab_r8.sh > /content/r8.out 2>&1; echo \$? > /content/r8.exit) > /dev/null 2>&1 & echo \$! > /content/r8.pid; sleep 5; kill -0 \$(cat /content/r8.pid) && echo launched" > "$R/launch-l.txt" 2>&1
grep -q launched "$R/launch-l.txt" || { log "launch failed: $(cat "$R/launch-l.txt")"; exit 1; }
log "loop arm training started on $S ($GPU, $EXTRA)"
trap - EXIT
exec "C:/Program Files/Git/bin/bash.exe" "$R/r8_watch.sh" $S $A
