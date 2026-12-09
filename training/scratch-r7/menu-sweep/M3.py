"""M3: John + Woody special_* menu clauses the model doesn't need.

Slice: special_* options of John and Woody, in games where they are our
fighter (5 of the 25 paired-t5-loop games; these options only exist then).

Method (same rules/schema for all 6 slices):
- read the STUDENT-seen texts (questions.action.criteria; the top-level
  `criteria.action` is the unstripped teacher copy and is never used),
  skipping each game's first ask (no criteria there);
- split each option text into clauses on (?<=[.!?])\\s+; split on '; ' only
  where both halves stand alone (>=3 tokens + a verb) and outside parens;
- normalise numbers (\\d+(\\.\\d+)? -> N) and count over the slice's asks;
- verdict per distinct normalised clause (keep / cut / shorten /
  threat-dependent), with the source line that writes it.

Writes M3.json (the merge table). No games, no server, no commits.
"""
import json
import re
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path("C:/LF2-Remastered")
RUNS = ROOT / "jev-harness" / "runs"
OUT = ROOT / "jev-harness" / "training" / "scratch-r7" / "menu-sweep"
GAMES = {
    "2026-12-05T08-47-50": "John",
    "2026-12-05T08-49-09": "John",
    "2026-12-05T09-16-29": "John",
    "2026-12-05T08-50-35": "Woody",
    "2026-12-05T08-51-44": "Woody",
}

SENT_SPLIT = re.compile(r"(?<=[.!?])\s+")
NUM = re.compile(r"\d+(\.\d+)?")
VERBS = re.compile(
    r"\b(is|are|was|were|be|leaves|flies|hits|hit|sends|takes|stays|forms|goes|"
    r"wipes|breaks|vanish|vanishes|drops|drop|walks|knocked|knocks|stops|buys|"
    r"lands|recovers|costs|does|passes|dizzies|staggers|adds|reach|needs|faces|"
    r"turns|land|stand|get|plays|works|reaches|steers|touch|passes)\b",
    re.I,
)

OPT = "jev-harness/src/state/options.mjs"
STU = "jev-harness/src/state/student.mjs"


def stands_alone(half):
    toks = half.split()
    return len(toks) >= 3 and bool(VERBS.search(half))


def split_semi(sent):
    segs, depth, cur = [], 0, ""
    i, n = 0, len(sent)
    while i < n:
        ch = sent[i]
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth = max(0, depth - 1)
        if ch == ";" and depth == 0 and i + 1 < n and sent[i + 1] == " ":
            segs.append(cur)
            cur = ""
            i += 2
            continue
        cur += ch
        i += 1
    segs.append(cur)
    merged = [segs[0]]
    for nxt in segs[1:]:
        if stands_alone(merged[-1].strip()) and stands_alone(nxt.strip()):
            merged.append(nxt.strip())
            merged[-2] = merged[-2].strip()
        else:
            merged[-1] = merged[-1] + "; " + nxt
    return [m.strip(" ;") for m in merged if m.strip(" ;")]


def split_clauses(text):
    out = []
    for sent in SENT_SPLIT.split(text.strip()):
        if sent.strip():
            out.extend(split_semi(sent))
    return out


def norm(clause):
    return NUM.sub("N", clause)


# verdict, shorter_wording, reason, fact_kind_and_id, source, is_nudge
# Reasons (fixed set): state shows it / Fact School teaches it / no decision
# depends on it / repeats another clause / needed (which decision).
V = {
"MP cost N.": ("keep", "", "needed (whether the move is affordable now; MP is in state, the cost only here)",
    "", f"{OPT}:365-370 mpLine, :89 cost, :721-725 mpCost", False),
"Costs no MP.": ("keep", "", "needed (marks the one free special; affordability decision)",
    "", f"{OPT}:722 mpCost", False),
"Guard cost N.": ("keep", "", "needed (block math: cost vs guard meter in state; LEDGER 12-02 keeps each move's own numbers on the menu)",
    "", f"{OPT}:610-619 guardText", False),
"Guard cost per hit N and N (N in all).": ("keep", "", "needed (per-hit block math for the 2-hit push; state shows only the meter)",
    "", f"{OPT}:617 guardText", False),
"Guard cost per hit N, N and N (N in all).": ("keep", "", "needed (per-hit block math for the 3-hit rush)",
    "", f"{OPT}:617 guardText", False),
"Damage is N.": ("keep", "", "needed (picking a hit turns on its damage; house rule 12-02 keeps damage on the menu)",
    "", f"{OPT}:426-430 moveFacts", False),
"Damage is N in all.": ("keep", "", "needed (total over the multi-hit rush)",
    "", f"{OPT}:429 moveFacts", False),
"Damage is N up close.": ("keep", "", "needed (peak of the falloff at this distance)",
    "", f"{OPT}:426 moveFacts, :638 peakAt", False),
"Its damage drops with distance: N within about N, and nothing past that.": ("keep", "",
    "needed (reach + damage at the current distance; the only place the max range sits)",
    "", f"{OPT}:524-529 reachText", False),
"It leaves N ticks after the keys, and flies N a tick.": ("keep", "",
    "needed (startup + speed: timing against a threat, interception)",
    "", f"{OPT}:478 fireText", False),
"At the enemy's distance now it gets there about N ticks after the keys.": ("keep", "",
    "needed (arrival tick at the CURRENT distance: the timing-against-threat fact)",
    "", f"{OPT}:475 fireText", False),
"Misses if overlapping (under about N away).": ("keep", "",
    "needed (dead zone vs current distance: minimum reach)",
    "", f"{OPT}:469 fireText", False),
"It leaves N ticks after the keys": ("keep", "",
    "needed (startup of the homing shot)",
    "", f"{OPT}:478 fireText", False),
"its hit is live from N ticks.": ("keep", "",
    "needed (when the homing shot can first connect)",
    "", f"{OPT}:473 fireText", False),
"It hits N ticks after the keys.": ("keep", "",
    "needed (melee arrival tick)",
    "", f"{OPT}:465 fireText", False),
"On the enemy as it is now, its hit knocks it down, which stops its attack and buys time.": ("keep", "",
    "needed (knockdown verdict at the CURRENT fall meter; state shows the meter, the fall->outcome map for this move is only here)",
    "", f"{OPT}:698 hitOutcome via :706-713 effects", False),
"On the enemy as it is now, its N hits knock it down with the last, which stops its attack and buys time.": ("keep", "",
    "needed (which hit of the rush downs the enemy as it is now)",
    "", f"{OPT}:693 hitOutcome", False),
"On the enemy as it is now, its N hits knock it down with the Nnd, which stops its attack and buys time.": ("keep", "",
    "needed (same verdict, mid-rush knockdown; raw text has the ordinal, e.g. '2nd', which the N-normaliser renders 'Nnd')",
    "", f"{OPT}:693 hitOutcome", False),
"The enemy is in the dance of pain for N more ticks: it cannot act or block.": ("threat-dependent", "",
    "needed (open window in ticks + it cannot act: whether the slow field setup lands before recovery)",
    "", f"{OPT}:600 painText", False),
"Your keys go in N ticks from now and this lands N ticks after them, before it recovers.": ("threat-dependent", "",
    "needed (arrival-vs-window comparison for this move now)",
    "", f"{OPT}:599 painText", False),
"The enemy cannot move or block before this arrives.": ("threat-dependent", "",
    "needed (flight time lands inside the current opening; per-ask timing, not a pick recommendation)",
    "", f"{OPT}:172 buildOptions", False),
"The enemy is helpless right now, so this cannot be answered or blocked.": ("threat-dependent", "",
    "needed (melee arrival lands inside the current opening)",
    "", f"{OPT}:198 buildOptions", False),
"The enemy is already inside its reach.": ("keep", "",
    "needed (in-reach verdict at the current distance: close or swing now)",
    "", f"{OPT}:194 buildOptions", False),
"The enemy is out of its reach, so this means closing in first.": ("threat-dependent", "",
    "needed (out-of-reach verdict at the current distance: close first)",
    "", f"{OPT}:197 buildOptions", False),
"You are not level with the enemy, so this needs you to line up first.": ("threat-dependent", "",
    "needed (depth verdict at the current line gap: line up before the melee)",
    "", f"{OPT}:196 buildOptions", False),
"The enemy is N off your line: you walk into line first, before it goes off.": ("threat-dependent", "",
    "needed (line gap vs homing: an aimed shot fired now misses, so line up first)",
    "", f"{OPT}:607 lineText", False),
"Leap forward about N and strike, reaching about N.": ("keep", "",
    "needed (travel + reach: whether the leap connects from here)",
    "", f"{OPT}:849 describeMelee", False),
"Strike from where you stand, reaching about N.": ("keep", "",
    "needed (reach number for the standing punch)",
    "", f"{OPT}:852 describeMelee", False),
"Vanish for N ticks, then reappear N from the nearest enemy on its line, facing it.": ("keep", "",
    "needed (the option's whole gist + landing geometry: where you end up; Fact School teaches only the one-line gist)",
    "what_it_does special/Woody/teleport_Uj/what_it_does/w0/v0 (gist only)", f"{OPT}:765 UTILITY_TEXT.teleport_to_enemy", False),
"It flies until it hits and does the same damage at any distance.": ("keep", "",
    "needed (range class of the shot: no max range, no falloff; no Fact School row teaches DA_action's range)",
    "", f"{OPT}:521 reachText", False),
# --- shorten: keep the per-ask core, drop the flagged padding ---
"Push out at the enemy in front of you: N hits of N (fall N), the first N ticks after the keys.": ("shorten",
    "Push out at the enemy in front of you: N hits of N, the first N ticks after the keys.",
    "needed (hit count, damage, first-hit tick); the (fall N) repeats Fact School",
    "falling_body_hit game_rule/John/force_field/falling_body_hit/w0/v0", f"{OPT}:843 describeMelee", False),
"N ticks after the keys a force field forms about N ahead of where you stand and stays N ticks: an enemy that walks into it is hit for N (fall N) and knocked down, and a block takes that hit at a tenth with no guard cost": ("shorten",
    "N ticks after the keys a force field forms about N ahead of where you stand: an enemy that walks into it is hit for N and knocked down, and a block takes that hit at a tenth with no guard cost",
    "needed (forms-when/where, hit, block-tenth); the stays-N duplicates Fact School duration and (fall N) duplicates falling_body_hit",
    "duration special/John/force_field/duration/w0/v0; falling_body_hit game_rule/John/force_field/falling_body_hit/w0/v0",
    f"{OPT}:842-845 describeMelee", False),
"Rush forward about N while striking, reaching about N, hitting up to N times if each connects: N at ticks N and N (fall N each), then N at tick N (fall N), counted from the keys.": ("shorten",
    "Rush forward about N while striking, reaching about N, hitting up to N times if each connects: N at ticks N and N each, then N at tick N, counted from the keys.",
    "needed (travel, reach, per-hit ticks); the (fall N) annotations are the owner-flagged noise, tested harmless to remove",
    "falling_body_hit game_rule/Woody/cleg/falling_body_hit/w0/v0", f"{OPT}:851 describeMelee, :858-869 impactsText", False),
"The enemy is falling, and this hit is strong enough to touch a falling body (fall N, over N), until it lands in N ticks.": ("shorten",
    "The enemy is falling, and this hit is strong enough to touch a falling body, until it lands in N ticks.",
    "needed (connects-now verdict + lands-in timing, neither in state); the (fall N, over N) repeats Fact School",
    "falling_body_hit game_rule/John/DA_action/falling_body_hit/w0/v0 (per-move rows exist for all 7 slice moves)",
    f"{OPT}:30 fallingFact", False),
"The enemy is falling, and this hit is strong enough to touch a falling body (fall N, over N).": ("shorten",
    "The enemy is falling, and this hit is strong enough to touch a falling body.",
    "needed (connects-now verdict); the fall numbers repeat Fact School",
    "falling_body_hit game_rule/John/DA_action/falling_body_hit/w0/v0", f"{OPT}:30 fallingFact", False),
"The enemy is falling, and this hit (fall N) is too weak to touch a falling body: it passes through until the enemy is up.": ("shorten",
    "The enemy is falling, and this hit is too weak to touch a falling body: it passes through until the enemy is up.",
    "needed (does-not-connect verdict for the weak push); the (fall N) repeats Fact School",
    "falling_body_hit game_rule/John/force_field/falling_body_hit/w0/v0", f"{OPT}:31 fallingFact", False),
"The enemy is falling: only this move's hits with fall N can touch a falling body, until it lands in N ticks": ("shorten",
    "The enemy is falling: only this move's last hit can touch a falling body, until it lands in N ticks",
    "needed (which hit connects + lands-in timing); which-hit is in Fact School incl. the fall order",
    "falling_body_hit game_rule/Woody/cleg/falling_body_hit/w0/v0 ('only the last hit can touch (falls 20, 20, 70 in order)')",
    f"{OPT}:32 fallingFact", False),
"its hits with fall N pass through it.": ("shorten",
    "its other hits pass through it.",
    "needed (the rest of the rush misses the falling body); fall numbers repeat Fact School",
    "falling_body_hit game_rule/Woody/cleg/falling_body_hit/w0/v0", f"{OPT}:32 fallingFact", False),
"The enemy is falling: only this move's hits with fall N can touch a falling body": ("shorten",
    "The enemy is falling: only this move's last hit can touch a falling body",
    "needed (which hit connects); fall numbers repeat Fact School",
    "falling_body_hit game_rule/Woody/cleg/falling_body_hit/w0/v0", f"{OPT}:32 fallingFact", False),
"Heal yourself: you stand still while it plays and get health back.": ("shorten",
    "You stand still while it plays.",
    "needed (the self-root: cannot act while it plays); the healing is in the option name and Fact School",
    "what_it_does special/John/heal_self/what_it_does/w0/v0; heal_amount special/John/heal_self/heal_amount/w0/v0",
    f"{OPT}:758 UTILITY_TEXT.heal_self", False),
# --- cut: Fact School teaches it ---
"Normal ball.": ("cut", "", "Fact School already teaches it (class of each shot); free test: removing ball-class sentences moved 5/98 picks",
    "ball_class special/John/DA_action/ball_class/w0/v0; special/Woody/ball1/ball_class/w0/v0", f"{OPT}:498 ballClassText", False),
"Enemy ice sends it back as ice.": ("cut", "", "Fact School already teaches it (non-ice normal ball + ice rule; free-test DUPES set, 5/98 moved)",
    "ball_class special/John/DA_action/ball_class/w0/v0 (ice corollary has no verbatim row: see unsure)",
    f"{OPT}:498 ballClassText, ICE_TURNS", False),
"Piercing ball.": ("cut", "", "Fact School already teaches it",
    "ball_class special/John/biscuit/ball_class/w0/v0", f"{OPT}:484 CLASH_TEXT.shots", False),
"It goes through normal balls and thrown weapons, wiping them out": ("cut", "", "Fact School already teaches it (what beats what belongs in Fact School, council 12-06)",
    "ball_clash special/John/biscuit/ball_clash/w0/v0", f"{OPT}:484 CLASH_TEXT.shots", False),
"a ball-breaker wipes it out, and another piercing ball vanishes with it": ("cut", "", "Fact School already teaches it",
    "ball_clash special/John/biscuit/ball_clash/w0/v0", f"{OPT}:484 CLASH_TEXT.shots", False),
"it breaks an ice column and flies on.": ("cut", "", "Fact School already teaches it",
    "ball_clash special/John/biscuit/ball_clash/w0/v0", f"{OPT}:484 CLASH_TEXT.shots", False),
"Its strike sends a normal ball it touches back at the thrower.": ("cut", "", "Fact School already teaches it (strike-vs-ball per move; free-test DUPES set)",
    "ball_reflect game_rule/Woody/cleg/ball_reflect/w0/v0; game_rule/Woody/fly_crash/ball_reflect/w0/v0; game_rule/Woody/super_punch_Ua/ball_reflect/w0/v0; game_rule/John/force_field/ball_reflect/w0/v0",
    f"{OPT}:486-491 ballBackText", False),
"it sends enemy balls back (Deep's ball, Henry's super arrow and ball-breakers vanish; thrown weapons drop).": ("cut", "",
    "Fact School already teaches it (field reflection per move); the parenthetical matchup list is exactly the what-beats-what the council keeps out of the menu",
    "ball_reflect game_rule/John/force_field/ball_reflect/w0/v0", f"{OPT}:845 describeMelee", False),
"It flies until it hits, steers itself to the enemy so it needs no lining up, and does the same damage at any distance.": ("cut", "",
    "Fact School already teaches it (homing yes/no per move + gist); static, nothing per-ask",
    "steers special/John/biscuit/steers/w0/v0; what_it_does special/John/biscuit/what_it_does/w0/v0",
    f"{OPT}:516 reachText", False),
# --- cut: state shows it / nothing depends on it ---
"Cast the attack.": ("cut", "", "no decision depends on it (static opener; free-test NOISE set, 5/98 moved either way)",
    "", f"{OPT}:504 reachText", False),
"Attack from where you stand.": ("cut", "", "no decision depends on it (static opener; for the homing shot the no-line-up content is the steers fact above)",
    "", f"{OPT}:504 reachText", False),
"You may step closer to the enemy\u2019s line before casting.": ("cut", "", "no decision depends on it (aligned = nothing to do; a bare permission with no number)",
    "", f"{OPT}:606 lineText", False),
"It is cast where you stand, with no walk in or lining up first.": ("cut", "",
    "no decision depends on it (static; the gist is the what_it_does fact)",
    "what_it_does special/John/force_field/what_it_does/w0/v0", f"{OPT}:192 buildOptions", False),
"The enemy faces you now, so unless it turns you land in front of it.": ("cut", "",
    "the state already shows it (threats[0].facing + me.facing; the facing->landing-side XOR needs no menu copy)",
    "", f"{OPT}:764 UTILITY_TEXT.teleport_to_enemy", False),
"The enemy faces the way you face now, so unless it turns you land behind its back.": ("cut", "",
    "the state already shows it (same facings as above)",
    "", f"{OPT}:763 UTILITY_TEXT.teleport_to_enemy", False),
}


def main():
    clause_count = Counter()
    clause_options = defaultdict(set)
    clause_example = {}
    ask_count = 0
    opt_asks = Counter()
    before_chars = 0
    full_texts = defaultdict(set)
    for run in GAMES:
        for line in open(RUNS / run / "judgements.jsonl", encoding="utf8"):
            r = json.loads(line)
            q = (r.get("questions") or {}).get("action") or {}
            crit = q.get("criteria") or {}
            if not crit:
                continue
            ask_count += 1
            for name, text in crit.items():
                if not name.startswith("special_"):
                    continue
                opt_asks[name] += 1
                before_chars += len(text)
                full_texts[name].add(text)
                for c in split_clauses(text):
                    n = norm(c)
                    clause_count[n] += 1
                    clause_options[n].add(name)
                    if n not in clause_example:
                        clause_example[n] = (run, r.get("tick"), name, c)
    missing = [n for n in clause_count if n not in V]
    assert not missing, f"clauses without verdict: {missing}"
    extra = [n for n in V if n not in clause_count]
    assert not extra, f"verdicts never observed: {extra}"

    # after-text: drop cut clauses, shorten the rest mechanically on the RAW
    # text (numbers preserved); every mechanical output must normalise to
    # the table's shorter_wording (asserted below).
    FALL_EACH = re.compile(r" \(fall \d+ each\)")
    FALL_PAREN = re.compile(r" \(fall \d+(?:, over \d+)?\)")
    STAYS = re.compile(r" and stays \d+ ticks")
    WHICHHIT = re.compile(r"only this move's hits with fall \d+ can touch a falling body")
    OTHERHITS = re.compile(r"its hits with fall \d+ pass through it")
    HEAL_RAW = "Heal yourself: you stand still while it plays and get health back."

    def shorten_raw(part):
        if part == HEAL_RAW:
            return "You stand still while it plays."
        p = FALL_EACH.sub(" each", part)
        p = FALL_PAREN.sub("", p)
        p = STAYS.sub("", p)
        p = WHICHHIT.sub("only this move's last hit can touch a falling body", p)
        p = OTHERHITS.sub("its other hits pass through it", p)
        return p

    def after_text(text):
        out_sents = []
        for sent in SENT_SPLIT.split(text.strip()):
            if not sent.strip():
                continue
            kept = []
            for part in split_semi(sent):
                v, short, _, _, _, _ = V[norm(part)]
                if v == "cut":
                    continue
                out = shorten_raw(part) if v == "shorten" else part
                if v == "shorten":
                    assert norm(out) == short, (part, out, short)
                kept.append(out)
            if kept:
                s = "; ".join(kept)
                if s and s[-1] not in ".!?":
                    s += "."  # the cut half took the sentence's closing dot
                out_sents.append(s)
        return " ".join(out_sents)

    after_chars = 0
    for run in GAMES:
        for line in open(RUNS / run / "judgements.jsonl", encoding="utf8"):
            r = json.loads(line)
            crit = ((r.get("questions") or {}).get("action") or {}).get("criteria") or {}
            for name, text in crit.items():
                if name.startswith("special_"):
                    after_chars += len(after_text(text))

    table = []
    for n, c in clause_count.most_common():
        v, short, reason, fact, src, nudge = V[n]
        run, tick, opt, raw = clause_example[n]
        table.append({
            "clause": n,
            "option_names": sorted(clause_options[n]),
            "count": c,
            "verdict": v,
            "shorter_wording": short,
            "reason": reason,
            "fact_kind_and_id": fact,
            "source_file_line": src,
            "is_nudge": nudge,
            "example_run_tick": [run, tick],
        })
    json.dump(table, open(OUT / "M3.json", "w", encoding="utf8"), indent=1, ensure_ascii=False)
    print(f"asks with criteria in slice: {ask_count}")
    print(f"options: {dict(opt_asks)}")
    print(f"distinct clauses: {len(table)}")
    print(f"chars before: {before_chars}, after: {after_chars}, "
          f"saved: {before_chars - after_chars} ({(before_chars - after_chars) / 4:.0f} tokens @chars/4)")
    # two worked examples
    for run, tick in [("2026-12-05T08-47-50", 12), ("2026-12-05T08-50-35", 12)]:
        for line in open(RUNS / run / "judgements.jsonl", encoding="utf8"):
            r = json.loads(line)
            if r.get("tick") == tick:
                crit = (r.get("questions") or {}).get("action", {}).get("criteria") or {}
                print("=" * 100)
                print(run, "tick", tick, "state distance/line:",
                      ((r.get("state") or {}).get("threats") or [{}])[0].get("distance"),
                      ((r.get("state") or {}).get("threats") or [{}])[0].get("line"))
                for name in sorted(crit):
                    if name.startswith("special_"):
                        print(f"--- {name} BEFORE:\n{crit[name]}")
                        print(f"--- {name} AFTER:\n{after_text(crit[name])}")
                break


if __name__ == "__main__":
    main()
