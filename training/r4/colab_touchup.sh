#!/usr/bin/env bash
set -eo pipefail
cd /content
export PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True
if [ ! -f /content/SETUP_DONE ] && [ -f /content/colab_setup.sh ]; then
  bash /content/colab_setup.sh | tail -2
  touch /content/SETUP_DONE
fi
cp vela3_encoder.py vela3-fast/vela3_encoder.py
D=${DATA:-/content/data/data-t3}
[ -d "$D" ] || { echo "ERROR: no data build at $D" >&2; exit 1; }
for f in holdout.jsonl holdout_prior.jsonl head-holdout.jsonl; do
  [ -e "$D/$f" ] && { echo "ERROR: $D/$f is sealed and must not be uploaded" >&2; exit 1; }
done
if [ -n "${SMOKE:-}" ]; then
  STEPS="--steps 20 --warmup 2 --eval-every 10 --save-every 0 --eval-limit 200"; TAG=smoke
else
  STEPS="--steps 600 --warmup 60 --eval-every 100 --save-every 100 --keep-evals"; TAG=run
fi
DRIVE=/content/drive/MyDrive/lf2-touchup/$(basename "$D")/$TAG
mkdir -p "$DRIVE"
echo "start $TAG $(date -u +%FT%TZ) $(nvidia-smi --query-gpu=name,memory.total --format=csv,noheader) data=$D"

HEAD="--head head-train --head-dev head-val --head-per-step 16 --head-mix ${HEADMIX-2,1,5,8} --head-weight 1.0"
[ -n "${CKPT:-}" ] && EXTRA_ALL="${EXTRA_ALL:-} --checkpointing"
for ARM in ${ARMS:-plain plain-head}; do
  case "$ARM" in
    plain) EXTRA="" ;;
    plain-head) EXTRA="$HEAD" ;;
    loop-head) EXTRA="$HEAD --loop 9,17,2 --loop-ks 1,2,3,4" ;;
    *) echo "ERROR: unknown arm $ARM" >&2; exit 1 ;;
  esac
  ARM_DRIVE="$DRIVE/$ARM"; mkdir -p "$ARM_DRIVE"
  [ -f "$ARM_DRIVE/DONE" ] && { echo "skip $ARM (DONE)"; continue; }
  LOG="/content/t-$TAG-$ARM.log"
  rm -f "$ARM_DRIVE/FAILED"
  fail_arm() {
    echo "=== arm $ARM FAILED $(date -u +%FT%TZ) ===" | tee -a "$LOG" >&2
    tail -n 80 "$LOG" > "$ARM_DRIVE/FAILED" 2>/dev/null || true
    cp "$LOG" "$ARM_DRIVE/train.log" 2>/dev/null || true
    exit 1
  }
  echo "=== arm $ARM start $(date -u +%FT%TZ) extra='$EXTRA' ==="
  python3 -I train_r4.py \
    --model /content/vela3-fast --data "$D" --out "/content/t-$TAG-$ARM" --save-dir "$ARM_DRIVE" --resume \
    --select val --extra-evals "" \
    --facts "$D/facts" --facts-schedule "0:20:0.40,350:10:0.10" --fact-denominator own \
    --flips flips-train-all --flips-dev flips-dev-all --flips-per-step 16 --flip-weight 0.5 --flip-loss push_down \
    --held-out "" --select-skip "" \
    --brier 0.5 --numbers shown --pick touchup --blunder-files val_prior \
    $STEPS --lr-schedule cosine --min-lr-ratio 0.1 \
    --lr 8e-6 --head-lr 2e-4 --batch 32 --token-budget 16384 \
    --sealed off --extend never --seed 0 \
    $EXTRA ${EXTRA_ALL:-} >> "$LOG" 2>&1 || fail_arm
  if [ -n "${SMOKE:-}" ]; then
    grep -E '"event": "(start|train|eval_head|eval_flips|select_score)"' "$LOG" | cut -c1-900 > "$ARM_DRIVE/smoke.txt"
    cp "$LOG" "$ARM_DRIVE/train.log"; echo "=== smoke $ARM done ==="; continue
  fi
  rm -rf "/content/t-$ARM-bf16"
  python3 -I to_bf16.py "/content/t-$TAG-$ARM/best" "/content/t-$ARM-bf16" >> "$LOG" 2>&1 || fail_arm
  python3 -I - "/content/t-$ARM-bf16" "$ARM" >> "$LOG" 2>&1 <<'PY' || fail_arm
import json, sys
from pathlib import Path
sys.path.insert(0, "/content"); sys.path.insert(0, sys.argv[1])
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
  cp "$LOG" "/content/t-$ARM-bf16/train.log"; cp "/content/t-$TAG-$ARM/log.jsonl" "/content/t-$ARM-bf16/log.jsonl"
  for f in slice-report.json slice-report.md; do [ -f "/content/t-$TAG-$ARM/$f" ] && cp "/content/t-$TAG-$ARM/$f" "/content/t-$ARM-bf16/"; done
  rm -rf "$DRIVE/t-$ARM-bf16"; cp -r "/content/t-$ARM-bf16" "$DRIVE/t-$ARM-bf16"
  cp "$LOG" "$ARM_DRIVE/train.log"; rm -f "$ARM_DRIVE/resume.pt"; touch "$ARM_DRIVE/DONE"
  echo "=== arm $ARM saved to Drive $(date -u +%FT%TZ) ==="
done
echo "done $TAG $(date -u +%FT%TZ)"
