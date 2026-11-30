#!/usr/bin/env bash
# Round 4b end to end (2026-11-23): one run, variant D (council plan), else as r4_pipeline.sh.
# variants (colab_r4b.sh) -> download each variant's best 16-bit model and logs -> stop the session whatever happened.
#   "C:/Program Files/Git/bin/bash.exe" C:/LF2-Remastered/neon-plan/r4/r4_pipeline.sh "A B C"
set -u
R=C:/LF2-Remastered/neon-plan/r4; D=C:/LF2-Remastered/neon-plan/data-r4; S=r4; V=D
LOG=$R/pipeline-r4b.log
export MSYS_NO_PATHCONV=1
log() { echo "$(date '+%m-%d %H:%M') $*" >> "$LOG"; }
ssh_r4() { timeout 120 ssh -o "ProxyCommand=colab ssh --proxy-mode -s $S" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
  -o LogLevel=ERROR -o ServerAliveInterval=30 root@colab-runtime "$@"; }
log "pipeline start, variants $V"
for f in train val holdout flips-train-all flips-dev-all facts/train facts/test; do [ -s "$D/$f.jsonl" ] || { log "missing $D/$f.jsonl"; exit 1; }; done
[ -s "$D/rebuild-info.json" ] || { log "missing $D/rebuild-info.json (harness version)"; exit 1; }
tar --force-local -czf "$R/bundle.tgz" -C "$D" train.jsonl val.jsonl holdout.jsonl flips-train-all.jsonl flips-dev-all.jsonl facts rebuild-info.json || { log "bundle failed"; exit 1; }
log "bundle $(stat -c %s "$R/bundle.tgz") bytes"
trap 'timeout 120 colab stop -s $S >> "$LOG" 2>&1; log "session $S stopped; pipeline end"' EXIT
# H100 first (the owner, 2026-11-24: the most capable unit for training), then A100 (it answered "Service Unavailable" twice on 2026-11-23); else L4 with smaller
# batches and gradient checkpointing
GPU=""
# G4 = RTX PRO 6000 Blackwell. 2026-11-24: H100 and G4 refused for this account; the high-RAM A100 answered "Service
# Unavailable" while the plain A100 shape was free, so the plain shape is tried before falling back to L4
for g in H100 G4 A100:hm A100 L4; do
  mem=""; [ "${g#*:}" = hm ] && mem="--high-mem"; g=${g%%:*}; [ "$g" = H100 ] || [ "$g" = G4 ] && mem="--high-mem"
  if timeout 600 colab new -s $S --gpu $g $mem >> "$LOG" 2>&1; then GPU=$g; break; fi
  log "no $g $mem session"; timeout 120 colab stop -s $S >> "$LOG" 2>&1; sleep 30
done
[ -n "$GPU" ] || { log "no GPU session"; exit 1; }
log "session on $GPU"
EXTRA=""; [ "$GPU" = L4 ] && EXTRA="--token-budget 6144 --checkpointing"
for f in bundle.tgz train_r4.py vela3_encoder.py to_bf16.py colab_setup.sh colab_r4b.sh; do
  timeout 900 colab upload -s $S "$R/$f" "/content/$f" >> "$LOG" 2>&1 || { log "upload $f failed"; exit 1; }
done
ssh_r4 "cd /content && (EXTRA='$EXTRA' nohup bash colab_r4b.sh > /content/r4.out 2>&1 &); echo started" >> "$LOG" 2>&1
log "training started"
n=$(echo $V | wc -w)
for i in $(seq 1 300); do  # up to 10 h (Colab paid sessions last about 12)
  sleep 120
  st=$(ssh_r4 'if pgrep -f colab_r4b.sh >/dev/null; then echo running; else echo stopped; fi' 2>/dev/null)
  for v in $V; do
    M=$R/models/r4$v-bf16
    if [ ! -f "$M/.done" ] && ssh_r4 "[ -f /content/R4${v}_DONE ]" 2>/dev/null; then
      mkdir -p "$M"
      for f in $(ssh_r4 "ls /content/r4$v-bf16"); do timeout 1800 colab download -s $S "/content/r4$v-bf16/$f" "$M/$f" >> "$LOG" 2>&1; done
      timeout 600 colab download -s $S "/content/r4$v/log.jsonl" "$M/log.jsonl" >> "$LOG" 2>&1
      timeout 600 colab download -s $S "/content/r4$v.log" "$M/train.log" >> "$LOG" 2>&1
      cp "$D/rebuild-info.json" "$M/data-version.json"
      touch "$M/.done"; log "variant $v downloaded"
    fi
  done
  # count only this run's variants (r4A/B/C from round 4 already have .done files)
  got=0; for v in $V; do [ -f "$R/models/r4$v-bf16/.done" ] && got=$((got + 1)); done
  [ "$got" -ge "$n" ] && break
  [ "$st" = stopped ] && { log "colab_r4b.sh stopped:"; ssh_r4 'tail -5 /content/r4.out; for f in /content/r4?.log; do tail -c 600 $f; done' >> "$LOG" 2>&1; break; }
done
log "done"
