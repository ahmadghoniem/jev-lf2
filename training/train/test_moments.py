"""python -I train/test_moments.py: the structured source-moment extraction
(train/moments.py) and the two rules that rest on it -- select_flips.py's
one-pair-per-moment dedupe, and check-data.py's independent postcondition that
the all/retired split really is a partition of each pair's moments.

Runs a synthetic flips fixture in a temporary directory (never a build dir):
select_flips.py and check-data.py both take a build dir argument, so a copy of
just the flips files drives them without touching any real build."""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

TRAIN = Path(__file__).resolve().parent
REPO = TRAIN.parents[1]
sys.path.insert(0, str(TRAIN))
import moments

RUN = "2026-12-02T02-48-36"
OTHER = "2026-12-05T09-01-30"


def pair(family, pid, **kw):
    row = {"family": family, "id": pid, "run": pid.split("/")[0], "names": {"me": "Freeze", "threats": ["Louis"]},
           "ruled_out": ["x"], "bad_side": "B", "why": "", "diff": [], "A": {}, "B": {}}
    row.update(kw)
    return row


# --- id, both formats -------------------------------------------------------
assert moments.claimed_moments(pair("our_guard_broken", f"{RUN}/137")) == {(RUN, 137)}
assert moments.claimed_moments(pair("flip_up_edge", f"flip_up_edge:{RUN}:744")) == {(RUN, 744)}

# --- evidence A / B / base structural run+tick, at any depth -----------------
row = pair("ice_ball_converts_ours", f"{RUN}/198", evidence={
    "A": {"run": OTHER, "tick": 1248, "ball": {"id": 206}},
    "B": {"run": RUN, "tick": 198},
})
assert moments.claimed_moments(row) == {(RUN, 198), (OTHER, 1248)}
# base is claimed like A/B (grab_after_recovery), and a deeper {run, tick} too.
row = pair("grab_after_recovery", f"{RUN}/404", evidence={
    "base": {"run": OTHER, "tick": 1}, "A": {"gap": 3}, "B": {"gap": 9},
    "nested": {"list": [{"run": "2026-11-01T00:00:00", "tick": 7}]}})
assert moments.claimed_moments(row) == {(RUN, 404), (OTHER, 1), ("2026-11-01T00:00:00", 7)}

# --- a_tick / b_tick name the same run as the evidence, or a different one ---
row = pair("melee_out_of_reach", f"{RUN}/1192", evidence={
    "run": RUN, "a_tick": 918, "b_tick": 1192, "foe": "Davis"},
    value_receipts={"works": f"{RUN}/918", "fails": f"{RUN}/1192"})
assert moments.claimed_moments(row) == {(RUN, 918), (RUN, 1192)}

# --- explicit donor_run / donor_tick (chaser_vs_melee) ----------------------
row = pair("chaser_vs_melee", f"{RUN}/5", evidence={
    "donor_run": OTHER, "donor_tick": 37, "gap": 80})
assert moments.claimed_moments(row) == {(RUN, 5), (OTHER, 37)}

# --- non-scalar donor provenance in value_receipts (reflect_special) --------
# The generator's HP donor lives in value_receipts; the opposite board's moment
# is claimed too, so both boards count.
row = pair("reflect_special_vs_strong_ball", f"{RUN}/110", evidence={
    "A": {"run": RUN, "tick": 110}, "B": {"run": "2026-12-12T03-12-04", "tick": 1640}})
assert moments.claimed_moments(row) == {(RUN, 110), ("2026-12-12T03-12-04", 1640)}

# --- donor provenance only in `why` (ice_ball_converts_ours, incoming_*) ----
row = pair("ice_ball_converts_ours", f"{RUN}/198",
           why=f"Real inbound foe Freeze's freeze ball 209 at 210 (B); same geometry with real foe "
               f"Woody's woody_ball 206 from {OTHER}/1248 (A).",
           evidence={"A": {"run": OTHER, "tick": 1248}, "B": {"run": RUN, "tick": 198}})
assert (OTHER, 1248) in moments.claimed_moments(row)
assert moments.claimed_moments(row) == {(RUN, 198), (OTHER, 1248)}

# --- scalar donors are exempt, but never the main board ---------------------
for fam, why in (("mp_unaffordable_special", f"observed at {OTHER}/933, < 200 MP cost"),
                 ("explosion_low_hp", f"at HP 7 observed here; at observed HP 123 (A, from {OTHER}/1417) it can"),
                 ("heal_full_hp", f"at HP 251 (observed at {OTHER}/363)"),
                 ("louis_armour_hp", f"at observed 136 HP in B (from {OTHER}/2696)")):
    row = pair(fam, f"{RUN}/621", diff=["state.me.mp" if fam == "mp_unaffordable_special" else "state.me.hp"],
               why=why, value_receipts={"fails": f"{RUN}/621", "works": f"{OTHER}/933"})
    got = moments.claimed_moments(row)
    assert got == {(RUN, 621)}, (fam, got)
# explosion's HP-derived run length keeps the scalar exemption (no blind len==1).
row = pair("explosion_low_hp", f"{RUN}/1531",
           diff=["state.me.hp", "options.special_fire_run", "options.special_inferno"],
           why=f"at observed HP 123 (A, from {OTHER}/1417) it can",
           value_receipts={"fails": f"{RUN}/1531", "works": f"{OTHER}/1417"})
assert moments.claimed_moments(row) == {(RUN, 1531)}
# A non-scalar diff on a scalar-name family is NOT exempt: its donor text is
# kept (no blind len(diff)==1), and the id/evidence still claim the main board.
row = pair("louis_armour_hp", f"{RUN}/2696", diff=["state.me.hp", "state.me.armour"],
           why=f"at observed 136 HP in B (from {OTHER}/2696)",
           evidence={"B": {"run": RUN, "tick": 2696}, "A": {"run": OTHER, "tick": 2057}})
assert moments.claimed_moments(row) == {(RUN, 2696), (OTHER, 2057), (OTHER, 2696)}
# A donor named in `why` is retained even when the family is scalar: the main
# board claim never disappears (owner: "retain main board claim even if donor
# text appears in why"). Here the exempt scalar text is dropped but the id is
# still claimed, so the pair can never silently vanish from dedupe.
row = pair("mp_unaffordable_special", f"{RUN}/621", diff=["state.me.mp"],
           why=f"observed at {OTHER}/933", value_receipts={"fails": f"{OTHER}/933"})
assert moments.claimed_moments(row) == {(RUN, 621)}
# The exemption is family-scoped: the same row shape on a non-scalar family
# keeps its donor.
row = pair("melee_out_of_reach", f"{RUN}/621", diff=["state.me.mp"],
           why=f"observed at {OTHER}/933")
assert moments.claimed_moments(row) == {(RUN, 621), (OTHER, 933)}
# A disguised scalar donor is not exempt: a `why` naming a *different* run than
# the evidence is still a separate claim.
row = pair("heal_full_hp", f"{RUN}/363", diff=["state.me.hp"],
           evidence={"run": RUN, "a_tick": 169}, why=f"observed at {OTHER}/363")
assert moments.claimed_moments(row) == {(RUN, 363), (RUN, 169)}


# --- select_flips.py: one pair per moment, both boards, strict object donors -
def write_build(root):
    (root / "split.json").write_text("{}", encoding="utf8")
    # Train: flip_up_edge and thrown_fall (both counterpart families, both
    # present in train and dev so their gate passes) share moment (RUN,1081) via
    # their evidence A boards; the fewest-pairs tie then KEEP order keeps
    # flip_up_edge and retires the thrown_fall pair. A third pair on a distinct
    # moment stays.
    train = [
        pair("flip_up_edge", f"flip_up_edge:{RUN}:744", evidence={"A": {"run": RUN, "tick": 1081},
                                                                   "B": {"run": RUN, "tick": 744}},
             verification="saved_ticks"),
        pair("thrown_fall", f"thrown_fall:{OTHER}:250", evidence={"A": {"run": RUN, "tick": 1081},
                                                                  "B": {"run": OTHER, "tick": 250}}),
        pair("unblockable_incoming", "2026-10-10T00-00-00/50"),
    ]
    dev = [pair("unblockable_incoming", "2026-10-10T00-00-00/51"),
           pair("flip_up_edge", f"flip_up_edge:{RUN}:744"),
           pair("thrown_fall", f"thrown_fall:{OTHER}:250")]
    for split, rows in (("train", train), ("dev", dev)):
        (root / f"flips-{split}-all.jsonl").write_text(
            "".join(json.dumps(r) + "\n" for r in rows), encoding="utf8")
    return root


with tempfile.TemporaryDirectory() as td:
    root = write_build(Path(td))
    # The rule-8 gate fails the build (exit 1) for the KEEP families with no
    # train/dev pairs in this fixture; that is expected and does not stop the
    # dedupe from writing the all/retired files.
    subprocess.run([sys.executable, "-I", str(TRAIN / "select_flips.py"), str(root)],
                   capture_output=True, text=True)
    kept = [json.loads(l) for l in (root / "flips-train-all.jsonl").read_text(encoding="utf8").splitlines()]
    retired = [json.loads(l) for l in (root / "flips-train-retired.jsonl").read_text(encoding="utf8").splitlines()]
    loss = [r for r in retired if "duplicate source moment" in r.get("retired_why", "")]
    assert loss, "a pair sharing evidence moment %s/%d must retire" % (RUN, 1081)
    kept_keys = {(r["family"], r["id"]) for r in kept}
    # The shared (RUN,1081) is claimed by the train flip_up_edge and thrown_fall
    # pairs; the fewest-pairs tie (both tied at 1) then KEEP order keeps
    # flip_up_edge and retires the thrown_fall pair.
    assert ("flip_up_edge", f"flip_up_edge:{RUN}:744") in kept_keys
    assert ("thrown_fall", f"thrown_fall:{OTHER}:250") not in kept_keys
    # No two kept pairs may share a moment.
    seen = {}
    for r in kept:
        for m in moments.claimed_moments(r):
            assert m not in seen, f"kept collision on {m}: {seen[m]} vs {r['family']}"
            seen[m] = r["family"]
    print("select_flips dedupe: ok")

    # --- our_piercing_vs_breaker: piercing-swallowed, never breaker_trade ---
    good = {"meet_ours": "goes_on", "meet_theirs": "stops"}
    swallow = {"meet_ours": "stops", "meet_theirs": "goes_on"}
    trade = {"meet_ours": "stops", "meet_theirs": "stops"}
    assert moments.piercing_swallowed(
        {"evidence": {"A": {"meet": {"shoot": good}}, "B": {"meet": {"shoot": swallow}}}})
    assert not moments.piercing_swallowed(
        {"evidence": {"A": {"meet": {"shoot": good}}, "B": {"meet": {"shoot": trade}}}})
    assert not moments.piercing_swallowed(
        {"evidence": {"A": {"meet": {"shoot": trade}}, "B": {"meet": {"shoot": swallow}}}})
    assert not moments.piercing_swallowed({"evidence": {
        "A": {"meet": {"pierce": good}}, "B": {"meet": {"other": swallow}}}})
    assert not moments.piercing_swallowed({"evidence": {"A": {}, "B": {"meet": {"shoot": swallow}}}})
    assert not moments.piercing_swallowed({"evidence": {"B": {"meet": {"shoot": swallow}}}})
    assert not moments.piercing_swallowed({})
    print("piercing-swallowed guard: ok")

    # --- check-data.py: the independent postcondition -----------------------
    bad_dir = Path(td) / "bad"
    bad_dir.mkdir()
    (bad_dir / "split.json").write_text("{}", encoding="utf8")
    def sides(hp):
        return {"A": {"state": {"me": {"name": "Freeze", "hp": f"{hp} of 500"}}, "options": {"defend": "x"}},
                "B": {"state": {"me": {"name": "Freeze", "hp": f"{hp + 1} of 500"}}, "options": {"defend": "x"}}}
    collide = [pair("unblockable_incoming", f"{RUN}/10", evidence={"A": {"run": RUN, "tick": 11}},
                    ruled_out=["defend"], **sides(100)),
               pair("our_guard_broken", f"{RUN}/12", evidence={"A": {"run": RUN, "tick": 11}},
                    ruled_out=["defend"], **sides(200))]
    (bad_dir / "flips-train-all.jsonl").write_text(
        "".join(json.dumps(r) + "\n" for r in collide), encoding="utf8")
    (bad_dir / "flips-dev-all.jsonl").write_text("", encoding="utf8")
    res = subprocess.run([sys.executable, "-I", str(REPO / "training" / "scripts" / "check-data.py"),
                          str(bad_dir)], capture_output=True, text=True)
    assert res.returncode == 1, res.stdout + res.stderr
    assert "kept pairs share a source moment" in res.stdout, res.stdout
    print("check-data postcondition: ok")

print("moment checks: ok")
