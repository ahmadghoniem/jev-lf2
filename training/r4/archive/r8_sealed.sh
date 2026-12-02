#!/usr/bin/env bash
# ARCHIVED 12-02 (housekeeping C3): part 2 one-off; it predates P0.3 (no --lock) and C2 (p2-games.sh is now paired-games.sh). Kept as a record, not to rerun.
# The sealed test, read once, for the locked challenger plain-shown (council lf2-s10 D7), on Colab. The owner,
# 2026-12-02: "i don't want to run stuff on my laptop"; asked where, chose "Colab, holdout to one VM". The holdout needs
# no upload: the Drive data bundle (gdrive:lf2-r8/r8-data-full.tgz) already holds data-r8-shown/holdout.jsonl, the same
# bytes as the laptop's (sha256 91f31749f5436078...); training ran with --sealed off and never opened it.
# Opens r8s (A100, else L4, else T4), pulls the model and the bundle from Drive, runs train_r4.py --eval-only
# --sealed end once, brings home only sealed-plain-shown.log and the slice report, stops the session.
#   "C:/Program Files/Git/bin/bash.exe" C:/LF2-Remastered/neon-plan/r4/r8_sealed.sh
set -u
R=C:/LF2-Remastered/neon-plan/r4; S=r8s; LOG=$R/pipeline-r8s.log; A=plain-shown
RCONF="C:/Users/Ahmed Ibrahim/AppData/Roaming/rclone/rclone.conf"
export MSYS_NO_PATHCONV=1
log() { echo "$(date '+%m-%d %H:%M') $*" >> "$LOG"; }
sshs() { timeout ${T:-300} ssh -o "ProxyCommand=colab ssh --proxy-mode -s $S" -o StrictHostKeyChecking=no \
  -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o ServerAliveInterval=30 root@colab-runtime "$@"; }
trap 'timeout 120 colab stop -s $S >> "$LOG" 2>&1; log "session $S stopped; sealed end"' EXIT
GPU=""
for round in $(seq 1 24); do
  for g in A100 L4 T4; do
    if timeout 600 colab new -s $S --gpu $g >> "$LOG" 2>&1; then GPU=$g; break; fi
    timeout 120 colab stop -s $S >> "$LOG" 2>&1; sleep 10
  done
  [ -n "$GPU" ] && break
  log "no GPU for $S (try $round)"; sleep 300
done
[ -n "$GPU" ] || { log "no GPU session for the sealed test"; exit 1; }
log "sealed session on $GPU"
for f in train_r4.py vela3_encoder.py; do
  timeout 900 colab upload -s $S "$R/$f" "/content/$f" >> "$LOG" 2>&1 || { log "upload $f failed"; exit 1; }
done
ok=""
for t in $(seq 1 10); do
  if T=600 sshs "cd /tmp && curl -fsSL https://downloads.rclone.org/rclone-current-linux-amd64.zip -o rc.zip && unzip -oq rc.zip && cp rclone-*-linux-amd64/rclone /usr/local/bin/ && mkdir -p /root/.config/rclone && chmod 700 /root/.config/rclone" > /dev/null 2>&1 \
    && sshs "umask 077; cat > /root/.config/rclone/rclone.conf" < "$RCONF" 2>/dev/null; then ok=1; break; fi
  sleep 20
done
[ -n "$ok" ] || { log "rclone setup failed"; exit 1; }
T=1800 sshs "cd /content && pip install -q 'transformers==5.17.0' 'safetensors>=0.4' 'tokenizers>=0.21' > /dev/null 2>&1; \
  rclone copy gdrive:lf2-r8/models/r8-$A-bf16 /content/m -q && rclone copy gdrive:lf2-r8/r8-data-full.tgz /content -q \
  && tar -xzf r8-data-full.tgz data-r8-shown && echo READY" 2>> "$LOG" | grep -q READY || { log "VM setup failed"; exit 1; }
log "model and data on the VM; sealed eval starts"
T=7200 sshs "cd /content && python3 -I -u train_r4.py --model /content/m --data data-r8-shown --out /content/sealed \
  --eval-only --sealed end --select val --extra-evals '' --held-out louis_passive_armour --select-skip '' --variant calc \
  --numbers shown --no-strip-taught --no-names --no-select-lean --drop-list 0 --drop-text 0 > /content/sealed.log 2>&1; echo EXIT \$?" \
  >> "$LOG" 2>&1
sshs "cat /content/sealed.log" > "$R/sealed-$A.log" 2>/dev/null
mkdir -p "$R/sealed-$A"
for f in slice-report.json slice-report.md; do sshs "cat /content/sealed/$f" > "$R/sealed-$A/$f" 2>/dev/null; done
log "sealed: $(grep -o '"event": "slice_report".*' "$R/sealed-$A.log" | cut -c1-500)"
