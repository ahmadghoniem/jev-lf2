"""Why the checkpoint pick landed where it did (pure Python; importable without torch).

One implementation is shared by ``train.py`` (the pick itself and the end-of-run
``checkpoint_pick`` log) and by ``run.sh`` (the ``START_WON`` marker), so both
always report the same, accurate reason: no trained checkpoint ever scored, every
trained checkpoint ineligible, no eligible contender at or above step 0, step 0
itself failing the 15% ungraded-picks check, or step 0 winning the tie band.

``banded_pick_decision`` holds the pick math; ``train.py``'s ``banded_pick`` is a
thin wrapper over it, and ``run.sh`` rebuilds the history from the run's
``select_score`` events with ``history_from_log`` and calls ``start_won_reason``.
"""
import json
from pathlib import Path

STEP0 = 0
# The fields the pick math and the START_WON explanation read from a select_score event.
_KEY_FIELDS = ("step", "eligible", "score", "probe_mean", "val_pos_top1", "family_mean", "clash", "multifact")


def _key(h):
    # Ties break on the flip families' mean (what this run trains), not val_pos, which only scores the attack
    # rows this run leaves out (Neon, 12-11).
    return (h.get("family_mean") or 0.0, h["probe_mean"], -h["step"])


def _ungraded_rate(h):
    rates = [(h.get(k) or {}).get("ungraded_rate") for k in ("clash", "multifact")]
    rates = [r for r in rates if r is not None]
    return max(rates) if rates else None


def _no_contender_reason(s0, trained):
    """The history has an eligible trained checkpoint at or above step 0's probe_mean, or it does not.
    Only called when there is none: say which of the four ways that happened."""
    eligible = [h for h in trained if h.get("eligible") and h.get("probe_mean") is not None]
    if not s0.get("eligible"):
        return ("step0_ineligible_no_contender",
                f"step 0 (the baseline) failed the 15% ungraded-picks check (ungraded rate {_ungraded_rate(s0)}); "
                f"of {len(trained)} trained checkpoint(s), {len(eligible)} eligible, none reached step 0's probe_mean "
                f"({s0.get('probe_mean')}); step 0 kept, nothing exported")
    if not trained:
        return "no_trained_scored", "no trained checkpoint was ever scored; step 0 kept by default"
    if not eligible:
        return ("all_trained_ineligible",
                f"all {len(trained)} trained checkpoint(s) failed the 15% ungraded-picks check; "
                "step 0 kept, nothing exported")
    best = max(eligible, key=_key)
    return ("no_contender_above",
            f"no eligible trained checkpoint reached step 0's probe_mean (step 0 {s0.get('probe_mean')}, "
            f"best trained step {best['step']} {best.get('probe_mean')}); step 0 kept, nothing exported")


def banded_pick_decision(history, band):
    """The pick math in one place. Returns (winner, tied_steps, reason_code, reason_text).

    Step 0 (the untrained start) always competes and is the floor (council
    lf2-recipe + Neon's plan, 12-11): a trained checkpoint can only win if it is
    eligible (the 15% ungraded rule) and its probe_mean is at or above step 0's.
    The tie band only ranges over those contenders plus step 0, so a checkpoint
    below step 0 can never win through the band; with no such contender step 0
    wins and the run exports nothing (run.sh writes START_WON).
    """
    cands = list(history)
    s0 = next((h for h in cands if h["step"] == STEP0), None)
    trained = [h for h in cands if h["step"] != STEP0]
    if s0 is None or s0.get("probe_mean") is None:
        pool = [h for h in cands if h.get("eligible")] or cands
        top = max(h["probe_mean"] for h in pool)
        tied = [h for h in pool if round(top - h["probe_mean"], 4) < band]
        win = max(tied, key=_key)
        if win["step"] == STEP0:
            return (win, sorted(h["step"] for h in tied), "no_step0_score",
                    "step 0 has no probe score; the tie band ranged over the scored checkpoints; nothing exported")
        return win, sorted(h["step"] for h in tied), "trained_won", "picked best eligible checkpoint"
    contenders = [h for h in trained if h.get("eligible")
                  and h.get("probe_mean") is not None and h["probe_mean"] >= s0["probe_mean"]]
    if not contenders:
        code, text = _no_contender_reason(s0, trained)
        return s0, [s0["step"]], code, text
    pool = contenders + [s0]
    top = max(h["probe_mean"] for h in pool)
    tied = [h for h in pool if round(top - h["probe_mean"], 4) < band]
    win = max(tied, key=_key)
    if win["step"] == STEP0:
        best_tied = max((h for h in tied if h["step"] != STEP0), key=_key)
        return (win, sorted(h["step"] for h in tied), "tie_preferred",
                f"step 0 won the {band} tie-break within the band (tied steps "
                f"{sorted(h['step'] for h in tied)}; step 0 probe_mean {s0.get('probe_mean')} family_mean "
                f"{s0.get('family_mean')} vs best tied step {best_tied['step']} probe_mean "
                f"{best_tied.get('probe_mean')} family_mean {best_tied.get('family_mean')}); nothing exported")
    return win, sorted(h["step"] for h in tied), "trained_won", "picked best eligible checkpoint"


def start_won_reason(history, band):
    """(code, text) for a run whose pick is step 0 (nothing is exported)."""
    win, _tied, code, text = banded_pick_decision(history, band)
    if win["step"] != STEP0:
        return "trained_won", "picked best eligible checkpoint"
    return code, text


def history_from_log(path):
    """(history, checkpoint_picks): the select_score records the pick math reads, and the
    checkpoint_pick events, both in file order, from a run's log.jsonl."""
    history, picks = [], []
    for line in Path(path).read_text(encoding="utf8").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            e = json.loads(line)
        except ValueError:
            continue
        if e.get("event") == "select_score" and "step" in e:
            history.append({k: e.get(k) for k in _KEY_FIELDS})
        elif e.get("event") == "checkpoint_pick":
            picks.append(e)
    return history, picks


def start_won_marker(log_path, out_path, band=0.05):
    """Write and return the START_WON marker for a run whose pick is step 0 (run.sh calls this).

    The reason comes from the same pick math train.py runs, so the arm's marker and the run's own
    checkpoint_pick log agree. ``band`` is the run's --tie-band (run.sh passes 0.05).
    """
    history, picks = history_from_log(log_path)
    if not history:
        raise SystemExit(f"No select_score events in {log_path}: cannot explain a step-0 pick")
    chosen = next((h for h in history if h["step"] == STEP0), None)
    if chosen is None:
        raise SystemExit(f"No step-0 select_score in {log_path}: nothing to explain")
    code, reason = start_won_reason(history, band)
    note = next((p.get("note") for p in picks if p.get("step") == STEP0), None)
    marker = {
        "step": STEP0,
        "reason_code": code,
        "score": chosen.get("score"),
        "probe_mean": chosen.get("probe_mean"),
        "val_pos_top1": chosen.get("val_pos_top1"),
        "clash": chosen.get("clash"),
        "multifact": chosen.get("multifact"),
        "reason": reason,
        "checkpoint_pick": note,
    }
    Path(out_path).write_text(json.dumps(marker, indent=2), encoding="utf8")
    print(f"START_WON step 0 kept the pick: {reason} "
          f"(score={marker['score']} probe_mean={marker['probe_mean']} val_pos_top1={marker['val_pos_top1']})")
    return marker


if __name__ == "__main__":
    import sys
    if len(sys.argv) < 3:
        raise SystemExit("usage: python -I pick_reason.py <log.jsonl> <START_WON out> [band]")
    start_won_marker(sys.argv[1], sys.argv[2], float(sys.argv[3]) if len(sys.argv) > 3 else 0.05)
