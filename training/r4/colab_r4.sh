#!/usr/bin/env bash
set -e
cd /content
export PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True
VARIANTS=${1:-"A B C"}
[ -f SETUP_DONE ] || { bash colab_setup.sh | tail -2; touch SETUP_DONE; }
cp vela3_encoder.py vela3-fast/vela3_encoder.py
rm -rf vela3-fast-lookup && cp -r vela3-fast vela3-fast-lookup
python3 - <<'EOF'
import json
p = '/content/vela3-fast-lookup/config.json'; c = json.load(open(p)); c['decision']['lookup'] = True; json.dump(c, open(p, 'w'), indent=1)
EOF
echo "start $(date -u +%H:%M) $(nvidia-smi --query-gpu=name,memory.total --format=csv,noheader)"
for V in $VARIANTS; do
  case $V in
    A) MODEL=vela3-fast;        FACTS="--facts /content/data/facts --facts-per-step 8 --recall-per-step 4" ;;
    B) MODEL=vela3-fast-lookup; FACTS="--facts /content/data/facts --facts-per-step 8 --recall-per-step 4" ;;
    C) MODEL=vela3-fast-lookup; FACTS="" ;;
  esac
  echo "=== $V $(date -u +%H:%M)"
  python3 -I train_r4.py --model /content/$MODEL --data /content/data --out /content/r4$V --select val --extra-evals "" \
    $FACTS --no-strip-taught --no-names --no-select-lean --drop-list 0 --drop-text 0 \
    --epochs 2 --lr 8e-6 --head-lr 2e-4 --eval-every 200 --token-budget 16384 --seed 0 ${EXTRA:-} > /content/r4$V.log 2>&1
  python3 -I to_bf16.py /content/r4$V/best /content/r4$V-bf16
  touch /content/R4${V}_DONE
done
echo "done $(date -u +%H:%M)"
