#!/usr/bin/env bash
set -e
cd /content
export PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True
[ -f SETUP_DONE ] || { bash colab_setup.sh | tail -2; touch SETUP_DONE; }
cp vela3_encoder.py vela3-fast/vela3_encoder.py
echo "start $(date -u +%H:%M) $(nvidia-smi --query-gpu=name,memory.total --format=csv,noheader)"
V=D
python3 -I train_r4.py --model /content/vela3-fast --data /content/data --out /content/r4$V --select val --extra-evals "" \
  --facts /content/data/facts --facts-per-step 15 --recall-per-step 0 \
  --flips flips-train-all --flips-dev flips-dev-all --flips-per-step 12 --flip-weight 0.5 --flip-margin 1.0 \
  --held-out sonata_lift,louis_armour_hp,block_from_behind,flip_air_invulnerable,mp_unaffordable_special,charge_into_standing_field \
  --no-strip-taught --no-names --no-select-lean --drop-list 0 --drop-text 0 \
  --epochs 2 --lr 8e-6 --eval-every 175 --token-budget 16384 --seed 0 ${EXTRA:-} > /content/r4$V.log 2>&1
python3 -I to_bf16.py /content/r4$V/best /content/r4$V-bf16
touch /content/R4${V}_DONE
echo "done $(date -u +%H:%M)"
