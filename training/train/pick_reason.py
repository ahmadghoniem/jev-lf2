"""Pick a trained checkpoint, or replay a training log without torch."""
import json
from pathlib import Path


def passes_blunders(counts):
    """Counts are (opportunities, mistakes) on val plus the extra blunder sets."""
    total, unpaid = counts["unpaid_special"]
    return ((not total or unpaid / total < 0.01)
            and counts["transform_150"][1] <= 1
            and counts["block_broken_guard"][1] == 0)


def block_top_groups(groups):
    if not groups:
        return None
    return sum(1 for g in groups.values() if g["top_picks"] and g["top_picks"][0][0] == "defend")


# Steps this close to the best habit exam count as equal, and the probes decide between them. The exam comes first: the probes grade
# about 66 rows each and see no habit, and they picked the step that flipped, jumped and dashed (12-19).
HABIT_BAND = 0.02


def banded_pick_decision(history, band):
    """Return (winner, tied steps, reason code, explanation). Never promote the reference."""
    reference = next((h.get("probe_mean") for h in history if h["step"] == 0), None)
    trained = [h for h in history if h["step"] > 0]
    pool = [h for h in trained if h["eligible"] and h.get("probe_mean") is not None]
    # The owner (12-19): never end a run without a trained model ("keeping step 0. Exactly which was bad"). When no
    # trained step passes the hard-blunder check, pick among every graded trained step and say so loudly.
    no_clean = not pool
    if no_clean:
        pool = [h for h in trained if h.get("probe_mean") is not None]
    if not pool:
        return None, [], "no_graded_trained", "No trained checkpoint has graded probe scores."
    graded, exam = len(pool), ""
    if all(h.get("habit_score") is not None for h in pool):
        best = max(h["habit_score"] for h in pool)
        pool = [h for h in pool if round(best - h["habit_score"], 4) <= HABIT_BAND]
        exam = f" Best habit exam {best}, steps within {HABIT_BAND}: {sorted(h['step'] for h in pool)}."
    top = max(h["probe_mean"] for h in pool)
    tied = [h for h in pool if h["probe_mean"] == top or round(top - h["probe_mean"], 4) < band]
    steps = sorted(h["step"] for h in tied)

    # The scenario boards are asked at a few steps only; they decide between equal steps when all of those have them.
    has_blocks = all(h.get("block_top_groups") is not None for h in tied)

    def key(h):
        return (-h["block_top_groups"] if has_blocks else 0, h.get("family_mean") or 0, h["probe_mean"], -h["step"])

    win = max(tied, key=key)
    below = reference is not None and win["probe_mean"] < reference
    reason = (f"{graded}/{len(trained)} trained steps eligible.{exam} Best graded mean {top}, "
              f"steps in the {band} band {steps}. Picked step {win['step']} "
              f"(mean {win['probe_mean']}, block-top groups {win.get('block_top_groups')}, "
              f"flip-family mean {win.get('family_mean')}). Step 0 reference {reference}.")
    warnings = (["no trained step passed the hard-blunder check"] if no_clean else []) + (
        ["exporting below step 0"] if below else [])
    if warnings:
        code = "below_step_0" if below else "no_trained_passed_blunders"
        return win, steps, code, "WARNING: " + "; ".join(warnings) + ". " + reason
    return win, steps, "trained_won", reason


def history_from_log(path):
    """Recompute eligibility from counts. Old logs vetoed high ungraded shares and
    repeat the final evaluation of the selected weights after checkpoint_pick."""
    history, picks, blocks = {}, [], {}
    for line in Path(path).read_text(encoding="utf8").splitlines():
        try:
            e = json.loads(line)
        except ValueError:
            continue
        event, step = e.get("event"), e.get("step")
        if event == "scenarios":
            blocks[step] = block_top_groups(e.get("groups"))
        elif event == "select_score" and step is not None:
            if e.get("hard_blunders"):
                counts = {k: tuple(map(int, v.split("/")))[::-1] for k, v in e["hard_blunders"].items()}
                e["gate_blunder"] = passes_blunders(counts)
            if "gate_blunder" in e:
                scored = all(s.get("score") is not None and s.get("graded_n", 1) > 0
                             for s in (e.get("clash"), e.get("multifact")) if s is not None)
                e["eligible"] = step > 0 and e["gate_blunder"] and scored
            history[step] = e
        elif event == "checkpoint_pick":
            picks.append(e)
    for step, record in history.items():
        record.setdefault("block_top_groups", blocks.get(step))
    return list(history.values()), picks


if __name__ == "__main__":
    import sys
    records, _ = history_from_log(sys.argv[1])
    winner, _, _, note = banded_pick_decision(records, 0.05)
    print(note)
    if winner is None:
        sys.exit(1)
