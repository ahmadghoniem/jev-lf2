"""Slice M4: special_* options of Deep and Davis only, any game where they are our fighter.

Reads the student-seen menu text from the 25 paired-t5-loop games (judgements rows
with a run and status 0; only the 4 games where our fighter is Deep or Davis can
contain our slice's options), splits each special_* option text into clauses,
normalises numbers, counts, applies the verdicts below, and writes M4.json.

Clause rules (per brief): split on (?<=[.!?])\\s+; split on '; ' only where both
halves stand alone (each half >= 3 words). Numbers \\d+(\\.\\d+)? -> N.
Counts are option-text occurrences across all asks in the 4 slice games
(first-ask rows have no criteria and are skipped).
"""
import json
import re
from collections import Counter, defaultdict
from pathlib import Path

BASE = Path(__file__).resolve().parent
HARNESS = Path("C:/LF2-Remastered/jev-harness")
RUNS = {  # our-fighter games in paired-t5-loop.jsonl (run + status 0)
    "2026-12-05T08-52-51": "Deep vs Davis",
    "2026-12-05T08-54-13": "Deep vs Freeze",
    "2026-12-05T08-55-48": "Davis vs Dennis",
    "2026-12-05T08-57-22": "Davis vs Louis",
}

SENT = re.compile(r"(?<=[.!?])\s+")
NUM = re.compile(r"\d+(\.\d+)?")


def split_clauses(text):
    """Split into clauses; return [(clause, sep_after)] where sep_after is '; ' or ' '."""
    out = []
    for part in SENT.split(text.strip()):
        if "; " in part:
            halves = part.split("; ")
            if all(len(h.split()) >= 3 for h in halves):
                for i, h in enumerate(halves):
                    out.append((h, "; " if i < len(halves) - 1 else " "))
                continue
        out.append((part, " "))
    return [(c, s) for c, s in out if c]


def norm(s):
    return NUM.sub("N", s)


# verdict, shorter (normalised, N = number kept), reason, fact, source, nudge
# shorter_keep: which numbers of the raw clause (in order) fill the N slots.
V = {}
def row(clause, option_names, verdict, reason, source,
        shorter="", keep_idx=None, fact="", nudge=False):
    V[clause] = {"option_names": option_names, "verdict": verdict,
                 "shorter": shorter, "keep_idx": keep_idx or [],
                 "reason": reason, "fact": fact, "source": source,
                 "nudge": nudge}

MELEE6 = ["special_dash_sword", "special_jump_sword_Da", "special_jump_sword_Uj",
          "special_jumphit", "special_many_punch", "special_singlong"]
SHOT2 = ["special_ball1", "special_blast"]
LEAP2 = ["special_jump_sword_Uj", "special_jumphit"]
ALL8 = SHOT2 + ["special_dash_sword", "special_jump_sword_Da",
                "special_jump_sword_Uj", "special_jumphit",
                "special_many_punch", "special_singlong"]
KB7 = ["special_ball1", "special_blast", "special_dash_sword",
       "special_jump_sword_Da", "special_jump_sword_Uj",
       "special_jumphit", "special_singlong"]

row("MP cost N.", ALL8, "keep",
    "needed: the per-move price. The state shows current MP (me.mp) but not what each "
    "move costs, so the afford/volley-plan decision turns on this number.",
    "src/state/options.mjs:365 (mpLine; attached in buildOptions)")
row("Its strike sends a normal ball it touches back at the thrower.", MELEE6, "cut",
    "Fact School already teaches it: a strike meeting a normal ball sends it back. "
    "Static what-beats-what belongs in school, not the per-ask menu.",
    "src/state/options.mjs:490 (ballBackText, via moveFacts)",
    fact="ball_reflect: game_rule/Davis/singlong/ball_reflect/w0/v0 "
         "(one per strike move; e.g. game_rule/Deep/jump_sword_Uj/ball_reflect/w0/v0)",
    nudge=True)
row("On the enemy as it is now, its hit knocks it down, which stops its attack and buys time.",
    KB7, "shorten",
    "needed: the knockdown verdict at the enemy's current fall meter (follow-up window). "
    "The tail restates why knockdowns matter, which school already teaches.",
    "src/state/options.mjs:698 (hitOutcome, via effects) + fall_meter from state",
    shorter="On the enemy as it is now, its hit knocks it down.")
row("It hits N ticks after the keys.", MELEE6, "keep",
    "needed: keys-to-impact timing. Feeds the arrive-before-threat/recovery decision.",
    "src/state/options.mjs:471 (fireText, melee branch)")
row("Damage is N.", MELEE6, "keep",
    "needed: base damage. The pick-which-hit decision turns on this number.",
    "src/state/options.mjs:429 (moveFacts, special-melee branch)")
row("Guard cost N.", MELEE6, "keep",
    "needed: whether the enemy's block holds. Per-move number, not in state; "
    "state shows only the enemy guard meter.",
    "src/state/options.mjs:619 (guardText)")
row("The enemy is already inside its reach.", MELEE6, "keep",
    "needed: reach verdict against the current distance (no walk-in needed). Reach is "
    "per-move and not in state; distance alone does not give the verdict.",
    "src/state/options.mjs:194 (buildOptions melee in-reach branch)")
row("Leap forward about N and strike on the way down, reaching about N", LEAP2, "keep",
    "needed: how the move delivers (leap) plus its reach number, against the current "
    "distance. First half of one sentence; second half cut below.",
    "src/state/options.mjs:849 (describeMelee, leaps branch)")
row("it catches an enemy as he lands from a jump.", LEAP2, "cut",
    "no decision depends on it: static move trivia. When the enemy is actually airborne "
    "the per-ask leap-timing sentence (leapText) gives the live version.",
    "src/state/options.mjs:849 (describeMelee, followUp tail)")
row("It leaves N ticks after the keys, and flies N a tick.", SHOT2, "keep",
    "needed: startup plus flight speed. Feeds the arrival-timing decision, including "
    "against a moving/steering threat where the at-distance verdict alone is not enough.",
    "src/state/options.mjs:478 (fireText, ranged branch)")
row("Misses if overlapping (under about N away).", SHOT2, "cut",
    "Fact School already teaches it: a ball fired while overlapping spawns past the "
    "body and misses. The exact per-move threshold is the only extra, and it matters "
    "only in the rare overlapping asks (state distance shows those).",
    "src/state/options.mjs:469 (fireText minNote) + spawnDeadzone :375",
    fact="rule_ball_rules: game_rule/rules/ball_overlap_miss/rule_ball_rules/w0/v0")
row("Normal ball.", SHOT2, "cut",
    "Fact School already teaches it per move (what the shot is). The free test found "
    "removing ball-class sentences barely moves the model's picks.",
    "src/state/options.mjs:498 (ballClassText)",
    fact="ball_class: special/Deep/blast/ball_class/w0/v0 "
         "(and special/Davis/ball1/ball_class/w0/v0)")
row("Enemy ice sends it back as ice.", SHOT2, "keep",
    "needed in ice matchups (our ball meets enemy ice): not in state and not taught in "
    "Fact School. Static, so a school candidate long-term; cutting it here would leave a "
    "gap against Freeze.",
    "src/state/options.mjs:498 (ballClassText, ICE_TURNS branch)")
row("Guard cost N a shot.", SHOT2, "keep",
    "needed: per-shot guard cost for volley shots; same block-breaking decision as Guard cost.",
    "src/state/options.mjs:619 (guardText, volley branch)")
row("At the enemy's distance now it gets there about N ticks after the keys.", SHOT2, "keep",
    "needed: arrival timing at the current distance. Core per-ask timing fact.",
    "src/state/options.mjs:475 (fireText, arrival at distance)")
row("Cast the attack.", SHOT2, "cut",
    "no decision depends on it: redundant verb (owner 12-06). Says nothing about timing, "
    "reach, damage or cost.",
    "src/state/options.mjs:504 (reachText aims branch)")
row("You may step closer to the enemy’s line before casting.", SHOT2, "cut",
    "no decision depends on it: permission the executor already has. Line gap is in state "
    "(threats.line_gap); the live walk-in-first instruction stays for truly off-line shots.",
    "src/state/options.mjs:606 (lineText, near-line branch)")
row("The enemy is N off your line: you walk into line first, before it goes off.",
    SHOT2, "threat-dependent",
    "needed when shown (shot, enemy truly off line): walk-into-line-first plus the measured "
    "gap, which sets the walk-in time. Keep conditional.",
    "src/state/options.mjs:607 (lineText, off-line branch)")
row("The enemy is out of its reach, so this means closing in first.", MELEE6, "keep",
    "needed: reach verdict against the current distance (walk-in required, changes plan "
    "and arrival time).",
    "src/state/options.mjs:197 (buildOptions melee out-of-reach branch)")
row("Strike from where you stand, reaching about N.", ["special_jump_sword_Da"], "keep",
    "needed: delivery plus reach number, against the current distance.",
    "src/state/options.mjs:852 (describeMelee, standing branch)")
row("Rush forward about N while striking, reaching about N.", ["special_dash_sword"], "keep",
    "needed: delivery (committed rush) plus travel and reach numbers.",
    "src/state/options.mjs:851 (describeMelee, far branch)")
row("Its damage drops with distance: N within about N, and nothing past that.", ["special_blast"], "keep",
    "needed: damage profile plus hard range limit. The pick/walk-in/no-shot decision "
    "turns on it; school teaches knockdown, not the profile.",
    "src/state/options.mjs:528 (reachText, falloff branch)")
row("Pressing Attack again while it fires keeps it going: N shots of N in all (N), over N ticks, "
    "for N MP (the first shot alone N).", ["special_blast"], "shorten",
    "needed in part: the commitment span (over N ticks). Shot counts and MP totals are "
    "Fact School volley knowledge; first-shot cost stays in the MP cost line.",
    "src/state/options.mjs:672 (volleyText, plain branch)",
    shorter="Pressing Attack again while it fires keeps it going, over N ticks.",
    keep_idx=[3],
    fact="volley (part taught): special/Deep/blast/volley/w0/v0")
row("Damage is N up close per shot.", ["special_blast"], "keep",
    "needed: damage at this distance for the volley (peak of the falloff).",
    "src/state/options.mjs:426 (moveFacts) + peakAt :633 + volleyDamage :622")
row("Leap forward about N and strike, reaching about N.", ["special_singlong"], "keep",
    "needed: delivery (leap) plus reach number, against the current distance.",
    "src/state/options.mjs:849 (describeMelee, leaps branch)")
row("You are not level with the enemy, so this needs you to line up first.", MELEE6, "keep",
    "needed: lane verdict (line-up required). Lane gap is in state; the consequence is not.",
    "src/state/options.mjs:196 (buildOptions melee misaligned branch)")
row("Rush forward about N while striking, reaching about N, hitting up to N times if each connects: "
    "N at ticks N, N and N (fall N each), then N at tick N (fall N), counted from the keys.",
    ["special_many_punch"], "shorten",
    "needed in part: delivery plus reach. The tick/fall tail is Fact School dizzy_impacts "
    "detail (exact ticks, damage, falls); the live knockdown verdict stays per ask.",
    "src/state/options.mjs:851 (describeMelee) + impactsText :858",
    shorter="Rush forward about N while striking, reaching about N.",
    keep_idx=[0, 1],
    fact="dizzy_impacts (tail taught): game_rule/Davis/many_punch/dizzy_impacts/w0/v0")
row("Damage is N in all.", ["special_many_punch"], "keep",
    "needed: total damage across the 4 hits. The pick decision turns on it.",
    "src/state/options.mjs:429 (moveFacts, multi-hit branch)")
row("Guard cost per hit N, N, N and N (N in all).", ["special_many_punch"], "shorten",
    "needed in part: the total guard load. The per-hit split outcome is Fact School "
    "blocked_hits knowledge.",
    "src/state/options.mjs:617 (guardText, per-hit branch)",
    shorter="Guard cost N in all.", keep_idx=[-1],
    fact="blocked_hits (split taught): special/Davis/many_punch/blocked_hits/w0/v0")
row("On the enemy as it is now, its N hits knock it down with the last, which stops its attack "
    "and buys time.", ["special_many_punch"], "shorten",
    "needed: the knockdown verdict at the enemy's current fall meter (follow-up window). "
    "The tail restates why knockdowns matter, already taught.",
    "src/state/options.mjs:691 (hitOutcome, multi-hit meter branch)",
    shorter="On the enemy as it is now, its N hits knock it down with the last.",
    keep_idx=[0])
row("It flies until it hits and does the same damage at any distance.", ["special_ball1"], "keep",
    "needed: unlimited range plus flat damage profile. Contrasts the blast's falloff; "
    "school teaches only that it is a normal ball, not the profile.",
    "src/state/options.mjs:521 (reachText, no-falloff branch)")
row("Pressing Attack again while it fires repeats it for as long as the MP lasts: each round is "
    "N more shots of N for N MP and takes N ticks.", ["special_ball1"], "shorten",
    "needed in part: open-ended repeat plus per-round commitment (takes N ticks). Shot "
    "counts and MP per round are Fact School volley knowledge.",
    "src/state/options.mjs:663 (volleyText, loop branch)",
    shorter="Pressing Attack again repeats it for as long as the MP lasts, each round taking N ticks.",
    keep_idx=[3],
    fact="volley (part taught): special/Davis/ball1/volley/w0/v0")
row("N of each round hit only within about N.", ["special_ball1"], "keep",
    "needed: repeat shots only land close. Decides whether holding Attack at this "
    "distance does anything; not taught in school.",
    "src/state/options.mjs:666 (volleyText, loop-drift note)")
row("Damage is N per shot.", ["special_ball1"], "keep",
    "needed: damage at this distance per volley shot.",
    "src/state/options.mjs:427 (moveFacts) + volleyDamage :622")
row("On the enemy as it is now, its hit only staggers it.", ["special_ball1"], "keep",
    "needed: the hit-effect verdict at the enemy's current fall meter (ball1 never "
    "knocks down; school teaches the fresh-target case, this is the live one).",
    "src/state/options.mjs:698 (hitOutcome, metered single-hit branch)")
row("The enemy is falling, and this hit is strong enough to touch a falling body (fall N, over N), "
    "until it lands in N ticks.", KB7[:6] or KB7, "shorten",
    "needed: live can-hit-falling verdict plus the window (lands in N). The (fall N, over N) "
    "parenthetical restates the taught over-40 gate; the number never changes a decision.",
    "src/state/options.mjs:30 (fallingFact, strong branch)",
    shorter="The enemy is falling, and this hit can touch a falling body, until it lands in N ticks.",
    keep_idx=[2])
row("The enemy is falling, and this hit is strong enough to touch a falling body (fall N, over N).",
    KB7, "shorten",
    "needed when shown (falling, landing unknown): live can-hit verdict. Same gate "
    "parenthetical as above; cut it.",
    "src/state/options.mjs:30 (fallingFact, strong branch, no landing)",
    shorter="The enemy is falling, and this hit can touch a falling body.")
row("Attack from where you stand.", SHOT2, "cut",
    "no decision depends on it: the blocking-stance variant of 'Cast the attack' "
    "(owner 12-06: redundant). Range is unlimited either way.",
    "src/state/options.mjs:504 (reachText, non-aims branch)")
row("The enemy is falling, and this hit (fall N) is too weak to touch a falling body: it passes "
    "through until the enemy is up.", ["special_ball1"], "shorten",
    "needed: live cannot-hit verdict (do not waste the shot). The (fall N) number does not "
    "change it: too weak is too weak.",
    "src/state/options.mjs:31 (fallingFact, weak branch)",
    shorter="The enemy is falling, and this hit is too weak to touch a falling body: "
            "it passes through until the enemy is up.")
row("its hits with fall N pass through it.", ["special_many_punch"], "shorten",
    "needed: the early hits whiff a falling body now. The (fall N) number does not change "
    "it: first three are fall-1, last is fall-70.",
    "src/state/options.mjs:32 (fallingFact, mixed branch, second half)",
    shorter="its first three hits pass through it.")
row("The enemy is N ticks into a jump and lands in N", LEAP2, "threat-dependent",
    "needed when shown (enemy airborne, long-leap move): the interception window. "
    "First half of one leap-timing sentence; keep conditional.",
    "src/state/options.mjs:750 (leapText, first half)")
row("your keys go in N ticks from now and this leap hits N ticks after them.", LEAP2, "threat-dependent",
    "needed when shown: keys-to-leap-hit timing against that window. Second half of the "
    "same sentence; keep conditional.",
    "src/state/options.mjs:751 (leapText, second half)")
row("The enemy is falling: only this move's hits with fall N can touch a falling body, until it "
    "lands in N ticks", ["special_many_punch"], "shorten",
    "needed: only the last (fall-70) hit connects now, plus the window. The (fall N) "
    "number does not change it; name the hit instead. First half of one sentence.",
    "src/state/options.mjs:32 (fallingFact, mixed branch, first half)",
    shorter="The enemy is falling: only this move's last hit can touch a falling body, "
            "until it lands in N ticks",
    keep_idx=[1])
row("The enemy is beyond its reach now.", ["special_blast"], "threat-dependent",
    "needed when shown: live out-of-range verdict at this distance (do not fire). "
    "Keep conditional.",
    "src/state/options.mjs:532 (reachText, falloff now===0)")
row("The enemy is helpless right now, so this cannot be answered or blocked.", 
    ["special_dash_sword", "special_jump_sword_Da", "special_jump_sword_Uj",
     "special_many_punch", "special_singlong"], "threat-dependent",
    "needed when shown: arrival beats the helpless window (free hit). Computed per ask "
    "per option; keep conditional.",
    "src/state/options.mjs:198 (buildOptions, window && inTime)")
row("The enemy is falling: only this move's hits with fall N can touch a falling body",
    ["special_many_punch"], "shorten",
    "needed when shown (falling, landing unknown): only the last hit connects. Same "
    "number-to-name swap as the timed variant.",
    "src/state/options.mjs:32 (fallingFact, mixed branch, first half, no landing)",
    shorter="The enemy is falling: only this move's last hit can touch a falling body")
row("The enemy is in the dance of pain for N more ticks: it cannot act or block.",
    ["special_jumphit", "special_many_punch", "special_singlong"], "threat-dependent",
    "needed when shown: the pain window length (not in state). Keep conditional.",
    "src/state/options.mjs:600 (painText, first half)")
row("The enemy cannot move or block before this arrives.", ["special_blast"], "threat-dependent",
    "needed when shown: arrival beats the reeling window (free shot). Timing against a "
    "threat is per-ask menu material; keep conditional.",
    "src/state/options.mjs:172 (buildOptions, window && shotInTime)")
row("Your keys go in N ticks from now and this lands N ticks after them, before it recovers.",
    ["special_many_punch", "special_singlong"], "threat-dependent",
    "needed when shown: arrival-vs-pain-window timing. Second half of the pain sentence; "
    "keep conditional.",
    "src/state/options.mjs:599 (painText, lands-in-time branch)")
row("It recovers before this lands.", ["special_jumphit"], "threat-dependent",
    "needed when shown: the move is too slow for this pain window (do not pick for the "
    " punish). Even-handed timing fact, computed per option; keep conditional.",
    "src/state/options.mjs:598 (painText, lands-late branch)")

# fix option list typo guard: KB7 slice above for the timed falling clause
V["The enemy is falling, and this hit is strong enough to touch a falling body (fall N, over N), "
  "until it lands in N ticks."]["option_names"] = \
    ["special_blast", "special_dash_sword", "special_jump_sword_Da",
     "special_jump_sword_Uj", "special_jumphit", "special_singlong"]


def render_shorter(raw_clause, template, keep_idx):
    nums = [m.group(0) for m in NUM.finditer(raw_clause)]
    vals = [nums[i] if -len(nums) <= i < len(nums) else "N" for i in keep_idx]
    out = template
    for v in vals:
        out = out.replace("N", str(v), 1)
    return out


def transform(text):
    """Apply cuts/shortens to one raw option text. Returns (new_text, chars_removed)."""
    parts = []
    for clause, sep in split_clauses(text):
        n = norm(clause)
        if n not in V:
            raise KeyError("unverdicted: " + repr(clause))
        v = V[n]
        if v["verdict"] == "cut":
            continue
        if v["verdict"] == "shorten":
            clause = render_shorter(clause, v["shorter"], v["keep_idx"])
        parts.append((clause, sep))
    out = []
    for i, (t, sep) in enumerate(parts):
        last = (i == len(parts) - 1)
        if not last and sep == "; " and parts[i + 1][0][:1].isupper():
            if t and t[-1] not in ".!?":
                t = t + "."
            sep = " "  # '; '-partner was cut: close the sentence
        if not last:
            out.append(t + sep)
        elif t and t[-1] not in ".!?":
            out.append(t + ("." if sep == "; " else ""))
        else:
            out.append(t)
    new = "".join(out)
    return new, len(text) - len(new)


def main():
    counts = Counter()
    opts = defaultdict(set)
    examples = {}
    total_chars = 0
    texts = 0
    saved = 0
    for run in RUNS:
        p = HARNESS / "runs" / run / "judgements.jsonl"
        for line in p.open(encoding="utf8"):
            r = json.loads(line)
            crit = (r.get("questions", {}).get("action", {}) or {}).get("criteria")
            if not crit:
                continue  # first ask of the game: no criteria
            for k, v in crit.items():
                if not k.startswith("special_") or not v:
                    continue
                texts += 1
                total_chars += len(v)
                _, drop = transform(v)
                saved += drop
                for clause, _ in split_clauses(v):
                    n = norm(clause)
                    counts[n] += 1
                    opts[n].add(k)
                    examples.setdefault(n, "%s@%s" % (run, r.get("tick")))
    assert set(counts) == set(V), "missing: %s" % (set(counts) - set(V))
    assert set(V) == set(counts), "extra: %s" % (set(V) - set(counts))
    rows = []
    for n, c in counts.most_common():
        v = V[n]
        rows.append({
            "clause": n,
            "option_names": sorted(opts[n]),
            "count": c,
            "verdict": v["verdict"],
            "shorter_wording": v["shorter"],
            "reason": v["reason"],
            "fact_kind_and_id": v["fact"],
            "source_file_line": v["source"],
            "is_nudge": v["nudge"],
            "example_run_tick": examples[n],
        })
    (BASE / "M4.json").write_text(json.dumps(rows, indent=1, ensure_ascii=False) + "\n",
                                     encoding="utf8")
    cuts = [r for r in rows if r["verdict"] == "cut"]
    shorts = [r for r in rows if r["verdict"] == "shorten"]
    print("slice option texts: %d, chars: %d" % (texts, total_chars))
    print("clauses: %d distinct | keep %d, threat-dependent %d, shorten %d, cut %d" % (
        len(rows), sum(1 for r in rows if r["verdict"] == "keep"),
        sum(1 for r in rows if r["verdict"] == "threat-dependent"),
        len(shorts), len(cuts)))
    print("chars removed: %d (%.1f%% of slice chars), tokens ~ %.0f" %
          (saved, 100.0 * saved / total_chars, saved / 4.0))
    print("\nCUTS:")
    for r in cuts:
        print("  %5d %s" % (r["count"], r["clause"]))
    print("\nSHORTENS:")
    for r in shorts:
        print("  %5d %s\n         -> %s" % (r["count"], r["clause"], r["shorter_wording"]))
    print("\nNUDGES:")
    for r in rows:
        if r["is_nudge"]:
            print("  %5d %s" % (r["count"], r["clause"]))


if __name__ == "__main__":
    main()