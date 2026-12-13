# serve

The laptop side of the student, folded in from local-model-bench on 2026-12-04 (lf2-s14).

- `scripts/vela_server.py`: the student's server. Start it from this folder as the workspace `CLAUDE.md` says
  (`bf16` and `compile` are on by default; `--no-bf16` and `--no-compile` exist for tests only). The compile cache is `compile-cache/` beside `scripts/`.
- `scripts/compile_check.py`: a new model served plain against compiled, on val asks.
- `scripts/calibration_check.py`: how honest the student's confidence is, on val asks. Both checks refuse the sealed
  holdout.
- `.venv` (untracked) is built from `requirements.txt`:
  `uv venv --python 3.13 .venv` then
  `uv pip install --python .venv/Scripts/python.exe -r requirements.txt --extra-index-url https://download.pytorch.org/whl/cu128 --index-strategy unsafe-best-match`.
