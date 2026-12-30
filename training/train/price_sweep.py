"""The price graph, asked during training (the owner's "do all", 12-28): how sure the model is of a move at every MP (or HP) value, on a
few real questions of val. Every eval logs it; at step STOP_STEP the run stops when it looks wrong. A stopped run keeps its resume state."""
import copy

# move: (fighter's number, limit, whether it works from the limit up)
MOVES = {"special_heal_self": ("mp", 350, True), "special_explosion": ("mp", 300, True),
         "special_super_arrow": ("mp", 200, True), "special_transform": ("hp", 150, False)}
VALUES = list(range(0, 501, 25))
BOARDS, STOP_STEP = 6, 200


def fits(move, state):
    """Whether the move is worth it there once its number is right. On any other question a model that knows its reach, or that healing at
    full HP is wasted, shows no jump at the limit (Neon, 12-30: 5 of 6 explosion questions were out of its reach)."""
    me, foe = state["me"], (state.get("threats") or [{}])[0]
    if move == "special_heal_self":
        return int(me["hp"].split(" of ")[0]) <= 420
    if move == "special_explosion":
        return isinstance(foe.get("distance"), (int, float)) and foe["distance"] <= 80 and foe.get("doing") in ("standing", "walking", "attacking")
    return move != "special_transform" or me.get("name") == "Louis"


def questions(rows):
    """[(move, value, state, question)]: BOARDS val questions per move, from different games, only the one number changed."""
    out = []
    for move, (kind, _, _) in MOVES.items():
        runs = set()
        for r in rows:
            q = (r.get("questions") or {}).get("action") or {}
            me = r["state"].get("me") if isinstance(r.get("state"), dict) else None
            if len(runs) == BOARDS:
                break
            if (move not in q.get("options", {}) or not me or r.get("run") in runs or " of " not in str(me.get(kind, ""))
                    or me.get("stance") not in ("standing", "walking") or not fits(move, r["state"])):
                continue
            runs.add(r.get("run"))
            for v in VALUES:
                if kind == "hp" and v == 0:
                    continue
                state = copy.deepcopy(r["state"])
                state["me"][kind] = f"{v} of {str(me[kind]).split(' of ')[1]}"
                out.append((move, v, state, q))
    return out


def curve(points):
    """{value: mean confidence} from [(value, confidence)]."""
    by = {}
    for v, p in points:
        by.setdefault(v, []).append(p)
    return {v: round(sum(x) / len(x), 4) for v, x in sorted(by.items())}


def wrong(move, c):
    """What is wrong with one curve, or None: sure of it where it can't work, no jump at the limit, or a shelf that sags."""
    _, limit, up = MOVES[move]
    bad = [p for v, p in c.items() if (v <= limit - 25 if up else v >= limit + 25)]
    near = [p for v, p in c.items() if (limit <= v <= limit + 50 if up else limit - 50 <= v < limit)]
    far = [p for v, p in c.items() if (v >= limit + 75 if up else v < limit - 50)]
    if not bad or not near:
        return "no questions"
    mean = lambda x: sum(x) / len(x)
    if max(bad) > 0.10:
        return f"{max(bad):.2f} sure where it can't work"
    if mean(near) < 3 * mean(bad):
        return "no jump at the limit"
    if far and mean(far) < 0.5 * mean(near):
        return f"falls from {mean(near):.2f} to {mean(far):.2f} past the limit"
    return None


def stop(step, faults):
    """At STOP_STEP, two or more wrong curves of the four stop the run."""
    return step == STOP_STEP and sum(1 for f in faults.values() if f and f != "no questions") >= 2
