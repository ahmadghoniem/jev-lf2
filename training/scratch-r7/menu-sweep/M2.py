"""M2: Henry + Rudolf special_* menu clauses — which can go before the final run.

Reads the student-seen menus (questions.action.criteria) from the 25 games in
jev-harness/runs/paired-t5-loop.jsonl, keeps only games where our fighter is
Henry or Rudolf and only special_* options, splits each option text into
clauses (on (?<=[.!?])\\s+, plus on '; ' where both halves stand alone),
normalises numbers (\\d+(\\.\\d+)? -> N), counts each normalised clause, joins
a verdict table, applies the cuts/shortens to every slice text to measure the
exact character saving, and writes M2.json. Also prints two before/after asks.

Usage: python -I M2.py   (from C:/LF2-Remastered)
"""
import json
import re
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent.parent  # C:/LF2-Remastered
RUNS = ROOT / "jev-harness" / "runs" / "paired-t5-loop.jsonl"

SPLIT_RE = re.compile(r"(?<=[.!?])\s+")
NUM_RE = re.compile(r"\d+(\.\d+)?")
VERB = r"\b(is|are|was|takes|take|sends|send|breaks|leaves|hits|hit|costs|does|drops?|falls?|lands?|reaches|flies|turns?|runs?|keeps?|repeats?|goes|lasts|refill|vanishes|wipes?|passes|breaks?)\b"


def split_clauses(text):
    """Split on sentence ends; split on '; ' only where both halves stand alone
    (each half reads as a complete clause on its own)."""
    out = []
    for part in SPLIT_RE.split(text.strip()):
        if "; " in part:
            halves = [h.strip() for h in part.split("; ")]
            if all(h and re.search(VERB, h) for h in halves):
                out.extend(halves)
                continue
        s = part.strip()
        if s:
            out.append(s)
    return out


def norm(clause):
    return NUM_RE.sub("N", clause)


# ---------------------------------------------------------------- verdicts
# verdict: keep | cut | shorten | threat-dependent (shown only in some
# situations; keep when shown). shorter_wording uses N for numbers.
V = dict  # shorthand

VERDICTS = {
    # -- affordability (price Fact School trains READING these, not replacing them)
    "MP cost N.": V(verdict="keep", shorter_wording="",
        reason="needed (which specials you can afford this ask; state shows MP, price questions point at this text)",
        fact_kind_and_id="price state_reading/price/Henry/2026-12-02T03-05-53_t443/i0",
        source_file_line="jev-harness/src/state/options.mjs:366-369 (mpLine)", is_nudge=False),
    "Costs no MP.": V(verdict="keep", shorter_wording="",
        reason="needed (affordability fact for the no-MP leap; same as MP cost)",
        fact_kind_and_id="",
        source_file_line="jev-harness/src/state/options.mjs:722-724 (mpCost)", is_nudge=False),

    # -- fire timing
    "It leaves N ticks after the keys, and flies N a tick.": V(verdict="cut", shorter_wording="",
        reason="no decision depends on it (arrival at the enemy's distance is stated alongside in every ask; static startup+speed add nothing per-ask)",
        fact_kind_and_id="",
        source_file_line="jev-harness/src/state/options.mjs:476-478 (fireText)", is_nudge=False,
        unsure="startup/speed are taught nowhere; if the model leads moving targets or times ball interceptions off speed, move them to Fact School instead"),
    "At the enemy's distance now it gets there about N ticks after the keys.": V(verdict="keep", shorter_wording="",
        reason="needed (timing of this shot against the current threat: fire it now or do something else)",
        fact_kind_and_id="",
        source_file_line="jev-harness/src/state/options.mjs:475 (fireText)", is_nudge=False),
    "It hits N ticks after the keys.": V(verdict="keep", shorter_wording="",
        reason="needed (melee startup timing against the open window; the only timing the leap states)",
        fact_kind_and_id="",
        source_file_line="jev-harness/src/state/options.mjs:471 (fireText, melee)", is_nudge=False),
    "Misses if overlapping (under about N away).": V(verdict="keep", shorter_wording="",
        reason="needed (minimum reach: firing point-blank wastes the shot; taught nowhere)",
        fact_kind_and_id="",
        source_file_line="jev-harness/src/state/options.mjs:469 (fireText deadzone)", is_nudge=False),

    # -- cast framing
    "Cast the attack.": V(verdict="cut", shorter_wording="",
        reason="no decision depends on it (redundant: the option key already says how it is cast; owner 12-06)",
        fact_kind_and_id="",
        source_file_line="jev-harness/src/state/options.mjs:504 (reachText)", is_nudge=False),
    "Attack from where you stand.": V(verdict="cut", shorter_wording="",
        reason="no decision depends on it (same redundancy as 'Cast the attack', blocking-aims variant)",
        fact_kind_and_id="",
        source_file_line="jev-harness/src/state/options.mjs:504 (reachText)", is_nudge=False),
    "You may step closer to the enemy’s line before casting.": V(verdict="cut", shorter_wording="",
        reason="no decision depends on it (aligned case: no line-up is needed and the walk-in is automatic)",
        fact_kind_and_id="",
        source_file_line="jev-harness/src/state/options.mjs:606 (lineText)", is_nudge=False),
    "The enemy is N off your line: you walk into line first, before it goes off.": V(verdict="cut", shorter_wording="",
        reason="the state already shows it (threat line_gap) and the walk-in is automatic and unquantified",
        fact_kind_and_id="",
        source_file_line="jev-harness/src/state/options.mjs:607 (lineText)", is_nudge=False),

    # -- damage
    "Damage is N.": V(verdict="keep", shorter_wording="",
        reason="needed (which move to pick turns on damage; damage numbers are taught nowhere)",
        fact_kind_and_id="",
        source_file_line="jev-harness/src/state/options.mjs:426-430 (moveFacts)", is_nudge=False),
    "Damage is N per shot.": V(verdict="keep", shorter_wording="",
        reason="needed (per-shot damage of the fan volley; taught nowhere)",
        fact_kind_and_id="",
        source_file_line="jev-harness/src/state/options.mjs:427 (moveFacts) + volleyDamage", is_nudge=False),
    "Damage is N up close.": V(verdict="cut", shorter_wording="",
        reason="it repeats another clause of the same option (band list's first entry says the same N within its range)",
        fact_kind_and_id="",
        source_file_line="jev-harness/src/state/options.mjs:426 (moveFacts) + peakAt", is_nudge=False),
    "Damage is N up close per shot.": V(verdict="shorten", shorter_wording="Damage is N per shot.",
        reason="shorten: 'up close' repeats the band list's first entry; keep the per-shot volley fact",
        fact_kind_and_id="",
        source_file_line="jev-harness/src/state/options.mjs:426 (moveFacts) + peakAt + volleyDamage", is_nudge=False),
    "Its damage drops with distance: N (fall N) within about N, N (fall N) to about N, N (fall N) to about N, N (fall N) to about N, and nothing past that.": V(
        verdict="shorten",
        shorter_wording="Its damage drops with distance: N within about N, N to about N, N to about N, N to about N, and nothing past that.",
        reason="shorten: damage bands + range end are needed (damage at distance); the (fall N) tags duplicate Fact School phase teaching",
        fact_kind_and_id="knocks_down special/Henry/blastpush/knocks_down/w0/v0",
        source_file_line="jev-harness/src/state/options.mjs:523-531 (reachText)", is_nudge=False),
    "Its damage drops with distance: N within about N, and nothing past that.": V(verdict="keep", shorter_wording="",
        reason="needed (damage at distance + range end for the arrow fan; taught nowhere)",
        fact_kind_and_id="",
        source_file_line="jev-harness/src/state/options.mjs:529 (reachText)", is_nudge=False),
    "At the enemy's distance now it hits for N.": V(verdict="threat-dependent", shorter_wording="",
        reason="needed (damage at THIS distance; shown when in range below the band peak)",
        fact_kind_and_id="",
        source_file_line="jev-harness/src/state/options.mjs:531 (reachText)", is_nudge=False),
    "It flies until it hits and does the same damage at any distance.": V(verdict="keep", shorter_wording="",
        reason="needed (range-invariance is the far-shot choice argument for the piercing arrow; taught nowhere)",
        fact_kind_and_id="",
        source_file_line="jev-harness/src/state/options.mjs:521 (reachText)", is_nudge=False),
    "It flies until it hits: N in its first N ticks out, then N.": V(verdict="keep", shorter_wording="",
        reason="needed (close-vs-far damage phases of punch_Fa; taught nowhere)",
        fact_kind_and_id="",
        source_file_line="jev-harness/src/state/options.mjs:519 (reachText)", is_nudge=False),

    # -- fan geometry
    "Each press fires a fan of N: one straight along your line at N a tick, two drifting N a tick off it, one each way, at N forward, and two drifting N a tick off it, one each way, at N forward.": V(
        verdict="cut", shorter_wording="",
        reason="no decision depends on it (static drift numbers; owner 12-06 example; spread concept taught)",
        fact_kind_and_id="what_it_does special/Henry/5_arrow/what_it_does/w2/v0",
        source_file_line="jev-harness/src/state/options.mjs:641-650 (fanText)", is_nudge=False),
    "As they come level with the enemy now, those are about N and N off your line.": V(verdict="keep", shorter_wording="",
        reason="needed (per-ask lateral reach of the side arrows at this distance; not in state, not taught)",
        fact_kind_and_id="",
        source_file_line="jev-harness/src/state/options.mjs:649 (fanText)", is_nudge=False,
        unsure="the free test removed this with the fan sentence and picks barely moved; keep per council keep-list but re-probe alone"),
    "Pressing Attack again while it fires repeats it for as long as the MP lasts: each round is N more shots of N for N MP and takes N ticks.": V(
        verdict="shorten",
        shorter_wording="Pressing Attack again while it fires repeats it: each round takes N ticks.",
        reason="shorten: counts + MP per round duplicate Fact School volley teaching; keep only the untaught round time",
        fact_kind_and_id="volley special/Henry/5_arrow/volley/w0/v0",
        source_file_line="jev-harness/src/state/options.mjs:652-664 (volleyText)", is_nudge=False),

    # -- guard costs (outcomes taught per move; exact numbers add nothing over the taught 30-cap rule)
    "Guard cost N.": V(verdict="cut", shorter_wording="",
        reason="Fact School already teaches it (per-move guard outcome; what the number adds over the taught break rule is nil)",
        fact_kind_and_id="block_interaction special/Henry/blastpush/block_interaction/w0/v0",
        source_file_line="jev-harness/src/state/options.mjs:609-619 (guardText)", is_nudge=False),
    "Guard cost N a shot.": V(verdict="cut", shorter_wording="",
        reason="Fact School already teaches it (per-hit guard outcome for the fan moves)",
        fact_kind_and_id="block_interaction special/Henry/5_arrow/block_interaction/w0/v0",
        source_file_line="jev-harness/src/state/options.mjs:619 (guardText)", is_nudge=False),

    # -- per-ask hit outcome at the current fall meter (the follow-up decision turns on this)
    "On the enemy as it is now, its hit dizzies it.": V(verdict="keep", shorter_wording="",
        reason="needed (this hit dizzies NOW at this meter: press the attack vs reset; meter arithmetic is not statable from state alone)",
        fact_kind_and_id="",
        source_file_line="jev-harness/src/state/options.mjs:693-698 (effects/hitOutcome)", is_nudge=False),
    "On the enemy as it is now, its hit only staggers it.": V(verdict="keep", shorter_wording="",
        reason="needed (this hit only staggers NOW: do not over-commit; same as above)",
        fact_kind_and_id="",
        source_file_line="jev-harness/src/state/options.mjs:693-698 (effects/hitOutcome)", is_nudge=False),
    "On the enemy as it is now, its hit knocks it down, which stops its attack and buys time.": V(verdict="keep", shorter_wording="",
        reason="needed (this hit knocks down NOW: free follow-up window; per-ask meter application)",
        fact_kind_and_id="",
        source_file_line="jev-harness/src/state/options.mjs:693-698 (effects/hitOutcome)", is_nudge=False),

    # -- falling body (state shows falling; rule taught; only the landing clock is new)
    "The enemy is falling, and this hit is strong enough to touch a falling body (fall N, over N), until it lands in N ticks.": V(
        verdict="shorten", shorter_wording="The enemy lands in N ticks.",
        reason="shorten: 'is falling' is in state (doing), the fall-40 rule + fall numbers are taught; keep only the landing clock, which state lacks",
        fact_kind_and_id="falling_body_hit game_rule/Henry/blastpush/falling_body_hit/w0/v0",
        source_file_line="jev-harness/src/state/options.mjs:28-30 (fallingFact)", is_nudge=False),
    "The enemy is falling, and this hit is strong enough to touch a falling body (fall N, over N).": V(
        verdict="cut", shorter_wording="",
        reason="the state already shows it (doing=falling) + Fact School already teaches it (which hits touch); no landing clock here so nothing is new",
        fact_kind_and_id="falling_body_hit game_rule/Henry/blastpush/falling_body_hit/w0/v0",
        source_file_line="jev-harness/src/state/options.mjs:28-30 (fallingFact)", is_nudge=False),
    "The enemy is falling, and this hit (fall N) is too weak to touch a falling body: it passes through until the enemy is up.": V(
        verdict="cut", shorter_wording="",
        reason="Fact School already teaches it (punch_Fa fall cannot touch a falling body) + the state already shows it (falling)",
        fact_kind_and_id="falling_body_hit game_rule/Rudolf/punch_Fa/falling_body_hit/w0/v0",
        source_file_line="jev-harness/src/state/options.mjs:31 (fallingFact)", is_nudge=False),

    # -- pain window (state shows open_ticks + vulnerable; the lands/recovers verdict is the follow-up window)
    "The enemy is in the dance of pain for N more ticks: it cannot act or block.": V(verdict="cut", shorter_wording="",
        reason="the state already shows it (threat open_ticks + vulnerable flag carry the number and the cannot-act fact)",
        fact_kind_and_id="",
        source_file_line="jev-harness/src/state/options.mjs:600 (painText)", is_nudge=False),
    "Your keys go in N ticks from now and this lands N ticks after them, before it recovers.": V(
        verdict="threat-dependent", shorter_wording="",
        reason="needed (arrival-vs-window verdict: this hit lands inside the window; the follow-up-window fact the menu should give)",
        fact_kind_and_id="",
        source_file_line="jev-harness/src/state/options.mjs:599 (painText uses keysIn:58)", is_nudge=False),
    "It recovers before this lands.": V(verdict="threat-dependent", shorter_wording="",
        reason="needed (arrival-vs-window verdict: do not pick this now; same window fact, negative case)",
        fact_kind_and_id="",
        source_file_line="jev-harness/src/state/options.mjs:598 (painText)", is_nudge=False),
    "The enemy is helpless right now, so this cannot be answered or blocked.": V(
        verdict="threat-dependent", shorter_wording="",
        reason="needed (hit lands inside a non-pain window such as cast/frozen frames; not derivable from state for frozen/casting)",
        fact_kind_and_id="",
        source_file_line="jev-harness/src/state/options.mjs:198 (buildOptions)", is_nudge=False),

    # -- melee leap (jump_sword)
    "Leap forward about N and strike, reaching about N.": V(verdict="shorten",
        shorter_wording="Leap forward and strike, reaching about N.",
        reason="shorten: the travel distance is taught; keep the untaught strike reach (the close-in decision turns on it)",
        fact_kind_and_id="what_it_does special/Rudolf/jump_sword/what_it_does/w0/v0",
        source_file_line="jev-harness/src/state/options.mjs:849 (describeMelee)", is_nudge=False),
    "Its strike sends a normal ball it touches back at the thrower.": V(verdict="cut", shorter_wording="",
        reason="Fact School already teaches it (strike sends a normal ball back)",
        fact_kind_and_id="ball_reflect game_rule/Rudolf/jump_sword/ball_reflect/w0/v0",
        source_file_line="jev-harness/src/state/options.mjs:486-490 (ballBackText)", is_nudge=False),
    "The enemy is already inside its reach.": V(verdict="keep", shorter_wording="",
        reason="needed (reach against the current distance: no walk-in needed; council keep-list)",
        fact_kind_and_id="",
        source_file_line="jev-harness/src/state/options.mjs:194 (buildOptions)", is_nudge=False),
    "The enemy is out of its reach, so this means closing in first.": V(verdict="keep", shorter_wording="",
        reason="needed (reach against the current distance: walk-in needed first; council keep-list)",
        fact_kind_and_id="",
        source_file_line="jev-harness/src/state/options.mjs:197 (buildOptions)", is_nudge=False),
    "You are not level with the enemy, so this needs you to line up first.": V(verdict="cut", shorter_wording="",
        reason="the state already shows it (threat line_gap) and the line-up is automatic",
        fact_kind_and_id="",
        source_file_line="jev-harness/src/state/options.mjs:196 (buildOptions)", is_nudge=False),

    # -- clash wording (what-beats-what belongs in Fact School per council; ball class + matchups taught)
    "Ball-breaker.": V(verdict="cut", shorter_wording="",
        reason="Fact School already teaches it (blastpush produces a ball-breaker)",
        fact_kind_and_id="ball_class special/Henry/blastpush/ball_class/w0/v0",
        source_file_line="jev-harness/src/state/options.mjs:483 (CLASH_TEXT)", is_nudge=False),
    "Piercing ball.": V(verdict="cut", shorter_wording="",
        reason="Fact School already teaches it (super_arrow produces a piercing ball)",
        fact_kind_and_id="ball_class special/Henry/super_arrow/ball_class/w0/v0",
        source_file_line="jev-harness/src/state/options.mjs:484 (CLASH_TEXT)", is_nudge=False),
    "It wipes out any ball or thrown weapon it meets and flies on, except another ball-breaker, which vanishes with it": V(
        verdict="cut", shorter_wording="",
        reason="Fact School already teaches it (blastpush vs normal/piercing/breaker matchups)",
        fact_kind_and_id="ball_clash special/Henry/blastpush/ball_clash/w0/v0",
        source_file_line="jev-harness/src/state/options.mjs:483 (CLASH_TEXT)", is_nudge=False),
    "It goes through normal balls and thrown weapons, wiping them out": V(verdict="cut", shorter_wording="",
        reason="Fact School already teaches it (super_arrow vs normal ball/throw-weapon matchups)",
        fact_kind_and_id="ball_clash special/Henry/super_arrow/ball_clash/w0/v0",
        source_file_line="jev-harness/src/state/options.mjs:484 (CLASH_TEXT)", is_nudge=False),
    "a ball-breaker wipes it out, and another piercing ball vanishes with it": V(verdict="cut", shorter_wording="",
        reason="Fact School already teaches it (super_arrow vs breaker/piercing matchups)",
        fact_kind_and_id="ball_clash special/Henry/super_arrow/ball_clash/w0/v0",
        source_file_line="jev-harness/src/state/options.mjs:484 (CLASH_TEXT)", is_nudge=False),
    "it breaks an ice column and flies on.": V(verdict="cut", shorter_wording="",
        reason="no decision depends on it (no ice columns threaten in any slice game; static capability text)",
        fact_kind_and_id="",
        source_file_line="jev-harness/src/state/options.mjs:483-484 (CLASH_TEXT tail)", is_nudge=False,
        unsure="untaught anywhere; cut only because never relevant in-slice (verified: no ice-column danger rows in the 8 games); revisit if Freeze/Deep columns matter"),

    # -- utilities
    "Turn invisible for N ticks; your MP does not refill meanwhile.": V(verdict="cut", shorter_wording="",
        reason="Fact School already teaches it (disappear hides you ~180 ticks; MP does not refill while invisible); halves do not split (imperative first half), verdict covers both",
        fact_kind_and_id="what_it_does special/Rudolf/disappear/what_it_does/w0/v0 + mp_paused_effect special/Rudolf/disappear/mp_paused_effect/w0/v0",
        source_file_line="jev-harness/src/state/options.mjs:777 (UTILITY_TEXT.invisible)", is_nudge=False),
    "Create copies of yourself that fight on your side.": V(verdict="cut", shorter_wording="",
        reason="Fact School already teaches it (+man makes 2 10-HP copies that fight for you)",
        fact_kind_and_id="clones_count_hp special/Rudolf/+man/clones_count_hp/w0/v0",
        source_file_line="jev-harness/src/state/options.mjs:788 (UTILITY_TEXT.clone)", is_nudge=False),
    "Lift into the air every enemy within N in front of you or N behind, up to N off your line (N within N), N ticks after the keys, and keep them up while it plays: they cannot act until they come down, and the drop costs each one N HP.": V(
        verdict="shorten",
        shorter_wording="Lift into the air the enemies around you, up to N off your line (N within N), N ticks after the keys, and keep them up while it plays: they cannot act until they come down.",
        reason="shorten: the front/behind ranges, the 20-HP drop and no-flip are taught; keep untaught depth bands, startup and the lockdown",
        fact_kind_and_id="what_it_does special/Henry/flute/what_it_does/w1/v0",
        source_file_line="jev-harness/src/state/options.mjs:781-785 (UTILITY_TEXT.lift)", is_nudge=False),
    "It plays for N ticks and you cannot move until it ends.": V(verdict="shorten",
        shorter_wording="You cannot move until it ends.",
        reason="shorten: the 109-tick duration is taught; keep the untaught self-lock",
        fact_kind_and_id="duration special/Henry/flute/duration/w0/v0",
        source_file_line="jev-harness/src/state/options.mjs:785 (UTILITY_TEXT.lift tail)", is_nudge=False),
}


# ------------------------------------------------------- shorten application
def _fall_parens(raw):
    return re.sub(r" \(fall \d+\)", "", raw)


def _per_shot(raw):
    m = re.search(r"Damage is (\d+) up close per shot\.", raw)
    return "Damage is %s per shot." % m.group(1)


def _volley(raw):
    m = re.search(r"takes (\d+) ticks", raw)
    return "Pressing Attack again while it fires repeats it: each round takes %s ticks." % m.group(1)


def _leap(raw):
    return re.sub(r"Leap forward about \d+ and strike", "Leap forward and strike", raw)


def _lands(raw):
    m = re.search(r"until it lands in (\d+) ticks", raw)
    return "The enemy lands in %s ticks." % m.group(1)


def _flute_a(raw):
    m = re.search(r"up to (\d+) off your line \((\d+) within (\d+)\), (\d+) ticks after the keys", raw)
    a, b, c, d = m.groups()
    return ("Lift into the air the enemies around you, up to %s off your line "
            "(%s within %s), %s ticks after the keys, and keep them up while it plays: "
            "they cannot act until they come down." % (a, b, c, d))


SHORTEN = {
    norm("Its damage drops with distance: N (fall N) within about N, N (fall N) to about N, N (fall N) to about N, N (fall N) to about N, and nothing past that."): _fall_parens,
    norm("Damage is N up close per shot."): _per_shot,
    norm("Pressing Attack again while it fires repeats it for as long as the MP lasts: each round is N more shots of N for N MP and takes N ticks."): _volley,
    norm("Leap forward about N and strike, reaching about N."): _leap,
    norm("The enemy is falling, and this hit is strong enough to touch a falling body (fall N, over N), until it lands in N ticks."): _lands,
    norm("Lift into the air every enemy within N in front of you or N behind, up to N off your line (N within N), N ticks after the keys, and keep them up while it plays: they cannot act until they come down, and the drop costs each one N HP."): _flute_a,
    norm("It plays for N ticks and you cannot move until it ends."): lambda raw: "You cannot move until it ends.",
}


# ---------------------------------------------------------------- pipeline
def load_slice_texts():
    games = [json.loads(line) for line in RUNS.open(encoding="utf-8")]
    games = [g for g in games if g.get("run") and g.get("status") == 0
             and g["fighter"] in ("Henry", "Rudolf")]
    texts = []  # (run, tick, option, text)
    for g in games:
        rows = [json.loads(line) for line in (RUNS.parent / g["run"] / "judgements.jsonl").open(encoding="utf-8")]
        for row in rows[1:]:  # first ask has no criteria: skip
            crit = (row.get("questions") or {}).get("action", {}).get("criteria")
            if not isinstance(crit, dict):
                continue
            for name, text in crit.items():
                if name.startswith("special_") and isinstance(text, str):
                    texts.append((g["run"], row.get("tick"), name, text))
    return texts


def build_table(texts):
    agg = defaultdict(lambda: {"opts": set(), "n": 0, "ex": None})
    for run, tick, name, text in texts:
        for cl in split_clauses(text):
            key = norm(cl)
            e = agg[key]
            e["opts"].add(name)
            e["n"] += 1
            if e["ex"] is None:
                e["ex"] = "%s/%s" % (run, tick)
    observed = set(agg)
    missing = set(VERDICTS) - observed
    extra = observed - set(VERDICTS)
    assert not missing, "verdicts never observed: %s" % sorted(missing)
    assert not extra, "observed clauses without verdict: %s" % sorted(extra)
    rows = []
    for key, e in agg.items():
        v = VERDICTS[key]
        rows.append({
            "clause": key,
            "option_names": sorted(e["opts"]),
            "count": e["n"],
            "verdict": v["verdict"],
            "shorter_wording": v.get("shorter_wording", ""),
            "reason": v["reason"],
            "fact_kind_and_id": v.get("fact_kind_and_id", ""),
            "source_file_line": v["source_file_line"],
            "is_nudge": v["is_nudge"],
            "example_run_tick": e["ex"],
        })
        if v.get("unsure"):
            rows[-1]["reason"] += " UNSURE: " + v["unsure"]
    rows.sort(key=lambda r: -r["count"])
    return rows


def apply(text):
    """Apply cuts + shortens to one option text; returns the new text."""
    parts = []
    for cl in split_clauses(text):
        key = norm(cl)
        v = VERDICTS[key]["verdict"]
        if v == "cut":
            continue
        if v == "shorten":
            cl = SHORTEN[key](cl)
        if cl and cl[-1] not in ".!?":
            cl += "."
        parts.append(cl)
    return " ".join(parts)


def main():
    texts = load_slice_texts()
    rows = build_table(texts)
    (HERE / "M2.json").write_text(json.dumps(rows, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    n_cut = sum(r["count"] for r in rows if r["verdict"] == "cut")
    n_short = sum(r["count"] for r in rows if r["verdict"] == "shorten")
    n_keep = sum(r["count"] for r in rows if r["verdict"] in ("keep", "threat-dependent"))
    before = sum(len(t) for _, _, _, t in texts)
    after = sum(len(apply(t)) for _, _, _, t in texts)
    print("slice option texts: %d  distinct clauses: %d" % (len(texts), len(rows)))
    print("clause occurrences: cut=%d shorten=%d keep/threat=%d" % (n_cut, n_short, n_keep))
    print("chars: before=%d after=%d saved=%d  (~%d tokens at chars/4)" % (before, after, before - after, (before - after) // 4))
    print()
    for r in rows:
        print("[%5d] %-16s %s" % (r["count"], r["verdict"], r["clause"][:110]))
    print()
    for run, tick in [("2026-12-05T00-46-57", 22), ("2026-12-05T00-57-11", 8)]:
        print("=" * 100)
        print("BEFORE/AFTER run=%s tick=%s" % (run, tick))
        for (_, _, name, text) in [x for x in texts if x[0] == run and x[1] == tick]:
            new = apply(text)
            print("----- %s  (%d -> %d chars)" % (name, len(text), len(new)))
            print("BEFORE: " + text)
            print("AFTER:  " + (new if new else "(empty - option name only)"))
            print()


if __name__ == "__main__":
    main()