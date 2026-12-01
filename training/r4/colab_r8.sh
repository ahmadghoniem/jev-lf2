#!/usr/bin/env bash
# Part 2 (round 8, council lf2-s10): five students from base vela3-fast, one after another on the Colab VM:
#   plain-learned     : plain backbone, numbers=learned (damage & MP cost cut; Fact School teaches them)
#   plain-shown       : plain backbone, numbers=shown   (damage & MP cost kept in text)
#   calc-learned      : calc head (--calc), numbers=learned
#   calc-shown        : calc head (--calc), numbers=shown
#   plain-shown-loop  : plain backbone + looped add-on (--loop 9,17; train K in {1,2,3}, serve K=2), numbers=shown
#
# Agreed recipe (lf2-s10 round 1, Seat C):
#   seed 0, batch 32, token-budget 16384, 1200 steps, 60 warmup, cosine decay 8e-6->8e-7 (backbone) / 2e-4->2e-5 (heads),
#   Fact School 0:20:0.75 then 700:10:0.35, flips 12/step @ 0.5, eval every 150, resumable state every 300 to Drive,
#   one-time +300 extension at LR floor if dev-leading val top-1 > +1pt AND val KL > +0.03 (1050->1200) with no gate regression.
#
# Expects in /content: vela3-fast/ (or colab_setup.sh + bundle.tgz), data/data-r8-{plain,calc}-{learned,shown}
# (falls back to data/data-r8-{learned,shown} if present), train_r4.py, vela3_encoder.py, to_bf16.py; Drive mounted.
#   nohup bash /content/colab_r8.sh > /content/r8.out 2>&1 &
set -eo pipefail
cd /content
export PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True
if [ ! -f /content/SETUP_DONE ] && [ -f /content/colab_setup.sh ]; then
  bash /content/colab_setup.sh | tail -2
  touch /content/SETUP_DONE
fi
cp vela3_encoder.py vela3-fast/vela3_encoder.py

DRIVE=/content/drive/MyDrive/lf2-r8
mkdir -p "$DRIVE"
echo "start $(date -u +%FT%TZ) $(nvidia-smi --query-gpu=name,memory.total --format=csv,noheader)"

# Format: arm_name|data_dir_suffix|numbers|extra_flags
ARMS=(
  "plain-learned|plain-learned|learned|"
  "plain-shown|plain-shown|shown|"
  "calc-learned|calc-learned|learned|--calc"
  "calc-shown|calc-shown|shown|--calc"
  "plain-shown-loop|plain-shown|shown|--loop 9,17"
)

for SPEC in "${ARMS[@]}"; do
  IFS="|" read -r ARM DATA_SUFFIX NUMBERS EXTRA <<< "$SPEC"
  ARM_DRIVE="$DRIVE/$ARM"
  mkdir -p "$ARM_DRIVE"
  if [ -f "$ARM_DRIVE/DONE" ]; then
    echo "skip $ARM (DONE in $ARM_DRIVE)"
    continue
  fi

  D="/content/data/data-r8-$DATA_SUFFIX"
  if [ ! -d "$D" ] && [ -d "/content/data/data-r8-$NUMBERS" ]; then
    D="/content/data/data-r8-$NUMBERS"
  fi
  if [ ! -d "$D" ]; then
    echo "ERROR: data directory not found for $ARM: $D" >&2
    exit 1
  fi

  rm -f "$ARM_DRIVE/FAILED"
  fail_arm() {
    echo "=== arm $ARM FAILED $(date -u +%FT%TZ) ===" | tee -a "/content/r8-$ARM.log" >&2
    tail -n 80 "/content/r8-$ARM.log" > "$ARM_DRIVE/FAILED" 2>/dev/null || echo "failed (no log)" > "$ARM_DRIVE/FAILED"
    cp "/content/r8-$ARM.log" "$ARM_DRIVE/train.log" 2>/dev/null || true
    exit 1
  }

  echo "=== arm $ARM start $(date -u +%FT%TZ) data=$D extra='$EXTRA' ==="
  python3 -I train_r4.py \
    --model /content/vela3-fast \
    --data "$D" \
    --out "/content/r8-$ARM" \
    --save-dir "$ARM_DRIVE" \
    --resume \
    --select val --extra-evals "" \
    --facts "$D/facts" --facts-schedule "0:20:0.75,700:10:0.35" --recall-per-step 0 \
    --flips flips-train-all --flips-dev flips-dev-all --flips-per-step 12 --flip-weight 0.5 --flip-margin 1.0 \
    --held-out louis_passive_armour --select-skip "" \
    --variant calc --numbers "$NUMBERS" \
    --no-strip-taught --no-names --no-select-lean --drop-list 0 --drop-text 0 \
    --steps 1200 --warmup 60 --lr-schedule cosine --min-lr-ratio 0.1 \
    --lr 8e-6 --head-lr 2e-4 --batch 32 --token-budget 16384 \
    --eval-every 150 --save-every 300 --sealed off --extend never --seed 0 \
    $EXTRA ${EXTRA_ALL:-} >> "/content/r8-$ARM.log" 2>&1 || fail_arm

  rm -rf "/content/r8-$ARM-bf16"
  python3 -I to_bf16.py "/content/r8-$ARM/best" "/content/r8-$ARM-bf16" >> "/content/r8-$ARM.log" 2>&1 || fail_arm
  python3 -I - "/content/r8-$ARM-bf16" "$ARM" "$NUMBERS" "$EXTRA" >> "/content/r8-$ARM.log" 2>&1 <<'PY' || fail_arm
import json, sys
from pathlib import Path
sys.path.insert(0, "/content")
sys.path.insert(0, sys.argv[1])
from vela3_encoder import DecisionEncoder

ckpt_dir, arm, numbers, extra = Path(sys.argv[1]), sys.argv[2], sys.argv[3], sys.argv[4]
m = DecisionEncoder.load(ckpt_dir, device="cpu")
cfg = json.loads((ckpt_dir / "config.json").read_text(encoding="utf8"))
dec = cfg.get("decision") or {}
exp_calc = ("--calc" in extra.split())
assert bool(dec.get("calc")) == exp_calc, f"{arm}: calc={dec.get('calc')!r} != {exp_calc}"
assert dec.get("numbers") == numbers, f"{arm}: numbers={dec.get('numbers')!r} != {numbers!r}"
if "--loop" in extra.split():
    lp = dec.get("loop")
    assert isinstance(lp, dict) and lp.get("start") == 9 and lp.get("end") == 17 and lp.get("k") == 2, f"{arm}: bad loop={lp!r}"
else:
    assert not dec.get("loop"), f"{arm}: unexpected loop={dec.get('loop')!r}"
print(f"verified {arm}: calc={dec.get('calc')} numbers={dec.get('numbers')} loop={dec.get('loop')}")
PY

  cp "/content/r8-$ARM.log" "/content/r8-$ARM-bf16/train.log"
  cp "/content/r8-$ARM/log.jsonl" "/content/r8-$ARM-bf16/log.jsonl"
  [ -f "/content/r8-$ARM/slice-report.json" ] && cp "/content/r8-$ARM/slice-report.json" "/content/r8-$ARM-bf16/slice-report.json"
  [ -f "/content/r8-$ARM/slice-report.md" ] && cp "/content/r8-$ARM/slice-report.md" "/content/r8-$ARM-bf16/slice-report.md"
  rm -rf "$DRIVE/r8-$ARM-bf16"
  cp -r "/content/r8-$ARM-bf16" "$DRIVE/r8-$ARM-bf16"
  cp "/content/r8-$ARM.log" "$ARM_DRIVE/train.log"
  rm -f "$ARM_DRIVE/resume.pt"
  touch "$ARM_DRIVE/DONE"
  echo "=== arm $ARM saved to Drive $(date -u +%FT%TZ) ==="
done

echo "done $(date -u +%FT%TZ)"
