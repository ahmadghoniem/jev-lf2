"""Boundary checks for training-row exposure, including oversampling."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from exposure import enforce, exposure

rows = [{"id": str(i)} for i in range(1513)]
assert exposure(rows, 600, 32) == (48, 18924, 13)
assert exposure(rows, 192, 32) == (48, 6052, 4)
enforce(rows, 192, 32)
try:
    enforce(rows, 193, 32)
except ValueError:
    pass
else:
    raise AssertionError("fifth pass must fail")
assert exposure([{"id": "a"}, {"id": "a"}, {"id": "b"}], 2, 2)[2] == 2
print("exposure checks: ok")
