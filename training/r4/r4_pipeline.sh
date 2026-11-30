#!/usr/bin/env bash
# Round 4 end to end (2026-11-23), modelled on local-model-bench/scripts/f0_pipeline.sh: bundle -> Colab A100 -> train
# variants (colab_r4.sh) -> download each variant's best 16-bit model and logs -> stop the session whatever happened.
#   "C:/Program Files/Git/bin/bash.exe" C:/LF2-Remastered/neon-plan/r4/r4_pipeline.sh "A B C"
set -u
R=C:/LF2-Remastered/neon-plan/r4; D=C:/LF2-Remastered/neon-plan/data-r4; S=r4; V=${1:-"A B C"}
LOG=$R/pipeline.log
export MSYS_NO_PATHCONV=1
log() { echo "$(date '+%m-%d %H:%M') $*" >> "$LOG"; }
ssh_r4() { timeout 120 ssh -o "ProxyCommand=colab ssh --proxy-mode -s $S" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
  -o LogLevel=ERROR -o ServerAliveInterval=30 root@colab-runtime "$@"; }
log "pipeline start, variants $V"
for f in train val holdout facts/train facts/test; do [ -s "$D/$f.jsonl" ] || { log "missing $D/$f.jsonl"; exit 1; }; done
tar --force-local -czf "$R/bundle.tgz" -C "$D" train.jsonl val.jsonl holdout.jsonl facts || { log "bundle failed"; exit 1; }
log "bundle $(stat -c %s "$R/bundle.tgz") bytes"
trap 'timeout 120 colab stop -s $S >> "$LOG" 2>&1; log "session $S stopped; pipeline end"' EXIT
# A100 when Colab has one (it answered "Service Unavailable" twice on 2026-11-23); else H100; else L4 with smaller
# batches and gradient checkpointing
GPU=""
for g in A100 H100 L4; do
  if timeout 600 colab new -s $S --gpu $g --high-mem >> "$LOG" 2>&1; then GPU=$g; break; fi
  log "no $g session"; timeout 120 colab stop -s $S >> "$LOG" 2>&1; sleep 30
done
[ -n "$GPU" ] || { log "no GPU session"; exit 1; }
log "session on $GPU"
EXTRA=""; [ "$GPU" = L4 ] && EXTRA="--token-budget 6144 --checkpointing"
for f in bundle.tgz train_r4.py vela3_encoder.py to_bf16.py colab_setup.sh colab_r4.sh; do
  timeout 900 colab upload -s $S "$R/$f" "/content/$f" >> "$LOG" 2>&1 || { log "upload $f failed"; exit 1; }
done
ssh_r4 "cd /content && (EXTRA='$EXTRA' nohup bash colab_r4.sh '$V' > /content/r4.out 2>&1 &); echo started" >> "$LOG" 2>&1
log "training started"
n=$(echo $V | wc -w)
for i in $(seq 1 150); do
  sleep 120
  st=$(ssh_r4 'if pgrep -f colab_r4.sh >/dev/null; then echo running; else echo stopped; fi' 2>/dev/null)
  for v in $V; do
    M=$R/models/r4$v-bf16
    if [ ! -f "$M/.done" ] && ssh_r4 "[ -f /content/R4${v}_DONE ]" 2>/dev/null; then
      mkdir -p "$M"
      for f in $(ssh_r4 "ls /content/r4$v-bf16"); do timeout 1800 colab download -s $S "/content/r4$v-bf16/$f" "$M/$f" >> "$LOG" 2>&1; done
      timeout 600 colab download -s $S "/content/r4$v/log.jsonl" "$M/log.jsonl" >> "$LOG" 2>&1
      timeout 600 colab download -s $S "/content/r4$v.log" "$M/train.log" >> "$LOG" 2>&1
      touch "$M/.done"; log "variant $v downloaded"
    fi
  done
  [ "$(ls -d $R/models/r4*-bf16/.done 2>/dev/null | wc -l)" -ge "$n" ] && break
  [ "$st" = stopped ] && { log "colab_r4.sh stopped:"; ssh_r4 'tail -5 /content/r4.out; for f in /content/r4?.log; do tail -c 600 $f; done' >> "$LOG" 2>&1; break; }
done
log "done"
