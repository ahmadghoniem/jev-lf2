#!/usr/bin/env bash
set -eo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
WORK=${WORK:-/content}
SAVE_ROOT=${SAVE_ROOT:-/content/drive/MyDrive/lf2-touchup}
mkdir -p "$WORK"; cd "$WORK"
export PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True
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
D=${DATA:-$WORK/data/data-t5}
[ -d "$D" ] || { echo "ERROR: no data build at $D" >&2; exit 1; }
for f in holdout.jsonl holdout_prior.jsonl head-holdout.jsonl; do
  [ -e "$D/$f" ] && { echo "ERROR: $D/$f is sealed and must not be uploaded" >&2; exit 1; }
done
for f in clash-probes.jsonl multifact-probes.jsonl manifest.json; do
  [ -s "$D/$f" ] || { echo "ERROR: $D/$f is missing (the checkpoint pick needs it: d9-probes.md)" >&2; exit 1; }
done
if [ -n "${SMOKE:-}" ]; then
  STEPS="--steps 20 --warmup 2 --eval-every 10 --save-every 10 --eval-limit 200"; TAG=smoke
else
  STEPS="--steps 600 --warmup 60 --eval-every 100 --save-every 100"; TAG=run
fi
RUN_ID=$(basename "$D")-$(sha256sum "$D/manifest.json" | cut -c1-8)
DRIVE=$SAVE_ROOT/$RUN_ID/$TAG
mkdir -p "$DRIVE"
echo "start $TAG $(date -u +%FT%TZ) $(nvidia-smi --query-gpu=name,memory.total --format=csv,noheader) data=$D save=$DRIVE"

HEAD="--head head-train --head-dev head-val --head-per-step 16 --head-mix ${HEADMIX-2,1,5,8} --head-weight 1.0"
[ -n "${CKPT:-}" ] && EXTRA_ALL="${EXTRA_ALL:-} --checkpointing"
for ARM in ${ARMS:-plain plain-head}; do
  case "$ARM" in
    plain) EXTRA="" ;;
    plain-head) EXTRA="$HEAD --no-step0-eval" ;;
    loop-head) EXTRA="$HEAD --no-step0-eval --loop 9,17,2 --loop-ks 1,2,3,4" ;;
    *) echo "ERROR: unknown arm $ARM" >&2; exit 1 ;;
  esac
  ARM_DRIVE="$DRIVE/$ARM"; mkdir -p "$ARM_DRIVE"
  [ -f "$ARM_DRIVE/DONE" ] && { echo "skip $ARM (DONE)"; continue; }
  LOG="$WORK/t-$TAG-$ARM.log"
  rm -f "$ARM_DRIVE/FAILED" "$ARM_DRIVE/GATES_FAILED"
  fail_arm() {
    echo "=== arm $ARM FAILED $(date -u +%FT%TZ) ===" | tee -a "$LOG" >&2
    tail -n 80 "$LOG" > "$ARM_DRIVE/FAILED" 2>/dev/null || true
    cp "$LOG" "$ARM_DRIVE/train.log" 2>/dev/null || true
    exit 1
  }
  train() {
    python3 -I "$HERE/train_r4.py" \
      --model "$WORK/vela3-fast" --data "$D" --out "$WORK/t-$TAG-$ARM" --save-dir "$ARM_DRIVE" --resume \
      --select val --extra-evals "" \
      --facts "$D/facts" --facts-schedule "0:20:0.40,350:10:0.10" --fact-denominator own \
      --flips flips-train-all --flips-dev flips-dev-all --flips-per-step 16 --flip-weight 0.5 --flip-loss push_down \
      --held-out "" --select-skip "" \
      --brier 0.5 --numbers shown --pick touchup --tie-band 0.05 --keep-evals --blunder-files val_prior \
      --clash-probes clash-probes --multifact-probes multifact-probes \
      $STEPS --lr-schedule cosine --min-lr-ratio 0.1 \
      --lr 8e-6 --head-lr 2e-4 --batch 32 --token-budget 16384 \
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
  rm -rf "$WORK/t-$ARM-bf16"
  python3 -I "$HERE/to_bf16.py" "$WORK/t-$TAG-$ARM/best" "$WORK/t-$ARM-bf16" >> "$LOG" 2>&1 || fail_arm
  python3 -I - "$WORK/t-$ARM-bf16" "$ARM" "$HERE" >> "$LOG" 2>&1 <<'PY' || fail_arm
import json, sys
from pathlib import Path
sys.path.insert(0, sys.argv[3]); sys.path.insert(0, sys.argv[1])
from safetensors import safe_open
from vela3_encoder import DecisionEncoder, HEAD_PARTS
d, arm = Path(sys.argv[1]), sys.argv[2]
dec = json.loads((d / "config.json").read_text(encoding="utf8")).get("decision") or {}
assert not dec.get("head") and dec.get("numbers") == "shown", f"{arm}: {dec}"
with safe_open(str(d / "model.safetensors"), "pt") as f:
    assert not [k for k in f.keys() if k.split(".")[0] in HEAD_PARTS], f"{arm}: head weights in the served model"
lp = dec.get("loop")
if arm == "loop-head":
    assert lp == {"start": 9, "end": 17, "k": 2}, f"{arm}: loop {lp}"
else:
    assert not lp, f"{arm}: loop {lp}"
DecisionEncoder.load(d, device="cpu")
print(f"verified {arm}: served without the head, loop={lp}")
PY
  if [ "$(python3 -I -c "import json, sys; print(json.load(open(sys.argv[1], encoding='utf8')).get('gates_passed'))" "$WORK/t-$ARM-bf16/best_meta.json")" != "True" ]; then
    touch "$WORK/t-$ARM-bf16/GATES_FAILED" "$ARM_DRIVE/GATES_FAILED"
    echo "=== arm $ARM: NO CHECKPOINT PASSED THE GATES; exported for analysis only (GATES_FAILED) ===" | tee -a "$LOG" >&2
  fi
  cp "$LOG" "$WORK/t-$ARM-bf16/train.log"; cp "$WORK/t-$TAG-$ARM/log.jsonl" "$WORK/t-$ARM-bf16/log.jsonl"
  for f in slice-report.json slice-report.md; do [ -f "$WORK/t-$TAG-$ARM/$f" ] && cp "$WORK/t-$TAG-$ARM/$f" "$WORK/t-$ARM-bf16/"; done
  rm -rf "$DRIVE/t-$ARM-bf16"; cp -r "$WORK/t-$ARM-bf16" "$DRIVE/t-$ARM-bf16"
  cp "$LOG" "$ARM_DRIVE/train.log"; rm -f "$ARM_DRIVE/resume.pt"; touch "$ARM_DRIVE/DONE"
  echo "=== arm $ARM saved to $DRIVE $(date -u +%FT%TZ) ==="
done
echo "done $TAG $(date -u +%FT%TZ)"
