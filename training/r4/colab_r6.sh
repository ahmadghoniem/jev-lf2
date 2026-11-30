#!/usr/bin/env bash
# Runs on the Colab VM: round 6 (2026-11-25), two students from the original vela3-fast with round 5's recipe
# (colab_r5.sh: same flags, epochs, lr, seed), one per student copy, in turn:
#   C = calc: round 5's text, plus the calc head (--calc) reading each option's exact differences (data-r6-calc)
#   S = said: the three comparisons as text, no calc head (data-r6-said)
# Both pick their checkpoint with every family counted (--select-skip ""; round 5 skipped mp_unaffordable_special).
# Expects in /content: bundle.tgz (data-r6-calc/, data-r6-said/; colab_setup.sh unpacks it into /content/data), train_r4.py, vela3_encoder.py, to_bf16.py,
# colab_setup.sh.   nohup bash /content/colab_r6.sh > /content/r6.out 2>&1 &
set -e
cd /content
export PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True
[ -f SETUP_DONE ] || { bash colab_setup.sh | tail -2; touch SETUP_DONE; }
cp vela3_encoder.py vela3-fast/vela3_encoder.py
echo "start $(date -u +%H:%M) $(nvidia-smi --query-gpu=name,memory.total --format=csv,noheader)"
for V in C S; do
  [ -f /content/R6${V}_DONE ] && continue
  if [ $V = C ]; then D=/content/data/data-r6-calc; HEAD="--calc --variant calc"; else D=/content/data/data-r6-said; HEAD="--variant said"; fi
  python3 -I train_r4.py --model /content/vela3-fast --data $D --out /content/r6$V --select val --extra-evals "" \
    --facts $D/facts --facts-per-step 15 --recall-per-step 0 \
    --flips flips-train-all --flips-dev flips-dev-all --flips-per-step 12 --flip-weight 0.5 --flip-margin 1.0 \
    --held-out louis_passive_armour --select-skip "" $HEAD \
    --no-strip-taught --no-names --no-select-lean --drop-list 0 --drop-text 0 \
    --epochs 2 --lr 8e-6 --eval-every 175 --token-budget 16384 --seed 0 ${EXTRA:-} > /content/r6$V.log 2>&1
  python3 -I to_bf16.py /content/r6$V/best /content/r6$V-bf16
  touch /content/R6${V}_DONE
  echo "variant $V done $(date -u +%H:%M)"
done
echo "done $(date -u +%H:%M)"
