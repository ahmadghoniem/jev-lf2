"""python -I train/select_flips.py <build dir>: keep one pair per family (AGENTS.md rule 8
 gate) and one pair per source moment across families (council lf2-final-review
 round 6, Neon item 1 / Sol 'Source moments repeat')."""
import json, re, sys
from collections import Counter, defaultdict
from pathlib import Path

# louis_armour_hp (really Louis's transform below 150 HP) and sonata_lift left on 12-05: one fighter's rule each, taught
# by Fact School's louis_transform and lift_no_flip (the owner: "i want that gone and only noted in the fact school").
# flip_air_invulnerable retired on 12-06: round 3's live-menu hide (08afc6d) removes attacks against flipping enemies,
# the same reason downed_enemy_hittable left (LEDGER).
# paid_cancel_vs_free_defence left on 12-06 then dropped on 12-11 (see DROPPED_BY_RULING).
# Step 7 (lf2-r9 build list): the three rebuilt families rejoin (ice_ball_converts_ours with real Freeze casts only,
# reflect_special_vs_strong_ball with foe-owned contact-checked balls, burning_enemy_melee contact-checked), plus the
# new real-moment families: falling_enemy_weak, falling_enemy_late, lying_filter_off, room_no_room, flip_up_edge.
# downed_enemy_hittable is retired from the builders (owner ruling: the live menu never offers those options).
# incoming_piercing_vs_our_normal is rebuilt on real John-owned balls (owner 12-05; lf2-r9 step 7).
# flip_up_edge is removed from KEEP on 12-11: each pair rules out only flip_up (bad_side B) with stay_down
# kept, so the push-down loss teaches "never flip up" everywhere instead of the edge case it names.
# The 12-11 "dropped_empty" allowance is undone on 12-11 (owner: "we need to bullet proof ourselves"): a KEEP
# family with zero pairs in train or in dev fails the build, no matter how rarely the game produces the moment.
# The six knowledge families join KEEP on 12-11 (their builder proves each pair by px.js/engine receipts); the
# three it also builds (helpless_attack, block_from_behind, chaser_vs_melee) stay out.
# DROPPED_BY_RULING (owner rulings 12-11 afternoon): three families leave KEEP with
# their builder code kept building into the retired files, so they are visibly
# dropped, not silently missing. The brief also keeps room_no_room alive only
# after roll_away is taken out of its ruled-out list (owner: live rolls never
# end where we would need them to).
DROPPED_BY_RULING = {
    "paid_cancel_vs_free_defence": "12-11: owner drops the family (paid cancels are Fact School knowledge, not flips)",
    "burning_enemy_melee": "12-11: owner drops the family (covers Inferno and ground fire we step out of and get punished anyway)",
    "falling_enemy_weak": "12-11: juggling-burning-enemy Inferno/ground-fire cases dropped by the owner (same ruling as burning)",
    "room_no_room": "12-12: owner drops the wall-retreat family (honest yield 0 train / 0 dev; the menu keeps its room text)",
    "field_cast_too_late": "12-12: owner drops it from Fact School and the pairs ('agreed drop it ... a very narrow edge case')",
}
# NO_HONEST_PAIRS (12-12 build data-t6, after 131 harvest games): built honestly, they yield no train or no dev pairs.
# Their Fact School facts stay; the owner decides whether the consistency rule drops the facts too.
NO_HONEST_PAIRS = {
    "our_piercing_vs_breaker": "0 train / 0 dev: our piercing ball never met an enemy ball-breaker in a provable spot",
    "ball_into_ice_column": "0 / 0: no provable shot into an ice column",
    "thrown_weapon_vs_strong_ball": "0 / 0 (was 2 / 1 before the cast-position grading)",
    "thrown_weapon_into_strike": "0 / 0: throw options and a live strike rarely coincide",
    "shot_into_fire_run": "6 train / 0 dev",
    "reflect_special_vs_strong_ball": "4 train / 0 dev",
}
# PENDING_REDESIGN (owner 12-11): kept out of KEEP until their builders prove
# the B side with the frame simulator; the builder code stays untouched.
PENDING_REDESIGN = {
    "field_punishes_walk_in": "12-11: B side (John may step out and chase) is harness steering, not the game; needs frame-simulator proof",
    "invisible_filter_off": "12-11: needs frame-simulator proof of the B side",
}
KEEP = ["mp_unaffordable_special", "ball_overlap_miss",
        "unblockable_incoming", "our_guard_broken", "icicle_on_frozen",
        "incoming_piercing_vs_our_normal", "normal_ball_into_reflecting_strike",
        "ice_ball_converts_ours",
        "falling_enemy_late",
        "lying_filter_off",
        "explosion_low_hp", "heal_full_hp", "normal_ball_into_fire_run",
        "field_returns_normal_ball",
        # 12-12: the families built 12-11/12 join (owner 12-11 consistency ruling: every lesson in Fact School and the
        # pairs). flip_up_edge returns only with its counterpart thrown_fall (AGENTS.md rule 5).
        "flip_up_edge", "thrown_fall", "grab_after_recovery",
        "field_blocks_shot",
        "ice_into_strong_ball",
        "reflect_strike_vs_strong_ball",
        "juggle_weak_hit", "hold_fifth_punch",
        "run_out_at_edge", "melee_out_of_reach"]
STATE_ONLY_ONLY = set()
# ENGINE_VERIFIED lists only kept families (paid_cancel_vs_free_defence,
# burning_enemy_melee and falling_enemy_weak left with DROPPED_BY_RULING on 12-11).
ENGINE_VERIFIED = {"icicle_on_frozen", "normal_ball_into_reflecting_strike",
                     "ice_ball_converts_ours", "reflect_special_vs_strong_ball",
                     "incoming_piercing_vs_our_normal", "falling_enemy_late"}
VERIFIED_MARKERS = {"frame_simulator", "reflex_and_meet"}
MIN_DEV = 40
D = Path(sys.argv[1])

# Council lf2-final-review round 6 (Neon item 1, Sol "Source moments repeat"):
# normalizing pair ids to game + tick finds 75 extra train and 15 extra dev
# rows shared across families (field_returns_normal_ball and field_blocks_shot
# share 12 train / 2 dev moments; falling_enemy_late and juggle_weak_hit share
# 8 / 1). A pair claims every run/tick it rests on: its id plus any donor or
# opposite-board moment named anywhere in the row (evidence ticks, donor ticks
# in value_receipts, e.g. reach a_tick/b_tick, the knowledge HP donor, the
# edge A/B receipts). Both separators occur in ids (run/tick and family:run:tick).
MOMENT_RE = re.compile(r"(20\d\d-\d\d-\d\dT\d\d-\d\d-\d\d)[/:](\d+)")


def kind(pr):
    return "text_also" if any(d.split(".")[0] in ("options", "instructions") for d in pr.get("diff", [])) else "state_only"


report, bad = {}, []
all_rows = {}
for split in ("train", "dev"):
    with (D / f"flips-{split}-all.jsonl").open(encoding="utf8") as lines:
        all_rows[split] = [json.loads(line) for line in lines if line.strip()]
flip_counterparts = {"flip_up_edge", "thrown_fall"}
counterpart_counts = {}
for split, rows in all_rows.items():
    counts = Counter(r.get("family") for r in rows)
    counterpart_counts[split] = {family: counts[family] for family in sorted(flip_counterparts)}
counterparts_ready = all(all(counts.values()) for counts in counterpart_counts.values())
for split, rows in all_rows.items():
    keep, retired = [], []
    seen = set()
    for r in rows:
        fam = r.get("family")
        # Two builders make incoming_piercing_vs_our_normal (projectiles: John's balls; reverse-balls: every piercing
        # owner, Henry's super arrow included): one pair per family and moment id, the first builder's.
        if (fam, r.get("id")) in seen:
            retired.append({**r, "retired_why": "duplicate family and moment id"})
            continue
        seen.add((fam, r.get("id")))
        if fam in flip_counterparts and not counterparts_ready:
            retired.append({**r, "retired_why": "edge flip and thrown fall both need train and dev pairs"})
            continue
        if (fam in KEEP and not (fam in STATE_ONLY_ONLY and kind(r) == "text_also")
                and (fam not in ENGINE_VERIFIED or r.get("verification") in VERIFIED_MARKERS)):
            keep.append(r)
        else:
            retired.append(r)
    # One pair per source moment across all families and both boards. Ties
    # break deterministically: the family with fewer pairs in this split wins
    # (so dedupe can never zero a small family like dev field_blocks_shot),
    # then KEEP order, then id. Losers retire with the keeper named (rule 8:
    # nothing disappears silently). Input order is restored afterwards, so the
    # file layout does not depend on the priority order. Within-family
    # distinctness is enforced by each builder's tick gaps and selectDiverse;
    # reach is covered here, not in build-flips-reach.mjs.
    counts = Counter(r.get("family") for r in keep)
    survivors = set()
    claimed = {}
    lost = Counter()
    for r in sorted(keep, key=lambda r: (counts[r.get("family")], KEEP.index(r.get("family")) if r.get("family") in KEEP else len(KEEP), r.get("id", ""))):
        ms = set(MOMENT_RE.findall(json.dumps(r, ensure_ascii=False)))
        clash = sorted(set(ms) & set(claimed))
        if clash:
            m = clash[0]
            retired.append({**r, "retired_why": f"duplicate source moment {m[0]}/{m[1]} (kept by {claimed[m]})"})
            lost[r.get("family")] += 1
        else:
            for m in ms:
                claimed[m] = f"{r.get('family')} {r.get('id')}"
            survivors.add(id(r))
    keep = [r for r in keep if id(r) in survivors]
    for name, rs in ((f"flips-{split}-all.jsonl", keep), (f"flips-{split}-retired.jsonl", retired)):
        with open(D / name, "w", encoding="utf8", newline="\n") as f:
            f.writelines(json.dumps(r, ensure_ascii=False) + "\n" for r in rs)
    by = defaultdict(Counter)
    for r in keep:
        by[r["family"]][kind(r)] += 1
    report[split] = {fam: dict(by[fam]) for fam in KEEP}
    report[f"{split}_retired"] = dict(Counter(r.get("family") for r in retired))
    report.setdefault("moment_dedupe", {})[split] = {
        "kept": len(keep),
        "dropped": sum(lost.values()),
        "per_family_lost": {fam: lost[fam] for fam in KEEP if lost[fam]},
    }
for fam in KEEP:
    if fam in STATE_ONLY_ONLY:
        continue
    n_train, n_dev = sum(report["train"][fam].values()), sum(report["dev"][fam].values())
    if not n_train or not n_dev:
        bad.append(f"{fam}: no pairs in one split (train {report['train'][fam]}, dev {report['dev'][fam]})")
report["short_of_state_only_dev"] = {fam: report["dev"][fam].get("state_only", 0) for fam in KEEP
                                     if report["dev"][fam].get("state_only", 0) < MIN_DEV}
report["missing"] = bad
report["flip_counterparts"] = {"ready": counterparts_ready, "before_selection": counterpart_counts}
report["dropped_by_ruling"] = DROPPED_BY_RULING
report["pending_redesign"] = PENDING_REDESIGN
report["no_honest_pairs"] = NO_HONEST_PAIRS

# Criterion 7 (12-11): copy each builder's per-family-per-split funnel into
# flip-families.json, so a family that collapses shows exactly which check
# zeroed it (candidates entered, considered after caps, drops by filter/check,
# pooled, kept). The four main builders put it under families[fam].funnel;
# the paid-cancel report puts it top-level under funnels. Missing report
# files are noted, never a crash.
def _take(sp_slot, slot):
    for k in ("entered", "considered", "pooled"):
        slot[k] = slot.get(k, 0) + (sp_slot.get(k) or 0)
    for reason, n in (sp_slot.get("drops") or {}).items():
        slot.setdefault("drops", {})
        slot["drops"][reason] = slot["drops"].get(reason, 0) + n


funnels = {}
for rep_name in ("report-flips.json", "report-flips-projectiles.json",
                 "report-flips-elements.json", "report-flips-knowledge.json",
                 "flips-paid-cancel-report.json", "build-flips-falls-report.json",
                 "build-flips-reverse-field-report.json", "report-flips-reverse-balls.json",
                 "build-flips-edge-report.json", "flips-reach-report.json"):
    p = D / rep_name
    if not p.exists():
        continue
    try:
        rep = json.loads(p.read_text(encoding="utf8"))
    except Exception:
        continue
    if isinstance(rep.get("funnels"), dict):
        for fam, per_split in rep["funnels"].items():
            for split, stages in (per_split or {}).items():
                if isinstance(stages, dict):
                    _take(stages, funnels.setdefault(fam, {}).setdefault(split, {}))
    for fam, fam_rep in (rep.get("families") or {}).items():
        for split, stages in ((fam_rep or {}).get("funnel") or {}).items():
            if isinstance(stages, dict):
                _take(stages, funnels.setdefault(fam, {}).setdefault(split, {}))
for fam in KEEP:
    for split in ("train", "dev"):
        slot = funnels.setdefault(fam, {}).setdefault(split, {})
        slot.setdefault("entered", 0)
        slot.setdefault("considered", 0)
        slot.setdefault("drops", {})
        slot.setdefault("pooled", 0)
        slot["kept"] = sum(report[split][fam].values())
report["funnels"] = funnels
(D / "flip-families.json").write_text(json.dumps(report, indent=1), encoding="utf8")
print(json.dumps(report, indent=1))
sys.exit(1 if bad else 0)
