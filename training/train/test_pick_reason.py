"""Run directly or with pytest. No model or training bundle needed."""
import json
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pick_reason import banded_pick_decision, history_from_log, passes_blunders


def entry(step, score, blocks=0, family=0.9, eligible=True):
    return dict(event="select_score", step=step, eligible=eligible, probe_mean=score,
                block_top_groups=blocks, family_mean=family)


def test_pick():
    start = entry(0, 0.9)
    best = entry(40, 0.8, 4)
    fewer_blocks = entry(80, 0.76, 2, 0.7)
    tie = entry(120, 0.755, 2, 0.8)
    history = [start, best, fewer_blocks, tie, entry(160, 0.75), entry(200, 1, eligible=False)]
    win, tied, code, note = banded_pick_decision(history, 0.05)
    assert win == tie and tied == [40, 80, 120]
    assert code == "below_step_0" and "WARNING" in note and "0.9" in note
    assert banded_pick_decision(history, 0)[0] == best
    # No trained step passes the hard-blunder check: still export the best trained one, with a warning (owner 12-19).
    win, _, code, note = banded_pick_decision([start, history[-1]], 0.05)
    assert win == history[-1] and code == "no_trained_passed_blunders" and note.startswith("WARNING")
    win, _, code, note = banded_pick_decision([start, entry(40, 0.5, eligible=False)], 0.05)
    assert win["step"] == 40 and code == "below_step_0" and "hard-blunder" in note
    assert banded_pick_decision([start], 0.05)[0] is None
    assert banded_pick_decision([start, entry(40, 0.9)], 0.05)[2] == "trained_won"


def test_habits_first():
    steps = [entry(0, 0.2), {**entry(40, 0.9), "habit_score": 0.60}, {**entry(80, 0.5), "habit_score": 0.80}, {**entry(120, 0.6), "habit_score": 0.79}]
    assert banded_pick_decision(steps, 0.05)[0]["step"] == 120
    steps[1].pop("habit_score")
    assert banded_pick_decision(steps, 0.05)[0]["step"] == 40


def test_thresholds():
    good = dict(unpaid_special=(200, 1), transform_150=(20, 1), block_broken_guard=(10, 0))
    assert passes_blunders(good)
    for key, value in [("unpaid_special", (200, 2)), ("transform_150", (20, 2)), ("block_broken_guard", (10, 1))]:
        assert not passes_blunders({**good, key: value})


def test_old_log():
    rows = [entry(0, 0.6)]
    for step, name in [(40, "defend"), (80, "wait")]:
        rows.append(dict(event="scenarios", step=step, groups={"a": {"top_picks": [[name, 3]]}}))
        rows.append(dict(event="select_score", step=step, eligible=False, gate_probes=False,
                         probe_mean=0.7, clash=dict(score=0.7, graded_n=6, ungraded_rate=0.4),
                         hard_blunders=dict(unpaid_special="1/200", transform_150="0/20", block_broken_guard="0/10")))
    rows.extend([dict(event="checkpoint_pick", step=0), rows[0]])
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "log.jsonl"
        path.write_text("\n".join(map(json.dumps, rows)), encoding="utf8")
        history, picks = history_from_log(path)
    assert len(history) == 3 and picks[0]["step"] == 0
    assert banded_pick_decision(history, 0.05)[0]["step"] == 80


if __name__ == "__main__":
    test_pick()
    test_habits_first()
    test_thresholds()
    test_old_log()
    print("all ok")
