#!/usr/bin/env bash
# Runs on the Colab VM, from /content: installs OneJev's serving runtime on the
# VM's own PyTorch (the exact PyTorch of elephant-1's Docker image if that
# fails), downloads elephant-1 to the VM disk while it installs, and starts
# `qev serve` on 127.0.0.1:8000, reachable only through the SSH port forward.
# Logs: /content/setup.log (this script), download.log, qev.log. docs/colab.md.
set -e
cd /content
nvidia-smi --query-gpu=name,memory.total --format=csv,noheader
python -c "import torch; print('torch', torch.__version__, 'cuda', torch.version.cuda)"
df -h /content | tail -1
pip install -q -U huggingface_hub hf_xet
hf download baselabs/elephant-1 --local-dir elephant-1 --exclude '*.safetensors' > /dev/null
(hf download baselabs/elephant-1 --local-dir elephant-1 > download.log 2>&1; echo "download exit $?" >> download.log) &
if ! bash elephant-1/setup.sh /content; then
  echo "setup on the VM's PyTorch failed; installing torch 2.8.0+cu128 as in the image"
  pip install -q torch==2.8.0 torchvision==0.23.0 --index-url https://download.pytorch.org/whl/cu128
  bash elephant-1/setup.sh /content
fi
wait
tail -1 download.log
nohup qev serve --model /content/elephant-1 --name elephant-1 --host 127.0.0.1 --port 8000 > qev.log 2>&1 &
until curl -sf localhost:8000/health; do sleep 5; kill -0 $! 2>/dev/null || { tail -30 qev.log; exit 1; }; done
echo; echo "serving"
