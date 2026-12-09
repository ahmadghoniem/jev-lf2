#!/usr/bin/env python3
"""L4: attacks into a downed enemy + wasted MP. Reads saved logs only.

Games:
  2026-12-05T08-50-35  Woody (us) vs Deep
  2026-12-05T08-51-44  Woody (us) vs Dennis
  2026-12-05T08-52-51  Deep  (us) vs Davis

Usage:
  python -I neon-plan/scratch-r7/log-sweep/L4.py
Writes neon-plan/scratch-r7/log-sweep/L4.json
"""
import json
import os
import re

BASE = os.path.dirname(os.path.abspath(__file__))  # neon-plan/scratch-r7/log-sweep/
REPO = os.path.abspath(os.path.join(BASE, "..", "..", ".."))
RUNS = ["2026-12-05T08-50-35", "2026-12-05T08-51-44", "2026-12-05T08-52-51"]

NON_ATTACK_EXACT = {"wait", "defend", "stay_down", "roll_away"}
NON_ATTACK_PREFIX = ("walk", "run", "jump", "roll", "flip", "land", "close_")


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


def parse_fall_meter(s):
    m = re.match(r"\s*(\d+)\s+of\s+(\d+)", str(s))
    return int(m.group(1)) if m else 0


def menu(j):
    try:
        return j["questions"]["action"]["criteria"]
    except Exception:
        return None


CLAUSE_KEYS = ("as it is now", "knock", "dizzy", "stagger", "falling",
               "lying", "get up", "hit you", "passes through", "too weak",
               "can't act", "can't be hit", "nothing can hit")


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
        return {"doing": th.get("doing"), "fall": parse_fall_meter(th.get("fall_meter")),
                "vuln": th.get("vulnerable"), "hp": parse_hp(th.get("hp"))}
    except Exception:
        return {"doing": None, "fall": 0, "vuln": None, "hp": None}


def tick_window(ticks, run_ticks_sorted, t0, n):
    return [ticks[t] for t in range(t0 + 1, t0 + n + 1) if t in ticks]


def foe_hp(t):
    try:
        return t["threats"][0]["hp"]
    except Exception:
        return None


def hp_drop(ticks, t0, n):
    h0 = foe_hp(ticks[t0]) if t0 in ticks else None
    if h0 is None:
        return None, None
    vals = [foe_hp(t) for t in tick_window(ticks, None, t0, n)]
    vals = [v for v in vals if v is not None]
    if not vals:
        return None, None
    mn = min(vals)
    return max(0, h0 - mn), mn


def menu_mp_cost(text):
    mm = re.search(r"MP cost (\d+)", str(text))
    return int(mm.group(1)) if mm else 0


def mp_spent_from(ticks, t0, n=20):
    """Max(0, mp(t0) - min mp in (t0, t0+n]). Regen may undercount slightly."""
    try:
        m0 = ticks[t0]["me"]["mp"]
    except Exception:
        return None
    vals = []
    for t in range(t0 + 1, t0 + n + 1):
        if t in ticks:
            try:
                vals.append(ticks[t]["me"]["mp"])
            except Exception:
                pass
    if not vals:
        return None
    return max(0, m0 - min(vals))


def ours_inflight(t):
    out = []
    for e in t.get("energy") or []:
        if e.get("side") == "ours" and e.get("state") == "flying":
            out.append("energy:%s#%s" % (e.get("name"), e.get("slot")))
    for it in t.get("items") or []:
        if it.get("side") == "ours" and it.get("inFlight"):
            out.append("item:%s#%s" % (it.get("name"), it.get("slot")))
    return out


OUR_FRAMES = {"attacking", "winding_up_attack", "shooting", "throwing"}


def our_attack_frames(t):
    try:
        return t["me"]["doing"] in OUR_FRAMES
    except Exception:
        return False


def exec_link(ticks, t0, pick, n=25):
    """First tick >t0 where executor runs our pick (by model)."""
    for t in range(t0 + 1, t0 + n + 1):
        if t not in ticks:
            continue
        ex = ticks[t].get("exec") or {}
        if ex.get("action") == pick and ex.get("by") == "model":
            return t
    return None


def build_slot_history(ticks):
    """slot -> {'first': tick, 'ranges': {tick: range}} for ours flying energy."""
    hist = {}
    for t in sorted(ticks):
        for e in ticks[t].get("energy") or []:
            if e.get("side") != "ours" or e.get("state") != "flying":
                continue
            s = e.get("slot")
            h = hist.setdefault(s, {"first": t, "ranges": {}})
            h["ranges"][t] = e.get("range")
    return hist


def ours_on_way(hist, ticks, t0):
    """Ours flying objects actually travelling toward the foe (range shrinking
    since first seen), or freshly cast (age<=8 ticks, range<=350). Stale balls
    flying away (range growing for 100+ ticks) do not count."""
    out = []
    if t0 not in ticks:
        return out
    names = {}
    for e in ticks[t0].get("energy") or []:
        if e.get("side") == "ours" and e.get("state") == "flying":
            names[e.get("slot")] = (e.get("name"), e.get("range"))
    for it in ticks[t0].get("items") or []:
        if it.get("side") == "ours" and it.get("inFlight"):
            out.append("item:%s#%s(range %s)" % (it.get("name"), it.get("slot"),
                                                 it.get("range")))
    for s, (nm, rg) in names.items():
        h = hist.get(s)
        if h is None:
            continue
        age = t0 - h["first"]
        r0 = h["ranges"].get(h["first"])
        if rg is None:
            continue
        if age <= 8 and rg <= 350:
            out.append("energy:%s#%s(range %s, fresh, age %d)" % (nm, s, rg, age))
        elif r0 is not None and rg < r0 - 15:
            out.append("energy:%s#%s(range %s, closing from %s)" % (nm, s, rg, r0))
    return out


def rising_via_ticks(ticks, t0):
    """Landing at/just after ask that follows a knockdown = rising."""
    hist = []
    for t in range(t0, t0 - 13, -1):
        if t in ticks and ticks[t].get("threats"):
            hist.append(ticks[t]["threats"][0]["doing"])
    if not hist or hist[0] not in ("landing", "knocked_down"):
        return False
    # knocked_down anywhere in last ~12 ticks and no neutral/walking since
    seen_down = False
    for d in hist:
        if d == "knocked_down":
            seen_down = True
            break
        if d in ("neutral", "walking", "running"):
            break
    return seen_down


ATTACK_DOINGS = {"attacking", "winding_up_attack", "shooting", "throwing",
                 "dashing"}


def main():
    wasteful = load_wasteful()
    out = {"slot": "L4", "games": RUNS, "skipped": {"no_choice": 0, "first_ask": 0},
           "q1_downed_attacks": [], "q2_next_hit_knocks_down": [],
           "q3_mp_waste": [], "q4_chains": [], "q5_odd": []}

    for run in RUNS:
        jd, ticks, man = load_run(run)
        hist = build_slot_history(ticks)
        fighter = man.get("character", "?")
        vs = man.get("vs", "?")
        prev_pick = None
        run_picks = []  # (tick, pick) in order for repeat runs
        for j in jd:
            t = j.get("tick")
            ans = (((j.get("answers") or {}).get("action")) or {})
            pick = ans.get("choice") or j.get("action")
            if not pick or pick == "None":
                out["skipped"]["no_choice"] += 1
                prev_pick = None
                continue
            m = menu(j)
            if m is None:
                out["skipped"]["first_ask"] += 1
                continue
            run_picks.append((t, pick))
            es = enemy_state_at(j)
            text = m.get(pick, "")
            clause = menu_clause(text)
            offered = sorted(m.keys())
            mp = mp_spent_from(ticks, t, 20)
            atk = is_attack(pick)

            # ---- Q1: attacks into a downed enemy ----
            downed = None
            withheld_rules = sorted(set(
                w.get("rule") for w in (j.get("withheld") or [])
                if isinstance(w, dict) and w.get("rule"))) if isinstance(j.get("withheld"), list) else []
            target_down_gate = (j.get("gates") or {}).get("targetDown")
            if atk:
                if es["doing"] == "knocked_down":
                    downed = "lying"
                elif es["doing"] == "falling":
                    downed = "falling"
                elif es["doing"] == "landing" and t in ticks and rising_via_ticks(ticks, t):
                    downed = "rising"
                elif es["doing"] == "dizzy":
                    # dizzy + our hit already on the way that pushes fall over 60
                    onw = ours_on_way(hist, ticks, t) if t in ticks else []
                    if onw or (t in ticks and our_attack_frames(ticks[t])):
                        downed = "dizzy_next_kd"
                if downed:
                    drop, _ = hp_drop(ticks, t, 40)
                    out["q1_downed_attacks"].append({
                        "run": run, "tick": t, "fighter": fighter, "vs": vs,
                        "pick": pick, "mp_spent": mp,
                        "enemy_doing": es["doing"], "enemy_fall": es["fall"],
                        "menu_clause": clause,
                        "offered_else": [o for o in offered if o != pick],
                        "connected": (drop is not None and drop > 0),
                        "hp_dealt": drop, "downed_kind": downed,
                        "why": ("state showed enemy '%s' with fall meter %s of 70; "
                                "gates.targetDown=%s; withheld rules on this ask: %s; "
                                "menu on this pick said: %s" %
                                (es["doing"], es["fall"], target_down_gate,
                                 withheld_rules or "none",
                                 ("'%s'" % clause) if clause else "(no condition clause)")),
                    })

            # ---- Q2: previous attack/projectile on its way, fired again ----
            # Ours truly travelling (range-based) or our attack frames at ask;
            # counts when the prior hit then lands (foe HP drop in 12 ticks)
            # or the foe goes down within 25 ticks (meter pushed over 60).
            if atk and t in ticks:
                onway = ours_on_way(hist, ticks, t)
                framing = our_attack_frames(ticks[t])
                if onway or framing:
                    # what was the previous attack pick?
                    prev = None
                    for (pt, pp) in reversed(run_picks[:-1]):
                        if is_attack(pp):
                            prev = (pt, pp)
                            break
                    drop12, _ = hp_drop(ticks, t, 12)
                    downs = [tt["tick"] for tt in tick_window(ticks, None, t, 25)
                             if (tt.get("threats") and tt["threats"][0]["doing"]
                                 in ("falling", "knocked_down"))]
                    if (drop12 or 0) > 0 or downs:
                        eta = None
                        mm = re.search(r"gets there about (\d+) ticks", str(text))
                        if mm:
                            eta = int(mm.group(1))
                        out["q2_next_hit_knocks_down"].append({
                            "run": run, "tick": t, "fighter": fighter, "vs": vs,
                            "pick": pick, "mp_spent": mp,
                            "enemy_doing": es["doing"], "enemy_fall": es["fall"],
                            "menu_clause": clause, "connected": None, "hp_dealt": None,
                            "why": ("at ask: ours on way %s; our attack frames %s; "
                                    "prev attack pick %s; foe fall meter %s of 70; "
                                    "new-shot travel ~%s ticks; foe HP drop in 12 ticks %s; "
                                    "foe down within 25 ticks at %s" %
                                    (onway or "none", framing, prev, es["fall"],
                                     eta if eta is not None else "?",
                                     drop12, downs or "no")),
                        })

            # ---- Q3: MP for nothing ----
            # Only picks whose own menu line carries an MP cost; the drop is
            # measured from the tick the executor starts the pick, so a
            # neighbour's cast can't be blamed on a free pick (wait/punch/...).
            cost = menu_mp_cost(text)
            if cost > 0 and (run, t) not in wasteful:
                ex = exec_link(ticks, t, pick, 25)
                # window from the ask (not the exec tick): casts often land
                # 10-20 ticks after the ask while the executor works through
                # its queue; cost>0 + exec-required keeps free picks out.
                mp = mp_spent_from(ticks, t, 30) if ex is not None else None
                drop60, _ = hp_drop(ticks, t, 60)
                stopped = False
                stop_ev = None
                if t in ticks and ticks[t].get("threats"):
                    d0 = ticks[t]["threats"][0]["doing"]
                    if d0 in ATTACK_DOINGS:
                        for tt in tick_window(ticks, None, t, 60):
                            if not tt.get("threats"):
                                continue
                            d = tt["threats"][0]["doing"]
                            if d in ("falling", "knocked_down", "staggered",
                                     "broken_guard"):
                                stopped = True
                                stop_ev = "foe %s -> %s at %d" % (d0, d, tt["tick"])
                                break
                if mp is not None and mp > 0 and (drop60 or 0) == 0 and not stopped:
                    rx = []
                    for tt in tick_window(ticks, None, t, 25):
                        if tt.get("source") == "reflex" and tt.get("reflex"):
                            rx.append((tt["tick"], tt.get("reflex")))
                            break
                    foe_d0 = (ticks[t]["threats"][0]["doing"]
                              if t in ticks and ticks[t].get("threats") else None)
                    out["q3_mp_waste"].append({
                        "run": run, "tick": t, "fighter": fighter, "vs": vs,
                        "pick": pick, "mp_spent": mp,
                        "enemy_doing": foe_d0 or es["doing"],
                        "enemy_fall": es["fall"], "menu_clause": clause,
                        "connected": False, "hp_dealt": 0,
                        "why": ("menu price %d; exec of pick at tick %s; actual MP drop %s "
                                "from exec tick; no foe HP drop in 60 ticks and foe not "
                                "interrupted (foe doing at ask: %s); "
                                "reflex around ask: %s; excluded-from-prior-scan: no" %
                                (cost, ex, mp, foe_d0, (rx[0] if rx else "none"))),
                    })

            # ---- Q4: then_ follow-up chains ----
            if pick.startswith("then_"):
                seen_ex = None
                pressed = []
                frames = []
                for tt in tick_window(ticks, None, t, 15):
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
                # why not?
                why = ""
                if seen_ex is None:
                    # what ran instead?
                    acts = []
                    for tt in tick_window(ticks, None, t, 15):
                        ex = tt.get("exec") or {}
                        acts.append("%d:%s/%s" % (tt["tick"], ex.get("action"),
                                                  ex.get("by")))
                    why = "pick never reached executor in 15 ticks; ran: " + \
                          "; ".join(acts[:6])
                elif not pressed:
                    why = ("executor took it at %s but no keys pressed in 15 ticks "
                           "(keys go in N ticks; likely superseded or setup hold)" %
                           seen_ex)
                else:
                    why = "executor took it at %s, keys %s, frames %s" % (
                        seen_ex, sorted(set(pressed)), frames[:8])
                out["q4_chains"].append({
                    "run": run, "tick": t, "fighter": fighter, "vs": vs,
                    "pick": pick, "mp_spent": mp,
                    "enemy_doing": es["doing"], "enemy_fall": es["fall"],
                    "menu_clause": clause, "connected": False, "hp_dealt": None,
                    "why": why, "executed": seen_ex is not None,
                    "key_pressed": bool(pressed), "frame_entered": entered,
                })
            prev_pick = pick

        # ---- Q5a: repeat runs of the same pick ----
        i = 0
        while i < len(run_picks):
            k = i
            while k < len(run_picks) and run_picks[k][1] == run_picks[i][1]:
                k += 1
            if k - i >= 4:
                seg = run_picks[i:k]
                # foe doing through the run (judgement states)
                states = {}
                for (pt, pp) in seg:
                    jj = next(j for j in jd if j.get("tick") == pt)
                    states[pt] = enemy_state_at(jj)
                doings = sorted(set(s["doing"] for s in states.values()))
                out["q5_odd"].append({
                    "run": run, "tick": seg[0][0], "fighter": fighter, "vs": vs,
                    "pick": seg[0][1] + (" x%d" % len(seg)), "mp_spent": None,
                    "enemy_doing": ",".join(str(d) for d in doings),
                    "enemy_fall": None, "menu_clause": "",
                    "connected": None, "hp_dealt": None,
                    "why": ("same pick %d asks in a row (ticks %s); foe doings "
                            "through run: %s" %
                            (len(seg), [p[0] for p in seg], doings)),
                })
            i = k

        # ---- Q5b/c: never carried out / reflex fighting the pick ----
        for j in jd:
            t = j.get("tick")
            ans = (((j.get("answers") or {}).get("action")) or {})
            pick = ans.get("choice") or j.get("action")
            if not pick or pick == "None" or not is_attack(pick):
                continue
            if menu(j) is None:
                continue
            ex = exec_link(ticks, t, pick, 25)
            if ex is None:
                out["q5_odd"].append({
                    "run": run, "tick": t, "fighter": fighter, "vs": vs,
                    "pick": pick, "mp_spent": mp_spent_from(ticks, t, 20),
                    "enemy_doing": enemy_state_at(j)["doing"],
                    "enemy_fall": enemy_state_at(j)["fall"], "menu_clause": "",
                    "connected": None, "hp_dealt": None,
                    "why": "executor never ran this pick within 25 ticks "
                           "(kind: never-carried-out)",
                })
            else:
                rx = [tt["tick"] for tt in tick_window(ticks, None, t, 12)
                      if tt.get("source") == "reflex"]
                if rx:
                    out["q5_odd"].append({
                        "run": run, "tick": t, "fighter": fighter, "vs": vs,
                        "pick": pick, "mp_spent": mp_spent_from(ticks, t, 20),
                        "enemy_doing": enemy_state_at(j)["doing"],
                        "enemy_fall": enemy_state_at(j)["fall"], "menu_clause": "",
                        "connected": None, "hp_dealt": None,
                        "why": ("reflex acted at tick(s) %s within 12 ticks after "
                                "ask while our pick '%s' exec'd at %d "
                                "(kind: reflex-overrode/fought-pick)" %
                                (rx, pick, ex)),
                    })

    json.dump(out, open(os.path.join(BASE, "L4.json"), "w"), indent=1)
    print("wrote", os.path.join(BASE, "L4.json"))
    print("skipped", out["skipped"])
    for k in ("q1_downed_attacks", "q2_next_hit_knocks_down", "q3_mp_waste",
              "q4_chains", "q5_odd"):
        c = {}
        for r in out[k]:
            c[r["run"]] = c.get(r["run"], 0) + 1
        print(k, len(out[k]), c)


if __name__ == "__main__":
    main()
