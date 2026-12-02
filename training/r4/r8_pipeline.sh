#!/usr/bin/env bash
# Part 2 training on Colab (2026-12-01, council lf2-s10): bundle data-r8-learned/shown, open a GPU session (the
# fastest the account gets: the A100, else the L4 while the search for an A100 goes on, hopping when one comes; every 5 minutes for up to 10 hours, since
# Colab often answers "Service Unavailable" or times out), upload, run colab_r8.sh for the arms not yet on the
# laptop, download each arm's 16-bit model, logs and val slice report as it finishes (checked file by file against the
# VM's sizes and sha256), and stop the session whatever happened. Rerun it to train the arms still missing (a lost
# session costs only the arm under way). Drive is not mounted (that needs the owner in a browser).
#   "C:/Program Files/Git/bin/bash.exe" C:/LF2-Remastered/neon-plan/r4/r8_pipeline.sh
set -u
# ATTACH=<session>: an A100 session the L4 run found for itself (the hop below); the pipeline carries on there.
R=C:/LF2-Remastered/neon-plan/r4; N=C:/LF2-Remastered/neon-plan; S=${ATTACH:-r8}
HOP=$([ "$S" = r8 ] && echo r8b || echo r8)
ALL="plain-learned plain-shown calc-learned calc-shown plain-shown-loop"
LOG=$R/pipeline-r8.log
export MSYS_NO_PATHCONV=1
log() { echo "$(date '+%m-%d %H:%M') $*" >> "$LOG"; }
ssh_r8() { timeout 300 ssh -o "ProxyCommand=colab ssh --proxy-mode -s $S" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
  -o LogLevel=ERROR -o ServerAliveInterval=30 root@colab-runtime "$@"; }
have() { [ -f "$R/models/r8-$1-bf16/.done" ]; }
TODO=""; for a in $ALL; do have $a || TODO="$TODO $a"; done
[ -n "$TODO" ] || { log "all five arms already downloaded"; exit 0; }
log "pipeline start, arms to train:$TODO"
for d in data-r8-learned data-r8-shown; do
  for f in train val holdout flips-train-all flips-dev-all facts/train facts/test; do [ -s "$N/$d/$f.jsonl" ] || { log "missing $d/$f.jsonl"; exit 1; }; done
done
# The sealed holdout stays on the laptop: the arms train and pick on val only (--sealed off).
FILES="train.jsonl val.jsonl flips-train-all.jsonl flips-dev-all.jsonl facts build-info.json split.json"
tar --force-local -czf "$R/bundle-r8.tgz" -C "$N" $(for d in data-r8-learned data-r8-shown; do for f in $FILES; do echo $d/$f; done; done) || { log "bundle failed"; exit 1; }
log "bundle $(stat -c %s "$R/bundle-r8.tgz") bytes"
# The VM copy runs only the arms still missing, with its state in /content/save.
sed 's#^DRIVE=/content/drive/MyDrive/lf2-r8#DRIVE=${DRIVE:-/content/save}#' "$R/colab_r8.sh" > "$R/colab_r8_vm.sh"
for a in $ALL; do case " $TODO " in *" $a "*) ;; *) sed -i "/^  \"$a|/d" "$R/colab_r8_vm.sh" ;; esac; done
grep -q 'DRIVE=${DRIVE:-/content/save}' "$R/colab_r8_vm.sh" || { log "colab_r8.sh no longer has the DRIVE line; fix the sed"; exit 1; }
grep -q -- '--sealed off' "$R/colab_r8_vm.sh" || { log "colab_r8.sh does not pass --sealed off; refusing to send the arms"; exit 1; }
rm -f "$R/hop.ready" "$R/hop.stop"
trap 'touch "$R/hop.stop"; [ -n "${SEEK:-}" ] && kill $SEEK 2>/dev/null; [ -f "$R/hop.ready" ] && timeout 120 colab stop -s $HOP >> "$LOG" 2>&1;
  timeout 120 colab stop -s $S >> "$LOG" 2>&1; log "session $S stopped; pipeline end"' EXIT
GPU=""; [ -n "${ATTACH:-}" ] && GPU=A100
# The A100 has come only in the evening and night here (11-23 20:28, 11-25 04:00, 11-25 22:40), never at midday or in
# the afternoon, and always the standard shape. The owner (2026-12-01): an L4 when no A100 is free, "till we hop to
# a100 the search for a100 needs to continue even after securing an l4". Every 5 minutes for up to 10 hours.
for round in $(seq 1 120); do
  [ -n "$GPU" ] && break
  for g in A100 L4; do  # the owner (2026-12-01): "pick the fastest": the A100 (about 7 h for five arms, the L4 18-19 h; H100 and G4 are refused for this account)
    mem=""
    if timeout 600 colab new -s $S --gpu $g $mem >> "$LOG" 2>&1; then GPU=$g; break; fi
    log "no $g $mem session (try $round)"; timeout 120 colab stop -s $S >> "$LOG" 2>&1; sleep 20
  done
  [ -n "$GPU" ] && break
  sleep 300
done
[ -n "$GPU" ] || { log "no GPU session"; exit 1; }
log "session on $GPU"
EXTRA=""; [ "$GPU" = L4 ] && EXTRA="--token-budget 6144 --checkpointing"
timeout 1800 colab upload -s $S "$R/bundle-r8.tgz" /content/bundle.tgz >> "$LOG" 2>&1 || { log "upload bundle failed"; exit 1; }
for f in train_r4.py sealed_lock.py sealed_digests.txt vela3_encoder.py to_bf16.py colab_setup.sh; do
  timeout 900 colab upload -s $S "$R/$f" "/content/$f" >> "$LOG" 2>&1 || { log "upload $f failed"; exit 1; }
done
timeout 900 colab upload -s $S "$R/colab_r8_vm.sh" /content/colab_r8.sh >> "$LOG" 2>&1 || { log "upload colab_r8.sh failed"; exit 1; }
ssh_r8 "cd /content && (EXTRA_ALL='$EXTRA' nohup bash colab_r8.sh > /content/r8.out 2>&1; echo \$? > /content/r8.exit) > /dev/null 2>&1 & echo \$! > /content/r8.pid; sleep 5; kill -0 \$(cat /content/r8.pid) && echo launched" > "$R/launch.txt" 2>&1
grep -q launched "$R/launch.txt" || { log "launch failed: $(cat "$R/launch.txt")"; exit 1; }
log "training started"
# On an L4, keep asking for an A100 under the other session name; the loop below hops when one comes.
if [ "$GPU" = L4 ]; then
  ( while [ ! -f "$R/hop.stop" ]; do
      if timeout 600 colab new -s $HOP --gpu A100 >> "$LOG" 2>&1; then touch "$R/hop.ready"; log "A100 found as $HOP"; exit 0; fi
      timeout 120 colab stop -s $HOP >> "$LOG" 2>&1; sleep 300
    done ) &
  SEEK=$!
  log "on the L4; searching for an A100 every 5 minutes"
fi
fetch() {  # one arm's folder, every file checked against the VM's size and sha256
  local a=$1 M=$R/models/r8-$1-bf16 ok=1
  mkdir -p "$M"
  ssh_r8 "cd /content/r8-$a-bf16 && sha256sum *" > "$M/.sums" 2>/dev/null || return 1
  [ -s "$M/.sums" ] || return 1
  while read -r sum f; do
    [ -f "$M/$f" ] && [ "$(sha256sum "$M/$f" | cut -d' ' -f1)" = "$sum" ] && continue
    timeout 3600 colab download -s $S "/content/r8-$a-bf16/$f" "$M/$f" >> "$LOG" 2>&1
    [ "$(sha256sum "$M/$f" | cut -d' ' -f1)" = "$sum" ] || { log "arm $a: $f does not match the VM"; ok=0; }
  done < "$M/.sums"
  [ $ok = 1 ] && touch "$M/.done"
}
for i in $(seq 1 660); do  # up to 22 h (an L4 needs about 18-19 h for all five)
  sleep 120
  ex=$(ssh_r8 'cat /content/r8.exit 2>/dev/null || echo running' 2>/dev/null)
  # The VM unreachable for 20 minutes: the session is gone; rerun the pipeline for the arms still missing.
  if [ -z "$ex" ]; then miss=$(( ${miss:-0} + 1 )); [ $miss -ge 10 ] && { log "VM unreachable for 20 min; stopping"; break; }; continue; fi
  miss=0
  for a in $TODO; do
    have $a && continue
    if ssh_r8 "[ -f /content/save/$a/DONE ]" 2>/dev/null; then fetch $a && log "arm $a downloaded and checked" || log "arm $a download incomplete, retrying"; fi
    if ssh_r8 "[ -f /content/save/$a/FAILED ]" 2>/dev/null && ! grep -q "arm $a FAILED" "$LOG"; then log "arm $a FAILED:"; ssh_r8 "tail -c 1500 /content/save/$a/FAILED" >> "$LOG" 2>&1; fi
  done
  ssh_r8 'tail -c 400 /content/r8.out' > "$R/r8-progress.txt" 2>/dev/null
  if [ -f "$R/hop.ready" ]; then
    # The hop: bring home every arm the L4 finished, stop the L4, carry on with the rest on the A100. The arm under way
    # restarts there (its saves are on the L4's disk).
    for a in $TODO; do have $a || { ssh_r8 "[ -f /content/save/$a/DONE ]" 2>/dev/null && fetch $a && log "arm $a downloaded and checked"; }; done
    log "hopping from the L4 ($S) to the A100 ($HOP); in progress: $(tail -c 200 "$R/r8-progress.txt" | tr '\n' ' ')"
    timeout 120 colab stop -s $S >> "$LOG" 2>&1
    rm -f "$R/hop.ready"; trap - EXIT
    exec env ATTACH=$HOP "C:/Program Files/Git/bin/bash.exe" "$R/r8_pipeline.sh"
  fi
  left=0; for a in $TODO; do have $a || left=$((left + 1)); done
  [ $left = 0 ] && break
  if [ -n "$ex" ] && [ "$ex" != running ]; then
    # Finished or failed: one last pass for anything that finished since, then stop.
    for a in $TODO; do have $a || { ssh_r8 "[ -f /content/save/$a/DONE ]" 2>/dev/null && fetch $a && log "arm $a downloaded and checked"; }; done
    log "colab_r8.sh exited $ex:"; ssh_r8 'tail -8 /content/r8.out' >> "$LOG" 2>&1; break
  fi
done
got=0; for a in $ALL; do have $a && got=$((got + 1)); done
log "done: $got of 5 arms on the laptop"
[ $got = 5 ]
