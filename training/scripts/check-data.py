"""python -I scripts/check-data.py <build dir> [--steps N --batch N]: data checks on a built bundle, run by
build-data.sh after the build (the owner, 12-05: "i'd want some data checks so we don't run into problems like
these"; the problem was a pair family showing the enemy throwing a ball he doesn't own, 326 of 340 pairs).

Fails (exit 1) on rows the game could not produce or that contradict themselves:
- a named object ("X's throwing star") whose owner X is not in the fight;
- HP or MP outside 0..max, a negative distance or arrival time;
- a pair whose sides offer different moves, whose ruled-out move is not offered,
  or whose sides are equal. This mirrors train.py flip_recs exactly: the encoder
  sees both halves with side A's option names and every ruled-out name must be
  among them, so a pair flip_recs rejects trains on nothing and the build fails
  instead (today that is the lying_filter_off family: B shows the hidden attacks
  again, so its options differ and its ruled-out moves are not offered on side A);
- a probe whose fails are not offered, or with no passing option left;
- a target that does not sum to 1 or names a move that is not offered;
- a game in more than one split of its family: natural rows (train/val/holdout and the
  split's val/sealed lists), Fact School state rows (facts/train vs facts/test) or
  flips (train vs dev). Cross-family reuse is by design (flips are mined from the
  same games as the rows; Fact School samples states from them), so only splits
  within one family must be disjoint. Synthetic Fact School games ("synth_N") are
  generated states, not games, and are skipped;
- a mirror match anywhere: no fighter against itself in games, fight rows, pairs,
  probes or Fact School examples (12-05). The one game-real exception is Rudolf's
  transform: after he turns into the caught fighter, state me.name is that fighter's
  name, so a mirror both sides share with one side transformed is not flagged;
- a holdout file (holdout.jsonl, holdout_prior.jsonl, head-holdout.jsonl) listed in
  bundle.txt, the upload set (sealed.json holds only ids and stays listed).
The builder checks what this cannot see: an injected unnamed ball the enemy cannot fire (build-flips-projectiles.mjs OWNERS).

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
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "train"))
from exposure import exposure
RUNS_DIR = Path(__file__).resolve().parents[2] / "runs"
problems = Counter()
examples = {}
_run_matchup_cache = {}


def bad(kind, where):
    problems[kind] += 1
    examples.setdefault(kind, where)


def run_matchup(run):
    if not run:
        return (None, None)
    if run in _run_matchup_cache:
        return _run_matchup_cache[run]
    rdir = RUNS_DIR / run
    me = vs = None
    mf = rdir / "manifest.json"
    if mf.exists():
        try:
            m = json.loads(mf.read_text(encoding="utf8"))
            me = m.get("character")
            vs = m.get("vs")
        except Exception:
            pass
    if not me or not vs:
        for fname in ("judgements.jsonl", "ticks.jsonl"):
            p = rdir / fname
            if not p.exists():
                continue
            try:
                with p.open(encoding="utf8") as f:
                    for line in f:
                        if not line.strip():
                            continue
                        row = json.loads(line)
                        a = row.get("arena") if fname == "judgements.jsonl" else row
                        if not a:
                            continue
                        ths = a.get("threats") or []
                        mname = (a.get("me") or {}).get("name")
                        if not me and mname:
                            me = mname
                        if not vs and ths and ths[0].get("name"):
                            vs = ths[0]["name"]
                        if me and vs:
                            break
            except Exception:
                pass
            if me and vs:
                break
    res = (me, vs)
    _run_matchup_cache[run] = res
    return res


def check_mirror(state, where, run=None):
    me_name = (state.get("me") or {}).get("name")
    threats = [t.get("name") for t in (state.get("threats") or []) if t.get("name")]
    assigned_me, assigned_vs = run_matchup(run)
    if assigned_me and assigned_vs and assigned_me.lower() == assigned_vs.lower():
        bad("mirror match", f"{where}: run {run} ({assigned_me} vs {assigned_vs})")
        return
    if not (me_name and any(me_name.lower() == t.lower() for t in threats)):
        return
    if (assigned_me and assigned_vs and assigned_me.lower() != assigned_vs.lower()
            and "rudolf" in (assigned_me.lower(), assigned_vs.lower())):
        # Rudolf's transform renames the transformed side to the caught fighter's
        # name: a mirror both sides share with one side transformed is game-real,
        # not a builder bug. Only the side Rudolf is on can explain it: ours turned
        # into the foe he caught, or their Rudolf turned into us.
        mirror_names = {me_name.lower()} & {t.lower() for t in threats}
        ours_changed = me_name.lower() != assigned_me.lower()
        foe_changed = any(t.lower() != assigned_vs.lower()
                          for t in threats if t.lower() in mirror_names)
        if (assigned_me.lower() == "rudolf" and ours_changed
                and mirror_names == {assigned_vs.lower()}):
            return
        if assigned_vs.lower() == "rudolf" and not ours_changed and foe_changed:
            return
    bad("mirror match", f"{where}: {me_name} vs {threats}")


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


split_games: dict[tuple[str, str], dict[str, str]] = {}


def note_game(family, split, game, where):
    if game:
        split_games.setdefault((family, split), {}).setdefault(game, where)


def game_of_row(r):
    run = r.get("run")
    return run if run and run != "facts" else None


def game_of_factschool(r):
    if r.get("group") != "state_reading":
        return None
    game = r["id"].split("/")[3].rsplit("_t", 1)[0]
    # Synthetic Fact School games are generated states, not games.
    return None if game.startswith("synth_") else game


# Natural rows
split = json.loads((D / "split.json").read_text(encoding="utf8"))
for name in ("train.jsonl", "val.jsonl"):
    for r in rows(name):
        check_state(r["state"], f"{name} {r['id']}")
        check_mirror(r["state"], f"{name} {r['id']}", r.get("run"))
        check_question(r["questions"]["action"], f"{name} {r['id']}")
        note_game("natural", "train" if name == "train.jsonl" else "val", game_of_row(r), f"{name} {r['id']}")
for r in rows("holdout.jsonl"):
    note_game("natural", "holdout", game_of_row(r), f"holdout.jsonl {r['id']}")
for run in split.get("val") or []:
    note_game("natural", "val", run, "split.json val")
for run in split.get("sealed") or []:
    note_game("natural", "sealed", run, "split.json sealed")

# Pairs: the files the trainer reads (flips-*-all) and the families kept out of it
for name in ("flips-train-all.jsonl", "flips-dev-all.jsonl"):
    for r in rows(name):
        where = f"{name} {r['family']} {r['id']}"
        A, B = r["A"], r["B"]
        for side in (A, B):
            check_state(side["state"], where)
            check_mirror(side["state"], where, r.get("run"))
        # Mirrors train.py flip_recs: both halves are encoded with side A's option
        # names, and every ruled-out name must be among them. A pair flip_recs
        # rejects trains on nothing, so the build fails instead of silently
        # skipping it (the lying_filter_off pairs fail here: B replays the moment
        # with the hide off, so its options differ and its ruled-out moves are
        # not offered on side A).
        if set(A["options"]) != set(B["options"]):
            bad("pair sides offer different moves", where)
        if set(r["ruled_out"]) - set(A["options"]):
            bad("ruled-out move not offered", where)
        if A == B:
            bad("pair sides are equal", where)
        note_game("flips", "train" if "train" in name else "dev", game_of_row(r), where)

# Probes
for name in ("clash-probes.jsonl", "multifact-probes.jsonl"):
    for r in rows(name):
        where = f"{name} {r['id']}"
        check_state(r["state"], where)
        check_mirror(r["state"], where, r.get("run"))
        q = r["questions"]["action"]
        check_question(q, where)
        if set(r["fails"]) - set(q["options"]):
            bad("probe fail not offered", where)
        if not set(q["options"]) - set(r["fails"]):
            bad("probe has no passing option", where)
        wasteful = set(r.get("wasteful") or [])
        if wasteful - set(q["options"]):
            bad("probe wasteful not offered", where)
        if wasteful & set(r["fails"]):
            bad("probe wasteful overlaps fails", where)

# Fact School
for name in ("factschool.jsonl", "facts/train.jsonl", "facts/test.jsonl"):
    for r in rows(name):
        st = r.get("state")
        if st:
            check_state(st, f"{name} {r.get('id')}")
            check_mirror(st, f"{name} {r.get('id')}", r.get("run"))
        note_game("facts", r.get("split"), game_of_factschool(r), f"{name} {r.get('id')}")

# One game, one split per family. Cross-family reuse is by design, so each
# family is checked on its own: natural (train/val/holdout/sealed), Fact School
# (train/test) and flips (train/dev).
for (family, a, b, kind) in (
    ("natural", "train", "val", "game in train and val"),
    ("natural", "train", "holdout", "game in train and holdout"),
    ("natural", "train", "sealed", "game in train and sealed"),
    ("natural", "val", "holdout", "game in val and holdout"),
    ("natural", "val", "sealed", "game in val and sealed"),
    ("facts", "train", "test", "game in facts train and test"),
    ("flips", "train", "dev", "game in flips train and dev"),
):
    games_a = split_games.get((family, a), {})
    games_b = split_games.get((family, b), {})
    for game in sorted(set(games_a) & set(games_b)):
        bad(kind, f"{game}: {games_a[game]} vs {games_b[game]}")

# Nothing held out may sit in the upload set.
HOLDOUT_FILES = ("holdout.jsonl", "holdout_prior.jsonl", "head-holdout.jsonl")
if (D / "bundle.txt").exists():
    bundled = {l.strip().split("/")[-1] for l in open(D / "bundle.txt", encoding="utf8") if l.strip()}
    for name in HOLDOUT_FILES:
        if name in bundled:
            bad("holdout file in upload set", f"bundle.txt lists {name}")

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
