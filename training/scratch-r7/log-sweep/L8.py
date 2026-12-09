#!/usr/bin/env python3
"""L8: attacks into a downed enemy + wasted MP. Reads saved logs only.

Games:
  2026-12-05T09-07-06  Firen (us) vs Henry
  2026-12-05T09-08-54  Firen (us) vs John

Usage (from C:/LF2-Remastered):
  py -I neon-plan/scratch-r7/log-sweep/L8.py
Writes neon-plan/scratch-r7/log-sweep/L8.json
"""
import json
import os
import re

BASE = os.path.dirname(os.path.abspath(__file__))  # neon-plan/scratch-r7/log-sweep/
REPO = os.path.abspath(os.path.join(BASE, "..", "..", ".."))
RUNS = ["2026-12-05T09-07-06", "2026-12-05T09-08-54"]

NON_ATTACK_EXACT = {"wait", "defend", "stay_down", "roll_away",
                    "close_in", "close_distance", "run_in", "run_out",
                    "jump_up", "jump_over", "jump_back"}
NON_ATTACK_PREFIX = ("flip_", "land_")


def is_attack(pick):
    if not pick or pick == "None":
        return False
    if pick in NON_ATTACK_EXACT:
        return False
    for p in NON_ATTACK_PREFIX:
        if pick.startswith(p):
            return False
    return True


def parse_hp(s):
    m = re.match(r"\s*(\d+)\s+of\s+(\d+)", str(s))
    return int(m.group(1)) if m else None


def parse_fall(s):
    m = re.match(r"\s*(\d+)\s+of\s+(\d+)", str(s))
    return int(m.group(1)) if m else 0


def menu(j):
    try:
        return j["questions"]["action"]["criteria"]
    except Exception:
        return None


CLAUSE_KEYS = ("as it is now", "knock", "dizzy", "stagger", "falling",
               "lying", "get up", "hit you", "passes through", "too weak",
               "can't act", "can't be hit", "cannot be hit", "can be hit again",
               "dance of pain", "before it recovers", "lands in",
               "until it lands", "hittable")


def menu_clause(text):
    if not text:
        return ""
    sents = re.split(r"(?<=[.!?])\s+", str(text))
    keep = [s for s in sents if any(k in s for k in CLAUSE_KEYS)]
    return " ".join(keep[:3])


def load_run(run):
    rd = os.path.join(REPO, "jev-harness", "runs", run)
    jd = [json.loads(l) for l in open(os.path.join(rd, "judgements.jsonl"))]
    tk = [json.loads(l) for l in open(os.path.join(rd, "ticks.jsonl"))]
    man = json.load(open(os.path.join(rd, "manifest.json")))
    ticks = {t["tick"]: t for t in tk}
    return jd, ticks, man


def load_wasteful():
    p = os.path.join(REPO, "neon-plan", "scratch-r7", "local-results",
                     "paid-cancel-scan.json")
    d = json.load(open(p))
    return {(w["run"], w["tick"]) for w in d.get("wasteful", [])}


def enemy_state_at(j):
    try:
        th = j["state"]["threats"][0]
        return {"doing": th.get("doing"),
                "fall": parse_fall(th.get("fall_meter")),
                "fall_s": th.get("fall_meter"),
                "vuln": th.get("vulnerable"), "hp": parse_hp(th.get("hp"))}
    except Exception:
        return {"doing": None, "fall": 0, "fall_s": None,
                "vuln": None, "hp": None}


def tick_window(ticks, t0, n):
    return [ticks[t] for t in range(t0 + 1, t0 + n + 1) if t in ticks]


def foe_hp(t):
    try:
        return t["threats"][0]["hp"]
    except Exception:
        return None


def hp_drop(ticks, t0, n):
    if t0 not in ticks:
        return None, None
    h0 = foe_hp(ticks[t0])
    if h0 is None:
        return None, None
    vals = [foe_hp(t) for t in tick_window(ticks, t0, n)]
    vals = [v for v in vals if v is not None]
    if not vals:
        return None, None
    return max(0, h0 - min(vals)), h0


def spend_events(ticks):
    """Ticks where our MP actually fell, grouped into events.
    Returns [(event_tick, spent)]. Regen only rises, so any drop is spend."""
    ts = sorted(ticks.keys())
    evs = []
    start = None
    for a, b in zip(ts, ts[1:]):
        try:
            ma, mb = ticks[a]["me"]["mp"], ticks[b]["me"]["mp"]
        except Exception:
            start = None
            continue
        if b == a + 1 and mb < ma:
            if start is None:
                start = (a, ma)
        else:
            if start is not None:
                try:
                    spent = start[1] - ticks[b - 1]["me"]["mp"] if b - 1 in ticks else 0
                except Exception:
                    spent = 0
                if spent > 0:
                    evs.append((b - 1, spent))
                start = None
    if start is not None:
        try:
            spent = start[1] - ticks[ts[-1]]["me"]["mp"]
        except Exception:
            spent = 0
        if spent > 0:
            evs.append((ts[-1], spent))
    return evs


def attribute_spend(evs, exec_ticks, lo=0, hi=12):
    """Attribute each spend event to the latest attack exec in
    [event-hi, event-lo]. exec_ticks: {ask_tick: exec_tick} for attacks only.
    Returns {ask_tick: spent}."""
    by_exec = sorted(((ex, ask) for ask, ex in exec_ticks.items()
                      if ex is not None))
    attr = {}
    for (et, spent) in evs:
        best = None
        for (ex, ask) in by_exec:
            if ex > et - lo:
                break
            if ex >= et - hi:
                best = ask
        if best is not None:
            attr[best] = attr.get(best, 0) + spent
    return attr


def ours_on_way_at_ask(j):
    """Our projectile still flying at ask time (judgement arena)."""
    out = []
    try:
        ar = j.get("arena") or {}
        for e in ar.get("ownEnergy") or []:
            if e.get("inFlight"):
                out.append("ownEnergy:%s#%s" % (e.get("name"), e.get("slot")))
        me_team = (ar.get("me") or {}).get("team")
        for e in ar.get("energy") or []:
            if e.get("inFlight") and not e.get("hostile", True) and \
                    (me_team is None or e.get("group") == me_team):
                out.append("energy:%s#%s" % (e.get("name"), e.get("slot")))
    except Exception:
        pass
    return out


OUR_FRAMES = {"attacking", "winding_up_attack", "shooting", "throwing"}


def our_attack_frames(t):
    try:
        return t["me"]["doing"] in OUR_FRAMES
    except Exception:
        return False


def exec_link(ticks, t0, pick, n=25):
    for t in range(t0 + 1, t0 + n + 1):
        if t not in ticks:
            continue
        ex = ticks[t].get("exec") or {}
        if ex.get("action") == pick and ex.get("by") == "model":
            return t
    return None


def rising_via_ticks(ticks, t0):
    """Landing at/just after ask that follows a knockdown = rising."""
    hist = []
    for t in range(t0, t0 - 13, -1):
        if t in ticks and ticks[t].get("threats"):
            hist.append(ticks[t]["threats"][0]["doing"])
    if not hist or hist[0] not in ("landing", "knocked_down"):
        return False
    seen_down = False
    for d in hist:
        if d == "knocked_down":
            seen_down = True
            break
        if d in ("neutral", "walking", "running"):
            break
    return seen_down


def meter_crosses_60(ticks, t0, n=20):
    try:
        vals = []
        for t in range(t0 + 1, t0 + n + 1):
            if t in ticks and ticks[t].get("threats"):
                vals.append(ticks[t]["threats"][0].get("fall"))
        vals = [v for v in vals if isinstance(v, (int, float))]
        return bool(vals) and max(vals) > 60
    except Exception:
        return False


ATTACK_DOINGS = {"attacking", "winding_up_attack", "shooting", "throwing",
                 "dashing"}


def main():
    wasteful = load_wasteful()
    out = {"slot": "L8", "games": RUNS, "skipped": {"no_choice": 0, "first_ask": 0},
           "q1_downed_attacks": [], "q2_next_hit_knocks_down": [],
           "q3_mp_waste": [], "q4_chains": [], "q5_odd": []}

    for run in RUNS:
        jd, ticks, man = load_run(run)
        fighter = man.get("character", "?")
        vs = man.get("vs", "?")
        run_picks = []  # (tick, pick) in order for repeat runs
        # First pass: exec tick of every attack pick, then MP attribution.
        ask_pick = {}
        for j in jd:
            if menu(j) is None:
                continue
            ans = (((j.get("answers") or {}).get("action")) or {})
            pick = ans.get("choice")
            if pick and pick != "None" and is_attack(pick):
                ask_pick[j.get("tick")] = pick
        exec_of = {ask: exec_link(ticks, ask, pick, 25)
                   for ask, pick in ask_pick.items()}
        spend_of = attribute_spend(spend_events(ticks), exec_of)
        for j in jd:
            t = j.get("tick")
            m = menu(j)
            if m is None:
                # first ask of the game: no menu was built
                out["skipped"]["first_ask"] += 1
                continue
            ans = (((j.get("answers") or {}).get("action")) or {})
            pick = ans.get("choice")
            if not pick or pick == "None":
                out["skipped"]["no_choice"] += 1
                continue
            run_picks.append((t, pick))
            es = enemy_state_at(j)
            text = m.get(pick, "")
            clause = menu_clause(text)
            offered = sorted(k for k in m.keys() if k != pick and is_attack(k))
            mp = spend_of.get(t, 0)
            ex_tick = exec_of.get(t)
            atk = is_attack(pick)
            infl = ours_on_way_at_ask(j)
            framing = t in ticks and our_attack_frames(ticks[t])

            # ---- Q1: attacks into a downed enemy ----
            downed = None
            if atk:
                if es["doing"] == "knocked_down":
                    downed = "lying"
                elif es["doing"] == "falling":
                    downed = "falling"
                elif es["doing"] == "landing" and t in ticks and \
                        rising_via_ticks(ticks, t):
                    downed = "lying"  # rising after a knockdown
                elif es["doing"] == "dizzy" and es["fall"] >= 40 and \
                        (infl or framing):
                    downed = "dizzy_next_kd"
                if downed:
                    drop, _ = hp_drop(ticks, t, 40)
                    crossed = meter_crosses_60(ticks, t)
                    out["q1_downed_attacks"].append({
                        "run": run, "tick": t, "fighter": fighter, "vs": vs,
                        "pick": pick, "mp_spent": mp,
                        "enemy_doing": es["doing"], "enemy_fall": es["fall_s"],
                        "menu_clause": clause,
                        "connected": (drop is not None and drop > 0),
                        "hp_dealt": drop, "downed_kind": downed,
                        "why": ("state showed enemy '%s' with fall meter %s; "
                                "ours already on its way at ask: %s; our attack "
                                "frames at ask: %s; fall meter over 60 within 20 "
                                "ticks: %s; exec of this pick at tick %s; menu on "
                                "this pick said: %s; other attacks offered: %s" %
                                (es["doing"], es["fall_s"], infl or "none",
                                 framing, crossed, ex_tick,
                                 ("'%s'" % clause) if clause else "(no condition clause)",
                                 offered or "none")),
                    })

            # ---- Q2: previous attack/projectile on its way, fired again ----
            # Fires only when the foe's meter is one hit from knockdown
            # (fall>=41: any further hit of fall>=20 pushes it over 60).
            if atk and es["doing"] != "knocked_down" and es["fall"] >= 41 and \
                    (infl or framing):
                drop, _ = hp_drop(ticks, t, 40)
                prev = None
                for (pt, pp) in reversed(run_picks[:-1]):
                    if is_attack(pp):
                        prev = (pt, pp)
                        break
                mm = re.search(r"gets there about (\d+) ticks", str(text))
                out["q2_next_hit_knocks_down"].append({
                    "run": run, "tick": t, "fighter": fighter, "vs": vs,
                    "pick": pick, "mp_spent": mp,
                    "enemy_doing": es["doing"], "enemy_fall": es["fall_s"],
                    "menu_clause": clause,
                    "connected": (drop is not None and drop > 0),
                    "hp_dealt": drop,
                    "why": ("foe fall meter %s (>=41: one more hit of fall>=20 "
                            "knocks down); ours on its way at ask: %s; our "
                            "attack frames at ask: %s; previous attack pick %s; "
                            "exec of this pick at tick %s; new-shot travel ~%s "
                            "ticks; foe HP drop in 40 ticks %s; other attacks "
                            "offered: %s" %
                            (es["fall_s"], infl or "none", framing, prev,
                             ex_tick, mm.group(1) if mm else "?",
                             drop, offered or "none")),
                })

            # ---- Q3: MP for nothing ----
            if mp is not None and mp > 0 and (run, t) not in wasteful:
                drop60, _ = hp_drop(ticks, t, 60)
                stopped = False
                stop_ev = None
                if t in ticks and ticks[t].get("threats"):
                    d0 = ticks[t]["threats"][0]["doing"]
                    if d0 in ATTACK_DOINGS:
                        for tt in tick_window(ticks, t, 60):
                            if not tt.get("threats"):
                                continue
                            d = tt["threats"][0]["doing"]
                            if d in ("falling", "knocked_down", "staggered",
                                     "dizzy", "burning", "caught",
                                     "broken_guard"):
                                stopped = True
                                stop_ev = "foe %s -> %s at %d" % (d0, d, tt["tick"])
                                break
                if (drop60 or 0) == 0 and not stopped:
                    rx = []
                    for tt in tick_window(ticks, t, 25):
                        if tt.get("source") == "reflex" and tt.get("reflex"):
                            rx.append((tt["tick"], tt.get("reflex")))
                            break
                    foe_d0 = (ticks[t]["threats"][0]["doing"]
                              if t in ticks and ticks[t].get("threats") else None)
                    out["q3_mp_waste"].append({
                        "run": run, "tick": t, "fighter": fighter, "vs": vs,
                        "pick": pick, "mp_spent": mp,
                        "enemy_doing": foe_d0 or es["doing"],
                        "enemy_fall": es["fall_s"],
                        "menu_clause": clause,
                        "connected": False, "hp_dealt": 0,
                        "why": ("no foe HP drop in 60 ticks and foe not "
                                "interrupted (foe doing at ask: %s); stop event: "
                                "%s; exec of pick at tick %s; reflex around ask: "
                                "%s; excluded-from-prior-scan: no" %
                                (foe_d0, stop_ev or "none", ex_tick,
                                 rx[0] if rx else "none")),
                    })

            # ---- Q4: then_ follow-up chains ----
            if pick.startswith("then_"):
                seen_ex = None
                pressed = []
                frames = []
                for tt in tick_window(ticks, t, 15):
                    ex = tt.get("exec") or {}
                    if ex.get("action") == pick and seen_ex is None:
                        seen_ex = tt["tick"]
                    if seen_ex is not None and tt["tick"] >= seen_ex:
                        if tt.get("pressed"):
                            pressed.extend(tt.get("pressed"))
                        try:
                            frames.append(tt["me"]["frame"])
                        except Exception:
                            pass
                f0 = None
                try:
                    f0 = ticks[t]["me"]["frame"]
                except Exception:
                    pass
                entered = any(f != f0 for f in frames) if f0 is not None else None
                if seen_ex is None:
                    acts = []
                    for tt in tick_window(ticks, t, 15):
                        ex = tt.get("exec") or {}
                        acts.append("%d:%s/%s" % (tt["tick"], ex.get("action"),
                                                  ex.get("by")))
                    why = ("pick never reached executor in 15 ticks; ran: " +
                           "; ".join(acts[:6]))
                elif not pressed:
                    why = ("executor took it at %s but no keys pressed in 15 "
                           "ticks (likely superseded or setup hold)" % seen_ex)
                else:
                    why = "executor took it at %s, keys %s, frames %s" % (
                        seen_ex, sorted(set(pressed)), frames[:8])
                out["q4_chains"].append({
                    "run": run, "tick": t, "fighter": fighter, "vs": vs,
                    "pick": pick, "mp_spent": mp,
                    "enemy_doing": es["doing"], "enemy_fall": es["fall_s"],
                    "menu_clause": clause,
                    "connected": False, "hp_dealt": None,
                    "why": why, "executed": seen_ex is not None,
                    "key_pressed": bool(pressed), "frame_entered": entered,
                })

        # ---- Q5a: repeat runs of the same pick ----
        i = 0
        while i < len(run_picks):
            k = i
            while k < len(run_picks) and run_picks[k][1] == run_picks[i][1]:
                k += 1
            if k - i >= 4:
                seg = run_picks[i:k]
                states = {}
                for (pt, pp) in seg:
                    jj = next(j for j in jd if j.get("tick") == pt)
                    states[pt] = enemy_state_at(jj)
                doings = sorted(set(str(s["doing"]) for s in states.values()))
                out["q5_odd"].append({
                    "run": run, "tick": seg[0][0], "fighter": fighter, "vs": vs,
                    "pick": seg[0][1] + (" x%d" % len(seg)), "mp_spent": None,
                    "enemy_doing": ",".join(doings),
                    "enemy_fall": None, "menu_clause": "",
                    "connected": None, "hp_dealt": None,
                    "why": ("same pick %d asks in a row (ticks %s); foe doings "
                            "through run: %s (kind: repeat-run)" %
                            (len(seg), [p[0] for p in seg], doings)),
                })
            i = k

        # ---- Q5b/c: never carried out / reflex fighting the pick ----
        for j in jd:
            t = j.get("tick")
            ans = (((j.get("answers") or {}).get("action")) or {})
            pick = ans.get("choice")
            if not pick or pick == "None" or not is_attack(pick):
                continue
            if menu(j) is None:
                continue
            ex = exec_of.get(t)
            mp2 = spend_of.get(t, 0)
            if ex is None:
                out["q5_odd"].append({
                    "run": run, "tick": t, "fighter": fighter, "vs": vs,
                    "pick": pick, "mp_spent": mp2,
                    "enemy_doing": enemy_state_at(j)["doing"],
                    "enemy_fall": enemy_state_at(j)["fall_s"], "menu_clause": "",
                    "connected": None, "hp_dealt": None,
                    "why": ("executor never ran this pick within 25 ticks "
                            "(kind: never-carried-out)"),
                })
            else:
                rx = [tt["tick"] for tt in tick_window(ticks, t, 12)
                      if tt.get("source") == "reflex"]
                if rx:
                    out["q5_odd"].append({
                        "run": run, "tick": t, "fighter": fighter, "vs": vs,
                        "pick": pick, "mp_spent": mp2,
                        "enemy_doing": enemy_state_at(j)["doing"],
                        "enemy_fall": enemy_state_at(j)["fall_s"],
                        "menu_clause": "",
                        "connected": None, "hp_dealt": None,
                        "why": ("reflex acted at tick(s) %s within 12 ticks "
                                "after ask while our pick '%s' exec'd at %d "
                                "(kind: reflex-overrode/fought-pick)" %
                                (rx, pick, ex)),
                    })

    json.dump(out, open(os.path.join(BASE, "L8.json"), "w"), indent=1)
    print("wrote", os.path.join(BASE, "L8.json"))
    print("skipped", out["skipped"])
    for k in ("q1_downed_attacks", "q2_next_hit_knocks_down", "q3_mp_waste",
              "q4_chains", "q5_odd"):
        c = {}
        for r in out[k]:
            c[r["run"]] = c.get(r["run"], 0) + 1
        print(k, len(out[k]), c)


if __name__ == "__main__":
    main()
