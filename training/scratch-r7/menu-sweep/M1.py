#!/usr/bin/env python3
"""M1: audit of shared (non-special) move-menu clauses.

Slice: every option all fighters share (punch, shoot, rush/dash/run_attack,
defend, wait, run_in/out, close_distance/in, roll_away, jump_*, flip_*,
stay_down, land_*, then_* follow-ups, grab and hold options, every other
non-special option) plus the question instructions (situationNotes).

Reads the student copy only: runs/<run>/judgements.jsonl
questions.action.criteria / instructions (the stripped text the student saw).
Never the top-level criteria.action (unstripped teacher copy).

Clause splitting (per brief): split on (?<=[.!?])\\s+, then on '; ' only where
both halves stand alone. Normalise numbers (\\d+(\\.\\d+)? -> N).

Outputs training/scratch-r7/menu-sweep/M1.json: one row per distinct
normalised clause, sorted by count desc.

Verdict meanings: keep (always shown, needed) / cut / shorten /
threat-dependent (conditionally shown, needed in those situations).
"""
import json
import re
from collections import Counter, defaultdict
from pathlib import Path

WS = Path("C:/LF2-Remastered")
HARNESS = WS / "jev-harness"
RUNS_FILE = HARNESS / "runs" / "paired-t5-loop.jsonl"
OUT = WS / "jev-harness" / "training" / "scratch-r7" / "menu-sweep" / "M1.json"

SPLIT_SENT = re.compile(r"(?<=[.!?])\s+")
NUM = re.compile(r"\d+(\.\d+)?")

OPT = "jev-harness/src/state/options.mjs"
POL = "jev-harness/src/executor/policies.mjs"


def split_clauses(text):
    parts = SPLIT_SENT.split(text.strip())
    out = []
    for p in parts:
        if "; " in p:
            halves = p.split("; ")
            if all(len(h.split()) >= 3 for h in halves):
                out.extend(halves)
                continue
        if p:
            out.append(p)
    return out


def norm(s):
    return NUM.sub("N", s)


def load_runs():
    runs = []
    for line in RUNS_FILE.read_text(encoding="utf-8").splitlines():
        r = json.loads(line)
        if r.get("run") and r.get("status") == 0:
            runs.append(r["run"])
    return runs


def extract():
    counts = Counter()
    options = defaultdict(set)
    example = {}
    for run in load_runs():
        path = HARNESS / "runs" / run / "judgements.jsonl"
        for line in path.read_text(encoding="utf-8").splitlines():
            row = json.loads(line)
            q = (row.get("questions") or {}).get("action") or {}
            crit = q.get("criteria") or {}
            if not crit:
                continue  # first ask of each game has no student criteria
            tick = row.get("tick")
            for name, text in crit.items():
                if name.startswith("special_"):
                    continue  # other agents' slices
                if not isinstance(text, str):
                    continue
                for cl in split_clauses(text):
                    n = norm(cl)
                    counts[n] += 1
                    options[n].add(name)
                    if n not in example:
                        example[n] = (run, tick, name, cl)
            ins = q.get("instructions")
            if isinstance(ins, str):
                for cl in split_clauses(ins):
                    n = "INSTR: " + norm(cl)
                    counts[n] += 1
                    options[n].add("__instructions__")
                    if n not in example:
                        example[n] = (run, tick, "__instructions__", cl)
    return counts, options, example


# clause -> (verdict, shorter_wording, reason, fact_kind_and_id, source, nudge)
V = {}

# --- core per-move numbers: damage, guard, MP, startup ---
V["Guard cost N."] = ("keep", "", "needed: which moves break a guard and how much each hit adds, so the model can pick a guard-breaker vs a chip move", "", f"{OPT}:610-619 (guardText via moveFacts)", 0)
V["Costs no MP."] = ("cut", "", "no decision depends on it: every paid move carries its own MP cost line, so a move with no cost line is free; rule_basic_attacks teaches basics cost nothing", "", f"{OPT}:365-371,721-723 (mpLine/mpCost)", 0)
V["Damage is N."] = ("keep", "", "needed: raw damage to compare moves at this distance", "", f"{OPT}:426-431 (moveFacts)", 0)
V["Damage is N in all."] = ("keep", "", "needed: total damage of a multi-hit move", "", f"{OPT}:426-431 (moveFacts)", 0)
V["Damage is N up close."] = ("keep", "", "needed: peak damage and where it applies", "", f"{OPT}:426-431 (moveFacts) + peakAt", 0)
V["Damage is N per shot."] = ("keep", "", "needed: multi-shot damage accounting (how many of the shots land at most)", "", f"{OPT}:621-627 (volleyDamage)", 0)
V["It hits N ticks after the keys."] = ("keep", "", "needed: melee startup for punish and dodge-race timing", "", f"{OPT}:463-471 (fireText)", 0)
V["MP cost N."] = ("keep", "", "needed: affordability against the MP the state shows", "", f"{OPT}:365-371 (mpLine)", 0)
V["It still works when MP runs out."] = ("keep", "", "needed: exception to affordability when MP is low", "", f"{OPT}:365-371,721-723 (mpLine/mpCost, allowedWhenShort)", 0)
V["Guard cost N a shot."] = ("keep", "", "needed: per-shot guard math for volley shots", "", f"{OPT}:619 (guardText)", 0)
V["Guard cost per hit N and N (N in all)."] = ("keep", "", "needed: per-hit guard math for multi-hit melees", "", f"{OPT}:610-618 (guardText)", 0)
V["Guard cost per hit N and N (N in all)"] = ("keep", "", "needed: per-hit guard math for multi-hit melees", "", f"{OPT}:610-618 (guardText)", 0)
V["Goes through a block."] = ("keep", "", "needed: this move counters a block (basic_guard teaches basics only)", "", f"{OPT}:718 (effects, breaksGuard)", 0)
V["its Nst hit goes through a block."] = ("keep", "", "needed: which hit of the string pierces a block", "", f"{OPT}:610-618 (guardText)", 0)

# --- keys delay: identical in every option of the ask ---
V["Your keys go in N ticks from now"] = ("cut", "", "no decision depends on it: the delay is identical in every option of the same ask, so it never separates two moves; absolute alignment needs it once per ask, recommend stating it once in the instructions", "", f"{OPT}:58 (keysIn) via timing/painText/grab", 0)
V["walking in and hitting takes N ticks after them."] = ("shorten", "Walking in and hitting takes N ticks after your keys.", "needed: walk-in arrival for the punish race", "", f"{OPT}:102-107 (timing)", 0)
V["running in and hitting takes N ticks after them."] = ("shorten", "Running in and hitting takes N ticks after your keys.", "needed: run-in arrival for the punish race", "", f"{OPT}:102-107 (timing)", 0)
V["walking in and hitting takes Infinity ticks after them."] = ("shorten", "Walking in and hitting never reaches it.", "needed: the walk-in never arrives (enemy retreats faster than you walk)", "", f"{OPT}:102-107 (timing) + meleeArrival", 0)
V["running in and hitting takes Infinity ticks after them."] = ("shorten", "Running in and hitting never reaches it.", "needed: the run-in never arrives", "", f"{OPT}:102-107 (timing) + meleeArrival", 0)
V["Walking in takes Infinity ticks"] = ("shorten", "Walking in never reaches it.", "needed: the walk-in never arrives", "", f"{OPT}:117-119 (rush_attack stateNote) + meleeArrival", 0)
V["The run takes Infinity ticks and the enemy is open for N more, so it recovers before you arrive."] = ("shorten", "The run never arrives, and the enemy is open for N more.", "needed: the run-in never arrives before the window closes", "", f"{OPT}:200-203 (run_attack runWindow)", 0)
V["You leave the ground N ticks after your keys, which go in N ticks from now."] = ("shorten", "You leave the ground N ticks after your keys.", "needed: jump take-off timing for dodging incoming swings; the keys half is ask-global", "", f"{OPT}:334 (leave)", 0)
V["You leave the ground N ticks after your keys, which go in N ticks from now"] = ("shorten", "You leave the ground N ticks after your keys.", "needed: jump take-off timing for dodging incoming swings; the keys half is ask-global", "", f"{OPT}:306-307 (jumpBackFacts)", 0)
V["The tumble starts N ticks after your keys, which go in N ticks from now"] = ("shorten", "The tumble starts N ticks after your keys.", "needed: roll startup vs an incoming swing; the keys half is ask-global", "", f"{OPT}:313 (roll_away)", 0)
V["Your keys go in N ticks from now and this lands N ticks after them, before it recovers."] = ("shorten", "This lands N ticks after your keys, before it recovers.", "needed: arrival-vs-pain race for the punish", "", f"{OPT}:598-599 (painText)", 0)
V["walking in and catching it takes N ticks after them, and it stays dizzy N more."] = ("shorten", "Walking in and catching it takes N ticks after your keys, and it stays dizzy N more.", "needed: grab arrival vs the dizzy countdown", "", f"{OPT}:240-243 (grab)", 0)
V["It recovers before you get there: walking in takes Infinity ticks after your keys, and it stays dizzy N more."] = ("shorten", "It recovers before you get there: walking in never reaches it, and it stays dizzy N more.", "needed: the grab walk-in never arrives", "", f"{OPT}:240-243 (grab)", 0)

# --- reach verdicts (per-ask: reach against the current distance) ---
V["The enemy is out of its reach, so this means closing in first."] = ("threat-dependent", "", "needed: whether the move hits from here or needs closing first", "", f"{OPT}:197 (melee reach verdict)", 0)
V["The enemy is already inside its reach."] = ("threat-dependent", "", "needed: the move hits from where you stand, no closing needed", "", f"{OPT}:194 (melee reach verdict)", 0)
V["You are not level with the enemy, so this needs you to line up first."] = ("threat-dependent", "", "needed: a walk-in to the enemy line is needed first (the aim threshold is not in the state)", "", f"{OPT}:196 (melee misaligned)", 0)
V["In reach: no run, your plain attack from where you stand."] = ("threat-dependent", "", "needed: hits from here with no approach (reach vs current distance)", "", f"{OPT}:193 (melee plainHere)", 0)
V["In reach: no run, your plain attack from where you stand (your shot, which costs its MP)."] = ("shorten", "In reach: no run, your plain attack from where you stand.", "it repeats another clause of the same option: the MP cost is already in that option's MP cost line", "", f"{OPT}:193 (melee plainHere, shotHere)", 0)
V["In reach: no walk, your plain attack (your shot) from where you stand."] = ("threat-dependent", "", "needed: rush_attack hits from here with no walk-in", "", f"{OPT}:113 (rush_attack shotRush)", 0)
V["The enemy is beyond its reach now."] = ("threat-dependent", "", "needed: the shot cannot reach at this distance (do not pick it for damage)", "", f"{OPT}:529-533 (reachText)", 0)
V["The enemy is N off your line: you walk into line first, before it goes off."] = ("threat-dependent", "", "needed: a walk-in to the line is needed before a ranged shot goes off", "", f"{OPT}:603-608 (lineText)", 0)
V["The enemy is N off your line: the dash goes diagonally and crosses it on the way in."] = ("threat-dependent", "", "needed: the dash still connects off the line", "", f"{OPT}:402-408 (dashDepthText)", 0)
V["The enemy is N off your line, more than a dash crosses (about N): you walk part of it first, then the dash goes diagonally."] = ("threat-dependent", "", "needed: the dash needs a partial walk-in first at this depth", "", f"{OPT}:402-408 (dashDepthText)", 0)

# --- per-ask hit outcome from the current fall meter ---
V["On the enemy as it is now, its hit knocks it down, which stops its attack and buys time."] = ("keep", "", "needed: knockdown payoff against the enemy as it is now", "", f"{OPT}:687-700 (hitOutcome via effects)", 0)
V["On the enemy as it is now, its hit dizzies it."] = ("keep", "", "needed: dizzy payoff against the enemy as it is now", "", f"{OPT}:687-700 (hitOutcome via effects)", 0)
V["On the enemy as it is now, its hit only staggers it."] = ("keep", "", "needed: no real payoff against the enemy as it is now (only a stagger)", "", f"{OPT}:687-700 (hitOutcome via effects)", 0)
V["On the enemy as it is now, its N hits knock it down with the last, which stops its attack and buys time."] = ("keep", "", "needed: the string knocks down with its last hit", "", f"{OPT}:687-700 (hitOutcome, multi-hit)", 0)
V["On the enemy as it is now, its N hits knock it down with the Nst, which stops its attack and buys time."] = ("keep", "", "needed: which hit of the string knocks down", "", f"{OPT}:687-700 (hitOutcome, multi-hit)", 0)
V["On it, this becomes the super punch (damage N)."] = ("threat-dependent", "", "needed: on a pained enemy this input turns into the super punch with its own damage", "", f"{OPT}:600-601 (painText superPunch)", 0)

# --- falling-body gate: conclusion needed, the fall number is Fact School's ---
V["The enemy is falling, and this hit is strong enough to touch a falling body (fall N, over N), until it lands in N ticks."] = ("shorten", "The enemy is falling, and this hit is strong enough to touch a falling body, until it lands in N ticks.", "Fact School already teaches it: the over-40 gate; needed per-ask: whether THIS hit touches a falling body and when it lands", "fall_meter game_rule/rules/ladder/fall_meter/w0/v0 + falling_body_hit game_rule/Henry/blastpush/falling_body_hit/w0/v0", f"{OPT}:25-33 (fallingFact)", 0)
V["The enemy is falling, and this hit is strong enough to touch a falling body (fall N, over N)."] = ("shorten", "The enemy is falling, and this hit is strong enough to touch a falling body.", "Fact School already teaches it: the over-40 gate; needed per-ask: whether THIS hit touches a falling body", "fall_meter game_rule/rules/ladder/fall_meter/w0/v0 + falling_body_hit game_rule/Henry/blastpush/falling_body_hit/w0/v0", f"{OPT}:25-33 (fallingFact)", 0)
V["The enemy is falling, and this hit (fall N) is too weak to touch a falling body: it passes through until the enemy is up."] = ("shorten", "The enemy is falling, and this hit is too weak to touch a falling body: it passes through until the enemy is up.", "Fact School already teaches it: the over-40 gate; needed per-ask: this hit whiffs a falling body", "fall_meter game_rule/rules/ladder/fall_meter/w0/v0 + falling_body_hit game_rule/Henry/blastpush/falling_body_hit/w0/v0", f"{OPT}:25-33 (fallingFact)", 0)
V["The enemy is falling: only this move's hits with fall N can touch a falling body, until it lands in N ticks"] = ("shorten", "The enemy is falling: only some of its hits can touch a falling body, until it lands in N ticks.", "Fact School already teaches it: the over-40 gate; needed per-ask: only part of the string connects", "fall_meter game_rule/rules/ladder/fall_meter/w0/v0 + falling_body_hit game_rule/Henry/blastpush/falling_body_hit/w0/v0", f"{OPT}:25-33 (fallingFact)", 0)
V["The enemy is falling: only this move's hits with fall N can touch a falling body"] = ("shorten", "The enemy is falling: only some of its hits can touch a falling body.", "Fact School already teaches it: the over-40 gate; needed per-ask: only part of the string connects", "fall_meter game_rule/rules/ladder/fall_meter/w0/v0 + falling_body_hit game_rule/Henry/blastpush/falling_body_hit/w0/v0", f"{OPT}:25-33 (fallingFact)", 0)
V["its hits with fall N pass through it."] = ("shorten", "its other hits pass through it.", "Fact School already teaches it: the over-40 gate; needed per-ask: the rest of the string whiffs", "fall_meter game_rule/rules/ladder/fall_meter/w0/v0", f"{OPT}:25-33 (fallingFact)", 0)

# --- pain / punish window ---
V["The enemy can't act for N more ticks."] = ("keep", "", "needed: window size for the arrival race (the only window statement when no pain clause is shown; repeats the pain clause when both show - merge in code)", "", f"{OPT}:102-107 (timing)", 0)
V["The enemy is in the dance of pain for N more ticks: it cannot act or block."] = ("shorten", "The enemy cannot act or block for N more ticks.", "needed: pain window plus its consequence (shorter and plainer than dance-of-pain)", "", f"{OPT}:594-601 (painText)", 0)
V["It recovers before this lands."] = ("keep", "", "needed: arrival-vs-window verdict, the move is too slow (do not pick it for the punish)", "", f"{OPT}:598 (painText)", 0)
V["The enemy is helpless right now, so this cannot be answered or blocked."] = ("threat-dependent", "", "needed: arrival is inside the window, so the hit is uncontested (per-ask timing verdict)", "", f"{OPT}:198 (melee window && inTime)", 0)
V["The run takes N ticks and the enemy is open for N more, so it recovers before you arrive."] = ("threat-dependent", "", "needed: run-in arrival-vs-window verdict, too slow (do not pick it for the punish)", "", f"{OPT}:200-203 (run_attack runWindow)", 0)
V["It recovers before you get there: walking in takes N ticks after your keys, and it stays dizzy N more."] = ("threat-dependent", "", "needed: grab walk-in arrival vs the dizzy countdown, too slow", "", f"{OPT}:240-243 (grab)", 0)
V["enemy is open for N."] = ("keep", "", "needed: window half of the too-slow verdict (pairs with Walking in takes N ticks)", "", f"{OPT}:117-119 (rush_attack stateNote)", 0)
V["Walking in takes N ticks"] = ("keep", "", "needed: arrival half of the too-slow verdict", "", f"{OPT}:117-119 (rush_attack stateNote)", 0)

# --- run_attack contested-approach: the doing word is state, the verdict is not ---
_NOT_REEL = "It is not reeling, so it can move, block and hit back as you come."
_NOT_REEL_WHY = "the state already shows it: the enemy doing word; needed per-ask: the reeling verdict (it can answer the run-in)"
_NOT_REEL_SRC = f"{OPT}:200-203 (run_attack not-reeling)"
for _doing in ["walking", "shooting", "blocking", "neutral", "falling", "running", "landing", "winding_up_attack", "recovering", "attacking", "in_the_air", "rolling", "skidding", "throwing", "picking_up", "burning", "dashing", "flipping"]:
    V[f"The enemy is {_doing}, not reeling, so it can move, block and hit back as you come."] = ("shorten", _NOT_REEL, _NOT_REEL_WHY, "", _NOT_REEL_SRC, 0)

# --- melee / ranged identities ---
V["Dash in and attack, which commits you to the movement, reaching about N."] = ("keep", "", "needed: what the move is (committed dash-in) plus its reach, neither in Fact School", "", f"{OPT}:831 (describeMelee)", 0)
V["Run in and attack, closing distance with the hit, reaching about N."] = ("keep", "", "needed: what the move is (run-in strike) plus its reach", "", f"{OPT}:832 (describeMelee)", 0)
V["Run in and attack, closing distance with the hit, reaching about N, hitting up to N times if each connects: N at tick N (fall N), then N at tick N (fall N), counted from the keys."] = ("keep", "", "needed: multi-hit timing and fall structure of the run-in strike", "", f"{OPT}:832 (describeMelee) + impactsText", 0)
V["Punch from where you stand, reaching about N."] = ("keep", "", "needed: what the punch is plus its reach", "", f"{OPT}:835 (describeMelee)", 0)
V["Jump straight up and attack on the way down, reaching about N."] = ("keep", "", "needed: what the jump attack is plus its reach", "", f"{OPT}:833 (describeMelee)", 0)
V["It goes straight up from where you stand, with no walk in or lining up first."] = ("keep", "", "needed: the jump attack works regardless of distance and alignment (unlike dash/run)", "", f"{OPT}:191 (jump_attack note)", 0)
V["Jump and fire from the air."] = ("keep", "", "needed: the shot is fired airborne (identity of the j+a input)", "", f"{OPT}:504 (reachText)", 0)
V["Attack from where you stand."] = ("keep", "", "needed: the shot needs no walk-in (unlike melee)", "", f"{OPT}:504 (reachText)", 0)
V["This is this fighter's ordinary attack."] = ("cut", "", "it repeats another clause of the same option: the name shoot plus Attack from where you stand already say it", "", f"{OPT}:171 (isBasic)", 0)
V["Walk in and hit it."] = ("keep", "", "needed: what rush_attack is (walk-in plain hit); the name alone does not say it", "", f"{OPT}:115,121 (rush_attack)", 0)
V["In reach: no walk, your plain attack (your shot) from where you stand."] = ("threat-dependent", "", "needed: rush_attack hits from here with no walk-in (reach vs current distance)", "", f"{OPT}:113 (rush_attack shotRush)", 0)

# --- shot ballistics ---
V["It leaves N ticks after the keys, and flies N a tick."] = ("shorten", "It leaves N ticks after the keys.", "needed: shot responsiveness; the per-tick speed is cut because the at-this-distance arrival clause below already carries the race number", "", f"{OPT}:471-475 (fireText)", 0)
V["At the enemy's distance now it gets there about N ticks after the keys."] = ("keep", "", "needed: arrival at this distance for the race against the window and incoming danger", "", f"{OPT}:474-475 (fireText)", 0)
V["Misses if overlapping (under about N away)."] = ("keep", "", "needed: per-move point-blank whiff threshold (do not shoot overlapping)", "", f"{OPT}:469 (fireText spawnDeadzone)", 0)
V["Its damage drops with distance: N within about N, and nothing past that."] = ("keep", "", "needed: range limit plus which band applies at the state distance", "", f"{OPT}:524-533 (reachText)", 0)
V["It flies until it hits: N in its first N ticks out, then N."] = ("keep", "", "needed: contact-time damage phases (an early hit deals more)", "", f"{OPT}:519 (reachText, phased)", 0)

# --- movement options ---
V["Run at the enemy \u2014 double-tap toward it."] = ("keep", "", "needed: what run_in is (option identity)", "", f"{OPT}:260 (run_in)", 0)
V["It closes ground about twice as fast as walking, but the direction is committed for the burst."] = ("shorten", "It closes ground faster than walking, but the direction is committed for the burst.", "needed: run-vs-walk choice plus the committed-direction warning; no decision turns on the exact multiple", "", f"{OPT}:260 (run_in)", 0)
V["Run away from the enemy \u2014 double-tap away from it."] = ("keep", "", "needed: what run_out is (option identity)", "", f"{OPT}:267 (run_out)", 0)
V["It breaks off quickly to reset the distance, where walking away is slow."] = ("shorten", "It breaks off quickly to reset the distance.", "no decision depends on it: the walk-away comparison is constant color; breaking off fast is the point", "", f"{OPT}:267 (run_out)", 0)
V["Roll away from the enemy: a run, then a tumble along the ground."] = ("keep", "", "needed: what roll_away is (option identity)", "", f"{OPT}:312 (roll_away)", 0)
V["Nothing can hit you during the tumble and nothing breaks it, and you end about N further away, out of its reach."] = ("keep", "", "needed: invulnerable escape plus how far it takes you (roll vs jump_back vs run_out choice)", "", f"{OPT}:312 (roll_away)", 0)
V["until then you can be hit."] = ("keep", "", "needed: the roll startup is vulnerable (do not last-tick roll into a swing)", "", f"{OPT}:313 (roll_away)", 0)
V["until then you can be hit, and its quickest hit lands N ticks after it starts one."] = ("threat-dependent", "", "needed: roll-startup race against the current swing (per-ask enemy swing timing)", "", f"{OPT}:313 (roll_away) + 302-303 (swingNote)", 0)
V["You cannot attack or block until it finishes."] = ("keep", "", "needed: the roll locks you out (do not roll if you must block next)", "", f"{OPT}:314 (roll_away)", 0)
V["Jump straight up where you stand: you rise about N and come down on the same spot N ticks later."] = ("keep", "", "needed: air time for dodge timing plus the landing spot", "", f"{OPT}:333-338 (jump_up)", 0)
V["Jump toward the enemy: you rise about N and land about N further on, N ticks later."] = ("keep", "", "needed: landing distance (past the enemy? into fire?) plus air time", "", f"{OPT}:340-341 (jump_over)", 0)
V["Fighters pass through each other."] = ("keep", "", "needed: the jump-over path is not blocked by the enemy body", "", f"{OPT}:341 (jump_over)", 0)
V["The burning run leaves fire on the ground along its path, which burns you if you land in it."] = ("threat-dependent", "", "needed: ground-fire hazard on the jump path while the enemy burn run is active", "", f"{OPT}:335 (enemyLaysFire)", 0)
V["Hold position and do nothing this instant."] = ("cut", "", "it repeats another clause of the same option: the option name wait already says it", "", f"{OPT}:344 (wait)", 0)

# --- defend ---
V["Block from the front."] = ("keep", "", "needed: what defend is, including that it only covers the front", "", f"{OPT}:297-300 (defend)", 0)
V["Nothing is coming at you right now."] = ("cut", "", "the state already shows it: empty danger list, no swing note, distances shown", "", f"{OPT}:297-300 (defend)", 0)
V["Stops thrown weapons and swings while your guard meter stays at or under N"] = ("shorten", "Stops thrown weapons and swings while your guard holds.", "the state already shows it: the guard meter reads N of 30 and Fact School teaches the 30 break threshold; needed: what defend stops", "rule_guard game_rule/rules/guard_break_threshold/rule_guard/w0/v0", f"{OPT}:297-300 (defend)", 0)
V["heavy hits (guard cost over N) break a guard, hits over N go through it, and blocking does nothing while your guard is broken."] = ("cut", "", "Fact School already teaches it: the 30 break threshold, the over-60 go-through, and that a broken guard blocks nothing", "rule_guard game_rule/rules/guard_break_threshold/rule_guard/w0/v0 + game_rule/rules/guard_unblockable_threshold/rule_guard/w0/v0 + game_rule/rules/broken_guard_defend/rule_guard/w0/v0", f"{OPT}:300 (defend)", 0)

# --- close_distance / close_in ---
V["Walk toward the enemy, stopping about N away."] = ("keep", "", "needed: where close_distance stops you", "", f"{OPT}:275-281 (close_distance)", 0)
V["Turn around and walk toward the enemy, stopping about N away."] = ("keep", "", "needed: behind-variant of where close_distance stops you", "", f"{OPT}:275-281 (close_distance)", 0)
V["Already at its stop distance"] = ("keep", "", "needed: close_distance is a no-op now (pairs with does not walk closer)", "", f"{OPT}:279-280 (close_distance closeIdle)", 0)
V["does not walk closer."] = ("keep", "", "needed: close_distance is a no-op now (pairs with Already at its stop distance)", "", f"{OPT}:279-280 (close_distance closeIdle)", 0)
V["Turn to face the enemy."] = ("keep", "", "needed: behind-variant turns you to face first (option identity)", "", f"{OPT}:279 (close_distance closeIdle)", 0)
V["Already at its stop distance."] = ("keep", "", "needed: behind-variant is already at its stop (no-op now)", "", f"{OPT}:279 (close_distance closeIdle)", 0)
V["Walk toward the enemy and stop N away, just outside its punch reach (N)."] = ("threat-dependent", "", "needed: stop choice against the enemy punch reach, which is not in the state", "", f"{OPT}:287 (close_distance reachStop)", 0)
V["Turn around and walk toward the enemy and stop N away, just outside its punch reach (N)."] = ("threat-dependent", "", "needed: behind-variant of the stop choice against the enemy punch reach", "", f"{OPT}:287 (close_distance reachStop)", 0)
V["Your own punch reaches N, so from there neither of you can hit with a punch."] = ("threat-dependent", "", "needed: the stop spot is safe for both sides (verdict from both reaches)", "", f"{OPT}:288 (close_distance reachStop)", 0)
V["Walk toward the enemy until it is back on screen."] = ("keep", "", "needed: what close_distance does while the enemy is off-screen", "", f"{OPT}:276 (close_distance offScreen)", 0)
V["Walk toward the enemy until your punch reaches it, N away."] = ("keep", "", "needed: how far close_in walks you and where it stops", "", f"{OPT}:294 (close_in)", 0)
V["Turn around and walk toward the enemy until your punch reaches it, N away."] = ("keep", "", "needed: behind-variant of how far close_in walks you", "", f"{OPT}:294 (close_in)", 0)
V["Its punch reaches N, so there it can hit you too."] = ("threat-dependent", "", "needed: the close_in stop is unsafe (enemy reach, not in the state)", "", f"{OPT}:295 (close_in)", 0)
V["Its punch reaches N, so there it falls short of you."] = ("threat-dependent", "", "needed: the close_in stop is safe (enemy reach, not in the state)", "", f"{OPT}:295 (close_in)", 0)

# --- jump_back ---
V["Jump back out of the enemy's reach (N): you land about N away, facing it, where your shot reaches it and its punches do not."] = ("threat-dependent", "", "needed: landing safety verdict from enemy reach and own shot range, neither listed in the state", "", f"{OPT}:306-307 (jumpBackFacts)", 0)
V["a punch or kick that starts after that misses, and its quickest hit lands N ticks after it starts one."] = ("threat-dependent", "", "needed: jump beats late attacks plus the race against the current swing (per-ask swing timing)", "", f"{OPT}:307 (jumpBackFacts) + 302-303 (swingNote)", 0)
V["Jump back: you land about N further away, facing it."] = ("keep", "", "needed: where the far jump-back lands you", "", f"{OPT}:308 (jumpBackFacts)", 0)
V["The enemy is N away, outside its punch reach (N)."] = ("shorten", "Already outside its punch reach (N).", "the state already shows it: the threat distance; needed: the already-safe verdict (enemy reach is not in the state)", "", f"{OPT}:308-309 (jumpBackFacts)", 0)
V["The enemy is down."] = ("cut", "", "the state already shows it: threats doing knocked_down", "", f"{OPT}:321 (jump_back downJump)", 0)
V["Jump back out of its reach before it gets up: you land about N away, facing it, where your shot reaches it and its punches do not."] = ("threat-dependent", "", "needed: landing safety verdict while the enemy is down", "", f"{OPT}:321 (jump_back downJump)", 0)
V["Unlike a run, you land turned toward it and ready."] = ("shorten", "You land turned toward it and ready.", "no decision depends on it: the Unlike-a-run comparison steers between options; needed: you land facing it and ready", "", f"{OPT}:322 (jump_back downJump)", 1)

# --- grab and hold ---
V["Walk into the dizzy enemy and grab it by the neck."] = ("keep", "", "needed: what grab is, including that it needs the dizzy enemy (option identity)", "", f"{OPT}:245 (grab)", 0)
V["Holding it you then punch (N each, about N ticks apart) or throw it (N on landing)."] = ("cut", "", "Fact School already teaches it: per-fighter hold punch damage and throw landing loss", "hold_components game_rule/Henry/damage/hold_components/w0/v0 (one row per fighter)", f"{OPT}:247 (grab)", 0)
V["Punch the enemy you hold, N a punch, about N ticks each."] = ("cut", "", "Fact School already teaches it: per-fighter hold punch damage and timing", "hold_components game_rule/Henry/damage/hold_components/w0/v0 (one row per fighter)", f"{OPT}:931 (gripOptions punch_held)", 0)
V["Throw the enemy you hold the way you face, as soon as the current punch ends."] = ("keep", "", "needed: throw direction plus that it fires when the current punch ends", "", f"{OPT}:941 (gripOptions)", 0)
V["Throw the enemy you hold behind you, as soon as the current punch ends."] = ("keep", "", "needed: throw direction plus that it fires when the current punch ends", "", f"{OPT}:941 (gripOptions)", 0)
V["It takes N on landing about N away and stands up about N ticks after the throw"] = ("shorten", "It lands about N away and stands up about N ticks after the throw.", "Fact School already teaches it: the staying-down landing charge; needed per-throw: landing distance plus enemy downtime", "throw_landing game_rule/rules/landing_loss/throw_landing/w0/v0", f"{OPT}:941 (gripOptions)", 0)
V["you can act again after N ticks."] = ("keep", "", "needed: own recovery ticks after the throw", "", f"{OPT}:941 (gripOptions)", 0)

# --- punch vs ball (per-ask race; the rule itself is Fact School's) ---
V["It hits in N ticks"] = ("threat-dependent", "", "needed: punch startup for the race against the incoming ball", "", f"{OPT}:449-460 (punchBallText)", 0)
V["the ball arrives in N, and the ball arrives before your punch lands."] = ("threat-dependent", "", "needed: the punch loses the race (do not punch at the ball)", "", f"{OPT}:449-460 (punchBallText)", 0)
V["the ball arrives in N, so a punch now sends it back."] = ("threat-dependent", "", "needed: the punch wins the race (timing verdict against the current ball)", "", f"{OPT}:449-460 (punchBallText)", 0)
V["the ball arrives in N, and the punch is over before the ball arrives."] = ("threat-dependent", "", "needed: the punch is over before the ball arrives (too early)", "", f"{OPT}:449-460 (punchBallText)", 0)
V["Swing your ice sword from where you stand, reaching about N: N (N on the run), each hit freezes the enemy solid for a moment."] = ("keep", "", "needed: weapon-punch identity plus its damage and freeze", "", f"{OPT}:184-186 (swung punch)", 0)
V["Swing your stick from where you stand, reaching about N: N (N on the run)."] = ("keep", "", "needed: weapon-punch identity plus its damage", "", f"{OPT}:184-186 (swung punch)", 0)
V["Its swing sends a normal ball it touches back at the thrower, turned to ice."] = ("keep", "", "needed: the ice-sword return comes back as ice (per-weapon detail Fact School does not teach)", "", f"{OPT}:486-491 (ballBackText)", 0)
V["Its swing sends a normal ball it touches back at the thrower."] = ("cut", "", "Fact School already teaches it: strikes sending normal balls back, per fighter", "ball_reflect game_rule/Henry/punch/ball_reflect/w0/v0 (one row per fighter basic)", f"{OPT}:486-491 (ballBackText)", 0)
V["The enemy is frozen already: a hit from this lands but does not freeze it again."] = ("cut", "", "the state already shows it: threats doing frozen (owner 12-06: we know that by the state of the enemy)", "", f"{OPT}:799-804 (frozenNote)", 0)

# --- flip / stay_down / landing ---
V["Flip upright in the air, where nothing can hit you, and land."] = ("shorten", "Flip upright in the air and land.", "Fact School already teaches it: nothing can hit a flipping fighter; needed: option identity", "rule_fall game_rule/rules/flip_air_invulnerable/rule_fall/w0/v0", f"{OPT}:984 (fallOptions)", 0)
V["You land in a crouch that can be hit."] = ("keep", "", "needed: the flip landing is vulnerable (no Fact School kind teaches this)", "", f"{OPT}:996-1002 (fallFacts)", 0)
V["Fall and lie on the floor, where nothing can hit you, then get up after about N ticks."] = ("shorten", "Fall and lie on the floor, then get up after about N ticks.", "Fact School already teaches it: lying fighters cannot be hit; needed: how long you stay down", "rule_combat_states game_rule/rules/lying_unhittable/rule_combat_states/w0/v0", f"{OPT}:985 (fallOptions)", 0)
V["For about N ticks after you get up, nothing can hit you."] = ("keep", "", "needed: safe get-up window (untaught constant)", "", f"{OPT}:996-1005 (fallFacts)", 0)
V["The edge of the stage is N behind you, so you land no more than N from the enemy."] = ("shorten", "You land no more than N from the enemy.", "the state already shows it: me edge_behind; needed: flip landing geometry", "", f"{OPT}:996-1002 (fallFacts)", 0)
V["The edge of the stage is N behind you, so you land no more than N from the enemy, inside punching range."] = ("shorten", "You land no more than N from the enemy, inside punching range.", "the state already shows it: me edge_behind; needed: flip landing geometry plus the danger verdict", "", f"{OPT}:996-1002 (fallFacts)", 0)
V["Your back is against the edge of the stage, so you land no more than N from the enemy."] = ("shorten", "You land no more than N from the enemy.", "the state already shows it: me edge_behind near zero; needed: flip landing geometry", "", f"{OPT}:996-1002 (fallFacts)", 0)
V["Your back is against the edge of the stage, so you land no more than N from the enemy, inside punching range."] = ("shorten", "You land no more than N from the enemy, inside punching range.", "the state already shows it: me edge_behind near zero; needed: flip landing geometry plus the danger verdict", "", f"{OPT}:996-1002 (fallFacts)", 0)
V["Dash away from the enemy as you land."] = ("keep", "", "needed: landing-dash identity and direction", "", f"{OPT}:1026-1032 (landingOptions)", 0)
V["Dash toward the enemy as you land."] = ("keep", "", "needed: landing-dash identity and direction", "", f"{OPT}:1026-1032 (landingOptions)", 0)
V["The dash carries you about N."] = ("keep", "", "needed: landing displacement (where the dash leaves you)", "", f"{OPT}:1026-1032 (landingOptions)", 0)
V["Roll away from the enemy, the way you face as you land."] = ("keep", "", "needed: landing-roll direction", "", f"{OPT}:1016-1019 (landingOptions)", 0)
V["Roll toward the enemy, the way you face as you land."] = ("keep", "", "needed: landing-roll direction", "", f"{OPT}:1016-1019 (landingOptions)", 0)
V["Nothing can hit you while you roll."] = ("keep", "", "needed: landing roll is invulnerable (untaught)", "", f"{OPT}:1019 (landingOptions)", 0)
V["Nothing can hit you while you roll, the normal ball flying at you included."] = ("shorten", "Nothing can hit you while you roll.", "needed: landing roll is invulnerable; the named-ball tail tells the model this move beats the current threat instead of a fact to apply (nudge; what-beats-what belongs in Fact School)", "", f"{OPT}:1019 (landingOptions)", 1)
V["Nothing can hit you while you roll, the piercing ball flying at you included."] = ("shorten", "Nothing can hit you while you roll.", "needed: landing roll is invulnerable; the named-ball tail tells the model this move beats the current threat instead of a fact to apply (nudge; what-beats-what belongs in Fact School)", "", f"{OPT}:1019 (landingOptions)", 1)
V["Nothing can hit you while you roll, the arrow flying at you included."] = ("shorten", "Nothing can hit you while you roll.", "needed: landing roll is invulnerable; the named-ball tail tells the model this move beats the current threat instead of a fact to apply (nudge; what-beats-what belongs in Fact School)", "", f"{OPT}:1019 (landingOptions)", 1)

# --- then_* follow-ups: which move plus whether its window is open now ---
_THEN = f"{OPT}:1086-1097 (followUpOptions)"
_THEN_WHY = "needed: which follow-up this is plus whether its window is open now (follow-up windows are per-ask)"
for _opener in [
    "Another round of punch, as its follow-up frames come up, in N ticks for N.",
    "Another round of punch, while its follow-up frames are up, N more ticks.",
    "Another round of punch, while its follow-up frames are up, N more tick.",
    "Another round of ball, as its follow-up frames come up, in N ticks for N.",
    "Another round of ball, while its follow-up frames are up, N more ticks.",
    "Another round of ball, while its follow-up frames are up, N more tick.",
    "Another round of blast, as its follow-up frames come up, in N ticks for N.",
    "Another round of blast, while its follow-up frames are up, N more ticks.",
    "Another round of blast, while its follow-up frames are up, N more tick.",
    "Another round of jump sword, as its follow-up frames come up, in N ticks for N.",
    "Another round of jump sword, while its follow-up frames are up, N more ticks.",
    "Another round of jump sword, while its follow-up frames are up, N more tick.",
    "Another round of jumphit, as its follow-up frames come up, in N ticks for N.",
    "Another round of jumphit, while its follow-up frames are up, N more ticks.",
    "Another round of jumphit, while its follow-up frames are up, N more tick.",
    "Another round of jump attack, as its follow-up frames come up, in N ticks for N.",
    "Another round of jump attack, while its follow-up frames are up, N more ticks.",
    "Another round of run attack, as its follow-up frames come up, in N ticks for N.",
    "Another round of run attack, while its follow-up frames are up, N more ticks.",
    "Another round of run attack, while its follow-up frames are up, N more tick.",
    "Go on into chase ball, as its follow-up frames come up, in N ticks for N.",
    "Go on into chase ball, while you hold the enemy.",
    "Go on into chase ball, while its follow-up frames are up, N more ticks.",
    "Go on into many foot, as its follow-up frames come up, in N ticks for N.",
    "Go on into many foot, while you hold the enemy.",
    "Go on into many foot, while its follow-up frames are up, N more ticks.",
    "Go on into c foot, as its follow-up frames come up, in N ticks for N.",
    "Go on into c foot, while you hold the enemy.",
    "Go on into c foot, while its follow-up frames are up, N more ticks.",
    "Go on into singlong, as its follow-up frames come up, in N ticks for N.",
    "Go on into singlong, while you hold the enemy.",
    "Go on into singlong, while its follow-up frames are up, N more ticks.",
    "Go on into many punch, while you hold the enemy.",
    "Go on into jumphit, as its follow-up frames come up, in N ticks for N.",
    "Go on into jumphit, while its follow-up frames are up, N more ticks.",
    "Go on into jumphit, while its follow-up frames are up, N more tick.",
    "Go on into c-throw, while you hold the enemy.",
    "Go on into fly crash, as its follow-up frames come up, in N ticks for N.",
    "Go on into fly crash, while its follow-up frames are up, N more ticks.",
    "Go on into fly crash, while its follow-up frames are up, N more tick.",
    "Go on into super punch, as its follow-up frames come up, in N ticks for N.",
    "Go on into super punch, while its follow-up frames are up, N more ticks.",
    "Go on into jump sword, while its follow-up frames are up, N more ticks.",
    "Go on into jump sword, while its follow-up frames are up, N more tick.",
    "Go on into dash sword, while its follow-up frames are up, N more ticks.",
    "Go on into dash sword, while its follow-up frames are up, N more tick.",
    "Go on into teleport, as its follow-up frames come up, in N ticks for N.",
    "Go on into teleport, while its follow-up frames are up, N more ticks.",
    "Go on into teleport, while its follow-up frames are up, N more tick.",
]:
    V[_opener] = ("keep", "", _THEN_WHY, "", _THEN, 0)
V["It then runs on by itself into c-throw's first round again, at no MP."] = ("keep", "", "needed: the string continues into a paid move by itself at no MP (MP planning)", "", f"{OPT}:1096 (followUpOptions runsIntoPaid)", 0)
V["The enemy is about N up, above the N this round's strike reaches."] = ("threat-dependent", "", "needed: the follow-up whiffs an airborne enemy at this height (neither height is in the state)", "", f"{OPT}:1093-1094 (followUpOptions)", 0)

# --- question instructions (situationNotes) ---
V["INSTR: Choose what to do next in this fight."] = ("keep", "", "needed: the question itself", "", f"{POL}:199-203 (questionSet)", 0)
V["INSTR: The enemy is on the floor or in the air."] = ("threat-dependent", "", "needed: hittability verdict (doing plus gap against a hidden threshold); the state shows the inputs but not the gate", "", f"{POL}:178-199 (situationNotes, unhittable)", 0)
V["INSTR: The enemy cannot move or block right now."] = ("threat-dependent", "", "needed: ask-level punish flag; the state has only the broader vulnerable plus the doing word, not the consequence", "", f"{POL}:178-199 (situationNotes, helpless)", 0)
V["INSTR: The enemy is in the recovery frames of an attack."] = ("cut", "", "the state already shows it: threats doing recovering plus vulnerable true (and open_ticks when known)", "", f"{POL}:178-199 (situationNotes, vulnerable)", 0)
V["INSTR: Your back is near the edge of the stage."] = ("threat-dependent", "", "needed: positioning verdict (room-behind math is hidden); escape options are limited", "", f"{POL}:178-199 (situationNotes, roomBehind)", 0)
V["INSTR: The enemy is off the screen."] = ("threat-dependent", "", "needed: view verdict that pairs with the back-on-screen close_distance", "", f"{POL}:178-199 (situationNotes, inSight)", 0)
V["INSTR: An enemy swing is coming and lands in N ticks."] = ("threat-dependent", "", "needed: melee swing timing, absent from the danger list (timing against the threat)", "", f"{POL}:178-199 (situationNotes, incoming)", 0)
V["INSTR: An enemy attack is coming with its hit already out: it reaches you in about N ticks if it holds its line"] = ("threat-dependent", "", "needed: carried-hit timing, absent from the danger list (pairs with steering changes that)", "", f"{POL}:178-199 (situationNotes, incoming carried)", 0)
V["INSTR: steering changes that."] = ("keep", "", "needed: the timing number assumes no steering (the hedge on the previous clause)", "", f"{POL}:178-199 (situationNotes, incoming carried)", 0)
V["INSTR: The enemy is drinking and cannot move, block or attack until it finishes"] = ("cut", "", "Fact School already teaches it: drinking locks the fighter and any hit stops the drink", "rule_combat_states game_rule/rules/drinking_locked_hit/rule_combat_states/w0/v0", f"{POL}:178-199 (situationNotes, drinking)", 0)
V["INSTR: a hit stops the drink."] = ("cut", "", "Fact School already teaches it: any hit stops the drink", "rule_combat_states game_rule/rules/drinking_locked_hit/rule_combat_states/w0/v0", f"{POL}:178-199 (situationNotes, drinking)", 0)
V["INSTR: You were knocked into the air and are falling."] = ("cut", "", "the state already shows it: me stance falling, plus the flip_up/stay_down options themselves", "", f"{POL}:178-199 (situationNotes, flip_up)", 0)
V["INSTR: A thrown weapon or ball is closing on you."] = ("cut", "", "the state already shows it: the danger list names what is closing, its distance and arrival ticks", "", f"{POL}:178-199 (situationNotes, inboundWeapon)", 0)

EXAMPLES = [
    ("2026-12-05T00-46-57", 162, ["dash_attack", "run_attack", "rush_attack", "grab", "shoot", "close_in", "jump_over", "roll_away"]),
    ("2026-12-05T09-02-53", 306, ["punch", "defend", "close_distance", "close_in", "land_roll", "roll_away", "jump_over"]),
]


import difflib


def fill(shorter, raw):
    """Fill each standalone N in shorter with the aligned raw number.

    The shorter wording may drop numbers (the keys delay, a Fact School
    number), so positional fill misaligns. Align normalized words and take
    the raw number at the aligned position, else the next unused one."""
    rwords = raw.split()
    swords = shorter.split()
    rnorm = [NUM.sub("N", w).lower() for w in rwords]
    snorm = [w.lower() for w in swords]
    sm = difflib.SequenceMatcher(None, rnorm, snorm, autojunk=False)
    amap = {}
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            for a, b in zip(range(i1, i2), range(j1, j2)):
                amap[b] = a
    occ = []
    for i, w in enumerate(rwords):
        for m in NUM.finditer(w):
            occ.append([i, m.group(), False])
    out, ptr = [], 0
    for j, w in enumerate(swords):
        if w.strip(".,;:()") != "N":
            out.append(w)
            continue
        a = amap.get(j)
        pick = None
        if a is not None:
            for o in occ:
                if o[0] == a and not o[2]:
                    pick = o
                    break
        if pick is None:
            for o in occ[ptr:]:
                if not o[2]:
                    pick = o
                    break
        if pick is None:
            out.append(w)
            continue
        pick[2] = True
        ptr = occ.index(pick) + 1
        out.append(w.replace("N", pick[1]))
    return " ".join(out)


def apply_clause(raw):
    """Return the rewritten clause, or None if cut."""
    n = norm(raw)
    key = n if n in V else ("INSTR: " + n if "INSTR: " + n in V else None)
    if key is None:
        raise KeyError(f"no verdict for clause: {n[:120]!r}")
    verdict, shorter, *_ = V[key]
    if verdict == "cut":
        return None
    if verdict == "shorten":
        return fill(shorter, raw)
    return raw


def apply_text(text):
    out = []
    for sent in SPLIT_SENT.split(text.strip()):
        if not sent:
            continue
        halves = sent.split("; ")
        if len(halves) > 1 and all(len(h.split()) >= 3 for h in halves):
            kept = []
            for h in halves:
                new = apply_clause(h)
                if new:
                    kept.append(new)
            if kept:
                parts = [k if i == len(kept) - 1 or not k.endswith(".") else k[:-1]
                         for i, k in enumerate(kept)]
                out.append("; ".join(parts))
        else:
            new = apply_clause(sent)
            if new:
                out.append(new)
    return " ".join(out)


def main():
    counts, options, example = extract()
    # note: instruction clauses are stored (and keyed in V) with the INSTR prefix
    missing = [c for c in counts if c not in V]
    if missing:
        raise SystemExit(f"{len(missing)} clauses without verdicts: {missing[:5]}")
    extra = [k for k in V if k.replace("INSTR: ", "") not in counts and k not in counts
               and not k.startswith("INSTR: ")]
    # (extra keys from loops are fine; check real misses only)
    rows = []
    for clause, count in counts.most_common():
        key = clause if clause in V else "INSTR: " + clause
        verdict, shorter, reason, fact, src, nudge = V[key]
        run, tick, opt, raw = example[clause]
        rows.append({"clause": clause, "option_names": sorted(options[clause]),
                     "count": count, "verdict": verdict, "shorter_wording": shorter,
                     "reason": reason, "fact_kind_and_id": fact,
                     "source_file_line": src, "is_nudge": bool(nudge),
                     "example_run_tick": f"{run}/{tick}"})
    OUT.write_text(json.dumps(rows, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    by_v = Counter(r["verdict"] for r in rows)
    print(f"rows={len(rows)} games=25 {dict(by_v)}")
    # savings over every slice text the student read
    tot_before = tot_after = 0
    for run in load_runs():
        path = HARNESS / "runs" / run / "judgements.jsonl"
        for line in path.read_text(encoding="utf-8").splitlines():
            row = json.loads(line)
            q = (row.get("questions") or {}).get("action") or {}
            crit = q.get("criteria") or {}
            if not crit:
                continue
            for name, text in crit.items():
                if name.startswith("special_") or not isinstance(text, str):
                    continue
                tot_before += len(text)
                tot_after += len(apply_text(text))
            ins = q.get("instructions")
            if isinstance(ins, str):
                tot_before += len(ins)
                tot_after += len(apply_text(ins))
    print(f"chars before={tot_before} after={tot_after} saved={tot_before - tot_after} "
          f"({(tot_before - tot_after) / tot_before * 100:.1f}%) ~tokens {tot_before // 4} -> {tot_after // 4}")
    # before/after on two real asks
    for run, tick, names in EXAMPLES:
        print(f"\n===== {run} tick {tick} =====")
        for line in (HARNESS / "runs" / run / "judgements.jsonl").read_text(encoding="utf-8").splitlines():
            row = json.loads(line)
            if row.get("tick") != tick:
                continue
            q = (row.get("questions") or {}).get("action") or {}
            print("INSTR BEFORE:", q.get("instructions"))
            print("INSTR AFTER: ", apply_text(q.get("instructions") or ""))
            for name in names:
                before = (q.get("criteria") or {}).get(name, "")
                print(f"\n[{name}] BEFORE: {before}")
                print(f"[{name}] AFTER:  {apply_text(before)}")
            break


if __name__ == "__main__":
    main()
