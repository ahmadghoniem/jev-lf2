"""D3 (housekeeping-1202.md; the owner, 12-02: flips only where a move cannot work): keeps the can't-work flip families in
flips-train-all.jsonl and flips-dev-all.jsonl of a build folder, moves the rest to flips-*-retired.jsonl (their clash
content goes to the consequence head, D6), and reports per family the state-only and text-also pairs (a text-also pair
can be passed by reading the menu, so the gate counts state-only dev pairs). Exit 1 when a kept family has no pairs; a
family under MIN_DEV state-only dev pairs is reported as short (it stays out of the flip gate until it has them).
  python -I r4/select_flips.py <build dir>
"""
import json, sys
from collections import Counter, defaultdict
from pathlib import Path

KEEP = ["mp_unaffordable_special", "louis_armour_hp", "flute_lift", "ball_overlap_miss", "flip_air_invulnerable",
        "unblockable_incoming", "our_guard_broken", "downed_enemy_hittable", "icicle_on_frozen"]
# Kept only once their pairs change the state alone (D3): the text-also pairs of these two are dropped.
STATE_ONLY_ONLY = {"downed_enemy_hittable", "icicle_on_frozen"}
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
        if fam in KEEP and not (fam in STATE_ONLY_ONLY and kind(r) == "text_also"):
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
        continue  # in only once they have state-only pairs; none yet is not an error, it is out
    if not sum(report["train"][fam].values()) or not sum(report["dev"][fam].values()):
        bad.append(f"{fam}: no pairs (train {report['train'][fam]}, dev {report['dev'][fam]})")
report["short_of_state_only_dev"] = {fam: report["dev"][fam].get("state_only", 0) for fam in KEEP
                                     if report["dev"][fam].get("state_only", 0) < MIN_DEV}
report["missing"] = bad
(D / "flip-families.json").write_text(json.dumps(report, indent=1), encoding="utf8")
print(json.dumps(report, indent=1))
sys.exit(1 if bad else 0)
