#!/usr/bin/env bash
# A second A100 beside the running one (the owner, 2026-12-01: "Two A100s, 3 + 2 ... give it a try"). Asks Colab for an
# A100 as session r8c every 5 minutes. When one comes, it takes the later half of the arms the first VM (r8b, watched by
# r8_watch.sh) has not started: it marks them DONE in r8b's /content/save so colab_r8.sh there skips them, trains them
# here, hands the VM to r8_watch.sh (each arm saved to Drive, reports home).
# It stops r8c if it fails before that. Gives up when nothing is left to split.
#   "C:/Program Files/Git/bin/bash.exe" C:/LF2-Remastered/neon-plan/r4/r8_second.sh
set -u
R=C:/LF2-Remastered/neon-plan/r4; S=r8c; LOG=$R/pipeline-r8c.log
ALL="plain-learned plain-shown calc-learned calc-shown plain-shown-loop"
export MSYS_NO_PATHCONV=1
log() { echo "$(date '+%m-%d %H:%M') $*" >> "$LOG"; }
sshs() { local s=$1; shift; timeout 300 ssh -o "ProxyCommand=colab ssh --proxy-mode -s $s" -o StrictHostKeyChecking=no \
  -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o ServerAliveInterval=30 root@colab-runtime "$@"; }
have() { [ -f "$R/models/r8-$1-bf16/.done" ]; }
# The arms the first VM has not started: those after its current arm, in its order, not yet on the laptop.
notstarted() {
  local cur; cur=$(grep -o '=== arm [a-z-]* start' "$R/r8-progress.txt" 2>/dev/null | tail -1 | awk '{print $3}')
  [ -n "$cur" ] || return 1
  local after=0 out=""
  for a in $ALL; do [ $after = 1 ] && ! have $a && out="$out $a"; [ "$a" = "$cur" ] && after=1; done
  echo $out
}
trap 'timeout 120 colab stop -s $S >> "$LOG" 2>&1; log "session $S stopped; second pipeline end"' EXIT
log "second A100 search start"
GOT=""
for round in $(seq 1 96); do  # up to 8 hours
  ns=$(notstarted) || ns="?"
  [ "$ns" = "" ] && { log "nothing left to split; giving up"; exit 0; }
  if timeout 600 colab new -s $S --gpu A100 >> "$LOG" 2>&1; then GOT=1; break; fi
  log "no A100 for $S (try $round)"; timeout 120 colab stop -s $S >> "$LOG" 2>&1
  sleep 300
done
[ -n "$GOT" ] || { log "no second A100 in 8 hours"; exit 1; }
log "second A100 up as $S"
# Take the later half (rounded up) of the arms the first VM has not started.
ns=($(notstarted)); n=${#ns[@]}; k=$(( (n + 1) / 2 ))
[ $n -gt 0 ] || { log "nothing left to split now"; exit 0; }
MINE="${ns[*]:$((n - k))}"
log "first VM has not started: ${ns[*]}; this one takes: $MINE"
# Mark them on the first VM (one ssh per session at a time: retry around r8_pipeline.sh's polls).
for t in $(seq 1 20); do
  if sshs r8b "for a in $MINE; do mkdir -p /content/save/\$a && echo r8c > /content/save/\$a/DONE; done; tail -c 300 /content/r8.out" > "$R/r8c-mark.txt" 2>&1; then marked=1; break; fi
  sleep 20
done
[ -n "${marked:-}" ] || { log "could not mark the arms on r8b; stopping"; exit 1; }
# If r8b started one of them meanwhile, the marker would let r8_pipeline.sh fetch a half-written model: take them back.
for a in $MINE; do
  if grep -q "=== arm $a start" "$R/r8c-mark.txt"; then
    for t in $(seq 1 20); do sshs r8b "rm -f $(for b in $MINE; do printf '/content/save/%s/DONE ' $b; done)" > /dev/null 2>&1 && break; sleep 20; done
    log "r8b already started $a; markers removed, stopping"; exit 1
  fi
done
log "marked on r8b: $MINE"
# This VM's copy of colab_r8.sh: state in /content/save, only MINE.
sed 's#^DRIVE=/content/drive/MyDrive/lf2-r8#DRIVE=${DRIVE:-/content/save}#' "$R/colab_r8.sh" > "$R/colab_r8_c.sh"
for a in $ALL; do case " $MINE " in *" $a "*) ;; *) sed -i "/^  \"$a|/d" "$R/colab_r8_c.sh" ;; esac; done
grep -q -- '--sealed off' "$R/colab_r8_c.sh" || { log "no --sealed off; refusing"; exit 1; }
timeout 1800 colab upload -s $S "$R/bundle-r8.tgz" /content/bundle.tgz >> "$LOG" 2>&1 || { log "upload bundle failed"; exit 1; }
for f in train_r4.py sealed_lock.py sealed_digests.txt vela3_encoder.py to_bf16.py colab_setup.sh; do
  timeout 900 colab upload -s $S "$R/$f" "/content/$f" >> "$LOG" 2>&1 || { log "upload $f failed"; exit 1; }
done
timeout 900 colab upload -s $S "$R/colab_r8_c.sh" /content/colab_r8.sh >> "$LOG" 2>&1 || { log "upload colab_r8.sh failed"; exit 1; }
sshs $S "cd /content && (nohup bash colab_r8.sh > /content/r8.out 2>&1; echo \$? > /content/r8.exit) > /dev/null 2>&1 & echo \$! > /content/r8.pid; sleep 5; kill -0 \$(cat /content/r8.pid) && echo launched" > "$R/launch-c.txt" 2>&1
grep -q launched "$R/launch-c.txt" || { log "launch failed: $(cat "$R/launch-c.txt")"; exit 1; }
log "training started on $S: $MINE"
# From here the watch saves each arm to Drive and brings home only its reports (the owner: no model downloads).
trap - EXIT
exec "C:/Program Files/Git/bin/bash.exe" "$R/r8_watch.sh" $S $MINE
