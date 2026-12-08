"""python -I r4/filter_r4b.py [data dir, default data-r4]"""
import json, re, shutil, sys
from collections import Counter
from pathlib import Path

D = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("C:/LF2-Remastered/neon-plan/data-r4")
BACKUP = D / "pre-council-final"


def load_ball_actions():
    """Ball-move set from the move data: ranged specials whose form is a plain
    shot (form null, not burst/stream/whirlwind/charge/shield), so ice_blast is
    in and renamed moves still match."""
    profiles = json.loads(Path(
        "C:/LF2-Remastered/jev-harness/build/_profiles.json").read_text(encoding="utf-8"))
    balls = set()
    for p in profiles.values():
        for m in (p.get("moves") or []):
            if m.get("kind") == "ranged" and m.get("category") == "special" and m.get("form") is None:
                balls.add(f"special_{m['name']}")
    return balls


BALL_ACTIONS = load_ball_actions()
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

test_ids = {r["id"] for r in read("C:/LF2-Remastered/neon-plan/counterfactuals-r4.jsonl")}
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
    dead = re.search(r"Misses if overlapping \(under (\d+) away", txt)
    if dead and t0.get("distance", 99) < int(dead.group(1)):
        return "ball_overlap_miss"
    if st.get("me", {}).get("thrown") is True and act == "stay_down":
        return "thrown_fall"
    return None


train, why = [], Counter()
for r in read(BACKUP / "train.jsonl"):
    if r["id"] in test_ids:
        why["test pair moment"] += 1; continue
    if r["id"] in dev_ids:
        why["flip dev moment"] += 1; continue
    rule = ruled_out(r) if r["rk"] in IMITATE else None
    if rule:
        why[f"imitates a move {rule} rules out ({r['rk']})"] += 1; continue
    train.append(r)
write(D / "train.jsonl", train)

val = [r for r in read(BACKUP / "val.jsonl") if r["id"] not in test_ids]
why["val/holdout test pair moment"] = len(read(BACKUP / "val.jsonl")) - len(val)
write(D / "val.jsonl", val)
src = BACKUP / "holdout.jsonl"
hold = [r for r in read(src) if r["id"] not in test_ids] if src.exists() else val
held_runs = {r.get("run") or r["id"].split("/")[0] for r in hold}
assert hold is val or not (held_runs & {r.get("run") or r["id"].split("/")[0] for r in train + val}), "holdout games also in train or val"
why["holdout test pair moment"] = (len(read(src)) - len(hold)) if src.exists() else 0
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
