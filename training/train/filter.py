"""python -I train/filter.py [data dir, default data-t5]"""
import json, shutil, sys
from collections import Counter
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
D = Path(sys.argv[1]) if len(sys.argv) > 1 else REPO / "training" / "data-t5"
BACKUP = D / "pre-council-final"


def load_ball_actions():
    """Ball-move set from the move data: ranged specials whose form is a plain
    shot (form null, not burst/stream/whirlwind/charge/shield), so ice_blast is
    in and renamed moves still match."""
    profiles = json.loads((REPO / "build" / "_profiles.json").read_text(encoding="utf-8"))
    balls = set()
    for p in profiles.values():
        for m in (p.get("moves") or []):
            if m.get("kind") == "ranged" and m.get("category") == "special" and m.get("form") is None:
                balls.add(f"special_{m['name']}")
    return balls


BALL_ACTIONS = load_ball_actions()


def load_deadzone():
    """Point-blank miss distance per (fighter, option) from the move data
    (move.spawnDeadzone, computed once in src/lf2data/profile.mjs), so the
    rule no longer depends on the menu printing the miss clause."""
    profiles = json.loads((REPO / "build" / "_profiles.json").read_text(encoding="utf-8"))
    dead = {}
    for p in profiles.values():
        fname = str(p.get("name") or "").lower()
        for m in (p.get("moves") or []):
            if m.get("spawnDeadzone"):
                key = f"special_{m['name']}" if m.get("category") == "special" else m["name"]
                dead[(fname, key)] = m["spawnDeadzone"]
    return dead


DEADZONE = load_deadzone()
MELEE = {"punch", "run_attack", "run_in"}
IMITATE = {"pos", "prior", "pair"}


def read(p):
    return [json.loads(l) for l in open(p, encoding="utf-8") if l.strip()]


def write(p, rows):
    with open(p, "w", encoding="utf-8", newline="\n") as f:
        f.writelines(json.dumps(r, ensure_ascii=False) + "\n" for r in rows)


BACKUP.mkdir(exist_ok=True)
for name in ("train.jsonl", "val.jsonl", "holdout.jsonl", "facts/train.jsonl", "facts/test.jsonl"):
    dst = BACKUP / name
    dst.parent.mkdir(parents=True, exist_ok=True)
    if not dst.exists():
        shutil.copy2(D / name, dst)

# The retired counterfactual test's 129 games are released to train (owner 12-19,
# L25): nothing grades test-moments.jsonl now, so its moments are no longer held
# out of the pair rows. The board labels (ruled_out etc.) are untouched.
dev_ids = {r["id"] for r in read(D / "flips-dev-all.jsonl")}


def ruled_out(r):
    st, q = r["state"], r["questions"]["action"]
    act = next(iter(q["target"]))
    txt = str(q["options"].get(act, ""))
    t0 = (st.get("threats") or [{}])[0]
    if any(t.get("doing") == "burning" for t in st.get("threats") or []) and act in MELEE:
        return "burning_enemy_melee"
    if act in BALL_ACTIONS and "force field" in str(t0.get("move", "")):
        return "energy_shield_forming"
    if act in BALL_ACTIONS and t0.get("name") == "John" and any(
            d.get("what") == "force field" and d.get("side") == "front" and d.get("line") == "on your line"
            and d.get("distance", 1e9) < t0.get("distance", 0) for d in st.get("danger") or []):
        return "standing_field_between"
    dead = DEADZONE.get((str(r.get("character", "")).lower(), act))
    if dead and t0.get("distance", 99) < dead:
        return "ball_overlap_miss"
    if st.get("me", {}).get("thrown") is True and act == "stay_down":
        return "thrown_fall"
    return None


train, why = [], Counter()
for r in read(BACKUP / "train.jsonl"):
    if r["id"] in dev_ids:
        why["flip dev moment"] += 1; continue
    rule = ruled_out(r) if r["rk"] in IMITATE else None
    if rule:
        why[f"imitates a move {rule} rules out ({r['rk']})"] += 1; continue
    train.append(r)
write(D / "train.jsonl", train)

val = read(BACKUP / "val.jsonl")
write(D / "val.jsonl", val)
src = BACKUP / "holdout.jsonl"
hold = read(src) if src.exists() else val
held_runs = {r.get("run") or r["id"].split("/")[0] for r in hold}
assert hold is val or not (held_runs & {r.get("run") or r["id"].split("/")[0] for r in train + val}), "holdout games also in train or val"
write(D / "holdout.jsonl", hold)


def stale_fact(r):
    i = r["id"]
    return "if it can be" in json.dumps(r["questions"], ensure_ascii=False)


for split in ("train", "test"):
    rows = read(BACKUP / f"facts/{split}.jsonl")
    keep = [r for r in rows if not stale_fact(r)]
    why[f"facts/{split} stale"] = len(rows) - len(keep)
    write(D / f"facts/{split}.jsonl", keep)

summary = {"train": len(train), "val": len(val), "dropped": dict(why)}
(D / "council-final-filter.json").write_text(json.dumps(summary, indent=1))
print(json.dumps(summary, indent=1))
