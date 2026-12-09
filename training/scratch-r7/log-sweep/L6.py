#!/usr/bin/env python3
"""L6 log sweep: attacks into downed enemies + MP waste (3 games, read-only).

Reads saved logs only. No games, no server, no commits.
Reproduce:  python neon-plan/scratch-r7/log-sweep/L6.py   (from C:/LF2-Remastered)
Writes:     neon-plan/scratch-r7/log-sweep/L6.json
"""
import json, os, re, sys
from collections import Counter

BASE = os.path.dirname(os.path.abspath(__file__))          # log-sweep/
REPO = os.path.abspath(os.path.join(BASE, "..", "..", ".."))  # C:/LF2-Remastered
RUNS = ["2026-12-05T08-58-53", "2026-12-05T09-00-10", "2026-12-05T09-01-30"]
SCAN = os.path.join(REPO, "neon-plan", "scratch-r7", "local-results", "paid-cancel-scan.json")

NON_ATTACK_EXACT = {
    "wait", "defend", "close_distance", "close_in", "run_in", "run_out",
    "jump_back", "jump_up", "jump_over", "roll_away", "stay_down",
    "land_dash_toward",
}
NON_ATTACK_PREFIX = ("land_", "flip_", "dodge_", "walk_", "run_toward", "run_away")

def is_attack(pick):
    if pick in NON_ATTACK_EXACT:
        return False
    if pick.startswith(NON_ATTACK_PREFIX):
        return False
    return True

def parse_n_of(s):
    m = re.match(r"\s*(\d+)\s+of\s+(\d+)", str(s or ""))
    return int(m.group(1)) if m else None

def menu_price(text):
    m = re.search(r"MP cost (\d+)", text or "")
    return int(m.group(1)) if m else 0

SENT = re.compile(r"[^.]*\.[ ]?")

def menu_clause(pick, criteria):
    """Sentences about the enemy's condition in the picked option's menu text."""
    text = (criteria or {}).get(pick, "")
    if not text:
        return ""
    keys = ["On the enemy as it is now", "enemy is falling", "enemy is lying",
            "cannot be hit", "helpless", "knocked down", "knocks it down",
            "knock it down", "dizz", "stagger", "fall ", "falling body",
            "until it lands", "lands in"]
    hits = [s.strip() for s in SENT.findall(text) if any(k in s for k in keys)]
    if not hits:  # fall back: first sentence so the clause is never silently empty
        hits = [text.split(".")[0].strip() + "."]
    return " ".join(hits)[:900]

def offered_attacks(pick, criteria):
    return sorted([k for k in (criteria or {}) if k != pick and is_attack(k)])

def load_run(run):
    jd = os.path.join(REPO, "jev-harness", "runs", run, "judgements.jsonl")
    td = os.path.join(REPO, "jev-harness", "runs", run, "ticks.jsonl")
    man = json.load(open(os.path.join(REPO, "jev-harness", "runs", run, "manifest.json")))
    asks = [json.loads(l) for l in open(jd) if l.strip()]
    ticks = [json.loads(l) for l in open(td) if l.strip()]
    tmap = {t["tick"]: t for t in ticks}
    return man, asks, ticks, tmap

def ours_in_flight(t):
    out = []
    for e in (t.get("energy") or []):
        if e.get("side") == "ours" and e.get("state") == "flying":
            out.append("energy:%s" % e.get("name"))
    for e in (t.get("items") or []):
        if e.get("side") == "ours" and e.get("state") == "flying":
            out.append("item:%s" % e.get("name"))
    return out

def foe_flying(t):
    return [e.get("name") for e in (t.get("energy") or [])
            if e.get("side") == "foe" and e.get("state") == "flying"]

def threat_of(t):
    th = (t.get("threats") or [None])[0]
    return th or {}

def mp_at(tmap, tick):
    t = tmap.get(tick)
    return t["me"]["mp"] if t and "me" in t else None

def main():
    # Prior scan: 79 pure cancels the reflex would have handled -> keep out of Q3.
    scan = json.load(open(SCAN))
    wasteful = {(w["run"], w["tick"]) for w in scan.get("wasteful", [])}
    paid = {(p["run"], p["tick"]) for p in scan.get("paid", [])}

    out = {"slot": "L6", "games": list(RUNS),
           "skipped": {"no_choice": 0, "first_ask": 0},
           "q1_downed_attacks": [], "q2_next_hit_knocks_down": [],
           "q3_mp_waste": [], "q4_chains": [], "q5_odd": []}

    for run in RUNS:
        man, asks, ticks, tmap = load_run(run)
        fighter, vs = man.get("character"), man.get("vs")
        max_tick = max(tmap)
        # enemy doing history for rising detection (landing right after knockdown)
        doing_at = {t["tick"]: threat_of(t).get("doing") for t in ticks}

        def prev_doings(tick, n=8):
            return [doing_at.get(tick - d) for d in range(1, n + 1)]

        for r in asks:
            q = ((r.get("questions") or {}).get("action") or {}).get("criteria")
            ans = ((r.get("answers") or {}).get("action") or {}) if r.get("answers") else {}
            choice = ans.get("choice")
            if not q:
                out["skipped"]["first_ask"] += 1
            if not choice:
                out["skipped"]["no_choice"] += 1
            if not q or not choice:
                continue
            tick = r["tick"]
            st = r.get("state") or {}
            sth = (st.get("threats") or [{}])[0]
            doing = sth.get("doing")
            fall_s = sth.get("fall_meter", "")
            fall_n = parse_n_of(fall_s)
            hp_s = sth.get("hp", "")
            hp_ask = parse_n_of(hp_s)
            t0 = tmap.get(tick) or {}
            ours = ours_in_flight(t0)
            me_doing0 = (t0.get("me") or {}).get("doing") if t0 else None
            ours_recent = []
            for tt in range(max(1, tick - 15), tick):
                if tt in tmap:
                    ours_recent += ours_in_flight(tmap[tt])
            ours_on_way = bool(ours) or me_doing0 in ("attacking", "shooting") or bool(ours_recent)
            tickfall = threat_of(t0).get("fall")
            hittable_in = sth.get("hittable_in_ticks")
            clause = menu_clause(choice, q)
            offered = offered_attacks(choice, q)
            price = menu_price((q or {}).get(choice, ""))

            # execution of this pick: first tick in window with exec.action == pick
            win = [tmap[t] for t in range(tick, min(tick + 31, max_tick + 1)) if t in tmap]
            estart = next((t["tick"] for t in win if (t.get("exec") or {}).get("action") == choice
                             and (t.get("exec") or {}).get("by") == "model"), None)
            if estart is not None:
                # attribute only MP that leaves while OUR pick owns the executor slot
                owned = [t for t in range(max(estart, tick), min(estart + 16, max_tick + 1))
                           if t in tmap and (tmap[t].get("exec") or {}).get("action") == choice]
                mp0 = mp_at(tmap, owned[0]) if owned else None
                mpwin = [mp_at(tmap, t) for t in owned if mp_at(tmap, t) is not None]
                mp_spent = max(0, (mp0 - min(mpwin)) if mp0 is not None and mpwin else 0)
            else:
                mp_spent = 0

            def hp_drop(n):
                # returns (drop, connected, first_lag, doing_at_hit, killed)
                if hp_ask is None:
                    return 0, False, None, None, False
                had_threat = bool((t0.get("threats") or []))
                lag, doing_hit, killed, best = None, None, False, hp_ask
                for t in range(tick + 1, min(tick + n + 1, max_tick + 1)):
                    if t not in tmap:
                        continue
                    ths = tmap[t].get("threats") or []
                    if not ths:
                        if had_threat:
                            killed = True
                        continue
                    h = ths[0].get("hp")
                    if isinstance(h, (int, float)):
                        if h < best:
                            best = h
                        if lag is None and h < hp_ask:
                            lag, doing_hit = t - tick, ths[0].get("doing")
                d = max(0, hp_ask - best)
                conn = (d > 0) or killed
                if killed:
                    d = max(d, hp_ask)  # finished the enemy: dealt what was left
                return d, conn, lag, doing_hit, killed

            hp40, conn40, lag40, doing_hit40, killed40 = hp_drop(40)
            hp60, conn60, lag60, doing_hit60, killed60 = hp_drop(60)

            def hit_note(lag, doing_hit, killed, n):
                if killed:
                    return "enemy gone (dead) within %d ticks" % n
                if lag is not None:
                    return "first damage +%d ticks vs %s enemy" % (lag, doing_hit)
                return "no damage within %d ticks" % n

            reflex_15 = [(t["tick"], (t.get("exec") or {}).get("by"), t.get("reflex"))
                         for t in (tmap.get(t) for t in range(tick + 1, min(tick + 16, max_tick + 1)))
                         if t and str((t.get("exec") or {}).get("by", "")).startswith("reflex")]
            helpless_now = doing in ("knocked_down", "falling", "landing", "frozen", "dizzy", "caught")

            # ---------- Q1: attack into a downed enemy ----------
            downed_kind = None
            if is_attack(choice):
                if doing == "knocked_down":
                    downed_kind = "lying"
                elif doing == "landing" and any(d == "knocked_down" for d in prev_doings(tick)):
                    downed_kind = "lying"  # rising: getting up after knockdown
                elif doing == "falling":
                    downed_kind = "falling"
                elif doing == "dizzy" and ours_on_way and (tickfall or 0) > 40:
                    downed_kind = "dizzy_next_kd"
            hit40 = hit_note(lag40, doing_hit40, killed40, 40)
            if downed_kind:
                if downed_kind == "lying":
                    why = ("state.threats[0].doing=%r fall_meter=%s%s: enemy %s; menu %s. "
                           "Menu hides attacks only while doing=='knocked_down' "
                           "(policies.mjs lyingDown); the rising 'landing' frames (~3 ticks) are not covered, "
                           "so an attack asked/answered just before can be picked as the body gets up." % (
                               doing, fall_s, (" hittable_in_ticks=%s" % hittable_in if hittable_in is not None else ""),
                               "lying on the ground" if doing == "knocked_down"
                               else "rising (landing frames right after knocked_down)", "warned" if clause else "said nothing"))
                elif downed_kind == "falling":
                    warned = "strong enough to touch a falling body" in clause or "too weak to touch" in clause or "pass through" in clause
                    why = ("state doing='falling' fall_meter=%s; menu %s. Falling bodies are hittable only by hits "
                           "with fall>40 (options.mjs fallingFact, engine-proofs); the menu never hides attacks on a "
                           "falling enemy, it only notes which hits connect, so a weak/whiffed swing into it burns the pick. "
                           "Hit check: %s." % (
                               fall_s, "warned (" + clause[:120] + "...)" if warned else "said nothing about falling (" + clause[:120] + "...)", hit40))
                else:
                    why = ("state doing='dizzy' fall_meter=%s (>40: already dizzy, any real hit with fall>=20 pushes it over 60) "
                           "and ours still flying at ask (%s); menu %s. Hit check: %s. Model fired anyway instead of waiting for the "
                           "hit on its way." % (fall_s, ", ".join(ours), "warned" if clause else "said nothing", hit40))
                out["q1_downed_attacks"].append({
                    "run": run, "tick": tick, "fighter": fighter, "vs": vs,
                    "pick": choice, "mp_spent": mp_spent, "enemy_doing": doing,
                    "enemy_fall": fall_s, "menu_clause": clause, "connected": bool(conn40),
                    "hp_dealt": hp40, "downed_kind": downed_kind,
                    "offered": offered,
                    "why": why + " Offered alongside: %s." % (", ".join(offered) if offered else "no other attack")})

            # ---------- Q2: next hit already knocks down, fired again ----------
            fall_tick = tickfall
            if (is_attack(choice) and ours_on_way and downed_kind != "dizzy_next_kd"
                    and (doing in ("dizzy", "falling") or (fall_tick is not None and fall_tick > 40))):
                out["q2_next_hit_knocks_down"].append({
                    "run": run, "tick": tick, "fighter": fighter, "vs": vs,
                    "pick": choice, "mp_spent": mp_spent, "enemy_doing": doing,
                    "enemy_fall": fall_s, "menu_clause": clause, "connected": bool(conn40),
                    "hp_dealt": hp40,
                    "why": ("Ours on its way at ask (flying now: %s; recent: %s; our frames active: %s), enemy %s fall=%s; model picked %s (MP price %d) anyway. "
                            "Menu prices the new shot but never says 'a hit is already on its way'. Hit check: %s." % (
                                ", ".join(ours) or "-", ", ".join(sorted(set(ours_recent))) or "-",
                                me_doing0, doing, fall_tick, choice, price, hit40))})

            # ---------- Q3: MP for nothing ----------
            if (run, tick) not in wasteful and mp_spent > 0 and estart is not None and not killed60:
                # stopped something? enemy becomes helpless from a hittable state, or damage
                seq = [(t, threat_of(tmap[t]).get("doing")) for t in range(tick + 1, min(tick + 61, max_tick + 1)) if t in tmap]
                became = any((d in ("knocked_down", "frozen", "dizzy", "caught")
                              and threat_of(tmap[max(tick, t - 1)]).get("doing") not in ("falling", "knocked_down", "landing", "frozen", "dizzy", "caught"))
                             for t, d in seq)
                # hostile projectile destroyed shortly after our move went off
                foe0 = set(foe_flying(t0))
                foe_gone = False
                if estart is not None and foe0:
                    later = set()
                    for t in range(estart, min(estart + 16, max_tick + 1)):
                        if t in tmap:
                            later |= set(foe_flying(tmap[t]))
                    foe_gone = bool(foe0 - later)
                if hp60 == 0 and not became and not foe_gone:
                    at_downed = "special" in choice and doing in ("knocked_down", "falling", "landing", "dizzy", "in_the_air")
                    out["q3_mp_waste"].append({
                        "run": run, "tick": tick, "fighter": fighter, "vs": vs,
                        "pick": choice, "mp_spent": mp_spent, "enemy_doing": doing,
                        "enemy_fall": fall_s, "menu_clause": clause, "connected": bool(conn60),
                        "hp_dealt": hp60,
                        "why": ("MP %d actually left (exec='%s' from tick %s, menu price %d) and no enemy HP drop in 60 ticks, "
                                "no new helpless state, no hostile projectile destroyed. %s%s" % (
                                    mp_spent, choice, estart, price,
                                    "Special fired at a %s enemy (see Q1 overlap). " % doing if at_downed else "",
                                    "Reflex had already taken over within 15 ticks (exec by %s). " % reflex_15[0][1] if reflex_15 else ""))})

            # ---------- Q4: then_ chains ----------
            if choice.startswith("then_"):
                w15 = [tmap[t] for t in range(tick + 1, min(tick + 16, max_tick + 1)) if t in tmap]
                ex = [t for t in w15 if (t.get("exec") or {}).get("action") == choice]
                executed = bool(ex)
                pressed = [p for t in ex for p in (t.get("pressed") or [])]
                key_pressed = bool(pressed)
                fr = [t["me"]["frame"] for t in ex if "me" in t]
                advanced = len(set(fr)) > 1
                if executed and key_pressed and advanced:
                    why4 = "Carried out: exec ran %s ticks %s-%s, keys %s pressed, frame moved %s (follow-up went off)." % (
                        choice, ex[0]["tick"], ex[-1]["tick"], sorted(set(pressed)), fr[0] if fr else "?")
                elif executed and not key_pressed:
                    why4 = "exec showed %s (ticks %s-%s) but pressed[] stayed empty and frame sat at %s: answer owned the slot, no keys went out (superseded before the press window)." % (
                        choice, ex[0]["tick"], ex[-1]["tick"], fr[0] if fr else "?")
                elif executed:
                    why4 = "exec showed %s but frame never advanced (%s): follow-up frames never entered." % (choice, fr[:3])
                else:
                    nxt = next(((t["tick"], (t.get("exec") or {}).get("action")) for t in w15), None)
                    why4 = "exec never showed %s in 15 ticks%s: next ask superseded it before it ran." % (
                        choice, (" (line went %s at %s)" % (nxt[1], nxt[0])) if nxt else "")
                out["q4_chains"].append({
                    "run": run, "tick": tick, "fighter": fighter, "vs": vs,
                    "pick": choice, "mp_spent": mp_spent, "enemy_doing": doing,
                    "enemy_fall": fall_s, "menu_clause": clause, "connected": bool(conn40),
                    "hp_dealt": hp40, "executed": executed, "key_pressed": key_pressed,
                    "frame_entered": bool(advanced),
                    "why": why4})

    # ---------- Q5: repeats, unexecuted, reflex fighting the pick ----------
    for run in RUNS:
        man, asks, ticks, tmap = load_run(run)
        fighter, vs = man.get("character"), man.get("vs")
        max_tick = max(tmap)
        seq = []
        for r in asks:
            q = ((r.get("questions") or {}).get("action") or {}).get("criteria")
            ans = ((r.get("answers") or {}).get("action") or {}) if r.get("answers") else {}
            if q and ans.get("choice"):
                st = r.get("state") or {}
                seq.append((r["tick"], ans["choice"], ((st.get("threats") or [{}])[0]).get("doing")))
        # repeat runs >= 5
        i = 0
        while i < len(seq):
            j = i
            while j + 1 < len(seq) and seq[j + 1][1] == seq[i][1]:
                j += 1
            if j - i + 1 >= 5:
                run_ticks = seq[i:j + 1]
                doings = [d for _, _, d in run_ticks]
                hp0 = parse_n_of(((([r for r in asks if r["tick"] == run_ticks[0][0]][0].get("state") or {}).get("threats") or [{}])[0]).get("hp", ""))
                hps = [threat_of(tmap[t]).get("hp") for t, _, _ in run_ticks for t in [t] if t in tmap]
                dealt = max(0, (hp0 - min([h for h in hps if isinstance(h, (int, float))])) if hp0 is not None and hps else 0)
                out["q5_odd"].append({
                    "run": run, "tick": run_ticks[0][0], "fighter": fighter, "vs": vs,
                    "pick": "%s x%d (ticks %d-%d)" % (seq[i][1], j - i + 1, run_ticks[0][0], run_ticks[-1][0]),
                    "mp_spent": 0, "enemy_doing": doings[0], "enemy_fall": "",
                    "menu_clause": "", "connected": bool(dealt), "hp_dealt": dealt,
                    "kind": "repeat",
                    "why": "Same pick %d asks in a row (ticks %d-%d, ~%.1fs). Enemy through the run: %s. Dealt %d HP across it. %s" % (
                        j - i + 1, run_ticks[0][0], run_ticks[-1][0], (run_ticks[-1][0] - run_ticks[0][0]) / 30.0,
                        " -> ".join(doings), dealt,
                        "Model hammering one answer while the scene barely changed." if len(set(doings)) <= 2
                        else "Enemy cycled states but the answer never moved.")})
            i = j + 1
        # unexecuted attack picks + reflex fights pick
        for r in asks:
            q = ((r.get("questions") or {}).get("action") or {}).get("criteria")
            ans = ((r.get("answers") or {}).get("action") or {}) if r.get("answers") else {}
            if not (q and ans.get("choice")) or not is_attack(ans["choice"]):
                continue
            tick, choice = r["tick"], ans["choice"]
            w30 = [tmap[t] for t in range(tick, min(tick + 31, max_tick + 1)) if t in tmap]
            if not any((t.get("exec") or {}).get("action") == choice for t in w30):
                st = r.get("state") or {}
                sth = (st.get("threats") or [{}])[0]
                out["q5_odd"].append({
                    "run": run, "tick": tick, "fighter": fighter, "vs": vs, "pick": choice,
                    "mp_spent": 0, "enemy_doing": sth.get("doing"), "enemy_fall": sth.get("fall_meter", ""),
                    "menu_clause": menu_clause(choice, q), "connected": False, "hp_dealt": 0,
                    "kind": "unexecuted",
                    "why": "Pick %s never appeared in exec.action within 30 ticks: superseded by later asks before it ran (no MP, no effect)." % choice})
            w12 = [tmap[t] for t in range(tick + 1, min(tick + 13, max_tick + 1)) if t in tmap]
            rf = [t for t in w12 if str((t.get("exec") or {}).get("by", "")).startswith("reflex")]
            # Woody-vs-Deep pattern only: reflex handled it before ours ran (or ours never ran)
            w30x = [tmap[t] for t in range(tick, min(tick + 31, max_tick + 1)) if t in tmap]
            ex30 = next((t["tick"] for t in w30x if (t.get("exec") or {}).get("action") == choice
                           and (t.get("exec") or {}).get("by") == "model"), None)
            rf_rel = [t for t in rf if ex30 is None or t["tick"] <= ex30]
            if rf_rel and not choice.startswith("then_"):
                st = r.get("state") or {}
                sth = (st.get("threats") or [{}])[0]
                out["q5_odd"].append({
                    "run": run, "tick": tick, "fighter": fighter, "vs": vs, "pick": choice,
                    "mp_spent": 0, "enemy_doing": sth.get("doing"), "enemy_fall": sth.get("fall_meter", ""),
                    "menu_clause": "", "connected": False, "hp_dealt": 0,
                    "kind": "reflex_vs_pick",
                    "why": "Reflex took the keys within %d ticks (exec=%s by %s: %s) while the model answer was %s: reflex handled it %s." % (
                        rf_rel[0]["tick"] - tick, (rf_rel[0].get("exec") or {}).get("action"),
                        (rf_rel[0].get("exec") or {}).get("by"), (rf_rel[0].get("reflex") or "")[:100], choice,
                        "before ours ran" if ex30 is not None else "and ours never ran")})

    json.dump(out, open(os.path.join(BASE, "L6.json"), "w"), indent=1)
    per = Counter((i["run"], ) for k in ("q1_downed_attacks", "q2_next_hit_knocks_down", "q3_mp_waste", "q4_chains", "q5_odd") for i in out[k])
    print("skipped:", out["skipped"])
    for k in ("q1_downed_attacks", "q2_next_hit_knocks_down", "q3_mp_waste", "q4_chains", "q5_odd"):
        c = Counter(i["run"] for i in out[k])
        print(k, dict(c), "total", len(out[k]))

if __name__ == "__main__":
    sys.exit(main())
