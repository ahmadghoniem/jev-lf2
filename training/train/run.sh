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
for f in clash-probes.jsonl multifact-probes.jsonl scenarios.jsonl manifest.json; do
  [ -s "$D/$f" ] || { echo "ERROR: $D/$f is missing (the checkpoint pick and the scenario eval need it: build-probes.mjs / build-scenarios.mjs)" >&2; exit 1; }
done
if [ -n "${SMOKE:-}" ]; then
  STEPS="--steps 20 --warmup 2 --eval-every 10 --save-every 10 --eval-limit 200"; TAG=smoke
else
  # A possible extension adds 120 steps (480 in all), so facts and pairs stay at 4 showings or fewer (train.py checks).
  STEPS="--steps 360 --warmup 20 --eval-every 40 --save-every 40 --extend-steps 120"; TAG=run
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
    # Step 0 won the pick: export nothing new, leave a START_WON marker with the scores.
    python3 -I - "$WORK/t-$TAG-$ARM/log.jsonl" "$ARM_DRIVE/START_WON" >> "$LOG" 2>&1 <<'PY' || fail_arm
import json, sys
from pathlib import Path
log_path, out_path = Path(sys.argv[1]), Path(sys.argv[2])
scores = {}
step0 = {}
trained = []
for line in log_path.read_text(encoding="utf8").splitlines():
    try:
        e = json.loads(line)
    except ValueError:
        continue
    if e.get("event") == "select_score":
        if e.get("step") == 0:
            scores = e
            step0 = e
        else:
            trained.append(e)
    if e.get("event") == "checkpoint_pick" and e.get("step") == 0:
        scores = {**scores, "checkpoint_pick": e.get("note")}
above = [e for e in trained if e.get("eligible")
         and e.get("probe_mean") is not None and step0.get("probe_mean") is not None
         and e["probe_mean"] >= step0["probe_mean"]]
if step0 and not step0.get("eligible"):
    reason = ("step 0 itself failed the 15% ungraded-picks check, and no trained "
              "checkpoint can win while ineligible; nothing exported")
elif not trained:
    reason = "no trained checkpoint was ever scored; step 0 kept by default"
elif not [e for e in trained if e.get("eligible")]:
    reason = (f"all {len(trained)} trained checkpoint(s) failed the 15% ungraded-picks "
              "check; step 0 kept, nothing exported")
elif not above:
    best = max(trained, key=lambda e: (e.get("probe_mean") or -1))
    reason = (f"no eligible trained checkpoint reached step 0's probe_mean "
              f"(step 0 {step0.get('probe_mean')}, best trained step {best.get('step')} "
              f"{best.get('probe_mean')}, eligible={best.get('eligible')}); step 0 kept, nothing exported")
else:
    reason = "step 0 won the tie-break; nothing exported"
out_path.write_text(json.dumps({
    "step": 0,
    "score": scores.get("score"),
    "probe_mean": scores.get("probe_mean"),
    "val_pos_top1": scores.get("val_pos_top1"),
    "clash": scores.get("clash"),
    "multifact": scores.get("multifact"),
    "reason": reason,
    "checkpoint_pick": scores.get("checkpoint_pick"),
}, indent=2), encoding="utf8")
print(f"START_WON step 0 kept the pick: {reason} "
      f"(score={scores.get('score')} probe_mean={scores.get('probe_mean')} "
      f"val_pos_top1={scores.get('val_pos_top1')})", flush=True)
PY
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
