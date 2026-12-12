"""python -I train/test_pick_reason.py: the shared START_WON / checkpoint-pick reason.

The pick math and its explanation live in pick_reason.py so train.py's checkpoint_pick log and
run.sh's START_WON marker always say the same, accurate thing. This test pins each reason code
against a synthetic history and runs the run.sh entry point (pick_reason.py <log> <out>) over
hand-written logs, including the cases the old inline run.sh block got wrong (step 0 itself
ineligible vs no eligible contender vs step 0 winning the tie band vs no trained checkpoint).
"""
import json, subprocess, sys, tempfile
from pathlib import Path

TRAIN_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(TRAIN_DIR))
import pick_reason as pr

fails = []


def check(name, ok, detail=""):
    print(("ok   " if ok else "FAIL ") + name + (f"  ({detail})" if detail else ""))
    if not ok:
        fails.append(name)


def h(step, eligible=True, probe_mean=0.8, family_mean=0.9, ungraded=0.0):
    return {"step": step, "eligible": eligible, "score": probe_mean, "probe_mean": probe_mean,
            "val_pos_top1": 0.6, "family_mean": family_mean,
            "clash": {"ungraded_rate": ungraded}, "multifact": {"ungraded_rate": ungraded}}


cases = [
    ("trained_won", [h(0, probe_mean=0.7), h(40, probe_mean=0.9)], "trained_won", 40),
    ("no_trained_scored", [h(0, probe_mean=0.7)], "no_trained_scored", 0),
    ("all_trained_ineligible", [h(0, probe_mean=0.7), h(40, eligible=False, probe_mean=0.95)], "all_trained_ineligible", 0),
    ("step0_ineligible", [h(0, eligible=False, probe_mean=0.9), h(40, probe_mean=0.85)], "step0_ineligible_no_contender", 0),
    ("no_contender_above", [h(0, probe_mean=0.8), h(40, probe_mean=0.7)], "no_contender_above", 0),
    ("tie_preferred", [h(0, probe_mean=0.8, family_mean=0.99), h(40, probe_mean=0.81, family_mean=0.5)], "tie_preferred", 0),
    ("trained_wins_band", [h(0, probe_mean=0.8, family_mean=0.5), h(40, probe_mean=0.8, family_mean=0.9)], "trained_won", 40),
]
for name, history, want_code, want_step in cases:
    win, tied, code, text = pr.banded_pick_decision(history, 0.05)
    ok = win["step"] == want_step and code == want_code
    check(f"pick_reason {name}", ok, f"step={win['step']} code={code} want step={want_step} code={want_code}")

# The ineligible-step-0 case must mention step 0 (it is the baseline that failed), not "all trained".
_, _, code, text = pr.banded_pick_decision([h(0, eligible=False, probe_mean=0.9), h(40, probe_mean=0.85)], 0.05)
check("step0_ineligible text blames step 0, not the trained checkpoints",
      "step 0" in text and "15% ungraded" in text, text[:120])
_, _, code, text = pr.banded_pick_decision([h(0, probe_mean=0.7), h(40, eligible=False)], 0.05)
check("all_trained_ineligible text names the trained checkpoints",
      "trained checkpoint" in text and "15% ungraded" in text, text[:120])

# The tie text explains that step 0 won a tie (with the numbers), not "no eligible contender".
_, _, code, text = pr.banded_pick_decision([h(0, probe_mean=0.8, family_mean=0.99), h(40, probe_mean=0.81)], 0.05)
check("tie_preferred text says step 0 won the tie-break", "tie-break" in text and "tied steps" in text, text[:140])

# --- the run.sh entry point over hand-written logs ---


def run_marker(log_rows, band="0.05"):
    tmp = Path(tempfile.mkdtemp())
    lp, out = tmp / "log.jsonl", tmp / "START_WON"
    lp.write_text("\n".join(json.dumps(r) for r in log_rows) + "\n", encoding="utf8")
    p = subprocess.run([sys.executable, "-I", str(TRAIN_DIR / "pick_reason.py"), str(lp), str(out), band],
                       capture_output=True, text=True, timeout=120)
    return p, out


# Step 40 reaches step 0's probe_mean (0.72 >= 0.71) but sits inside the 0.05 band, and step 0 wins the
# family-mean tie-break, so the pick stays step 0 and the reason is tie_preferred.
rows = [
    {"event": "start", "steps": 360},
    {"event": "select_score", "step": 0, "eligible": True, "score": 0.71, "probe_mean": 0.71,
     "val_pos_top1": 0.6, "family_mean": 0.99},
    {"event": "checkpoint_pick", "step": 0, "eligible": True, "score": 0.71,
     "note": "step 0 won the 0.05 tie-break within the band; nothing exported (START_WON)"},
    {"event": "select_score", "step": 40, "eligible": True, "score": 0.73, "probe_mean": 0.72,
     "val_pos_top1": 0.6, "family_mean": 0.5},
]
p, out = run_marker(rows)
marker = json.loads(out.read_text(encoding="utf8"))
check("run.sh marker writes the reason train.py logged",
      p.returncode == 0 and marker["step"] == 0 and marker["reason_code"] == "tie_preferred"
      and "tie-break" in marker["reason"] and marker["checkpoint_pick"] == rows[2]["note"],
      f"{marker.get('reason_code')} {marker.get('reason')}")

# No trained select_score at all: no_trained_scored, and it still writes the marker.
p, out = run_marker([{"event": "select_score", "step": 0, "eligible": True, "score": 0.5, "probe_mean": 0.5}])
marker = json.loads(out.read_text(encoding="utf8"))
check("run.sh marker: no trained checkpoint scores as no_trained_scored",
      marker["reason_code"] == "no_trained_scored", f"{marker}")

# A log with no step-0 select_score is a hard error (train.py always scores step 0).
tmp = Path(tempfile.mkdtemp())
lp, out = tmp / "log.jsonl", tmp / "START_WON"
lp.write_text(json.dumps({"event": "select_score", "step": 40, "eligible": True, "probe_mean": 0.5}) + "\n", encoding="utf8")
p = subprocess.run([sys.executable, "-I", str(TRAIN_DIR / "pick_reason.py"), str(lp), str(out)],
                   capture_output=True, text=True, timeout=120)
check("run.sh marker refuses a log with no step 0", p.returncode != 0 and "step-0" in (p.stdout + p.stderr),
      (p.stdout + p.stderr).strip().splitlines()[-1][:120])

print(f"\n{len(fails)} failed" if fails else "\nall ok")
sys.exit(1 if fails else 0)
