"""python -I train/test_habit_exam.py: how the habit exam counts, and when it stops a run. No model needed."""
import json, sys, tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import habit_exam as H

fails = 0


def check(name, ok, detail=""):
    global fails
    fails += not ok
    print(("ok   " if ok else "FAIL ") + name + (f"  ({detail})" if detail else ""))


def row(i, habit, side, **k):
    return {"id": f"r{i}", "habit": habit, "side": side, "state": {}, "questions": {"action": {"options": {"flip_up": "", "stay_down": ""}}}, **k}


rows = [row(i, "flip_attack", "habit", wrong=["flip_up"]) for i in range(20)] + [row(i, "flip_attack", "must_stay", right=["flip_up"]) for i in range(20, 40)]
flips, stays = H.tally(rows, ["flip_up"] * 40), H.tally(rows, ["stay_down"] * 40)
good = H.tally(rows, ["stay_down"] * 20 + ["flip_up"] * 20)
check("always flipping fails one side, always staying the other", flips["flip_attack"] == {"habit": [20, 20], "must_stay": [0, 20]}
      and stays["flip_attack"] == {"habit": [0, 20], "must_stay": [20, 20]})
check("neither extreme beats telling them apart", H.score(flips) == H.score(stays) == 0.5 and H.score(good) == 1.0)
check("a run that swings to the other extreme is caught", H.worse(stays, flips) == [("flip_attack", "must_stay", 1.0, 0.0)])
check("it stops at its step only, and only against a base", H.stop(200, stays, flips) and not H.stop(160, stays, flips) and not H.stop(200, stays, {}))
check("a better run goes on", not H.stop(200, good, flips))
cell = lambda bad, n=20: [bad, n]
many = {f"habit{i}": {"habit": cell(4), "must_stay": cell(1)} for i in range(12)}
base = {**{h: {"habit": cell(16), "must_stay": cell(1)} for h in many}, "must_block_shot": {"habit": cell(0, 0), "must_stay": cell(8)}}
now = {**many, "must_block_shot": {"habit": cell(0, 0), "must_stay": cell(8)}}
check("a critical good habit that is gone stops a run whose score went up", H.score(now) > H.score(base) and not H.stop(200, now, base)
      and H.stop(200, {**now, "must_block_shot": {"habit": cell(0, 0), "must_stay": cell(20)}}, base))
wobble = {**now, **{f"habit{i}": {"habit": cell(4), "must_stay": cell(8)} for i in range(3)}}
gone = {**now, **{f"habit{i}": {"habit": cell(4), "must_stay": cell(10)} for i in range(3)}}
check("three small cells a little worse go on, three much worse stop", not H.stop(200, wobble, base) and H.stop(200, gone, base))
calm = {**now, **{f"runs{i}": {"habit": cell(0), "must_stay": cell(1)} for i in range(3)}}
back = lambda n: {**now, **{f"runs{i}": {"habit": cell(n), "must_stay": cell(1)} for i in range(3)}}
low = {**base, **{f"runs{i}": {"habit": cell(0), "must_stay": cell(1)} for i in range(3)}}
check("three habits he doesn't have today coming back stop it at 40%, not at 30%", H.stop(200, back(8), low) and not H.stop(200, back(6), low) and not H.stop(200, calm, low))
shown = {**good, "block_that_breaks": {"habit": [20, 20], "must_stay": [20, 20]}}
check("a habit that is only shown changes no score and stops nothing", H.score(shown) == 1.0 and not H.worse(shown, {**good, "block_that_breaks": {"habit": [0, 20], "must_stay": [0, 20]}}))
few = H.tally(rows[:5], ["flip_up"] * 5)
check("too few rows are never judged", H.score(few) is None and not H.worse(few, good))
with tempfile.TemporaryDirectory() as d:
    (Path(d) / H.FILE).write_text("\n".join(json.dumps(r) for r in rows), encoding="utf8")
    check("reads its file, and no base is no base", len(H.load(d)[0]) == 40 and H.load(d)[1] == {})
    (Path(d) / H.FILE).write_text(json.dumps(row(0, "x", "habit", wrong=["punch"])), encoding="utf8")
    try:
        H.load(d); bad = False
    except ValueError:
        bad = True
    check("a mistake that is not on the menu is refused", bad)
check("no file, no exam", H.load("no-such-folder") == ([], {}))
sys.exit(1 if fails else 0)
