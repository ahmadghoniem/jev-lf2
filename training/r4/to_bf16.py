"""python -I to_bf16.py <in model dir> <out model dir>"""
import shutil, sys
from pathlib import Path

import torch
from safetensors.torch import load_file, save_file

src, dst = Path(sys.argv[1]), Path(sys.argv[2])
assert not dst.exists(), f"{dst} exists"
dst.mkdir(parents=True)
for f in src.iterdir():
    if f.is_file() and f.name != "model.safetensors":
        shutil.copy2(f, dst / f.name)
sd = load_file(str(src / "model.safetensors"))
out = {k: (v.to(torch.bfloat16) if v.is_floating_point() else v).contiguous() for k, v in sd.items()}
save_file(out, str(dst / "model.safetensors"))
n = sum(v.numel() for v in sd.values())
print(f"{len(sd)} tensors, {n / 1e6:.1f}M weights: {(src / 'model.safetensors').stat().st_size / 2**20:.0f} MB -> "
      f"{(dst / 'model.safetensors').stat().st_size / 2**20:.0f} MB")
