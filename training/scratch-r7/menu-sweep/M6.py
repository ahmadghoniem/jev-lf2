"""M6: Louis (+LouisEX) / Firen special_* menu clause sweep.

Reads the 25 games in jev-harness/runs/paired-t5-loop.jsonl (rows with a run),
takes each ask's student-seen special_* option text (questions.action.criteria;
skips each game's first ask where it is absent), splits option texts into
clauses on (?<=[.!?])\\s+ (and on '; ' only where both halves stand alone),
normalises numbers (\\d+(\\.\\d+)? -> N) and counts each normalised clause.

Writes M6.json: [{clause, option_names, count, verdict, shorter_wording,
reason, fact_kind_and_id, source_file_line, is_nudge, example_run_tick}].
Verdict fields are filled by the analyst after reviewing this script's output.
"""
import json
import re
import os

HERE = os.path.dirname(os.path.abspath(__file__))
WS = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
RUNS_INDEX = os.path.join(WS, "jev-harness", "runs", "paired-t5-loop.jsonl")
RUNS_DIR = os.path.join(WS, "jev-harness", "runs")

# Slice: special_* options of Louis (incl. LouisEX after transform) and Firen.
SLICE_OPTIONS = {
    "special_blastpush", "special_1000foot", "special_r_catch",
    "special_transform",          # Louis
    "special_air_push", "special_up_spear",  # LouisEX
    "special_explosion", "special_flame", "special_ball1",
    "special_burn_run",           # Firen
}

SENT_SPLIT = re.compile(r"(?<=[.!?])\s+")
NUM = re.compile(r"\d+(\.\d+)?")


def split_clauses(text):
    """Split on sentence ends; split on '; ' only where both halves stand alone."""
    parts = SENT_SPLIT.split(text)
    out = []
    for p in parts:
        if "; " in p:
            halves = p.split("; ")
            if all(len(h.strip()) > 3 and " " in h.strip() for h in halves):
                out.extend(h.strip() for h in halves)
            else:
                out.append(p.strip())
        else:
            out.append(p.strip())
    return [c for c in out if c]


def norm(clause):
    return NUM.sub("N", clause)


SRC = "jev-harness/src/state/options.mjs"

# Verdicts keyed by normalised clause. reason uses the brief's vocabulary:
# state shows it / Fact School teaches it / no decision / repeats / needed.
# LouisEX options (special_air_push, special_up_spear) never appeared: Louis
# never transformed in the 4 in-slice games, so they have no rows here.
VERDICTS = {
"MP cost N.": ("keep", "", "needed (whether we can afford the cast: compare against live MP in state)", "", SRC + ":368 mpLine", False),
"A hit sets the enemy on fire.": ("cut", "", "Fact School already teaches it", "element special/Firen/explosion/element/w0/v0 (also flame/ball1/burn_run element ids)", SRC + ":717 effects", False),
"You may step closer to the enemy\u2019s line before casting.": ("cut", "", "no decision depends on it (aligned case; line_gap is in state; the misaligned case keeps its own clause)", "", SRC + ":606 lineText", False),
"Guard cost N.": ("keep", "", "needed (block/break math against the live enemy guard meter in state; facts teach only fresh-guard outcomes)", "", SRC + ":619 guardText", False),
"Damage is N.": ("keep", "", "needed (compare damage across options)", "", SRC + ":426 moveFacts", False),
"it keeps going until your MP runs out.": ("cut", "", "Fact School already teaches it", "duration special/Firen/flame/duration/w0/v0 (also burn_run)", SRC + ":537 heldText", False),
"On the enemy as it is now, its hit knocks it down, which stops its attack and buys time.": ("keep", "", "needed (knockdown / follow-up window against the live fall meter)", "", SRC + ":698 hitOutcome", False),
"It leaves N ticks after the keys": ("keep", "", "needed (startup timing against the threat; first half of one sentence, kept with its other half)", "", SRC + ":472 fireText", False),
"its hit is live from N ticks, and flies N a tick.": ("keep", "", "needed (projectile speed timing)", "", SRC + ":474 fireText", False),
"At the enemy's distance now it gets there about N ticks after the keys.": ("keep", "", "needed (arrival timing at the current distance)", "", SRC + ":475 fireText", False),
"Cast the attack.": ("cut", "", "no decision depends on it (owner: redundant)", "", SRC + ":504 reachText", False),
"The enemy is out of its reach now, so you walk in first.": ("threat-dependent", "", "needed (a walk-in precedes the cast, so arrival is later; shown only when out of reach)", "", SRC + ":508 reachText", False),
"HP cost N.": ("keep", "", "needed (affordability against live HP in state)", "", SRC + ":371 mpLine", False),
"Set off a blast around you: it hits anyone within about N in front of you and N behind, then dies out.": ("shorten", "Set off a blast around you: it hits anyone within about N in front of you and N behind.", "needed (front/behind reach decides it; tail cut: no decision depends on it)", "what_it_does special/Firen/explosion/what_it_does/w0/v0", SRC + ":564 FORM_TEXT.burst", False),
"It appears N ticks after the keys": ("keep", "", "needed (startup timing; first half of one sentence, kept with its other half)", "", SRC + ":479 fireText", False),
"its hit is live from N ticks.": ("keep", "", "needed (when the blast goes live)", "", SRC + ":479 fireText", False),
"Pour fire out in front of you, reaching about N": ("keep", "", "needed (reach number decides it)", "", SRC + ":565 FORM_TEXT.stream", False),
"It flies until it hits and does the same damage at any distance.": ("keep", "", "needed (flat damage profile: this is the damage-at-this-distance fact for the move; picks it at long range over falloff moves)", "", SRC + ":521 reachText", False),
"It leaves N ticks after the keys, and flies N a tick.": ("keep", "", "needed (startup + speed timing)", "", SRC + ":478 fireText", False),
"Pressing Attack again while it fires keeps it going: N shots of N in all (N), over N ticks, for N MP (the first shot alone N).": ("cut", "", "Fact School already teaches it", "volley special/Firen/ball1/volley/w0/v0", SRC + ":672 volleyText", False),
"Damage is N per shot.": ("keep", "", "needed (per-shot damage; the multi-shot cue that stays)", "", SRC + ":627 volleyDamage", False),
"Normal ball.": ("cut", "", "Fact School already teaches it", "ball_class special/Firen/ball1/ball_class/w0/v0", SRC + ":498 ballClassText", False),
"Guard cost N a shot.": ("keep", "", "needed (per-shot block math against the live guard meter)", "", SRC + ":619 guardText", False),
"Charge forward on fire, hitting anything in your way and leaving fire on the ground behind you": ("cut", "", "Fact School already teaches it", "what_it_does special/Firen/burn_run/what_it_does/w0/v0", SRC + ":566 FORM_TEXT.charge", False),
"Its hit is live from N ticks after the keys.": ("keep", "", "needed (when the charge goes live)", "", SRC + ":476 fireText", False),
"The enemy is inside its reach now.": ("cut", "", "the state already shows it (distance in state + reach N in the sibling clause; the conclusion is derivable)", "", SRC + ":508 reachText", False),
"Throw off your armour and fight on without it for the rest of the fight.": ("cut", "", "Fact School already teaches it", "what_it_does special/Louis/transform/what_it_does/w0/v0", SRC + ":769 UTILITY_TEXT.transform", False),
"Without it you walk, run and dash faster than now.": ("keep", "", "needed (the lasting benefit that decides the irreversible transform; taught nowhere in Fact School)", "", SRC + ":745 formText", False),
"Your moves become: dash attack (N, knocks down, N MP), air push (a shot, N up close, knocks down, breaks any enemy ball, N MP), run attack (N, knocks down, N MP), super punch (N, knocks down), jump attack (N, knocks down), up spear (N hits, N in all, knocks down, no MP), punch (N).": ("keep", "", "needed (the replacement moveset decides the irreversible transform; shown nowhere else before it happens)", "", SRC + ":745 formText", False),
"Costs no MP.": ("cut", "", "no decision depends on it (zero cost never blocks; MP is in state)", "", SRC + ":722 mpCost", False),
"With your MP now it runs about N ticks and takes you about N across.": ("keep", "", "needed (per-ask held duration + displacement at current MP)", "", SRC + ":560 runText", False),
"The enemy is out of its reach, so this means closing in first.": ("threat-dependent", "", "needed (melee walk-in precedes the hit, so arrival is later; shown only when out of reach)", "", SRC + ":197 melee / :231 grab", False),
"Rush forward about N while striking, reaching about N, hitting up to N times if each connects: N at ticks N, N, N and N (fall N each), then N at tick N (fall N), counted from the keys.": ("shorten", "Rush forward about N while striking, reaching about N, hitting up to N times.", "needed (movement + reach + hit count); per-hit tick/fall schedule cut: outcome covered per-ask by the hitOutcome clause, fall-40 rule in Fact School", "falling_body_hit game_rule/Louis/1000foot/falling_body_hit/w0/v0; dizzy_impacts game_rule/Louis/1000foot/dizzy_impacts/w0/v0", SRC + ":851 describeMelee + :869 impactsText", False),
"Damage is N in all.": ("keep", "", "needed (total damage)", "", SRC + ":429 moveFacts", False),
"Its strike sends a normal ball it touches back at the thrower.": ("cut", "", "Fact School already teaches it", "ball_reflect game_rule/Louis/1000foot/ball_reflect/w0/v0", SRC + ":490 ballBackText", False),
"Guard cost per hit N, N, N, N and N (N in all).": ("keep", "", "needed (multi-hit block math against the live guard meter; facts teach only the fresh-guard outcome)", "blocked_hits special/Louis/1000foot/blocked_hits/w0/v0 teaches fresh-guard case only", SRC + ":617 guardText", False),
"Grab an enemy within reach and throw it.": ("cut", "", "Fact School already teaches it", "what_it_does special/Louis/r-catch/what_it_does/w0/v0; grab_damage special/Louis/r-catch/grab_damage/w0/v0", SRC + ":787 UTILITY_TEXT.grab", False),
"On the enemy as it is now, its N hits knock it down with the last, which stops its attack and buys time.": ("keep", "", "needed (per-ask multi-hit outcome / follow-up window)", "", SRC + ":693 hitOutcome", False),
"The enemy is already inside its reach.": ("cut", "", "the state already shows it (distance in state + reach N in the sibling clause)", "", SRC + ":194 melee / :231 grab", False),
"Its damage drops with distance: N (fall N) within about N, N (fall N) to about N, N (fall N) to about N, N (fall N) to about N, and nothing past that.": ("shorten", "Its damage drops with distance: N within about N, N to about N, N to about N, N to about N, and nothing past that.", "needed (damage bands decide the ranged pick at distance); per-band fall annotations cut: knockdown resolved per-ask by hitOutcome, per-phase reactions in Fact School", "knocks_down special/Louis/blastpush/knocks_down/w0/v0", SRC + ":529 reachText", False),
"Damage is N up close.": ("cut", "", "it repeats another clause of the same option (the first band already says N within about N)", "", SRC + ":426 moveFacts + :638 peakAt", False),
"Ball-breaker.": ("cut", "", "Fact School already teaches it", "ball_class special/Louis/blastpush/ball_class/w0/v0", SRC + ":483 CLASH_TEXT", False),
"It wipes out any ball or thrown weapon it meets and flies on, except another ball-breaker, which vanishes with it": ("cut", "", "Fact School already teaches it", "ball_clash special/Louis/blastpush/ball_clash/w0/v0", SRC + ":483 CLASH_TEXT", False),
"it breaks an ice column and flies on.": ("cut", "", "Fact School already teaches it", "ball_clash special/Louis/blastpush/ball_clash/w0/v0", SRC + ":483 CLASH_TEXT", False),
"With your MP now it runs about N ticks.": ("keep", "", "needed (per-ask held duration at current MP)", "", SRC + ":560 runText", False),
"The enemy is N off your line: you walk into line first, before it goes off.": ("threat-dependent", "", "needed (the only statement of the line-up-before-cast rule for aimed shots; shown only when off-line)", "", SRC + ":607 lineText", False),
"The enemy is falling, and this hit is strong enough to touch a falling body (fall N, over N), until it lands in N ticks.": ("shorten", "The enemy is falling, and this hit is strong enough to touch a falling body, until it lands in N ticks.", "needed (connectivity + lands-in timing); fall-number parenthetical cut: fall-40 rule in Fact School", "falling_body_hit game_rule/Louis/blastpush/falling_body_hit/w0/v0", SRC + ":30 fallingFact", False),
"At the enemy's distance now it hits for N.": ("keep", "", "needed (damage at this distance)", "", SRC + ":531 reachText", False),
"The enemy cannot move or block before this arrives.": ("threat-dependent", "", "needed (arrival-vs-recovery timing; windowLeft is not in state; not a nudge: timing arithmetic, no matchup advice)", "", SRC + ":172 buildOptions shotInTime", False),
"On the enemy as it is now, its hit dizzies it.": ("keep", "", "needed (per-ask outcome / follow-up window)", "", SRC + ":698 hitOutcome", False),
"Attack from where you stand.": ("cut", "", "no decision depends on it (owner: redundant)", "", SRC + ":504 reachText", False),
"On the enemy as it is now, its hit only staggers it.": ("keep", "", "needed (per-ask outcome)", "", SRC + ":698 hitOutcome", False),
"You are not level with the enemy, so this needs you to line up first.": ("threat-dependent", "", "needed (melee line-up rule; shown only when misaligned)", "", SRC + ":196 melee", False),
"The enemy is falling: only this move's hits with fall N can touch a falling body, until it lands in N ticks": ("threat-dependent", "", "needed (which hits connect right now + lands-in timing; the fall numbers are load-bearing here)", "", SRC + ":32 fallingFact", False),
"its hits with fall N pass through it.": ("threat-dependent", "", "needed (second half of the same sentence: which hits miss right now)", "", SRC + ":32 fallingFact", False),
"The enemy is falling, and this hit is strong enough to touch a falling body (fall N, over N).": ("shorten", "The enemy is falling, and this hit is strong enough to touch a falling body.", "needed (connectivity verdict); fall-number parenthetical cut: fall-40 rule in Fact School", "falling_body_hit game_rule/Louis/blastpush/falling_body_hit/w0/v0 (and per-move ids)", SRC + ":30 fallingFact", False),
"The enemy is in the dance of pain for N more ticks: it cannot act or block.": ("threat-dependent", "", "needed (punish-window timing; pain.left is not in state; shown only in pain)", "", SRC + ":600 painText", False),
"Your keys go in N ticks from now and this lands N ticks after them, before it recovers.": ("threat-dependent", "", "needed (landing-vs-recovery timing)", "", SRC + ":599 painText", False),
"The enemy is helpless right now, so this cannot be answered or blocked.": ("threat-dependent", "", "needed (arrival before recovery; windowLeft is not in state; not a nudge: timing arithmetic, no matchup advice; shown only in-window)", "", SRC + ":198 buildOptions", False),
}


def main():
    index_rows = []
    with open(RUNS_INDEX, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                index_rows.append(json.loads(line))
    games = [r for r in index_rows if r.get("run") and r.get("status") == 0]
    print(f"games with run+status0: {len(games)}")
    # Slice scope: only games where Louis or Firen is OUR fighter. Other
    # agents own the same-named options (e.g. Henry's blastpush) elsewhere.
    games = [r for r in games if r.get("fighter") in ("Louis", "Firen")]
    print(f"in-slice games (fighter Louis/Firen): {len(games)}: "
          + ", ".join(f"{g['fighter']}vs{g['vs']}={g['run']}" for g in games))

    clauses = {}  # norm clause -> {count, option_names:set, examples:[(run,tick,option)], raw:set}
    n_asks = 0
    slice_asks = 0
    for g in games:
        jp = os.path.join(RUNS_DIR, g["run"], "judgements.jsonl")
        if not os.path.exists(jp):
            continue
        with open(jp, encoding="utf-8") as f:
            lines = f.read().strip().split("\n")
        first = True
        for line in lines:
            r = json.loads(line)
            q = (r.get("questions") or {}).get("action") or {}
            crit = q.get("criteria")
            if not crit:
                continue
            if first:
                # First ask of the game: criteria absent per brief; skip only
                # the very first row lacking it (guard: skip row index 0).
                pass
            first = False
            n_asks += 1
            for opt, text in crit.items():
                if opt not in SLICE_OPTIONS:
                    continue
                slice_asks += 1
                for c in split_clauses(text):
                    n = norm(c)
                    e = clauses.setdefault(
                        n, {"count": 0, "option_names": set(),
                            "examples": [], "raw": set()})
                    e["count"] += 1
                    e["option_names"].add(opt)
                    e["raw"].add(c)
                    if len(e["examples"]) < 3:
                        e["examples"].append(
                            {"run": g["run"], "tick": r.get("tick"),
                             "option": opt})
    print(f"asks with criteria: {n_asks}, slice option occurrences: {slice_asks}")
    print(f"distinct normalised clauses: {len(clauses)}")

    rows = []
    missing = []
    for clause, e in sorted(clauses.items(), key=lambda kv: -kv[1]["count"]):
        if clause not in VERDICTS:
            missing.append(clause)
            continue
        v, short, reason, fact, src, nudge = VERDICTS[clause]
        rows.append({
            "clause": clause,
            "option_names": sorted(e["option_names"]),
            "count": e["count"],
            "verdict": v,
            "shorter_wording": short,
            "reason": reason,
            "fact_kind_and_id": fact,
            "source_file_line": src,
            "is_nudge": nudge,
            "example_run_tick": [f"{x['run']}/{x['tick']}/{x['option']}"
                                 for x in e["examples"]],
        })
    if missing:
        print(f"VERDICTS MISSING for {len(missing)} clauses:")
        for m in missing:
            print("  ?? " + m)
    with open(os.path.join(HERE, "M6.json"), "w", encoding="utf-8") as f:
        json.dump(rows, f, indent=1)
    # Human-readable dump for analysis
    for r in rows:
        print(f"--- [{r['count']}] {','.join(r['option_names'])}")
        print(f"    {r['clause']}")
        print(f"    e.g. {r['example_run_tick'][0]}")


if __name__ == "__main__":
    main()
