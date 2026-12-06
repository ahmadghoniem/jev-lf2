"""python -I r4/select_flips.py <build dir>"""
import json, sys
from collections import Counter, defaultdict
from pathlib import Path

# louis_armour_hp (really Louis's transform below 150 HP) and sonata_lift left on 12-05: one fighter's rule each, taught
# by Fact School's louis_transform and lift_no_flip (the owner: "i want that gone and only noted in the fact school").
KEEP = ["mp_unaffordable_special", "ball_overlap_miss", "flip_air_invulnerable",
        "unblockable_incoming", "our_guard_broken", "icicle_on_frozen",
        "incoming_piercing_vs_our_normal", "normal_ball_into_reflecting_strike"]
STATE_ONLY_ONLY = set()
ENGINE_VERIFIED = {"icicle_on_frozen", "normal_ball_into_reflecting_strike"}
MIN_DEV = 40
D = Path(sys.argv[1])


def kind(pr):
    return "text_also" if any(d.split(".")[0] in ("options", "instructions") for d in pr.get("diff", [])) else "state_only"


report, bad = {}, []
for split in ("train", "dev"):
    rows = [json.loads(l) for l in open(D / f"flips-{split}-all.jsonl", encoding="utf8") if l.strip()]
    keep, retired = [], []
    for r in rows:
        fam = r.get("family")
        if (fam in KEEP and not (fam in STATE_ONLY_ONLY and kind(r) == "text_also")
                and (fam not in ENGINE_VERIFIED or r.get("verification") == "frame_simulator")):
            keep.append(r)
        else:
            retired.append(r)
    for name, rs in ((f"flips-{split}-all.jsonl", keep), (f"flips-{split}-retired.jsonl", retired)):
        with open(D / name, "w", encoding="utf8", newline="\n") as f:
            f.writelines(json.dumps(r, ensure_ascii=False) + "\n" for r in rs)
    by = defaultdict(Counter)
    for r in keep:
        by[r["family"]][kind(r)] += 1
    report[split] = {fam: dict(by[fam]) for fam in KEEP}
    report[f"{split}_retired"] = dict(Counter(r.get("family") for r in retired))
for fam in KEEP:
    if fam in STATE_ONLY_ONLY:
        continue
    if not sum(report["train"][fam].values()) or not sum(report["dev"][fam].values()):
        bad.append(f"{fam}: no pairs (train {report['train'][fam]}, dev {report['dev'][fam]})")
report["short_of_state_only_dev"] = {fam: report["dev"][fam].get("state_only", 0) for fam in KEEP
                                     if report["dev"][fam].get("state_only", 0) < MIN_DEV}
report["missing"] = bad
(D / "flip-families.json").write_text(json.dumps(report, indent=1), encoding="utf8")
print(json.dumps(report, indent=1))
sys.exit(1 if bad else 0)
