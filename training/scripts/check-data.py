"""python -I scripts/check-data.py <build dir> [--steps N --batch N]: data checks on a built bundle, run by
rebuild-touchup.sh after the build (the owner, 12-05: "i'd want some data checks so we don't run into problems like
these"; the problem was a pair family showing the enemy throwing a ball he doesn't own, 326 of 340 pairs).

Fails (exit 1) on rows the game could not produce or that contradict themselves:
- a named object ("X's throwing star") whose owner X is not in the fight;
- HP or MP outside 0..max, a negative distance or arrival time;
- a pair whose sides offer different moves, whose ruled-out move is not offered on both sides, or whose sides are equal;
- a probe whose fails are not offered, or with no passing option left;
- a target that does not sum to 1 or names a move that is not offered;
- a run in both train and val or sealed.
The builder checks what this cannot see: an injected unnamed ball the enemy cannot fire (build-flips-extra.mjs OWNERS).

Prints, without failing, what the training will lean on: the kinds of move the good-move rows credit and how many
times each row is shown at the given steps and batch (the owner, 12-05: at most 3-4 showings each)."""
import json, re, sys
from collections import Counter
from pathlib import Path

args = sys.argv[1:]
D = Path(args[0])
steps = int(args[args.index("--steps") + 1]) if "--steps" in args else None
batch = int(args[args.index("--batch") + 1]) if "--batch" in args else None
if (steps is None) != (batch is None):
    sys.exit("provide both --steps and --batch")
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "r4"))
from exposure import exposure
problems = Counter()
examples = {}


def bad(kind, where):
    problems[kind] += 1
    examples.setdefault(kind, where)


def rows(name):
    p = D / name
    return [json.loads(l) for l in open(p, encoding="utf8") if l.strip()] if p.exists() else []


def of(text):
    m = re.fullmatch(r"(-?\d+(?:\.\d+)?) of (\d+(?:\.\d+)?)", str(text))
    return (float(m[1]), float(m[2])) if m else None


def check_state(state, where):
    me, threats = state.get("me") or {}, state.get("threats") or []
    names = {me.get("name")} | {t.get("name") for t in threats} | {a.get("name") for a in state.get("allies") or []}
    for who in [me, *threats]:
        for k in ("hp", "mp"):
            v = of(who.get(k)) if who.get(k) is not None else None
            if who.get(k) is not None and (v is None or not 0 <= v[0] <= v[1]):
                bad(f"{k} out of range", f"{where}: {who.get('name')} {k}={who.get(k)}")
        if isinstance(who.get("distance"), (int, float)) and who["distance"] < 0:
            bad("negative distance", where)
    for d in state.get("danger") or []:
        m = re.match(r"([A-Z]\w+)'s ", d.get("what", ""))
        if m and m[1] not in names:
            bad("object owner not in the fight", f"{where}: {d['what']} with {sorted(n for n in names if n)}")
        if (d.get("arrives_in_ticks") or 0) < 0 or (d.get("distance") or 0) < 0:
            bad("negative arrival or distance", where)


def check_question(q, where):
    opts = q.get("options") or {}
    tgt = q.get("target")
    if tgt:
        if abs(sum(tgt.values()) - 1) > 1e-3:
            bad("target does not sum to 1", where)
        if set(tgt) - set(opts):
            bad("target names a move not offered", f"{where}: {sorted(set(tgt) - set(opts))[:3]}")


# Natural rows
split = json.loads((D / "split.json").read_text(encoding="utf8"))
for name in ("train.jsonl", "val.jsonl"):
    for r in rows(name):
        check_state(r["state"], f"{name} {r['id']}")
        check_question(r["questions"]["action"], f"{name} {r['id']}")
train_runs = {r["run"] for r in rows("train.jsonl")}
for other in ("val", "sealed"):
    leak = train_runs & set(split.get(other) or [])
    if leak:
        bad(f"run in train and {other}", sorted(leak)[0])

# Pairs: the files the trainer reads (flips-*-all) and the families kept out of it
for name in ("flips-train-all.jsonl", "flips-dev-all.jsonl"):
    for r in rows(name):
        where = f"{name} {r['family']} {r['id']}"
        A, B = r["A"], r["B"]
        for side in (A, B):
            check_state(side["state"], where)
        if set(A["options"]) != set(B["options"]):
            bad("pair sides offer different moves", where)
        if set(r["ruled_out"]) - set(A["options"]):
            bad("ruled-out move not offered", where)
        if A == B:
            bad("pair sides are equal", where)

# Probes
for name in ("clash-probes.jsonl", "multifact-probes.jsonl"):
    for r in rows(name):
        where = f"{name} {r['id']}"
        check_state(r["state"], where)
        q = r["questions"]["action"]
        check_question(q, where)
        if set(r["fails"]) - set(q["options"]):
            bad("probe fail not offered", where)
        if not set(q["options"]) - set(r["fails"]):
            bad("probe has no passing option", where)

# What the training leans on (printed, never a failure)
good = rows("train.jsonl")
kinds = Counter()
for r in good:
    a = r["outcome"]["action"]
    kinds["shot or special" if a == "shoot" or a.startswith("special_") else
          "grab" if a in ("grab", "throw") or "grab" in a else
          "defence or backing off" if a in ("defend", "roll_away", "jump_back", "jump_over", "jump_up", "run_out", "wait")
          else "other attack"] += 1
pairs = rows("flips-train-all.jsonl")
pushed = Counter(m for r in pairs for m in r["ruled_out"])
print(f"good-move rows {len(good)} by kind: {dict(kinds.most_common())}")
for k in ("grab", "defence or backing off"):
    if not kinds[k]:
        print(f"  note: no good-move row credits {k}; the model can only learn it from facts")
print(f"pairs {len(pairs)}; most pushed down: {dict(pushed.most_common(5))}")
if good and steps is not None:
    per_pass, draws, maximum = exposure(good, steps, batch)
    print(f"good-move exposure: {draws / len(good):.2f} average, at most {maximum} per row "
          f"in {steps} steps at batch {batch} ({per_pass} steps per pass)"
          + ("  <- over 4" if maximum > 4 else ""))
elif good:
    print("good-move exposure: supply --steps and --batch for the planned run")

if problems:
    print("\nFAIL")
    for k, n in problems.most_common():
        print(f"  {n:5d}  {k}   e.g. {examples[k]}")
    sys.exit(1)
print("data checks: ok")
