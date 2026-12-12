#!/usr/bin/env bash
set -eo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
WORK=${WORK:-/content}
SAVE_ROOT=${SAVE_ROOT:-/content/drive/MyDrive/lf2-touchup}
mkdir -p "$WORK"; cd "$WORK"
export PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True

# DATA is required, not defaulted (the owner, 12-12: "Make DATA explicit"): the old default
# data-t5 silently trained on an old bundle. Set DATA=<build dir> (the uploaded
# <work>/data/<name>) and this fails before setup if the build, its manifest or its bundle is wrong.
: "${DATA:?set DATA to the uploaded build dir, e.g. DATA=\$WORK/data/data-t7 (no default: the old data-t5 default could run the wrong bundle)}"
D=$DATA
[ -d "$D" ] || { echo "ERROR: no data build at $D (DATA=$DATA)" >&2; exit 1; }
[ -s "$D/manifest.json" ] || { echo "ERROR: $D/manifest.json is missing: the build was never sealed/uploaded" >&2; exit 1; }
[ -s "$D/bundle.txt" ] || { echo "ERROR: $D/bundle.txt is missing: the upload set was never written" >&2; exit 1; }
for f in holdout.jsonl holdout_prior.jsonl head-holdout.jsonl; do
  [ -e "$D/$f" ] && { echo "ERROR: $D/$f is sealed and must not be uploaded" >&2; exit 1; }
done
for f in clash-probes.jsonl multifact-probes.jsonl scenarios.jsonl manifest.json; do
  [ -s "$D/$f" ] || { echo "ERROR: $D/$f is missing (the checkpoint pick and the scenario eval need it: build-probes.mjs / build-scenarios.mjs)" >&2; exit 1; }
done
# The build's own pre-upload checks: required files present, no holdout in the upload set, every
# bundle file's sha256 matches the seal manifest, no sealed game referenced (train/preflight.py). This
# runs before setup, so a wrong or tampered bundle stops the job before the GPU is touched. The
# encoder-acceptance pass needs the model (downloads), so it is a separate, documented step.
python3 -I "$HERE/preflight.py" "$D" || { echo "ERROR: preflight failed for $D (see above)" >&2; exit 1; }
# Persistent storage advice (the owner, 12-12): the Drive mount holds the checkpoints and the resume
# state; if it is missing the run still trains but nothing survives the box (SAVE_ROOT falls back onto
# the ephemeral work dir). Say so loudly rather than lose the run silently.
if [ ! -d "$SAVE_ROOT" ]; then
  echo "WARNING: $SAVE_ROOT (persistent Drive) is not mounted; checkpoints and resume state will live under $WORK and vanish with the box. Mount Drive before a real run." >&2
fi
FREE_KB=$(df -Pk "$WORK" 2>/dev/null | awk 'NR==2 {print $4}')
if [ -n "$FREE_KB" ] && [ "$FREE_KB" -lt 5242880 ]; then
  echo "WARNING: only $((FREE_KB / 1024)) MB free under $WORK; a checkpoint-per-eval run wants several GB." >&2
fi
TF_PIN=$(grep -o 'transformers==[0-9.]*' "$HERE/colab_setup.sh" | cut -d= -f3)
setup_ok() {
  [ -f "$WORK/SETUP_DONE" ] && python3 -I -c "import torch, safetensors, tokenizers, transformers as t; assert t.__version__ == '$TF_PIN', t.__version__" >/dev/null 2>&1
}
if ! setup_ok; then
  rm -f "$WORK/vela3-fast/vela3_encoder.py"
  WORK="$WORK" bash "$HERE/colab_setup.sh" | tail -2
  touch "$WORK/SETUP_DONE"
fi
cp "$HERE/vela3_encoder.py" "$WORK/vela3-fast/vela3_encoder.py"
# SMOKE=1 runs the short smoke shape (20 steps, stop-at 10 then resume, eval every 10); it still needs
# a real DATA build. Unset: the 360-step run.
if [ -n "${SMOKE:-}" ]; then
  STEPS="--steps 20 --warmup 2 --eval-every 10 --save-every 10 --eval-limit 200"; TAG=smoke
else
  # Exactly 360 steps: the extension is off (--extend never below), so facts and pairs are counted over 360.
  STEPS="--steps 360 --warmup 20 --eval-every 40 --save-every 40"; TAG=run
fi
RUN_ID=$(basename "$D")-$(sha256sum "$D/manifest.json" | cut -c1-8)
DRIVE=$SAVE_ROOT/$RUN_ID/$TAG
mkdir -p "$DRIVE"
echo "start $TAG $(date -u +%FT%TZ) $(nvidia-smi --query-gpu=name,memory.total --format=csv,noheader) data=$D save=$DRIVE"

# Loop arm only (the owner, 12-11: "loop only") with the fight rows out of the training batches
# (recipe after council lf2-recipe: the landed-attack rows train at weight 0, so each step trains
# Fact School and the can't-work flip pairs only).
[ -n "${CKPT:-}" ] && EXTRA_ALL="${EXTRA_ALL:-} --checkpointing"
for ARM in ${ARMS:-loop}; do
  case "$ARM" in
    loop) EXTRA="--loop 9,17,2" ;;
    *) echo "ERROR: unknown arm $ARM (this run is loop only)" >&2; exit 1 ;;
  esac
  ARM_DRIVE="$DRIVE/$ARM"; mkdir -p "$ARM_DRIVE"
  [ -f "$ARM_DRIVE/DONE" ] && { echo "skip $ARM (DONE)"; continue; }
  LOG="$WORK/t-$TAG-$ARM.log"
  rm -f "$ARM_DRIVE/FAILED" "$ARM_DRIVE/START_WON"
  fail_arm() {
    echo "=== arm $ARM FAILED $(date -u +%FT%TZ) ===" | tee -a "$LOG" >&2
    tail -n 80 "$LOG" > "$ARM_DRIVE/FAILED" 2>/dev/null || true
    cp "$LOG" "$ARM_DRIVE/train.log" 2>/dev/null || true
    exit 1
  }
  train() {
    python3 -I "$HERE/train.py" \
      --model "$WORK/vela3-fast" --data "$D" --out "$WORK/t-$TAG-$ARM" --save-dir "$ARM_DRIVE" --resume \
      --select val --extra-evals "" \
      --facts "$D/facts" --facts-schedule "0:20:0.40" --fact-denominator own \
      --flips flips-train-all --flips-dev flips-dev-all --flips-per-step 16 --flip-weight 0.5 --flip-loss push_down \
      --held-out "" --select-skip "" --skip-fight-rows \
      --brier 0.5 --numbers shown --pick probes --tie-band 0.05 --keep-evals --blunder-files val_prior \
      --clash-probes clash-probes --multifact-probes multifact-probes \
      $STEPS --lr-schedule cosine --min-lr-ratio 0.1 \
      --lr 1e-5 --head-lr 2e-4 --batch 32 --token-budget 16384 \
      --sealed off --extend never --seed 0 \
      $EXTRA ${EXTRA_ALL:-} "$@" >> "$LOG" 2>&1
  }
  echo "=== arm $ARM start $(date -u +%FT%TZ) extra='$EXTRA' ==="
  if [ -n "${SMOKE:-}" ]; then
    rm -rf "$WORK/t-$TAG-$ARM"; rm -f "$ARM_DRIVE/resume.pt"
    train --stop-at 10 || fail_arm
    [ -s "$ARM_DRIVE/resume.pt" ] || { echo "smoke: no resume.pt after step 10" >> "$LOG"; fail_arm; }
    train || fail_arm
    grep -q '"event": "stop_at"' "$LOG" && grep -q '"event": "final"' "$LOG" || { echo "smoke: stop/resume not both seen" >> "$LOG"; fail_arm; }
    grep -E '"event": "(start|train|eval_head|eval_head_full|eval_flips|probe_score|select_score|saved|stop_at|resumed|checkpoint_pick|final)"' "$LOG" | cut -c1-900 > "$ARM_DRIVE/smoke.txt"
  else
    train || fail_arm
  fi
  BEST_STEP=$(python3 -I -c "import json, sys; print(json.load(open(sys.argv[1], encoding='utf8')).get('step'))" "$WORK/t-$TAG-$ARM/best/best_meta.json")
  if [ "$BEST_STEP" = "0" ]; then
    # Step 0 won the pick: export nothing new, leave a START_WON marker with the scores. The reason comes from
    # pick_reason.py, the same module train.py's checkpoint_pick log uses, so both agree (the owner, 12-12).
    python3 -I "$HERE/pick_reason.py" "$WORK/t-$TAG-$ARM/log.jsonl" "$ARM_DRIVE/START_WON" 0.05 >> "$LOG" 2>&1 || fail_arm
    echo "=== arm $ARM: step 0 won the checkpoint pick; nothing new exported (START_WON) ===" | tee -a "$LOG" >&2
    cp "$LOG" "$ARM_DRIVE/train.log"; rm -f "$ARM_DRIVE/resume.pt"; touch "$ARM_DRIVE/DONE"
    echo "=== arm $ARM saved to $DRIVE $(date -u +%FT%TZ) ==="
  else
  rm -rf "$WORK/t-$ARM-bf16"
  python3 -I "$HERE/to_bf16.py" "$WORK/t-$TAG-$ARM/best" "$WORK/t-$ARM-bf16" >> "$LOG" 2>&1 || fail_arm
  python3 -I - "$WORK/t-$ARM-bf16" "$ARM" "$HERE" >> "$LOG" 2>&1 <<'PY' || fail_arm
import json, sys
from pathlib import Path
sys.path.insert(0, sys.argv[3]); sys.path.insert(0, sys.argv[1])
from safetensors import safe_open
from vela3_encoder import DecisionEncoder
d, arm = Path(sys.argv[1]), sys.argv[2]
dec = json.loads((d / "config.json").read_text(encoding="utf8")).get("decision") or {}
assert not dec.get("head") and dec.get("numbers") == "shown", f"{arm}: {dec}"
with safe_open(str(d / "model.safetensors"), "pt") as f:
    assert not [k for k in f.keys() if k.split(".")[0] in ("head_mlp", "head_out")], f"{arm}: head weights in the served model"
lp = dec.get("loop")
if arm == "loop":
    assert lp == {"start": 9, "end": 17, "k": 2}, f"{arm}: loop {lp}"
else:
    assert not lp, f"{arm}: loop {lp}"
DecisionEncoder.load(d, device="cpu")
print(f"verified {arm}: served without the head, loop={lp}")
PY
  cp "$LOG" "$WORK/t-$ARM-bf16/train.log"; cp "$WORK/t-$TAG-$ARM/log.jsonl" "$WORK/t-$ARM-bf16/log.jsonl"
  for f in slice-report.json slice-report.md; do [ -f "$WORK/t-$TAG-$ARM/$f" ] && cp "$WORK/t-$TAG-$ARM/$f" "$WORK/t-$ARM-bf16/"; done
  rm -rf "$DRIVE/t-$ARM-bf16"; cp -r "$WORK/t-$ARM-bf16" "$DRIVE/t-$ARM-bf16"
  cp "$LOG" "$ARM_DRIVE/train.log"; rm -f "$ARM_DRIVE/resume.pt"; touch "$ARM_DRIVE/DONE"
  echo "=== arm $ARM saved to $DRIVE $(date -u +%FT%TZ) ==="
  fi
done
echo "done $TAG $(date -u +%FT%TZ)"
