"""python -I train/select_flips.py <build dir>: keep at least one pair per family (AGENTS.md rule 8
 gate) and one pair per source moment across families (council lf2-final-review
 round 6, Neon item 1 / Sol 'Source moments repeat')."""
import json, re, sys
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import moments

# sonata_lift left on 12-05: one fighter's rule, taught by Fact School's lift_no_flip (the owner: "i want that gone and
# only noted in the fact school"). louis_armour_hp (really Louis's transform below 150 HP) left with it and is back on
# 12-25: a limit in HP is the same lesson as a price in MP (12-23 "like mp pairs already getting the same thing", 12-25 "do it").
# flip_air_invulnerable retired on 12-06: round 3's live-menu hide (08afc6d) removes attacks against flipping enemies,
# the same reason downed_enemy_hittable left (LEDGER).
# paid_cancel_vs_free_defence left on 12-06 then dropped on 12-11 (see DROPPED_BY_RULING).
# Step 7 (lf2-r9 build list): the three rebuilt families rejoin (ice_ball_converts_ours with real Freeze casts only,
# reflect_special_vs_strong_ball with foe-owned contact-checked balls, burning_enemy_melee contact-checked), plus the
# new real-moment families: falling_enemy_weak, falling_enemy_late, lying_filter_off, room_no_room, flip_up_edge.
# downed_enemy_hittable is retired from the builders (owner ruling: the live menu never offers those options).
# incoming_piercing_vs_our_normal is rebuilt on real John-owned balls (owner 12-05; lf2-r9 step 7).
# The 12-11 "dropped_empty" allowance is undone on 12-11 (owner: "we need to bullet proof ourselves"): a KEEP
# family with zero pairs in train or in dev fails the build, no matter how rarely the game produces the moment.
# The six knowledge families join KEEP on 12-11 (their builder proves each pair by px.js/engine receipts); the
# three it also builds (helpless_attack, block_from_behind, chaser_vs_melee) stay out.
# DROPPED_BY_RULING: families that leave KEEP with their builder code still
# building into the retired files, so they are visibly dropped, not silently
# missing. paid_cancel/burning/falling_enemy_weak were dropped 12-11; room_no_room
# and field_cast_too_late 12-12. The two weapon families join here 12-12: the
# owner drops the two weapon lessons narrowly (thrown_weapon_vs_strong_ball,
# thrown_weapon_into_strike) but keeps the normal-ball lesson (arrow_vs_normal_ball),
# so their Fact School facts go too (see NO_HONEST_PAIRS / factschool_gen.py).
DROPPED_BY_RULING = {
    "paid_cancel_vs_free_defence": "12-11: owner drops the family (paid cancels are Fact School knowledge, not flips)",
    "burning_enemy_melee": "12-11: owner drops the family (covers Inferno and ground fire we step out of and get punished anyway)",
    "falling_enemy_weak": "12-11: juggling-burning-enemy Inferno/ground-fire cases dropped by the owner (same ruling as burning)",
    "falling_enemy_late": "12-26: all 110 were moved to the same two distances, 42 fire several shots or a stream; council lf2-final-data, owner agreed",
    "landing_dash_into_hit": "12-26: parked for the behaviour stage; it taught him to dash at the enemy on landing",
    "fixed_at_falling": "12-26: parked for the behaviour stage; it credited whatever hit came next",
    "hold_fifth_punch": "12-28: true, but after a fifth punch the enemy lost 34 HP in 2 s, after a throw 26; the owner's go, holds go to the behaviour stage",
    "room_no_room": "12-12: owner drops the wall-retreat family (honest yield 0 train / 0 dev; the menu keeps its room text)",
    "field_cast_too_late": "12-12: owner drops it from Fact School and the pairs ('agreed drop it ... a very narrow edge case')",
    "thrown_weapon_vs_strong_ball": "12-12: owner drops the weapon-versus-strong-ball lesson ('we can drop that instead of chasing it i agree'); 0 train / 0 dev",
    "thrown_weapon_into_strike": "12-12: owner drops the weapon-into-strike lesson ('we can drop that instead of chasing it i agree'); 0 train / 0 dev",
}
# All four formerly empty lessons now have mandatory coverage in KEEP.
NO_HONEST_PAIRS = {}
# PENDING_REDESIGN (owner 12-11): kept out of KEEP until their builders prove
# the B side with the frame simulator; the builder code stays untouched.
# Both retired families leave PENDING_REDESIGN on 12-19 (L5 and L6, owner 12-17 notes 19 and 21, 12-18
# "agreed"); their B sides are now proven from the game, not from our steering:
#  * field_punishes_walk_in: the builder steps our own body box toward the standing field at our own
#    walking speed (header) and meets the field's own kind-9 box, read from the refreshed frames table
#    (id 200, frames 60-65, unioned when the saved field lost its frame); F3 says the meeting deals 40 and
#    knocks down. The field's own lifetime is read from the log too: it is a logged object every tick it
#    exists, so its first-seen tick plus the frame chain (frames 60-65 and their waits) and hit_a 3 give how
#    long it stands (167 ticks); a pair is kept only when the field is still alive on the tick our walk would
#    reach it, and a field already standing when logging began is dropped by reason. The proof tier rides on
#    each pair as walk_in_proof: `swept_frame_live` (the field's own logged frame gave its exact box and its
#    logged age proves it alive) or `swept_union_live` (no frame logged: the box is the union of the live
#    frames, the most the field can reach, and its logged age still proves it alive at arrival). See
#    build-flips-knowledge.mjs walkInProof / fieldAliveAt.
#  * invisible_filter_off: B is Rudolf invisible, either the saved game's own blink (variant
#    real_invisible) or his disappear frame 257, which plays next 1280 and so sets es = 1100-1280 = -180
#    (variant frame257); the board carries that blink, so the model sees `invisible_ticks` (@931568). The
#    engine gate px.js @894532 skips every hit while es!=0 except itr kinds 8 and 14, proven by a forced
#    game (rudolf-257 gap 30: visible 500->461, invisible 500->500).
PENDING_REDESIGN = {
    # lf2-lastdance d7-check, owner 12-19 "Go with the recommended": different games
    # on the two boards and 26/45 pairs rule out the loop's own exit. Keep the quiz.
    "loop_stop_lying": "12-19: rules out the exit on 26/45 pairs across different games",
}
KEEP = ["mp_unaffordable_special", "ball_overlap_miss",
        "unblockable_incoming", "our_guard_broken", "icicle_on_frozen",
        "incoming_piercing_vs_our_normal", "normal_ball_into_reflecting_strike",
        "ice_ball_converts_ours",
        "lying_filter_off",
        "explosion_low_hp", "heal_full_hp", "louis_armour_hp", "normal_ball_into_fire_run",
        "field_returns_normal_ball",
        # 12-12: the families built 12-11/12 join (owner 12-11 consistency ruling: every lesson in Fact School and the
        # pairs). flip_up_edge returns only with its counterpart thrown_fall (AGENTS.md rule 5).
        "flip_up_edge", "thrown_fall", "grab_after_recovery",
        "field_blocks_shot",
        "ice_into_strong_ball",
        "reflect_strike_vs_strong_ball",
        "juggle_weak_hit",
        "run_out_at_edge", "melee_out_of_reach",
        # 12-19 (L5 and L6, owner 12-17 notes 19 and 21, 12-18 "agreed"): back with their B sides proven
        # from the game (walkInProof's game boxes + F3; the logged blink + @894532).
        "field_punishes_walk_in", "invisible_filter_off",
        # 12-12 (owner consistency ruling: every lesson in the pairs too): the
        # four NO_HONEST_PAIRS reverse-ball families the owners rebuilt with
        # frame_simulator verification rejoin KEEP. Their builders (reverse-field
        # / reverse-balls) must now produce real train AND dev pairs, proven
        # piercing-swallowed on both boards (never a breaker_trade); the rule-8
        # gate below fails the build if either split is zero.
        "our_piercing_vs_breaker", "ball_into_ice_column",
        "shot_into_fire_run", "reflect_special_vs_strong_ball",
        # 12-19 (ledger L7, owner 12-17 "in"): the landing pair families.
        # landing_dash_edge is real moment vs real moment (different games); landing_roll_shot is a real moment vs the same
        # moment with its one on-line shot moved out.
        "landing_dash_edge", "landing_roll_shot",
        # 12-26 (council lf2-final-data, the owner "agreed"): off the camera, John's own field, when to stop a drain move,
        # our own shots need no block, a hold's special without the MP, the five arrows and stars against several.
        "offscreen_no_attack", "offscreen_close_in", "own_field_shot", "drain_stop", "own_ball", "hold_special_mp",
        "fan_enemy_count",
        # 12-30 (the behaviour stage): a jump or leap that comes too late, any carrying move that never touches him, a field where
        # one already stands.
        "jump_at_falling", "move_never_touches", "own_field_spot",
        # 12-30 (the owner: "use the enemy examples towards us as a refernce"): the leap that meets him in the air, out of a heavy punch or at a jump.
        "leap_at_airborne",
        # 12-30 ("do the links i like them"): Woody's turning kick into the flip kick, Dennis's run attack into the super punch.
        "strike_link"]
STATE_ONLY_ONLY = set()
# ENGINE_VERIFIED lists only kept families (paid_cancel_vs_free_defence,
# burning_enemy_melee and falling_enemy_weak left with DROPPED_BY_RULING on 12-11).
ENGINE_VERIFIED = {"icicle_on_frozen", "normal_ball_into_reflecting_strike",
                     "ice_ball_converts_ours", "reflect_special_vs_strong_ball",
                     "incoming_piercing_vs_our_normal",
                     # Rejoined from NO_HONEST_PAIRS 12-12: every pair must carry a
                     # frame_simulator proof, and the rule-8 gate needs train and
                     # dev pairs in both splits.
                     "our_piercing_vs_breaker", "ball_into_ice_column",
                     "shot_into_fire_run"}
# A row is engine-verified when its verification text carries one of these
# leading markers ( shot_into_fire_run records "frame_simulator R4/B3 + ...",
# icicle_on_frozen records the bare "frame_simulator"). This way,
# a builder may name the checks it ran after the marker without losing the proof.
VERIFIED_MARKERS = ("frame_simulator", "reflex_and_meet")
MIN_DEV = 40

# Council lf2-final-review round 6 (Neon item 1, Sol "Source moments repeat"):
# normalizing pair ids to game + tick finds extra train/dev rows shared across
# families (field_returns_normal_ball and field_blocks_shot share moments;
# falling_enemy_late and juggle_weak_hit share 8 train / 1 dev). A pair claims
# every run/tick it rests on. The extraction is structured, not a whole-JSON
# regex (train/moments.py, shared with check-data's postcondition): the id in
# both formats, the evidence objects' run+tick (evidence.A / B / base and any
# deeper {run, tick}), the a_tick/b_tick and explicit donor_run/donor_tick
# fields, and, for a non-scalar family, the donor provenance in value_receipts
# and `why`. A genuine scalar donor (mp_unaffordable_special, explosion_low_hp,
# heal_full_hp, louis_armour_hp) is exempt: its HP/MP line lets one donor serve
# many pairs, so only its id and evidence are claimed, never its donor text.


def kind(pr):
    return "text_also" if any(d.split(".")[0] in ("options", "instructions") for d in pr.get("diff", [])) else "state_only"


# Flip up beside the wall (lowered) and the flip after a throw (staying down lowered) share a two-choice menu, so each one is the other's
# opposite. Neither family may have more than this many times the other's pairs (the owner, 12-19: "you do the balancing, agreed"). The
# 2:1 of 12-19 copied how often each fall happens and kept 5 of 50 thrown falls; he then flipped into 83% of attacks (F68).
FLIP_BALANCE = 1.5
BLOCK_PERCENT = 8


# A pair lowers its move where it fails and raises it on the other board. These rows only lower (12-30, the praise ledger of
# scratch/final-1230/sweep): on their other board the saved games show the raised move doing worse than his other choices, or a moment
# he hardly meets. The flip, the jump attack and the walk toward a shooter all came from such a half. Keep the list short: the untrained
# model waits in 65% of questions, and what lifts an attack above waiting is the raising half (scratch/final-1230/sweep/balance.py).
LOWER_ONLY = {
    "field_punishes_walk_in": "26 of 41 raised walking in where it loses, mostly at an enemy who shoots",
    "unblockable_incoming": "all 50 raised block at an attacking enemy within 80, where 71% of blocks end in a broken guard within 1 s",
    "normal_ball_into_reflecting_strike": "it raised John's blast at a calm enemy 80-200 away, where it does worse than his other picks",
    "lying_filter_off": "it raised punches and shots at an enemy within 80 where he picks them too often already",
    "icicle_on_frozen": "he never picks it at a frozen enemy (0 of 486); it raised the icicle up close, where it dealt nothing",
    "juggle_weak_hit": "it raised the punch at a standing enemy up close, where he punches in 45% already and does worse than with his other picks (12-30)",
    "invisible_filter_off": "an invisible enemy is in 53 of 40,418 questions against Rudolf; it raised attacks on a visible one",
}
# Families that test a price or a limit need both halves: "not without the MP, but with it".
PRICES = {"mp_unaffordable_special", "hold_special_mp", "louis_armour_hp", "heal_full_hp", "explosion_low_hp"}
BALL_NEAR = 80   # a ball, wave or arrow raised at an enemy nearer than this: Davis's lost 49 HP there, his other picks 32
SEVERAL = ("five_arrows", "five_ninja_stars")   # taught as good against several enemies only (the owner, 12-25)


def lower_only(row):
    """Why this row may only lower its moves, or None."""
    if row.get("bad_only") or row.get("good_only"):
        return None
    fam = row.get("family")
    if fam in LOWER_ONLY:
        return LOWER_ONLY[fam]
    if fam in PRICES:   # their builder takes only moments the move suits
        return "a move for several enemies" if fam == "mp_unaffordable_special" and str(row.get("tested_move", "")).endswith(SEVERAL) else None
    good = row.get("A" if row.get("bad_side") == "B" else "B") or {}
    foes = (good.get("state") or {}).get("threats") or [{}]
    if foes[0].get("on_screen") is False:
        return "an attack at an enemy off camera (the owner, 12-26: no exception)"
    near = (foes[0].get("distance") or BALL_NEAR) < BALL_NEAR
    if near and any(m.startswith("special_") and re.search(r"\bflies\b", str((good.get("options") or {}).get(m)), re.I) for m in row["ruled_out"]):
        return f"a ball at an enemy within {BALL_NEAR}"
    return None


def balanced_falls(edge, thrown):
    return max(edge, thrown) <= max(1, FLIP_BALANCE * min(edge, thrown))
# At most this many pairs of a family (the owner's "do all", 12-28). lying_filter_off teaches a choice the live menu never gives, and
# was the biggest family (299). our_guard_broken only lowers block now, so the block limit no longer counts it and all 473 could
# enter; unblockable_incoming keeps the 50 it had, or it would fill the room the other one left (F67).
FAMILY_LIMIT = {"lying_filter_off": {"train": 30, "dev": 10}, "our_guard_broken": {"train": 45, "dev": 15},
                # 209 and 149 in the draft of 12-28, for moves he does not pick there (LOWER_ONLY above); kept so that what works stays covered.
                "icicle_on_frozen": {"train": 40, "dev": 10}, "invisible_filter_off": {"train": 20, "dev": 5},
                # Only lowers block, which only own_ball raises (35-40).
                "unblockable_incoming": {"train": 30, "dev": 15},
                # Only lowers balls and was the second biggest family (265).
                "ball_overlap_miss": {"train": 120, "dev": 20},
                # One clash fact each; together they raised Davis's energy ball most of all.
                "normal_ball_into_reflecting_strike": {"train": 40, "dev": 10}, "our_piercing_vs_breaker": {"train": 25, "dev": 8},
                "incoming_piercing_vs_our_normal": {"train": 25, "dev": 6}, "ice_ball_converts_ours": {"train": 25, "dev": 7},
                # Lowers the dash away on landing; the dash toward him, 82% of his landings, stands next.
                "landing_dash_edge": {"train": 28, "dev": 8},
                # 99 in the draft of 12-28 after 26 the day before, 57 of them Davis's energy ball raised.
                "shot_into_fire_run": {"train": 30, "dev": 10}}


# A `bad_only` pair raises nothing: the block, or any option, it lowers is not pushed up anywhere, so neither limit counts it
# (12-26, council lf2-final-data). Lowering everything but the block still raises the block.
def raised(row):
    return set() if row.get("bad_only") else set(row["ruled_out"])


def teaches_block(row):
    ruled = set(row["ruled_out"])
    menu = row.get("shared_options") or row["A"].get("options", {})
    return "defend" in raised(row) or set(menu) - ruled == {"defend"}


def lowers_block_only(row):
    return "defend" in row["ruled_out"] and not teaches_block(row)


# The 90 overnight games of 12-23 (training/kept-out.mjs `overnight`): at most 2 pairs a game and family and a fifth of a
# family, but 3 stop pairs a game and no share limit there (too few such moments elsewhere).
OVERNIGHT_PERCENT = 20


def overnight(run):
    return "2026-12-23T00-10" <= run < "2026-12-23T03"


def cap_overnight(rows):
    keep, drop, per_game = [], [], Counter()
    for r in rows:
        fam = r["family"]
        if overnight(r.get("run", "")):
            per_game[fam, r["run"]] += 1
            if per_game[fam, r["run"]] > (3 if fam == "drain_stop" else 2):
                drop.append(r)
                continue
        keep.append(r)
    for fam in {r["family"] for r in keep} - {"drain_stop"}:
        night = [r for r in keep if r["family"] == fam and overnight(r.get("run", ""))]
        other = sum(r["family"] == fam for r in keep) - len(night)
        # A family with nothing else keeps one pair, so the limit never empties it.
        limit = max(OVERNIGHT_PERCENT * other // (100 - OVERNIGHT_PERCENT), 0 if other else 1)
        _, over = _pick_balanced(night, limit)
        gone = {id(r) for r in over}
        drop += over
        keep = [r for r in keep if id(r) not in gone]
    return keep, drop


def _pick_balanced(rows, cap, reserved=()):
    """Round-robin across runs. A reserved row uses its game's first turn."""
    if len(rows) <= cap:
        return rows, []
    by_run = defaultdict(list)
    for r in sorted(rows, key=lambda r: (r.get("run", ""), id(r) not in reserved, r.get("id", ""))):
        by_run[r.get("run", "")].append(r)
    buckets = [by_run[k] for k in sorted(by_run)]
    kept_ids = set(reserved)
    idx = 0
    while len(kept_ids) < cap:
        progressed = False
        for b in buckets:
            if idx < len(b) and len(kept_ids) < cap:
                kept_ids.add(id(b[idx]))
                progressed = True
        if not progressed:
            break
        idx += 1
    return [r for r in rows if id(r) in kept_ids], [r for r in rows if id(r) not in kept_ids]


def cap_blocks(rows, families):
    return cap_share(rows, families, teaches_block, BLOCK_PERCENT)


# No one option may be the ruled-out (raised) option of more than 15% of kept pairs, the same limit check-data.py
# enforces (owner 12-19, "Go with the recommended": cap punch like block once the build shows it is needed; data-t9's
# first build had punch at 72/380 = 18.95% of dev pairs after the block cap).
OPTION_PERCENT = 15


def cap_options(rows, families):
    reports = {}
    while True:
        pressure = Counter(m for r in rows for m in raised(r))
        over = [m for m, n in pressure.most_common() if 100 * n > OPTION_PERCENT * len(rows) and m not in reports]
        if not over:
            return rows, reports
        move = over[0]
        rows, drop, reports[move] = cap_share(rows, families, lambda r, m=move: m in raised(r), OPTION_PERCENT)
        reports[move]["dropped"] = len(drop)


def cap_share(rows, families, pred, percent):
    block = [r for r in rows if pred(r)]
    fixed = Counter(r["family"] for r in rows if not pred(r))
    # With N other pairs, B/(N+B) <= p/100 iff B <= floor(p*N/(100-p)).
    limit = percent * (len(rows) - len(block)) // (100 - percent)
    before = Counter(r["family"] for r in block)
    # Reserve one only where losing all block pairs would erase the family.
    reserved = set()
    for fam in before:
        if not fixed[fam]:
            first, _ = _pick_balanced([r for r in block if r["family"] == fam], 1)
            reserved.add(id(first[0]))
    _, drop = _pick_balanced(block, max(limit, len(reserved)), reserved)
    dropped = {id(r) for r in drop}
    kept = [r for r in rows if id(r) not in dropped]
    after = before - Counter(r["family"] for r in drop)

    def summary(counts, total):
        return {"block": counts.total(), "total": total,
                "percent": round(100 * counts.total() / total, 4) if total else None,
                "by_family": {f: {"block": counts[f], "total": fixed[f] + counts[f]} for f in families}}

    return kept, drop, {"limit_percent": percent, "limit_pairs": limit,
                        "minimum_pairs": len(reserved), "before": summary(before, len(rows)),
                        "after": summary(after, len(kept))}


def required_families(directory):
    # build-data selects before sealing. For a replay of an already selected and
    # sealed bundle, verify the original inputs before using its historical plan.
    if not (directory / "manifest.json").exists() or directory.name.endswith(".building"):
        return KEEP
    from preflight import check_build
    check_build(directory)
    plan = json.loads((directory / "flip-families.json").read_text(encoding="utf8"))
    planned = set(plan["train"]) | set(plan["dev"])
    return [f for f in KEEP if f in planned]


def main(D):
    families = required_families(D)
    report, bad = {"required_families": families}, []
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
        seen, lowered_only = set(), Counter()
        for r in rows:
            fam = r.get("family")
            if lower_only(r):
                r["bad_only"] = True
                lowered_only[fam] += 1
            # Two builders make incoming_piercing_vs_our_normal (projectiles: John's balls; reverse-balls: every piercing
            # owner, Henry's super arrow included): one pair per family and moment id, the first builder's.
            if (fam, r.get("id")) in seen:
                retired.append({**r, "retired_why": "duplicate family and moment id"})
                continue
            seen.add((fam, r.get("id")))
            if fam in flip_counterparts and not counterparts_ready:
                retired.append({**r, "retired_why": "edge flip and thrown fall both need train and dev pairs"})
                continue
            if (fam in families and not (fam in STATE_ONLY_ONLY and kind(r) == "text_also")
                    and (fam not in ENGINE_VERIFIED
                         or (r.get("verification") or "").partition(" ")[0] in VERIFIED_MARKERS)):
                keep.append(r)
            else:
                retired.append(r)
        # our_piercing_vs_breaker, if its builder starts building it again: the owner
        # requires genuine piercing-swallowed on both boards (our piercing ball stops,
        # the foe's ball goes on), never a breaker_trade (both stop, B4). That is
        # B1+B2 rank piercing > normal on the good board and breaker > piercing on the
        # bad board, tracked by the builder's `meet` values, so the selector refuses a
        # row whose evidence says otherwise (nothing disappears silently; the reason
        # is recorded). Both splits must still have survivors.
        kept_rows = []
        for r in keep:
            if r.get("family") == "our_piercing_vs_breaker" and not moments.piercing_swallowed(r):
                retired.append({**r, "retired_why":
                                "our_piercing_vs_breaker without piercing-swallowed on both boards (breaker_trade refused)"})
            else:
                kept_rows.append(r)
        keep, over = cap_overnight(kept_rows)
        retired.extend({**r, "retired_why": "limit on the overnight games of 12-23"} for r in over)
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
            ms = moments.claimed_moments(r)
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
        for fam, limit in FAMILY_LIMIT.items():
            _, over = _pick_balanced([r for r in keep if r["family"] == fam], limit[split])
            gone = {id(r) for r in over}
            retired.extend({**r, "retired_why": f"at most {limit[split]} pairs of this family"} for r in over)
            keep = [r for r in keep if id(r) not in gone]
        # Balance flip_up_edge and thrown_fall after dedupe, so neither swamps the other.
        edge_rows = [r for r in keep if r.get("family") == "flip_up_edge"]
        thrown_rows = [r for r in keep if r.get("family") == "thrown_fall"]
        bal_before = {"flip_up_edge": len(edge_rows), "thrown_fall": len(thrown_rows)}
        if edge_rows and thrown_rows:
            cap_edge = max(1, int(FLIP_BALANCE * len(thrown_rows)))
            cap_thrown = max(1, int(FLIP_BALANCE * len(edge_rows)))
            edge_keep, edge_drop = _pick_balanced(edge_rows, cap_edge)
            thrown_keep, thrown_drop = _pick_balanced(thrown_rows, cap_thrown)
            drop_ids = {id(r) for r in edge_drop + thrown_drop}
            if drop_ids:
                why = f"more than {FLIP_BALANCE:g} times the other fall family"
                for r in edge_drop + thrown_drop:
                    retired.append({**r, "retired_why": why})
                keep = [r for r in keep if id(r) not in drop_ids]
            bal_after = {"flip_up_edge": len(edge_keep), "thrown_fall": len(thrown_keep)}
        else:
            bal_after = dict(bal_before)
        ratio_after = (round(bal_after["flip_up_edge"] / bal_after["thrown_fall"], 3)
                       if bal_after["thrown_fall"] else None)
        report.setdefault("ratio_balance", {})[split] = {
            "at_most_times_the_other": FLIP_BALANCE,
            "before": bal_before,
            "after": bal_after,
            "achieved_ratio": ratio_after,
        }
        # Trimming one option raises every other option's share, so the block cap and the one-option cap repeat
        # until neither drops a pair.
        balance, option_caps = None, {}
        for _ in range(6):
            keep, dropped, pass_balance = cap_blocks(keep, families)
            balance = balance or pass_balance
            balance["after"] = pass_balance["after"]
            retired.extend({**r, "retired_why": f"{BLOCK_PERCENT}% block cap"} for r in dropped)
            pre_cap = keep
            keep, pass_caps = cap_options(keep, families)
            kept_ids = {id(r) for r in keep}
            option_caps.update(pass_caps)
            retired.extend({**r, "retired_why": f"{OPTION_PERCENT}% one-option cap"}
                           for r in pre_cap if id(r) not in kept_ids)
            if not dropped and len(pre_cap) == len(keep):
                break
        report.setdefault("block_balance", {})[split] = balance
        report.setdefault("option_balance", {})[split] = option_caps
        if pass_balance["minimum_pairs"] > pass_balance["limit_pairs"]:
            bad.append(f"{split}: {BLOCK_PERCENT}% block cap allows {pass_balance['limit_pairs']} pairs, "
                       f"rule 8 requires {pass_balance['minimum_pairs']}")
        for move, rep in option_caps.items():
            if rep["minimum_pairs"] > rep["limit_pairs"]:
                bad.append(f"{split}: {OPTION_PERCENT}% cap on {move} allows {rep['limit_pairs']} pairs, "
                           f"rule 8 requires {rep['minimum_pairs']}")
        for name, rs in ((f"flips-{split}-all.jsonl", keep), (f"flips-{split}-retired.jsonl", retired)):
            with open(D / name, "w", encoding="utf8", newline="\n") as f:
                f.writelines(json.dumps(r, ensure_ascii=False) + "\n" for r in rs)
        by = defaultdict(Counter)
        for r in keep:
            by[r["family"]][kind(r)] += 1
        report[split] = {fam: dict(by[fam]) for fam in families}
        report.setdefault("made_lower_only", {})[split] = dict(lowered_only)
        report.setdefault("lowers_block_only", {})[split] = dict(Counter(r["family"] for r in keep if lowers_block_only(r)))
        report.setdefault("overnight", {})[split] = dict(Counter(r["family"] for r in keep if overnight(r.get("run", ""))))
        report[f"{split}_retired"] = dict(Counter(r.get("family") for r in retired))
        report.setdefault("moment_dedupe", {})[split] = {
            "kept": len(keep),
            "dropped": sum(lost.values()),
            "per_family_lost": {fam: lost[fam] for fam in families if lost[fam]},
        }
    for fam in families:
        n_train, n_dev = sum(report["train"][fam].values()), sum(report["dev"][fam].values())
        if not n_train or not n_dev:
            bad.append(f"{fam}: no pairs in one split (train {report['train'][fam]}, dev {report['dev'][fam]})")
    report["short_of_state_only_dev"] = {fam: report["dev"][fam].get("state_only", 0) for fam in families
                                         if report["dev"][fam].get("state_only", 0) < MIN_DEV}
    report["missing"] = bad
    report["flip_counterparts"] = {
        "ready": counterparts_ready,
        "before_selection": counterpart_counts,
        "ratio_balance": report.pop("ratio_balance", {}),
    }
    report["dropped_by_ruling"] = DROPPED_BY_RULING
    report["pending_redesign"] = PENDING_REDESIGN
    report["no_honest_pairs"] = NO_HONEST_PAIRS

    # Criterion 7 (12-11): copy each builder's per-family-per-split funnel into
    # flip-families.json, so a family that collapses shows exactly which check
    # zeroed it (candidates entered, considered after caps, drops by filter/check,
    # pooled, kept). The four main builders put it under families[fam].funnel,
    # others top-level under funnels.
    def _take(sp_slot, slot):
        for k in ("entered", "considered", "pooled"):
            slot[k] = slot.get(k, 0) + (sp_slot.get(k) or 0)
        for reason, n in (sp_slot.get("drops") or {}).items():
            slot.setdefault("drops", {})
            slot["drops"][reason] = slot["drops"].get(reason, 0) + n


    funnels = {}
    for rep_name in ("report-flips.json", "report-flips-projectiles.json",
                     "report-flips-elements.json", "report-flips-knowledge.json",
                     "build-flips-falls-report.json",
                     "build-flips-reverse-field-report.json", "report-flips-reverse-balls.json",
                     "build-flips-edge-report.json", "flips-reach-report.json",
                     "build-flips-landing-report.json"):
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
    for fam in families:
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


if __name__ == "__main__":
    main(Path(sys.argv[1]))
