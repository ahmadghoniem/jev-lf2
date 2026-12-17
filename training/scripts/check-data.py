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
  instead of silently skipping it. The one exception (owner 12-12, council
  lf2-reach D3): a pair carrying `shared_options` may differ across the reach line
  by the four movement names (run_in, close_in, jump_back, line_up); it is then
  checked on the shared names it lists, and every ruled-out move must be among
  them. Every other pair keeps the exact-set check.
- a probe whose fails are not offered, or with no passing option left;
- a named scenario group with zero boards;
- a target that does not sum to 1 or names a move that is not offered;
- a game in more than one split of its family: natural rows (train/val/holdout and the
  split's val/sealed lists), Fact School state rows (facts/train vs facts/test) or
  flips (train vs dev). Cross-family reuse is by design (flips are mined from the
  same games as the rows; Fact School samples states from them), so only splits
  within one family must be disjoint. Synthetic Fact School games ("synth_N") are
  generated states, not games, and are skipped;
- a validation piece in training, ever (owner 12-11: "this needs to be a definite
  NO"): run ids are collected with a regex over the whole JSON line, not only the
  top-level run, because pairs carry nested provenance (donor runs in evidence,
  meet_audit, why text with a run id, Fact School state sources). A train file
  (flips-train-all, train.jsonl, facts/train.jsonl) fails on any dev, val, test
  or sealed run id; a dev file (flips-dev-all.jsonl) fails on any train,
  test or sealed run id (val donors and base runs are same-split by
  construction). All of these checks apply to whole games;
- a mirror match anywhere: no fighter against itself in games, fight rows, pairs,
  probes or Fact School examples (12-05). The one game-real exception is Rudolf's
  transform: after he turns into the caught fighter, state me.name is that fighter's
  name, so a mirror both sides share with one side transformed is not flagged;
- two kept pairs whose claimed source moments overlap: the flips all/retired
  split is a partition of each board's run/tick claims, so no two kept pairs may
  share one (select_flips.py dedupes them; this is the independent postcondition
  that the structured extraction in train/moments.py really ran). The extraction
  is exactly the selection rule: the id in both formats, the evidence objects'
  run+tick, a_tick/b_tick, donor_run/donor_tick, and, for a non-scalar family,
  the donor provenance in value_receipts and `why` (a genuine scalar donor on
  mp_unaffordable_special, explosion_low_hp, heal_full_hp, louis_armour_hp is
  exempt so one donor can serve many pairs);
- a holdout file (holdout.jsonl, holdout_prior.jsonl, head-holdout.jsonl) listed in
  bundle.txt, the upload set (sealed.json holds only ids and stays listed).
The builder checks what this cannot see: an injected unnamed ball the enemy cannot fire (build-flips-projectiles.mjs OWNERS).

Prints, without failing, what the training will lean on: the kinds of move the good-move rows credit and how many
times each row is shown at the given steps and batch (the owner, 12-05: at most 3-4 showings each)."""
import json, re, sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "train"))
import moments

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
    # 12-14 (the owner: one-on-one only, "make sure you are not leaving traces for it in the training data").
    if {"allies", "ally_status"} & set(state.get("phase") or {}):
        bad("ally field in the state", where)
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

# No validation piece in training, ever (owner 12-11): a run id is
# 2026-....T..-..-.., e.g. 2026-11-22T20-30-38, optionally followed by /tick.
# Besides the top-level run, pairs carry nested provenance (donor runs in
# evidence, meet_audit, why text with a run id, Fact School state sources), so
# run ids are collected with a regex over the whole JSON line, not only the
# top-level run field. Train files must not touch dev, val, test or sealed
# runs; dev files must not touch train, test or sealed runs (val references
# in dev are same-split donors and base runs by construction, since dev runs
# ARE val runs). All training checks apply to whole games.
RUN_RE = re.compile(r"20\d\d-\d\d-\d\dT\d\d-\d\d-\d\d")
RUNTICK_RE = re.compile(r"(20\d\d-\d\d-\d\dT\d\d-\d\d-\d\d)/(\d+)")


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
val_runs = set(split.get("val") or [])
sealed_runs = set(split.get("sealed") or [])
test_ticks = split.get("test") or {}
test_win = split.get("testWindow") or 0
test_runs = set(test_ticks)
tm_ticks = {}
for _p in (Path(__file__).resolve().parents[1] / "test-moments.jsonl", D / "test-moments.jsonl"):
    if _p.exists():
        for _l in _p.read_text(encoding="utf8").splitlines():
            if not _l.strip():
                continue
            try:
                _id = json.loads(_l)["id"]
                _run, _tick = _id.rsplit("/", 1)
                tm_ticks.setdefault(_run, set()).add(int(_tick))
            except Exception:
                pass
        break
test_runs |= set(tm_ticks)


def raw_lines(name):
    p = D / name
    return [l for l in open(p, encoding="utf8") if l.strip()] if p.exists() else []


def check_test_ticks(text, where):
    for m in RUNTICK_RE.finditer(text):
        run, tick = m.group(1), int(m.group(2))
        if run in test_ticks and any(abs(tick - w) <= test_win for w in test_ticks[run]):
            bad("test window tick referenced", f"{where}: {run}/{tick}")
        elif tick in tm_ticks.get(run, ()):
            bad("test-moments tick referenced", f"{where}: {run}/{tick}")


def check_run_refs(text, where, forbidden, kind):
    for r in sorted(set(RUN_RE.findall(text)) & forbidden):
        bad(kind, f"{where}: references {r}")


# Top-level run universes for the cross-split leak check, collected up front
# so the natural loop can already forbid dev runs.
pair_lines = {name: raw_lines(name) for name in ("flips-train-all.jsonl", "flips-dev-all.jsonl")}
flip_runs = {}
for _name, _lines in pair_lines.items():
    _here = set()
    for _l in _lines:
        try:
            _here.add(json.loads(_l).get("run"))
        except Exception:
            pass
    flip_runs["train" if "train" in _name else "dev"] = _here - {None}
train_nat_runs = set()
for _l in raw_lines("train.jsonl"):
    try:
        train_nat_runs.add(json.loads(_l).get("run"))
    except Exception:
        pass
train_nat_runs -= {None}
held_runs = val_runs | test_runs | sealed_runs
forbidden_train = held_runs | flip_runs["dev"]

# Also check the builder parts before selection. A retired or deduplicated
# pair should never have been drawn from a held-out game in the first place.
for part in sorted(D.glob("flips-train*.jsonl")):
    if part.name == "flips-train-all.jsonl":
        continue
    with part.open(encoding="utf8") as lines:
        for number, line in enumerate(lines, 1):
            check_run_refs(line, f"{part.name}:{number}", forbidden_train, "train pair references held-out game")

# No ally trace anywhere the trainer reads (the owner, 12-14): the teleport to an ally is never offered or named.
for _name in ("train.jsonl", "val.jsonl", "flips-train-all.jsonl", "flips-dev-all.jsonl", "scenarios.jsonl",
              "facts/train.jsonl", "facts/val.jsonl"):
    for _n, _l in enumerate(raw_lines(_name), 1):
        if "teleport_to_friend" in _l or "teleport to an ally" in _l or '"ally_status"' in _l:
            bad("ally trace in the data", f"{_name}:{_n}")

for name in ("train.jsonl", "val.jsonl"):
    for _l, r in ((l, json.loads(l)) for l in raw_lines(name)):
        check_state(r["state"], f"{name} {r['id']}")
        check_mirror(r["state"], f"{name} {r['id']}", r.get("run"))
        check_question(r["questions"]["action"], f"{name} {r['id']}")
        if name == "train.jsonl":
            check_run_refs(_l, f"{name} {r['id']}", forbidden_train, "train row references held-out game")
        note_game("natural", "train" if name == "train.jsonl" else "val", game_of_row(r), f"{name} {r['id']}")
for r in rows("holdout.jsonl"):
    note_game("natural", "holdout", game_of_row(r), f"holdout.jsonl {r['id']}")
for run in split.get("val") or []:
    note_game("natural", "val", run, "split.json val")
for run in split.get("sealed") or []:
    note_game("natural", "sealed", run, "split.json sealed")

# HP/MP margins (owner 12-11, AGENTS.md rule 2): threshold-decided pairs carry
# a `margin` receipt {kind, line, works, fails} built by the shared
# training/pair-margins.mjs helper. check-data fails any pair inside the margin:
# the works side must clear the line by 5 HP / 25 MP, and the fails side must
# sit a full margin beyond the line on the failing side — except heal_full_hp,
# where failing means exactly full HP. The line is independently known for the
# HP families (Firen's explosion costs 40 HP, px.js @881766; a heal only fails
# at exactly full HP = the ask's max; the MP cost is named in the why), so the
# receipt's line is checked against the ask, not trusted blind.
MARGIN_FAMILIES = {"mp_unaffordable_special": "mp", "explosion_low_hp": "hp",
                   "heal_full_hp": "hp", "louis_armour_hp": "hp"}

# The movement options whose offer changes across the reach line (owner 12-12, council
# lf2-reach D3): a pair may differ by these names alone when it lists `shared_options`.
SHARED_OPTION_NAMES = {"run_in", "close_in", "jump_back", "line_up"}


def check_margin(r, where):
    fam = r.get("family")
    if fam not in MARGIN_FAMILIES:
        return
    kind = MARGIN_FAMILIES[fam]
    m = r.get("margin")
    if not isinstance(m, dict):
        bad("threshold pair missing margin receipt", where)
        return
    if m.get("kind") != kind:
        bad("threshold pair margin kind mismatch", where)
        return
    line, works, fails = m.get("line"), m.get("works"), m.get("fails")
    if not all(isinstance(v, (int, float)) and v == v for v in (line, works, fails)):
        bad("threshold pair margin not a number", where)
        return
    need = 5 if kind == "hp" else 25
    side = r.get("bad_side")
    if side not in ("A", "B"):
        bad("threshold pair bad_side not A/B", where)
        return
    wside, fside = (r["B"], r["A"]) if side == "A" else (r["A"], r["B"])
    wv = of((wside.get("state") or {}).get("me", {}).get("mp" if kind == "mp" else "hp"))
    fv = of((fside.get("state") or {}).get("me", {}).get("mp" if kind == "mp" else "hp"))
    if wv is None or fv is None:
        bad("threshold pair hp/mp unreadable in the asks", where)
        return
    if works != wv[0] or fails != fv[0]:
        bad("threshold pair margin does not match the asks", where)
    if fails == line:
        if fam != "heal_full_hp":
            bad("threshold pair fails on the line", where)
        elif works > line or line - works < need:
            bad("works side inside margin", where)
        if fam == "heal_full_hp":
            # The heal line is the observed HP ceiling (darkHp), not max HP:
            # it must match the pair's ceiling receipt, whose max must match
            # the ask's max HP.
            cm = re.fullmatch(r"(-?\d+(?:\.\d+)?) of (\d+(?:\.\d+)?)",
                               str((r.get("value_receipts") or {}).get("ceiling") or ""))
            if cm is None or float(cm[1]) != line or float(cm[2]) != fv[1]:
                bad("heal line is not the observed ceiling", where)
        elif line != fv[1]:
            bad("heal line is not full HP", where)
    else:
        if abs(works - line) < need:
            bad("works side inside margin", where)
        if abs(fails - line) < need:
            bad("fails side inside margin", where)
        if not ((works < line < fails) or (fails < line < works)):
            bad("threshold pair does not straddle the line", where)
    if fam == "explosion_low_hp" and line != 40:
        bad("explosion line is not 40 HP", where)
    # Council lf2-final-review round 6 (Neon item 2, AGENTS.md rule 2): the MP
    # cost families must clear the cost by a full 25-MP margin on both
    # boards, and John's heal must restore a real amount (>= 40 HP below the
    # ceiling). Floors mirror training/pair-margins.mjs (EXPLOSION_MP_MIN
    # 325, HEAL_MP_MIN 375, HEAL_GAIN_MIN 40).
    mp_floor = {"explosion_low_hp": 325, "heal_full_hp": 375}.get(fam)
    if mp_floor is not None:
        for bside, tag in ((wside, "works"), (fside, "fails")):
            mp = of((bside.get("state") or {}).get("me", {}).get("mp"))
            if mp is None or mp[0] < mp_floor:
                bad("threshold pair mp below floor", f"{where} ({tag} board)")
    if fam == "heal_full_hp" and line - works < 40:
        bad("heal gain below 40 HP", where)
    if fam == "mp_unaffordable_special":
        mt = re.search(r"< (\d+(?:\.\d+)?) MP cost of", r.get("why") or "")
        if not mt or float(mt.group(1)) != line:
            bad("mp line does not match the named move cost", where)
        # 12-14 (the owner, session ffb9f88e:3480): no move is taught as working on a board where it does nothing.
        # The teleport to an ally is never offered (one-on-one only); whether the heal orb heals us depends on who
        # touches it, which MP alone does not settle. Henry's flute is for several enemies.
        phase = (wside.get("state") or {}).get("phase") or {}
        if {"special_teleport_to_friend", "special_heal_other"} & set(r.get("ruled_out") or []):
            bad("ally or heal-orb move in an MP pair", where)
        if phase.get("enemies_left", 1) < 2 and "special_sonata_of_the_death" in (r.get("ruled_out") or []):
            bad("flute taught as working against one enemy", where)


# Pairs: the files the trainer reads (flips-*-all) and the families kept out of it.
# One pair per source moment across families and both boards (council round 6,
# Neon item 1 / Sol "Source moments repeat"): select_flips.py dedupes the kept
# pairs on their claimed run/tick set, and this is the independent postcondition
# that it did. The claim set comes from the same structured parser
# (train/moments.py), so a pair whose donor moment is renamed in the row (or a
# future whole-JSON regex that stops matching) fails here. Across the two splits
# the claim sets are compared per split only, so a train pair and a dev pair may
# reuse a moment the way each builder's split walls allow.
claimed_moments = {}
for name, lines in pair_lines.items():
    is_train = "train" in name
    # Train files must not touch dev, val, test or sealed. Dev files must not
    # touch train, test or sealed; val references in dev are same-split donors
    # and base runs by construction (dev runs ARE val runs).
    forbidden = forbidden_train if is_train else flip_runs["train"] | train_nat_runs | test_runs | sealed_runs
    kind = "train pair references held-out game" if is_train else "dev pair references train/test/sealed game"
    for l in lines:
        r = json.loads(l)
        where = f"{name} {r['family']} {r['id']}"
        A, B = r["A"], r["B"]
        for side in (A, B):
            check_state(side["state"], where)
            check_mirror(side["state"], where, r.get("run"))
        # Mirrors train.py flip_recs: both halves are encoded with the same option
        # names, and every ruled-out name must be among them. A pair flip_recs
        # rejects trains on nothing, so the build fails instead of silently
        # skipping it. The one exception is `shared_options` (the melee_out_of_reach
        # family: the offer adds and drops the movement options run_in, close_in,
        # jump_back, line_up across the reach line), where both halves are encoded
        # on the shared names it lists, each with its own option text.
        shared = r.get("shared_options")
        if shared:
            if not isinstance(shared, list) or not shared:
                bad("pair shared_options is empty or not a list", where)
            elif set(shared) - (set(A["options"]) & set(B["options"])):
                bad("pair shared_options names an option not on both sides", where)
            elif (set(A["options"]) ^ set(B["options"])) - SHARED_OPTION_NAMES:
                bad("pair sides differ by a non-movement option", where)
            elif set(r["ruled_out"]) - set(shared):
                bad("ruled-out move not in shared_options", where)
        else:
            if set(A["options"]) != set(B["options"]):
                bad("pair sides offer different moves", where)
            if set(r["ruled_out"]) - set(A["options"]):
                bad("ruled-out move not offered", where)
        if A == B:
            bad("pair sides are equal", where)
        check_margin(r, where)
        check_run_refs(l, where, forbidden, kind)
        note_game("flips", "train" if "train" in name else "dev", game_of_row(r), where)
        # The independent dedupe postcondition (see the module docstring).
        for m in moments.claimed_moments(r):
            prior = claimed_moments.get((name, m))
            if prior:
                bad("kept pairs share a source moment",
                    f"{where}: {m[0]}/{m[1]} also claimed by {prior}")
            else:
                claimed_moments[(name, m)] = where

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

# Scenarios: the per-eval suite (owner 12-11). Every board is a val moment, every option carries an
# engine grade, edited boards carry their receipt, and the Henry group proves the super arrow.
scenario_counts = Counter()
for _l, r in ((l, json.loads(l)) for l in raw_lines("scenarios.jsonl")):
    where = f"scenarios.jsonl {r['id']}"
    check_state(r["state"], where)
    check_mirror(r["state"], where, r.get("run"))
    q = r["questions"]["action"]
    check_question(q, where)
    grades = r.get("grades") or {}
    if set(grades) - set(q["options"]):
        bad("scenario grade names a move not offered", where)
    if set(q["options"]) - set(grades):
        bad("scenario option has no engine grade", where)
    if r.get("edited") and not (r.get("edit") or {}).get("field"):
        bad("edited scenario board has no edit receipt", where)
    if donor := (r.get("edit") or {}).get("donor"):
        if donor.partition("/")[0] not in val_runs:
            bad("scenario donor from outside split.val", where)
    if r.get("group") == "henry_vs_firen_firerun":
        if grades.get("special_super_arrow", {}).get("value") != "works":
            bad("henry group board without working super arrow", where)
        if grades.get("shoot", {}).get("value") != "fails":
            bad("henry group board without failing plain arrow", where)
    if r.get("run") not in val_runs:
        bad("scenario board from outside split.val", where)
    # Validation games are shared by pair dev, probes and scenarios (all evaluation); training and sealed games are not.
    check_run_refs(_l, where, flip_runs["train"] | train_nat_runs | sealed_runs,
                   "scenario board references a training or sealed run")
    check_test_ticks(_l, where)
    scenario_counts[r.get("group")] += 1
if not scenario_counts:
    bad("scenarios.jsonl missing or empty", "build")
scenario_report = D / "scenarios-report.json"
named_groups = {"henry_vs_firen_firerun", "ice_vs_firen", "late_grab"}
if scenario_report.is_file():
    named_groups.update(json.loads(scenario_report.read_text(encoding="utf8"))["groups"])
else:
    bad("scenarios-report.json missing", "build")
empty_groups = sorted(group for group in named_groups if not scenario_counts[group])
if empty_groups:
    bad("named scenario groups have zero boards", ", ".join(empty_groups))

# Fact School
for name in ("factschool.jsonl", "facts/train.jsonl", "facts/test.jsonl"):
    for _l, r in ((l, json.loads(l)) for l in raw_lines(name)):
        st = r.get("state")
        if st:
            check_state(st, f"{name} {r.get('id')}")
            # Grounded rows carry run "facts"; their game is in the id, so a transformed Rudolf's game-real mirror
            # passes like it does in pairs and fight rows.
            check_mirror(st, f"{name} {r.get('id')}", game_of_factschool(r) or r.get("run"))
        if name == "facts/train.jsonl" or (name == "factschool.jsonl" and r.get("split") == "train"):
            check_run_refs(_l, f"{name} {r.get('id')}", forbidden_train, "fact train row references held-out game")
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
