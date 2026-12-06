#!/usr/bin/env python3
"""L1 log sweep: attacks into a downed enemy, double-firing, MP waste, chains, oddities.

Reads saved logs only (no games). Covers 4 games:
  2026-12-05T00-46-57 Henry vs Rudolf
  2026-12-05T08-45-04 Henry vs Woody
  2026-12-05T09-10-33 Henry vs Rudolf
  2026-12-05T09-11-59 Henry vs Woody

Usage (from C:/LF2-Remastered):
  python -I neon-plan/scratch-r7/log-sweep/L1.py
Writes neon-plan/scratch-r7/log-sweep/L1.json
"""
import json
import os
import re

BASE = os.path.dirname(os.path.abspath(__file__))  # log-sweep/
REPO = os.path.abspath(os.path.join(BASE, "..", "..", ".."))
RUNS = os.path.join(REPO, "jev-harness", "runs")
SCAN = os.path.join(REPO, "neon-plan", "scratch-r7", "local-results",
                    "paid-cancel-scan.json")

GAMES = [
    "2026-12-05T00-46-57",
    "2026-12-05T08-45-04",
    "2026-12-05T09-10-33",
    "2026-12-05T09-11-59",
]

NON_ATTACK = {
    "wait", "defend", "run_in", "run_out", "close_distance", "close_in",
    "jump_up", "jump_over", "jump_back", "roll_away", "stay_down",
    "flip_up", "land_dash_away", "land_dash_toward", "land_roll",
}

DOWNED_LYING = {"knocked_down"}
FALLING = {"falling"}


def num_of(s):
    m = re.match(r"\s*(-?\d+)\s+of\s+(-?\d+)", str(s))
    return int(m.group(1)) if m else None


def load_jsonl(path):
    with open(path, encoding="utf-8") as f:
        return [json.loads(l) for l in f if l.strip()]


def ours_in_flight(arena, prefix="henry_"):
    """Our projectiles still on the way (items or energy)."""
    out = []
    for lst in ("items", "energy", "ownEnergy"):
        for o in (arena or {}).get(lst) or []:
            if (o.get("name") or "").startswith(prefix) and o.get("inFlight"):
                out.append(o)
    return out


def hostile_in_flight(arena, prefix="henry_"):
    out = []
    for lst in ("items", "energy", "ownEnergy"):
        for o in (arena or {}).get(lst) or []:
            name = o.get("name") or ""
            if o.get("inFlight") and not name.startswith(prefix) \
                    and not name.startswith("weapon"):
                out.append(o)
    return out


def menu_sentences(text):
    """Sentences about the enemy's condition (the 'why' evidence)."""
    if not text:
        return ""
    parts = re.split(r"(?<=[.!?])\s+", text)
    keep = [p for p in parts if re.search(
        r"enemy|knock|dizz|stagger|falling|lying|hit again|cannot be hit|"
        r"too weak|strong enough|lands in|passes through", p, re.I)]
    return " ".join(keep)


def main():
    with open(SCAN, encoding="utf-8") as f:
        scan = json.load(f)
    # The 79 pure cancels the reflex would have handled: leave out of Q3.
    cancel_pairs = {(w["run"], w["tick"]) for w in scan.get("wasteful", [])}

    out = {"slot": "L1", "games": GAMES,
           "skipped": {"no_choice": 0, "first_ask": 0},
           "q1_downed_attacks": [], "q2_next_hit_knocks_down": [],
           "q3_mp_waste": [], "q4_chains": [], "q5_odd": []}
    counts = {}

    for run in GAMES:
        d = os.path.join(RUNS, run)
        rows = load_jsonl(os.path.join(d, "judgements.jsonl"))
        ticks = load_jsonl(os.path.join(d, "ticks.jsonl"))
        man = json.load(open(os.path.join(d, "manifest.json"),
                             encoding="utf-8"))
        fighter, vs = man.get("character"), man.get("vs")
        tk = {t["tick"]: t for t in ticks}
        counts[run] = {"asks": 0, "q1": 0, "q2": 0, "q3": 0, "q4": 0}

        # --- Q5 helper: full pick sequence in order ---
        seq = []
        for r in rows:
            p = ((r.get("answers") or {}).get("action") or {}).get("choice")
            if p:
                seq.append((r.get("tick"), p))

        for r in rows:
            tick = r.get("tick")
            crit = ((r.get("questions") or {}).get("action") or {}
                    ).get("criteria")
            pick = ((r.get("answers") or {}).get("action") or {}).get(
                "choice")
            if not pick:
                out["skipped"]["no_choice"] += 1
                continue
            if not crit:
                # First ask of the game: student copy of the menu absent.
                out["skipped"]["first_ask"] += 1
                continue
            counts[run]["asks"] += 1
            st = r.get("state") or {}
            me_s = st.get("me") or {}
            th_s = (st.get("threats") or [{}])[0]
            enemy_doing = th_s.get("doing")
            enemy_fall = th_s.get("fall_meter")
            meter = num_of(enemy_fall)
            arena = r.get("arena") or {}
            ours = ours_in_flight(arena)
            is_attack = pick not in NON_ATTACK
            crit_text = crit.get(pick, "")
            clause = menu_sentences(crit_text)
            offered = sorted(crit.keys())

            # tick-window facts: actual MP spent, enemy HP dealt, follow-ups
            t0 = tk.get(tick, {})
            mp0 = ((t0.get("me") or {}).get("mp"))
            hp0 = None
            if (t0.get("threats") or []):
                hp0 = (t0["threats"][0] or {}).get("hp")
            fut = [tk.get(t) for t in range(tick + 1, tick + 41)
                   if tk.get(t)]
            mp_spent, hp_dealt, connected = 0, 0, False
            if mp0 is not None:
                mps = [(t.get("me") or {}).get("mp") for t in fut[:12]]
                mps = [m for m in mps if m is not None]
                if mps:
                    mp_spent = max(0, mp0 - min(mps))
            if hp0 is not None:
                hps = [(t.get("threats") or [{}])[0].get("hp")
                       for t in fut]
                hps = [h for h in hps if h is not None]
                if hps:
                    hp_dealt = max(0, hp0 - min(hps))
                    connected = hp_dealt > 0
            fut60 = [tk.get(t) for t in range(tick + 1, tick + 61)
                     if tk.get(t)]
            # did the move stop anything: enemy downed/dizzied/broken,
            # or a hostile projectile went away
            stopped = False
            stop_how = ""
            n_host0 = len(hostile_in_flight(arena))
            for t in fut60:
                ths = (t.get("threats") or [{}])[0]
                if ths.get("doing") in ("falling", "knocked_down",
                                        "dizzy", "broken_guard",
                                        "caught", "frozen"):
                    # only counts if the enemy was up and fighting at ask
                    if enemy_doing not in ("falling", "knocked_down",
                                           "dizzy", "broken_guard",
                                           "caught", "frozen"):
                        stopped = True
                        stop_how = "enemy->" + str(ths.get("doing"))
                        break
            if connected:
                stopped = True
                stop_how = (stop_how + "+damage" if stop_how
                            else "damage")
            # reflex between ask and carry-out?
            reflex_seen, reflex_kind = False, ""
            for t in fut60[:16]:
                if t.get("reflex"):
                    reflex_seen = True
                    rx = t.get("reflex")
                    reflex_kind = (rx.get("reason") or rx.get("kind") or ""
                                   if isinstance(rx, dict) else str(rx))[:120]
                    break

            base = {"run": run, "tick": tick, "fighter": fighter,
                    "vs": vs, "pick": pick, "mp_spent": mp_spent,
                    "enemy_doing": enemy_doing,
                    "enemy_fall": enemy_fall, "menu_clause": clause,
                    "connected": connected, "hp_dealt": hp_dealt}

            # ---------- Q1: attack into a downed enemy ----------
            kind = None
            if is_attack and enemy_doing in DOWNED_LYING:
                kind = "lying"
            elif is_attack and enemy_doing in FALLING:
                kind = "falling"
            elif (is_attack and enemy_doing == "dizzy" and ours
                    and meter is not None and meter + 60 > 60):
                kind = "dizzy_next_kd"
            if kind:
                why = ("state showed enemy '%s' (fall %s); ours in flight: "
                       "%s; menu said: '%s'. " % (
                           enemy_doing, enemy_fall,
                           ("%d (%s)" % (len(ours), ", ".join(
                               sorted({o.get("name", "?") for o in ours})))
                            if ours else "none"), clause))
                if kind == "lying":
                    why += ("Attacks are hidden only while lying "
                            "(policies.mjs targetDown), so the menu should "
                            "not have offered it; check withheld[] if it "
                            "did.")
                elif kind == "falling":
                    why += ("Menu names the falling juggle rule; a hit that "
                            "lands is fine, one that whiffs is waste.")
                else:
                    why += ("A hit was already on its way with the meter at "
                            "%s: the next hit KDs, so firing again piles on."
                            % enemy_fall)
                why += (" Offered instead: %s." %
                        ", ".join(o for o in offered if o != pick))
                item = dict(base, downed_kind=kind, why=why)
                out["q1_downed_attacks"].append(item)
                counts[run]["q1"] += 1

            # ---------- Q2: ours on the way, fires again ----------
            me_doing0 = ((t0.get("me") or {}).get("doing"))
            ours_frames = me_doing0 in ("shooting", "casting",
                                        "attacking", "winding_up_attack")
            if is_attack and (ours or ours_frames):
                would_kd = (enemy_doing == "dizzy" and meter is not None
                            and meter + 60 > 60)
                if ours:
                    ours_txt = "%d (%s)" % (len(ours), ", ".join(sorted(
                        {o.get("name", "?") for o in ours})))
                else:
                    ours_txt = ("none (own attack frames: %s)" %
                                me_doing0)
                kd_txt = "" if would_kd else " NOT"
                alt = ", ".join(o for o in offered if o != pick)
                q2why = ("ours on way: %s; me doing at ask: %s; meter "
                         "%s -> would%s push over 60. Offered: %s." % (
                             ours_txt, me_doing0, enemy_fall, kd_txt,
                             alt))
                item = dict(base, why=q2why)
                item["would_kd"] = would_kd
                item["ours_on_way"] = len(ours)
                out["q2_next_hit_knocks_down"].append(item)
                counts[run]["q2"] += 1

            # ---------- Q3: MP for nothing ----------
            m = re.search(r"MP cost (\d+)", crit_text)
            menu_mp = int(m.group(1)) if m else 0
            if ((run, tick) not in cancel_pairs and menu_mp > 0
                    and mp_spent > 0
                    and not connected and not stopped):
                out["q3_mp_waste"].append(dict(
                    base, reflex_handled=reflex_seen,
                    reflex_kind=reflex_kind, stop_how=stop_how,
                    why=("spent %d MP, no HP drop in 60 ticks, stopped "
                         "nothing (%s); reflex before carry-out: %s%s. "
                         "Offered: %s." % (
                             mp_spent, stop_how or "nothing",
                             reflex_seen, " (%s)" % reflex_kind
                             if reflex_seen else "",
                             ", ".join(o for o in offered
                                       if o != pick)))))
                counts[run]["q3"] += 1

            # ---------- Q4: then_ chains ----------
            if pick.startswith("then_"):
                ex = any((tk.get(t) or {}).get("exec", {}).get("action")
                         == pick for t in range(tick + 1, tick + 16)
                         if tk.get(t))
                kp = any((tk.get(t) or {}).get("pressed") or
                         (tk.get(t) or {}).get("keys")
                         for t in range(tick + 1, tick + 16)
                         if tk.get(t))
                fr0 = ((t0.get("me") or {}).get("frame"))
                fr = any(((tk.get(t) or {}).get("me") or {}).get("frame")
                         != fr0 for t in range(tick + 1, tick + 16)
                         if tk.get(t))
                out["q4_chains"].append(dict(
                    base, executed=ex, key_pressed=kp,
                    frame_entered=fr,
                    why=("exec showed '%s' in 15 ticks: %s; keys/pressed: "
                         "%s; me.frame moved from %s: %s." % (
                             pick, ex, kp, fr0, fr))))
                counts[run]["q4"] += 1

        # ---------- Q5: runs, never-carried-out, reflex fights ----------
        by_tick_row = {r.get("tick"): r for r in rows}
        i = 0
        while i < len(seq):
            j = i
            while j + 1 < len(seq) and seq[j + 1][1] == seq[i][1]:
                j += 1
            if j - i + 1 >= 4:
                span = seq[i:j + 1]
                doings = []
                for (t, _) in span:
                    r = by_tick_row.get(t)
                    if r is not None:
                        th = (((r.get("state") or {}).get("threats"))
                              or [{}])[0]
                        doings.append("%d:%s/%s" % (
                            t, th.get("doing"), th.get("fall_meter")))
                out["q5_odd"].append({
                    "run": run, "tick": seq[i][0], "fighter": fighter,
                    "vs": vs, "pick": seq[i][1], "mp_spent": 0,
                    "enemy_doing": "; ".join(doings),
                    "enemy_fall": "run of %d" % (j - i + 1),
                    "menu_clause": "ticks %d-%d" % (
                        seq[i][0], seq[j][0]),
                    "connected": False, "hp_dealt": 0,
                    "kind": "repeat_run",
                    "why": ("pick '%s' repeated %d times in a row; "
                            "enemy through the run: %s." % (
                                seq[i][1], j - i + 1, "; ".join(doings)))})
            i = j + 1

        for r in rows:
            tick = r.get("tick")
            crit = ((r.get("questions") or {}).get("action") or {}
                    ).get("criteria")
            pick = ((r.get("answers") or {}).get("action") or {})
            pick = pick.get("choice")
            if not pick or not crit:
                continue
            t0 = tk.get(tick, {})
            carried = any(
                ((tk.get(t) or {}).get("exec") or {}).get("action")
                == pick for t in range(tick + 1, tick + 16)
                if tk.get(t))
            rx_ticks = [t for t in range(tick + 1, tick + 16)
                        if tk.get(t) and tk.get(t).get("reflex")]
            if not carried and pick not in NON_ATTACK:
                out["q5_odd"].append({
                    "run": run, "tick": tick, "fighter": fighter,
                    "vs": vs, "pick": pick, "mp_spent": 0,
                    "enemy_doing": (((r.get("state") or {}).get(
                        "threats") or [{}])[0]).get("doing"),
                    "enemy_fall": (((r.get("state") or {}).get(
                        "threats") or [{}])[0]).get("fall_meter"),
                    "menu_clause": "", "connected": False,
                    "hp_dealt": 0, "kind": "never_carried_out",
                    "why": ("exec.action never showed '%s' in the next "
                            "15 ticks (later answers may have replaced "
                            "it; in_flight=1 keeps only the newest)." %
                            pick)})
            if rx_ticks and pick not in NON_ATTACK:
                rx = tk[rx_ticks[0]].get("reflex") or {}
                out["q5_odd"].append({
                    "run": run, "tick": tick, "fighter": fighter,
                    "vs": vs, "pick": pick, "mp_spent": 0,
                    "enemy_doing": (((r.get("state") or {}).get(
                        "threats") or [{}])[0]).get("doing"),
                    "enemy_fall": (((r.get("state") or {}).get(
                        "threats") or [{}])[0]).get("fall_meter"),
                    "menu_clause": "", "connected": False,
                    "hp_dealt": 0, "kind": "reflex_present",
                    "why": ("reflex fired at tick %d while pick '%s' "
                            "was newest (reason: %s); exec may have "
                            "followed the reflex, not the pick." % (
                                rx_ticks[0], pick,
                                (rx.get("reason") or rx.get("kind")
                                 or "")[:120] if isinstance(
                                    rx, dict) else str(rx)[:120]))})

    print("counts per game:", json.dumps(counts))
    print("skipped:", json.dumps(out["skipped"]))
    print("q1:", len(out["q1_downed_attacks"]),
          "q2:", len(out["q2_next_hit_knocks_down"]),
          "q3:", len(out["q3_mp_waste"]),
          "q4:", len(out["q4_chains"]),
          "q5:", len(out["q5_odd"]))
    with open(os.path.join(BASE, "L1.json"), "w",
              encoding="utf-8") as f:
        json.dump(out, f, indent=1)
    print("wrote", os.path.join(BASE, "L1.json"))


if __name__ == "__main__":
    main()
