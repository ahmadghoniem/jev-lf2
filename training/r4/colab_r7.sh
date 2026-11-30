#!/usr/bin/env bash
# Round 7 (2026-11-25), on the Colab VM: two continuations of r6C (calc student), one after the other, then each one's
# best checkpoint to 16-bit and into Drive (MyDrive/lf2-r7/). diag_calc.py showed r6C reads all three weak facts (right
# direction 40/40, 31/31, 40/40); the selection score now uses rel_pass (train_r4.py eval_flips).
#   X: the same recipe, about 450 more steps (does longer training help: Fact School was still rising at the end)
#   Y: as X, with Fact School at full weight and 25 quiz rows a step instead of 15
# Expects /content: r6C-bf16 (from Drive), data/ (colab_setup.sh), train_r4.py, vela3_encoder.py, to_bf16.py; Drive mounted.
cd /content
export PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True
cp vela3_encoder.py r6C-bf16/vela3_encoder.py
D=/content/data/data-r6-calc; OUT=/content/drive/MyDrive/lf2-r7; mkdir -p $OUT
echo "start $(date -u +%H:%M) $(nvidia-smi --query-gpu=name --format=csv,noheader)"
for V in X Y; do
  [ -f /content/R7${V}_DONE ] && continue
  if [ $V = X ]; then FACTS="--facts-per-step 15"; W="action=1,if_blocked=0.5,on_landing=0.5,fact=0.5,recall=0.5,price=0.5"
  else FACTS="--facts-per-step 25"; W="action=1,if_blocked=0.5,on_landing=0.5,fact=1.0,recall=0.5,price=0.5"; fi
  python3 -I train_r4.py --model /content/r6C-bf16 --data $D --out /content/r7$V --select val --extra-evals "" \
    --facts $D/facts $FACTS --recall-per-step 0 --weights "$W" \
    --flips flips-train-all --flips-dev flips-dev-all --flips-per-step 12 --flip-weight 0.5 --flip-margin 1.0 \
    --held-out louis_passive_armour --select-skip "" --calc --variant calc \
    --no-strip-taught --no-names --no-select-lean --drop-list 0 --drop-text 0 \
    --epochs 1.27 --lr 5e-6 --head-lr 1e-4 --eval-every 150 --token-budget 16384 --seed 1 > /content/r7$V.log 2>&1
  python3 -I to_bf16.py /content/r7$V/best /content/r7$V-bf16 && cp /content/r7$V.log /content/r7$V-bf16/train.log \
    && cp /content/r7$V/log.jsonl /content/r7$V-bf16/log.jsonl && cp -r /content/r7$V-bf16 $OUT/ && echo "r7$V saved to Drive $(date -u +%H:%M)"
  touch /content/R7${V}_DONE
done
echo "done $(date -u +%H:%M)"
