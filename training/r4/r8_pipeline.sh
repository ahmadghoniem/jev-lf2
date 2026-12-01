#!/usr/bin/env bash
# Part 2 training on Colab (2026-12-01, council lf2-s10): bundle data-r8-learned/shown, open a GPU session (the most
# capable shape free: H100, G4, A100 high-memory, A100, then L4), upload, run colab_r8.sh (five arms one after another),
# download each arm's 16-bit model, logs and slice report as it finishes, and stop the session whatever happened.
# Drive is not mounted (that needs the owner in a browser): the VM keeps each arm's resumable state in /content/save.
#   "C:/Program Files/Git/bin/bash.exe" C:/LF2-Remastered/neon-plan/r4/r8_pipeline.sh
set -u
R=C:/LF2-Remastered/neon-plan/r4; N=C:/LF2-Remastered/neon-plan; S=r8
ARMS="plain-learned plain-shown calc-learned calc-shown plain-shown-loop"
LOG=$R/pipeline-r8.log
export MSYS_NO_PATHCONV=1
log() { echo "$(date '+%m-%d %H:%M') $*" >> "$LOG"; }
ssh_r8() { timeout 120 ssh -o "ProxyCommand=colab ssh --proxy-mode -s $S" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
  -o LogLevel=ERROR -o ServerAliveInterval=30 root@colab-runtime "$@"; }
log "pipeline start, arms $ARMS"
for d in data-r8-learned data-r8-shown; do
  for f in train val holdout flips-train-all flips-dev-all facts/train facts/test; do [ -s "$N/$d/$f.jsonl" ] || { log "missing $d/$f.jsonl"; exit 1; }; done
done
FILES="train.jsonl val.jsonl holdout.jsonl flips-train-all.jsonl flips-dev-all.jsonl facts build-info.json split.json"
tar --force-local -czf "$R/bundle-r8.tgz" -C "$N" $(for d in data-r8-learned data-r8-shown; do for f in $FILES; do echo $d/$f; done; done) || { log "bundle failed"; exit 1; }
log "bundle $(stat -c %s "$R/bundle-r8.tgz") bytes"
sed 's#^DRIVE=/content/drive/MyDrive/lf2-r8#DRIVE=${DRIVE:-/content/save}#' "$R/colab_r8.sh" > "$R/colab_r8_vm.sh"
trap 'timeout 120 colab stop -s $S >> "$LOG" 2>&1; log "session $S stopped; pipeline end"' EXIT
GPU=""
for g in H100 G4 A100:hm A100 L4; do
  mem=""; [ "${g#*:}" = hm ] && mem="--high-mem"; g=${g%%:*}; { [ "$g" = H100 ] || [ "$g" = G4 ]; } && mem="--high-mem"
  if timeout 600 colab new -s $S --gpu $g $mem >> "$LOG" 2>&1; then GPU=$g; break; fi
  log "no $g $mem session"; timeout 120 colab stop -s $S >> "$LOG" 2>&1; sleep 30
done
[ -n "$GPU" ] || { log "no GPU session"; exit 1; }
log "session on $GPU"
EXTRA=""; [ "$GPU" = L4 ] && EXTRA="--token-budget 6144 --checkpointing"
timeout 1800 colab upload -s $S "$R/bundle-r8.tgz" /content/bundle.tgz >> "$LOG" 2>&1 || { log "upload bundle failed"; exit 1; }
for f in train_r4.py vela3_encoder.py to_bf16.py colab_setup.sh; do
  timeout 900 colab upload -s $S "$R/$f" "/content/$f" >> "$LOG" 2>&1 || { log "upload $f failed"; exit 1; }
done
timeout 900 colab upload -s $S "$R/colab_r8_vm.sh" /content/colab_r8.sh >> "$LOG" 2>&1 || { log "upload colab_r8.sh failed"; exit 1; }
ssh_r8 "cd /content && (EXTRA_ALL='$EXTRA' nohup bash colab_r8.sh > /content/r8.out 2>&1 &); echo started" >> "$LOG" 2>&1
log "training started"
for i in $(seq 1 330); do  # up to 11 h
  sleep 120
  st=$(ssh_r8 'if pgrep -f colab_r8.sh >/dev/null; then echo running; else echo stopped; fi' 2>/dev/null)
  for a in $ARMS; do
    M=$R/models/r8-$a-bf16
    if [ ! -f "$M/.done" ] && ssh_r8 "[ -f /content/save/$a/DONE ]" 2>/dev/null; then
      mkdir -p "$M"
      for f in $(ssh_r8 "ls /content/r8-$a-bf16"); do timeout 1800 colab download -s $S "/content/r8-$a-bf16/$f" "$M/$f" >> "$LOG" 2>&1; done
      cp "$N/data-r8-$( [ "${a#*-}" = learned ] && echo learned || echo shown )/build-info.json" "$M/data-version.json" 2>/dev/null
      [ -s "$M/model.safetensors" ] && touch "$M/.done" && log "arm $a downloaded" || log "arm $a download incomplete"
    fi
  done
  got=0; for a in $ARMS; do [ -f "$R/models/r8-$a-bf16/.done" ] && got=$((got + 1)); done
  ssh_r8 'tail -c 400 /content/r8.out' > "$R/r8-progress.txt" 2>/dev/null
  [ "$got" -ge 5 ] && break
  [ "$st" = stopped ] && { log "colab_r8.sh stopped:"; ssh_r8 'tail -5 /content/r8.out; for f in /content/r8-*.log; do echo == $f; tail -c 800 $f; done' >> "$LOG" 2>&1; break; }
done
log "done: $got of 5 arms downloaded"
