#!/usr/bin/env bash
# Runs on the Colab VM: round 5 (2026-11-25), the last round. Same recipe as round 4b (colab_r4b.sh: ONE run from the
# ORIGINAL vela3-fast, pooled head, same flags and hyperparameters), on the data-r5 build (rebuild-r5.sh):
#   game split instead of the 11-22 date cutoff (make-split.mjs), diagonal dashes that went well all taken at weight x2,
#   no imitation of a move that cannot work then, Louis transform rows below 150 HP, harness text with the thrown fall
#   and Louis's armour; flute_lift, louis_armour_hp, flip_air_invulnerable, mp_unaffordable_special and thrown_fall
#   trained; block_from_behind and charge_into_standing_field not built. Nothing is held out but louis_passive_armour
#   (no pairs exist).
# Expects in /content: bundle.tgz (data-r5: train, val, holdout, flips-train-all, flips-dev-all, facts/train,
# facts/test), train_r4.py, vela3_encoder.py, to_bf16.py, colab_setup.sh.
#   nohup bash /content/colab_r5.sh > /content/r5.out 2>&1 &
set -e
cd /content
export PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True
[ -f SETUP_DONE ] || { bash colab_setup.sh | tail -2; touch SETUP_DONE; }
cp vela3_encoder.py vela3-fast/vela3_encoder.py
echo "start $(date -u +%H:%M) $(nvidia-smi --query-gpu=name,memory.total --format=csv,noheader)"
V=E
python3 -I train_r4.py --model /content/vela3-fast --data /content/data --out /content/r5$V --select val --extra-evals "" \
  --facts /content/data/facts --facts-per-step 15 --recall-per-step 0 \
  --flips flips-train-all --flips-dev flips-dev-all --flips-per-step 12 --flip-weight 0.5 --flip-margin 1.0 \
  --held-out louis_passive_armour \
  --no-strip-taught --no-names --no-select-lean --drop-list 0 --drop-text 0 \
  --epochs 2 --lr 8e-6 --eval-every 175 --token-budget 16384 --seed 0 ${EXTRA:-} > /content/r5$V.log 2>&1
python3 -I to_bf16.py /content/r5$V/best /content/r5$V-bf16
touch /content/R5${V}_DONE
echo "done $(date -u +%H:%M)"
