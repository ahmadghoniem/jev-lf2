#!/usr/bin/env bash
# Round 6 end to end (2026-11-25): two runs in one session (colab_r6.sh: C = calc head, S = said text), data-r6-calc and
# data-r6-said; else as r5_pipeline.sh.
# variants (colab_r6.sh) -> download each variant's best 16-bit model and logs -> stop the session whatever happened.
#   "C:/Program Files/Git/bin/bash.exe" C:/LF2-Remastered/neon-plan/r4/r4_pipeline.sh "A B C"
set -u
R=C:/LF2-Remastered/neon-plan/r4; N=C:/LF2-Remastered/neon-plan; S=r6; V="C S"
LOG=$R/pipeline-r6.log
export MSYS_NO_PATHCONV=1
log() { echo "$(date '+%m-%d %H:%M') $*" >> "$LOG"; }
ssh_r6() { timeout 120 ssh -o "ProxyCommand=colab ssh --proxy-mode -s $S" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
  -o LogLevel=ERROR -o ServerAliveInterval=30 root@colab-runtime "$@"; }
log "pipeline start, variants $V"
for d in data-r6-calc data-r6-said; do
  for f in train val holdout flips-train-all flips-dev-all facts/train facts/test; do [ -s "$N/$d/$f.jsonl" ] || { log "missing $d/$f.jsonl"; exit 1; }; done
  [ -s "$N/$d/rebuild-info.json" ] || { log "missing $d/rebuild-info.json (harness version)"; exit 1; }
done
FILES="train.jsonl val.jsonl holdout.jsonl flips-train-all.jsonl flips-dev-all.jsonl facts rebuild-info.json variant.json"
tar --force-local -czf "$R/bundle.tgz" -C "$N" $(for d in data-r6-calc data-r6-said; do for f in $FILES; do echo $d/$f; done; done) || { log "bundle failed"; exit 1; }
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
for f in bundle.tgz train_r4.py vela3_encoder.py to_bf16.py colab_setup.sh colab_r6.sh; do
  timeout 900 colab upload -s $S "$R/$f" "/content/$f" >> "$LOG" 2>&1 || { log "upload $f failed"; exit 1; }
done
ssh_r6 "cd /content && (EXTRA='$EXTRA' nohup bash colab_r6.sh > /content/r6.out 2>&1 &); echo started" >> "$LOG" 2>&1
log "training started"
n=$(echo $V | wc -w)
for i in $(seq 1 300); do  # up to 10 h (Colab paid sessions last about 12)
  sleep 120
  st=$(ssh_r6 'if pgrep -f colab_r6.sh >/dev/null; then echo running; else echo stopped; fi' 2>/dev/null)
  for v in $V; do
    M=$R/models/r6$v-bf16; d=$N/data-r6-$([ $v = C ] && echo calc || echo said)
    if [ ! -f "$M/.done" ] && ssh_r6 "[ -f /content/R6${v}_DONE ]" 2>/dev/null; then
      mkdir -p "$M"
      for f in $(ssh_r6 "ls /content/r6$v-bf16"); do timeout 1800 colab download -s $S "/content/r6$v-bf16/$f" "$M/$f" >> "$LOG" 2>&1; done
      timeout 600 colab download -s $S "/content/r6$v/log.jsonl" "$M/log.jsonl" >> "$LOG" 2>&1
      timeout 600 colab download -s $S "/content/r6$v.log" "$M/train.log" >> "$LOG" 2>&1
      cp "$d/rebuild-info.json" "$M/data-version.json"
      touch "$M/.done"; log "variant $v downloaded"
    fi
  done
  got=0; for v in $V; do [ -f "$R/models/r6$v-bf16/.done" ] && got=$((got + 1)); done
  [ "$got" -ge "$n" ] && break
  [ "$st" = stopped ] && { log "colab_r6.sh stopped:"; ssh_r6 'tail -5 /content/r6.out; for f in /content/r6?.log; do tail -c 600 $f; done' >> "$LOG" 2>&1; break; }
done
log "done"
