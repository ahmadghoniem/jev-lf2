#!/usr/bin/env bash
# Runs on the Colab VM: unpacks the data, fetches vela3-fast's core files from Hugging Face, installs what the script needs.
# Expects /content/bundle.tgz and /content/train_vela.py uploaded first.
set -e
cd /content
mkdir -p data && tar -xzf bundle.tgz -C data
mkdir -p vela3-fast && cd vela3-fast
for f in config.json configuration_ultrabert.py modeling_ultrabert.py tokenizer.json tokenizer_config.json ub_d3_common.py \
         vela3_config.json vela3_encoder.py vela3_schema.py LICENSE SHA256SUMS model.safetensors; do
  [ -s "$f" ] || curl -sSfL -o "$f" "https://huggingface.co/vllm-sr/vela3-fast/resolve/main/$f"
done
grep -E "[ *](model.safetensors|vela3_encoder.py|modeling_ultrabert.py)$" SHA256SUMS | sha256sum -c -
cd /content
pip install -q "transformers==5.17.0" "safetensors>=0.4" "tokenizers>=0.21"
python -c "import torch, transformers; print('torch', torch.__version__, 'transformers', transformers.__version__, torch.cuda.get_device_name())"
nvidia-smi --query-gpu=name,memory.total --format=csv
echo SETUP_DONE
