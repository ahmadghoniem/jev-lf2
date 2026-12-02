#!/usr/bin/env bash
# On a Colab VM (lf2-s10 round 6): score each part 2 student, pulled from Drive, on the probe sets in /content/probes.tgz
# (per copy: probe_*.jsonl and fire_run.jsonl as extra evals, flips-probe-all.jsonl as the flip set), with the flags
# the students were trained and evaluated with (colab_r8.sh). Logs to /content/out/<arm>.log and to Drive.
set -u
cd /content
pip install -q "transformers==5.17.0" "safetensors>=0.4" "tokenizers>=0.21"
mkdir -p probe out && tar -xzf probes.tgz -C probe
for SPEC in "plain-learned|learned|" "plain-shown|shown|" "calc-learned|learned|--calc" "calc-shown|shown|--calc" "plain-shown-loop|shown|--loop 9,17"; do
  IFS="|" read -r A NUM EXTRA <<< "$SPEC"
  [ -f "out/$A.done" ] && continue
  [ -n "${ONLY:-}" ] && [ "$A" != "$ONLY" ] && continue  # one arm (12-02: the loop arm, the other four already scored)
  rclone copy "gdrive:lf2-r8/models/r8-$A-bf16" "/content/m/$A" -q || { echo "no $A on Drive"; continue; }
  [ -f "/content/m/$A/model.safetensors" ] || { echo "no $A on Drive"; continue; }
  EV=$(cd "probe/$NUM" && ls probe_*.jsonl fire_run*.jsonl 2>/dev/null | sed 's/\.jsonl$//' | paste -sd, -)
  echo "=== $A ($NUM $EXTRA) extra evals: $EV $(date -u +%T)"
  # Two passes: with --flips-dev the trainer takes its guarded path, which skips --extra-evals.
  COMMON="--model /content/m/$A --data probe/$NUM --eval-only --sealed off --numbers $NUM --variant calc --limit 3 --no-strip-taught --no-names --no-select-lean $EXTRA"
  python3 -I train_r4.py $COMMON --out "out/$A-flips" --flips-dev flips-probe-all > "out/$A.log" 2>&1 \
    && python3 -I train_r4.py $COMMON --out "out/$A-rows" --extra-evals "$EV" --tie-credit >> "out/$A.log" 2>&1 && touch "out/$A.done"
  echo "=== $A exit $? $(date -u +%T)"
  rclone copy "out/$A.log" gdrive:lf2-r8/probes/ -q
  rm -rf "/content/m/$A"
done
echo PROBES_DONE
