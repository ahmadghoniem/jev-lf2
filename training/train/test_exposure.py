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

# The 200-step run (recipe after council lf2-recipe): the 1,513 fight rows train at weight 0, so the
# pass cap has nothing to count for them -- 200 steps over them would need a fifth pass, which is
# why the trainer leaves them out of the batches entirely (--skip-fight-rows).
assert exposure(rows, 200, 32) == (48, 6308, 5)
try:
    enforce(rows, 200, 32)
except ValueError:
    pass
else:
    raise AssertionError("200 steps over the fight rows needs a fifth pass: they must stay out of the batches")
# What 200 steps then trains stays within two passes: 20 Fact School rows a step over 2,408 fact rows
# (4,000 draws) and 16 flip pairs a step over 1,832 flip pairs (3,200 draws).
assert exposure([{"id": str(i)} for i in range(2408)], 4000, 1)[2] == 2
assert exposure([{"id": str(i)} for i in range(1832)], 3200, 1)[2] == 2
# 360 steps (owner 12-11): 20 facts and 16 pairs a step. 2,416 facts -> 3 showings; 1,440 pairs is the fewest that
# stays at 4; a 120-step extension (480 in all) still fits the facts (9,600 draws, 4).
from exposure import enforce_cycle
facts_ = [{"id": str(i)} for i in range(2416)]
assert enforce_cycle("f", facts_, 7200) == 3
assert enforce_cycle("f", facts_, 9600) == 4
assert enforce_cycle("p", [{"id": str(i)} for i in range(1440)], 5760) == 4
try:
    enforce_cycle("p", [{"id": str(i)} for i in range(1439)], 5760)
except ValueError:
    pass
else:
    raise AssertionError("1,439 pairs over 5,760 draws must fail")
print("exposure checks: ok")
