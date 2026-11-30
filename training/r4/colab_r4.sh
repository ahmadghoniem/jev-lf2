#!/usr/bin/env bash
# Runs on the Colab VM: round 4 (2026-11-23), ONE training round from the ORIGINAL vela3-fast (not a Drex-distilled student).
#   A  outcome rows + Fact School, pooled head (as today)
#   B  outcome rows + Fact School, per-option lookup head
#   C  outcome rows, per-option lookup head, no Fact School (does Fact School help at all?)
# Expects in /content: bundle.tgz (train.jsonl, val.jsonl, holdout.jsonl, facts/train.jsonl, facts/test.jsonl),
# train_r4.py, vela3_encoder.py (with the lookup head), to_bf16.py, colab_setup.sh.
#   nohup bash /content/colab_r4.sh "A B C" > /content/r4.out 2>&1 &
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
  # rows are already the student's copy (export-r4.mjs: studentCopy), so the trainer's own text rewriting is off;
  # the fixed-step `last` checkpoint is the one kept (no picking on a noisy validation metric; Muse and Neon)
  python3 -I train_r4.py --model /content/$MODEL --data /content/data --out /content/r4$V --select val --extra-evals "" \
    $FACTS --no-strip-taught --no-names --no-select-lean --drop-list 0 --drop-text 0 \
    --epochs 2 --lr 8e-6 --head-lr 2e-4 --eval-every 200 --token-budget 16384 --seed 0 ${EXTRA:-} > /content/r4$V.log 2>&1
  python3 -I to_bf16.py /content/r4$V/best /content/r4$V-bf16
  touch /content/R4${V}_DONE
done
echo "done $(date -u +%H:%M)"
