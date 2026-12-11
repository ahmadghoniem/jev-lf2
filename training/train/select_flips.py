"""python -I train/select_flips.py <build dir>"""
import json, sys
from collections import Counter, defaultdict
from pathlib import Path

# louis_armour_hp (really Louis's transform below 150 HP) and sonata_lift left on 12-05: one fighter's rule each, taught
# by Fact School's louis_transform and lift_no_flip (the owner: "i want that gone and only noted in the fact school").
# flip_air_invulnerable retired on 12-06: round 3's live-menu hide (08afc6d) removes attacks against flipping enemies,
# the same reason downed_enemy_hittable left (LEDGER).
# paid_cancel_vs_free_defence added on 12-06 (owner ruling 3b: free defence beats a pure paid cancel when reflex handles it).
# Step 7 (lf2-r9 build list): the three rebuilt families rejoin (ice_ball_converts_ours with real Freeze casts only,
# reflect_special_vs_strong_ball with foe-owned contact-checked balls, burning_enemy_melee contact-checked), plus the
# new real-moment families: falling_enemy_weak, falling_enemy_late, lying_filter_off, room_no_room, flip_up_edge.
# downed_enemy_hittable is retired from the builders (owner ruling: the live menu never offers those options).
# incoming_piercing_vs_our_normal is rebuilt on real John-owned balls (owner 12-05; lf2-r9 step 7).
# A family with no pairs in either split is dropped from that build, not a failure (12-11): the builders refuse to fake
# moments, and the game rarely produces some (ice, reflect, piercing, late hit). One empty split still fails the build.
KEEP = ["mp_unaffordable_special", "ball_overlap_miss",
        "unblockable_incoming", "our_guard_broken", "icicle_on_frozen",
        "incoming_piercing_vs_our_normal", "normal_ball_into_reflecting_strike",
        "paid_cancel_vs_free_defence",
        "ice_ball_converts_ours", "reflect_special_vs_strong_ball", "burning_enemy_melee",
        "falling_enemy_weak", "falling_enemy_late",
        "lying_filter_off", "room_no_room", "flip_up_edge"]
STATE_ONLY_ONLY = set()
ENGINE_VERIFIED = {"icicle_on_frozen", "normal_ball_into_reflecting_strike", "paid_cancel_vs_free_defence",
                     "ice_ball_converts_ours", "reflect_special_vs_strong_ball", "burning_enemy_melee",
                     "incoming_piercing_vs_our_normal", "falling_enemy_weak", "falling_enemy_late"}
VERIFIED_MARKERS = {"frame_simulator", "reflex_and_meet"}
MIN_DEV = 40
D = Path(sys.argv[1])


def kind(pr):
    return "text_also" if any(d.split(".")[0] in ("options", "instructions") for d in pr.get("diff", [])) else "state_only"


report, bad, dropped = {}, [], []
for split in ("train", "dev"):
    rows = [json.loads(l) for l in open(D / f"flips-{split}-all.jsonl", encoding="utf8") if l.strip()]
    keep, retired = [], []
    for r in rows:
        fam = r.get("family")
        if (fam in KEEP and not (fam in STATE_ONLY_ONLY and kind(r) == "text_also")
                and (fam not in ENGINE_VERIFIED or r.get("verification") in VERIFIED_MARKERS)):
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
    n_train, n_dev = sum(report["train"][fam].values()), sum(report["dev"][fam].values())
    if not n_train and not n_dev:
        dropped.append(fam)
    elif not n_train or not n_dev:
        bad.append(f"{fam}: no pairs in one split (train {report['train'][fam]}, dev {report['dev'][fam]})")
report["short_of_state_only_dev"] = {fam: report["dev"][fam].get("state_only", 0) for fam in KEEP
                                     if fam not in dropped and report["dev"][fam].get("state_only", 0) < MIN_DEV}
report["dropped_empty"] = dropped
report["missing"] = bad
(D / "flip-families.json").write_text(json.dumps(report, indent=1), encoding="utf8")
print(json.dumps(report, indent=1))
sys.exit(1 if bad else 0)
