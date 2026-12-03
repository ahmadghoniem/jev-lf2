"""Council final round (2026-11-24, reviews/council-final-data.md): row filters agreed before the round-4b run.

Drops, without rebuilding anything:
  train.jsonl  - outcome moments that are also test pairs (counterfactuals-r4) or flip dev pairs (Muse, Neon, Grok)
               (LouisEX rows stay: LouisEX is our own Louis after his transform below 150 HP, not another fighter;
               Neon's "non-taught" drop was wrong, owner 2026-11-24)
               - imitation rows (pos / prior / pair) of a move a trained flip family rules out in that moment:
                 ground melee into a burning enemy (all three); a ball into a forming field that the field_cast tag
                 missed (Neon); a ball into a standing field on our line between us and John (Neon); a ball at an
                 enemy inside the spawn dead zone (Neon)
  val/holdout  - moments that are also test pairs (Neon, Grok)
  facts        - the pre-51d070b Freeze ball line (ball_clash and recall rows quoting "if it can be") and the
                 Dennis chase_ball punch-back rows (the harness never offers punch-back against homing balls)
Originals are copied to data-r4/pre-council-final/ first.
  python -I r4/filter_r4b.py [data dir, default data-r4]
Round 5 (data-r5): also drops imitation of staying down in a thrown fall (thrown_fall) and of a punch at an enemy
flipping upright (flip_air_invulnerable), both now trained families.
"""
import json, re, shutil, sys
from collections import Counter
from pathlib import Path

D = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("C:/LF2-Remastered/neon-plan/data-r4")
BACKUP = D / "pre-council-final"
BALL = re.compile(r"Normal ball\.|Piercing ball\.|Ball-breaker\.")
MELEE = {"punch", "rush_attack", "run_attack", "run_in"}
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
    """The trained flip rule this imitation row breaks, or None."""
    st, q = r["state"], r["questions"]["action"]
    act = next(iter(q["target"]))
    txt = str(q["options"].get(act, ""))
    t0 = (st.get("threats") or [{}])[0]
    if any(t.get("doing") == "burning" for t in st.get("threats") or []) and act in MELEE:
        return "burning_enemy_melee"
    if BALL.search(txt) and "force field" in str(t0.get("move", "")):
        return "force_field_forming"
    if BALL.search(txt) and t0.get("name") == "John" and any(
            d.get("what") == "force field" and d.get("side") == "front" and d.get("line") == "on your line"
            and d.get("distance", 1e9) < t0.get("distance", 0) for d in st.get("danger") or []):
        return "standing_field_between"
    if BALL.search(txt) and t0.get("distance", 99) < 10:
        return "ball_overlap_miss"
    if st.get("me", {}).get("thrown") is True and act == "stay_down":
        return "thrown_fall"
    if t0.get("doing") == "flipping" and act == "punch":
        return "flip_air_invulnerable"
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
# The holdout is its own sealed games since part 2 (make-split.mjs, export-r4.mjs); it was a copy of val before, which
# this line kept writing over it (lf2-s10, Seat C). Filter it on its own; copy val only for an old build without one.
src = BACKUP / "holdout.jsonl"
hold = [r for r in read(src) if r["id"] not in test_ids] if src.exists() else val
held_runs = {r.get("run") or r["id"].split("/")[0] for r in hold}
assert hold is val or not (held_runs & {r.get("run") or r["id"].split("/")[0] for r in train + val}), "holdout games also in train or val"
why["holdout test pair moment"] = (len(read(src)) - len(hold)) if src.exists() else 0
write(D / "holdout.jsonl", hold)


def stale_fact(r):
    i = r["id"]
    # The Dennis chase_ball punch-back rows and the Freeze ball1 clash rows went with this filter until 12-02/03; both are
    # right since (engine-proofs B5: a fist sends the chaser back and it homes again; B1/B6: Firen's ball 210 is not on
    # the ice-turn list, so it and Freeze's ice ball both stop), and factschool_gen.py writes them from the engine table.
    return "if it can be" in json.dumps(r["questions"], ensure_ascii=False)


for split in ("train", "test"):
    rows = read(BACKUP / f"facts/{split}.jsonl")
    keep = [r for r in rows if not stale_fact(r)]
    why[f"facts/{split} stale"] = len(rows) - len(keep)
    write(D / f"facts/{split}.jsonl", keep)

summary = {"train": len(train), "val": len(val), "dropped": dict(why)}
(D / "council-final-filter.json").write_text(json.dumps(summary, indent=1))
print(json.dumps(summary, indent=1))
