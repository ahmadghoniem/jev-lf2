#!/usr/bin/env bash
# Runs on the Colab VM, from /content: installs OneJev's serving runtime on the
# VM's own PyTorch (the exact PyTorch of elephant-1's Docker image if that
# fails), downloads elephant-1 to the VM disk while it installs, and starts
# `qev serve` on 127.0.0.1:8000, reachable only through the SSH port forward.
# The causal-conv1d wheel it compiles (minutes, 207 MB) is kept on Drive per
# PyTorch and Python version when Drive is mounted at /content/drive, and
# reused by the next session. On a GPU under 30 GB the LM head stays bf16: the
# fp32 head qev defaults to needs 3.8 GB more than an L4 has. QEV_ARGS overrides.
# Logs: /content/setup.log (this script), download.log, qev.log. docs/colab.md.
set -e
cd /content
nvidia-smi --query-gpu=name,memory.total --format=csv,noheader
TORCH=$(python -c "import sys, torch; print(f'torch{torch.__version__}-cp{sys.version_info.major}{sys.version_info.minor}')")
echo "$TORCH"
df -h /content | tail -1
CACHE=/content/drive/MyDrive/colab-cache/elephant-1/$TORCH
if [ -d /content/drive/MyDrive ]; then
  mkdir -p "$CACHE"; export PIP_FIND_LINKS=$CACHE
  echo "wheel cache $CACHE: $(ls "$CACHE" | tr '\n' ' ')"
else echo "no Drive at /content/drive; causal-conv1d compiles and is not kept"; fi
pip install -q -U huggingface_hub hf_xet
hf download baselabs/elephant-1 --local-dir elephant-1 --exclude '*.safetensors' > /dev/null
(hf download baselabs/elephant-1 --local-dir elephant-1 > download.log 2>&1; echo "download exit $?" >> download.log) &
if ! bash elephant-1/setup.sh /content; then
  echo "setup on the VM's PyTorch failed; installing torch 2.8.0+cu128 as in the image"
  pip install -q torch==2.8.0 torchvision==0.23.0 --index-url https://download.pytorch.org/whl/cu128
  bash elephant-1/setup.sh /content
fi
if [ -d "$CACHE" ] && ! ls "$CACHE"/causal_conv1d-*.whl > /dev/null 2>&1; then
  find /root/.cache/pip/wheels -name 'causal_conv1d-*.whl' -exec cp {} "$CACHE"/ \; && echo "saved $(ls "$CACHE")"
fi
wait
tail -1 download.log
MEM=$(nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits | head -1)
QEV_ARGS=${QEV_ARGS-$([ "$MEM" -lt 30000 ] && echo --head-dtype bfloat16 || true)}
echo "qev serve $QEV_ARGS"
nohup qev serve --model /content/elephant-1 --name elephant-1 --host 127.0.0.1 --port 8000 $QEV_ARGS > qev.log 2>&1 &
until curl -sf localhost:8000/health; do sleep 5; kill -0 $! 2>/dev/null || { tail -30 qev.log; exit 1; }; done
echo; echo "serving"
