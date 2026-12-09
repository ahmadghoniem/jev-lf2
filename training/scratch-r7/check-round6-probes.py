"""Regression checks for Neon round 2 (round6-build probes, Q2/Q3/Q7/Q11/Q34/Q35/Q37/Q40, Fact School, mirrors)."""
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

D = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("C:/LF2-Remastered/jev-harness/training/scratch-r7/round6-build")
rep = json.loads((D / "probes-d9-report.json").read_text(encoding="utf8"))
iq = json.loads((D / "inspect-q.json").read_text(encoding="utf8"))

# 1. Probe report checks: F1, field_between_behind_mp, mean_ungraded, mirror_match drop reason, parity
assert rep["rule_coverage"]["F1"]["rows"] > 0, f"Expected F1 > 0, got {rep['rule_coverage']['F1']}"
assert rep["counts"]["multifact"]["by_scenario"].get("field_between_behind_mp", 0) > 0, "Expected field_between_behind_mp > 0"
assert rep["counts"]["clash"]["mean_ungraded"] < 4.5, f"clash mean_ungraded too high: {rep['counts']['clash']['mean_ungraded']}"
assert rep["counts"]["multifact"]["mean_ungraded"] < 3.5, f"multifact mean_ungraded too high: {rep['counts']['multifact']['mean_ungraded']}"
assert any("mirror_match" in v for v in rep["drop_reasons"].values()), "Expected mirror_match drop reason"
assert rep["render_parity"]["compared"] > 0 and not rep["render_parity"]["mismatches"], "Render parity failed"

# 2. Q2, Q34, Q35 danger checks
for lbl, rid in (("Q2", "2026-10-30T21-20-45/682"), ("Q34", "2026-11-25T23-42-18/279")):
    assert rid in iq, f"{lbl} missing from inspect-q.json"
    danger = iq[rid]["state"]["danger"]
    assert any(d.get("what") == "a normal ball" and d.get("distance", 0) > 200 for d in danger), f"{lbl} missing far Firen ball: {danger}"
    assert iq[rid]["verdicts"]["defend"]["value"] == "pass", f"{lbl} defend should pass"

q35 = iq["2026-11-25T23-42-18/1015"]
assert not any(d.get("what") == "arrow" for d in q35["state"]["danger"]), f"Q35 still has spent arrow: {q35['state']['danger']}"
assert any(d.get("what") == "a normal ball" and d.get("distance", 0) > 200 for d in q35["state"]["danger"]), f"Q35 missing far Firen ball: {q35['state']['danger']}"

# 3. Q3: Firen vs John forming field (d=212) — close_distance stops at 150 (pass), close_in hits field (fail F3),
#    special_ball1 fails with engine F1 + policy, special_flame stops at 173 & passes through field (pass),
#    run_out/roll_away/jump_up pass (not ungraded)
q3 = iq["2026-10-30T21-25-49/135"]
assert q3["state"]["threats"][0]["move"] == "casts a force field", f"Q3 move mismatch: {q3['state']['threats'][0].get('move')}"
assert q3["verdicts"]["close_distance"]["value"] == "pass", f"Q3 close_distance should pass: {q3['verdicts']['close_distance']}"
assert q3["verdicts"]["close_in"]["value"] == "fail" and "F3" in (q3["verdicts"]["close_in"].get("rules") or []), f"Q3 close_in: {q3['verdicts']['close_in']}"
assert q3["verdicts"]["special_ball1"]["value"] == "fail" and q3["verdicts"]["special_ball1"].get("policy") == "owner_field_shot", f"Q3 ball1: {q3['verdicts']['special_ball1']}"
assert "F1" in (q3["verdicts"]["special_ball1"].get("rules") or []), f"Q3 ball1 missing F1: {q3['verdicts']['special_ball1']}"
assert q3["verdicts"]["special_flame"]["value"] == "pass", f"Q3 flame should pass: {q3['verdicts']['special_flame']}"
assert q3["verdicts"]["special_burn_run"]["value"] == "fail", f"Q3 burn_run should fail into field: {q3['verdicts']['special_burn_run']}"
for opt in ("run_out", "roll_away", "jump_up"):
    assert q3["verdicts"][opt]["value"] == "pass", f"Q3 {opt} should pass: {q3['verdicts'][opt]}"

# 4. Q7 & Q11: forming-field shots fail under policy, close_distance passes, close_in fails F3, away/jump not ungraded
for lbl, rid in (("Q7", "2026-10-30T23-50-16/103"), ("Q11", "2026-10-31T14-49-43/1249")):
    q = iq[rid]
    v = q["verdicts"]
    assert v["special_ball1"]["value"] == "fail" and v["special_ball1"]["reason"] == "field_shot_policy", f"{lbl} ball1: {v['special_ball1']}"
    assert v["close_distance"]["value"] == "pass", f"{lbl} close_distance: {v['close_distance']}"
    assert v["close_in"]["value"] == "fail" and "F3" in (v["close_in"].get("rules") or []), f"{lbl} close_in: {v['close_in']}"
    for opt in ("run_out", "roll_away", "jump_up", "jump_over"):
        assert v[opt]["value"] != "ungraded", f"{lbl} {opt} should not be ungraded: {v[opt]}"

# 5. Q37: Davis vs John standing field — ball1 fails with F1 + policy, walk-ins that reach field fail F3
q37 = iq["2026-11-04T20-10-35/910/field_between_behind_mp"]
assert q37["verdicts"]["special_ball1"]["value"] == "fail" and q37["verdicts"]["special_ball1"]["reason"] == "static_stops_attack", f"Q37 ball1: {q37['verdicts']['special_ball1']}"
assert "F1" in (q37["verdicts"]["special_ball1"].get("rules") or []) and q37["verdicts"]["special_ball1"].get("policy") == "owner_field_shot", f"Q37 ball1 rules/policy: {q37['verdicts']['special_ball1']}"
assert q37["verdicts"]["close_in"]["value"] == "fail" and "F3" in (q37["verdicts"]["close_in"].get("rules") or []), f"Q37 close_in: {q37['verdicts']['close_in']}"

# 6. Q40: Rudolf (ranged basic attack) vs John standing field — walk-ins reaching field fail F3, away/jump_up pass
q40 = iq["2026-11-05T00-42-40/281/field_between_behind_mp"]
for opt in ("close_distance", "close_in", "run_in"):
    assert q40["verdicts"][opt]["value"] == "fail" and "F3" in (q40["verdicts"][opt].get("rules") or []), f"Q40 {opt}: {q40['verdicts'][opt]}"
for opt in ("run_out", "roll_away", "jump_up"):
    assert q40["verdicts"][opt]["value"] == "pass", f"Q40 {opt}: {q40['verdicts'][opt]}"

# 6b. F2 engine proof on Henry blastpush vs standing John field (preserves F2 + static_stops_attack + policy)
hf2 = iq["2026-11-01T21-06-59/794/field_between_behind_mp"]
bp = hf2["verdicts"]["special_blastpush"]
assert bp["value"] == "fail" and bp["reason"] == "static_stops_attack", f"Henry F2 blastpush: {bp}"
assert "F2" in (bp.get("rules") or []) and bp.get("policy") == "owner_field_shot", f"Henry F2 rules/policy: {bp}"

# 7. Fact School: 0 tautological recall_from_look rows and 0 mirrors
fs_rows = [json.loads(l) for l in (D / "factschool.jsonl").open(encoding="utf8") if l.strip()]
rfl = [r for r in fs_rows if r.get("kind") == "recall_from_look"]
assert len(rfl) > 0, "Expected recall_from_look rows"
for r in rfl:
    q = next(iter(r["questions"].values()))
    ans = next(iter(q["target"].keys())).replace("_", " ").lower()
    inst = q["instructions"].lower()
    assert f'"{ans}"' not in inst and "is called " not in inst, f"Tautological recall_from_look: {q['instructions']} -> {ans}"

# 8. check-data.py fails on injected mirror row
with tempfile.TemporaryDirectory() as td:
    tmp = Path(td)
    shutil.copy(D / "split.json", tmp / "split.json")
    first = json.loads((D / "train.jsonl").open(encoding="utf8").readline())
    first["state"]["threats"][0]["name"] = first["state"]["me"]["name"]
    first["run"] = "synthetic-mirror-run"
    (tmp / "train.jsonl").write_text(json.dumps(first) + "\n", encoding="utf8")
    p = subprocess.run(["python", "-I", "C:/LF2-Remastered/jev-harness/training/scripts/check-data.py", str(tmp)],
                       capture_output=True, text=True)
    assert p.returncode == 1 and "mirror match" in p.stdout, f"check-data did not reject mirror: {p.returncode} {p.stdout}"

print(f"round6 regressions: ok (F1={rep['rule_coverage']['F1']['rows']}, F2={rep['rule_coverage']['F2']['rows']}, "
      f"clash_mu={rep['counts']['clash']['mean_ungraded']:.3f}, multi_mu={rep['counts']['multifact']['mean_ungraded']:.3f}, "
      f"recall_from_look={len(rfl)} non-tautological)")
