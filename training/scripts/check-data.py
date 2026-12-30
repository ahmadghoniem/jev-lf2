"""python -I scripts/check-data.py <build dir> [--steps N --batch N]: data checks on a built bundle, run by
build-data.sh after the build (the owner, 12-05: "i'd want some data checks so we don't run into problems like
these"; the problem was a pair family showing the enemy throwing a ball he doesn't own, 326 of 340 pairs).

Fails (exit 1) on rows the game could not produce or that contradict themselves:
- an ally-only offer, missing lesson, one-option text giveaway, excessive block
  or option share, quiz shortcut, encoder rejection or excessive exposure;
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
- a row that tells the model about a ball, flame or ice column of ours that had already ended in the game (12-22: 218
  of the 319 t9 fight rows with one; the ask itself stopped listing them the same day, training/history.mjs dropGone);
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
  (flips-train-all, train.jsonl, facts/train.jsonl) fails on any dev, val
  or sealed run id; a dev file (flips-dev-all.jsonl) fails on any train
  or sealed run id (val donors and base runs are same-split by
  construction). All of these checks apply to whole games; the retired
  counterfactual test's 129 games were released to train (owner 12-19, L25);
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
import importlib.util, json, re, subprocess, sys
from collections import Counter, defaultdict
from fractions import Fraction
from functools import lru_cache
from pathlib import Path

TRAINING = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(TRAINING / "train"), str(TRAINING)]
from exposure import enforce_cycle, exposure
from factschool_gen import TAUGHT
from preflight import REQUIRED, check_pair
from select_flips import BLOCK_PERCENT, KEEP, balanced_falls, lower_only, lowers_block_only, raised, teaches_block
import moments

args = sys.argv[1:]
D = Path(args[0])
steps = int(args[args.index("--steps") + 1]) if "--steps" in args else None
batch = int(args[args.index("--batch") + 1]) if "--batch" in args else None
if (steps is None) != (batch is None):
    sys.exit("provide both --steps and --batch")
RUNS_DIR = Path(__file__).resolve().parents[2] / "runs"
problems = Counter()
examples = {}
_run_matchup_cache = {}


def bad(kind, where):
    problems[kind] += 1
    examples.setdefault(kind, where)


warnings = Counter()


def warn(kind, where):
    """Printed, never fails the bundle."""
    if not warnings[kind]:
        print(f"WARNING {kind}: e.g. {where}")
    warnings[kind] += 1


# The regular build Python can be missing the tokenizer packages. Use the
# existing local serving environment in that case, with the trainer's encoder.
venv = TRAINING / "serve" / ".venv"
python = venv / ("Scripts/python.exe" if sys.platform == "win32" else "bin/python")
if ((D / "bundle.txt").exists() and python.is_file() and Path(sys.prefix) != venv
        and any(importlib.util.find_spec(m) is None for m in ("transformers", "torch"))):
    sys.exit(subprocess.call([str(python), "-I", __file__, *args]))


def load_encoder():
    # encode needs only the tokenizer, marker IDs and context limit. No network,
    # model weights or forward pass. Keep train/ ahead of the saved model's code.
    model = TRAINING / "train" / "models" / "t8-eval160-bf16"
    sys.path.insert(1, str(model))
    from vela3_encoder import DecisionEncoder
    from transformers import AutoTokenizer
    cfg = json.loads((model / "config.json").read_text(encoding="utf8"))["decision"]
    enc = DecisionEncoder.__new__(DecisionEncoder)
    enc.tok = AutoTokenizer.from_pretrained(str(model), local_files_only=True)
    enc.mk = cfg["marker_ids"]
    if len(enc.tok) != cfg["n_vocab_base"] or len(enc.tok) != min(enc.mk.values()):
        raise ValueError("tokenizer / marker mismatch")
    enc.max_len = 8192  # train.py --max-len
    # Instructions and option strings recur across thousands of boards.
    enc._ids = lru_cache(maxsize=2048)(enc._ids)
    return enc


def encode(state, instructions, options):
    if not options:
        raise ValueError("empty menu")
    return encoder.encode(state, {"type": "choice", "instructions": instructions, "criteria": options})


def check_encoding():
    for name in REQUIRED:
        if not name.endswith(".jsonl"):
            continue
        lines = raw_lines(name)
        if not lines:
            bad("missing or empty encoder input", name)
            continue
        accepted = 0
        for line in lines:
            r = json.loads(line)
            try:
                if name.startswith("flips-"):
                    if not check_pair(r, encode):
                        raise ValueError("pair names rejected")
                else:
                    key = "fact" if name.startswith("facts/") else "action"
                    q = r["questions"][key]
                    rec = encode(r["state"], q["instructions"], q["options"])
                    if r.get("rk") == "pair" and set(r["pair"]) - set(rec["names"]):
                        raise ValueError("ranking pair names rejected")
                accepted += 1
            except Exception as e:
                bad(f"encoder skip in {name}", f"{r.get('id')}: {type(e).__name__}: {e}")
        print(f"encoder {name}: {accepted}/{len(lines)} accepted")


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
# top-level run field. Train files must not touch dev, val or sealed runs;
# dev files must not touch train or sealed runs (val references in dev are
# same-split donors and base runs by construction, since dev runs ARE val
# runs). All training checks apply to whole games.
RUN_RE = re.compile(r"20\d\d-\d\d-\d\dT\d\d-\d\d-\d\d")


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
# `excluded` games (kept-out.mjs) feed no row of any kind, so every check below treats them like sealed ones.
sealed_runs = set(split.get("sealed") or []) | set(split.get("excluded") or [])
# The retired counterfactual test's 129 games (test-moments.jsonl) are released to
# train (owner 12-19, L25): nothing grades those moments now, so their run ids and
# ticks are no longer held out. Only val and sealed stay forbidden.


def raw_lines(name):
    p = D / name
    return [l for l in open(p, encoding="utf8") if l.strip()] if p.exists() else []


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
held_runs = val_runs | sealed_runs
forbidden_train = held_runs | flip_runs["dev"]

# Also check the builder parts before selection. A retired or deduplicated
# pair should never have been drawn from a held-out game in the first place.
for part in sorted(D.glob("flips-train*.jsonl")):
    if part.name == "flips-train-all.jsonl":
        continue
    with part.open(encoding="utf8") as lines:
        for number, line in enumerate(lines, 1):
            check_run_refs(line, f"{part.name}:{number}", forbidden_train, "train pair references held-out game")

# One-on-one only. Include quiz distractors, grades and the validation prior.
# The upload set excludes the builders' retired rows and the sealed holdout.
# An ally-only move offered as an option, named as a target, ruled out or given as a quiz answer (Grok's review,
# 12-19: a free-text scan also matched Rudolf's transform text listing John's moves, "heal other (350 MP)", which
# offers nothing).
ally_move = re.compile(
    r"\b(?:teleport(?:s|ing)? (?:to |next to )?(?:(?:an?|your) )?(?:ally|friend|teammate)"
    r"|ally teleport|heal(?:s|ing)? (?:(?:an?|your) )?(?:other|ally|teammate|orb))\b", re.I)


def offered_names(row):
    out = []
    def walk(o, key=None):
        if isinstance(o, dict):
            for k, v in o.items():
                if k in ("options", "criteria", "target"):
                    out.extend(v.keys() if isinstance(v, dict) else v if isinstance(v, list) else [])
                if k in ("ruled_out", "answer", "correct"):
                    out.extend(v if isinstance(v, list) else [v])
                walk(v, k)
        elif isinstance(o, list):
            for v in o:
                walk(v, key)
    walk(row)
    return [str(n) for n in out]


for _name in REQUIRED:
    if not _name.endswith(".jsonl"):
        continue
    for _n, _l in enumerate(raw_lines(_name), 1):
        for _key in offered_names(json.loads(_l)):
            if match := ally_move.search(_key.replace("_", " ").replace("-", " ")):
                bad(f"ally-only move in {_name}", f"line {_n} {match[0]}")
                break
        if '"ally_status"' in _l:
            bad("ally trace in the data", f"{_name}:{_n}")

for name in ("train.jsonl", "val.jsonl", "val_prior.jsonl"):
    for _l, r in ((l, json.loads(l)) for l in raw_lines(name)):
        check_state(r["state"], f"{name} {r['id']}")
        check_mirror(r["state"], f"{name} {r['id']}", r.get("run"))
        check_question(r["questions"]["action"], f"{name} {r['id']}")
        if name == "train.jsonl":
            check_run_refs(_l, f"{name} {r['id']}", forbidden_train, "train row references held-out game")
        note_game("natural", "train" if name == "train.jsonl" else "val", game_of_row(r), f"{name} {r['id']}")
# seal_build records holdout IDs. Check isolation without reopening a sealed row.
if (D / "sealed.json").exists():
    for rid in json.loads((D / "sealed.json").read_text(encoding="utf8"))["ids"]:
        note_game("natural", "holdout", rid.partition("/")[0], f"sealed.json {rid}")
for run in split.get("val") or []:
    note_game("natural", "val", run, "split.json val")
for run in sorted(sealed_runs):
    note_game("natural", "sealed", run, "split.json sealed or excluded")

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
# Out of Davis's heavy punch the menu drops these three once the enemy is knocked up, and keeps them at one who flipped away, so his leap at the
# one and past the other can't show the same menu. Neither board is asked with them (12-30).
# Only a dizzy enemy can be grabbed, so the menus of the two links differ there as well.
SHARED_OPTION_NAMES_OF = {"leap_at_airborne": {"punch", "special_dragon_punch", "special_many_punch", "grab"}, "strike_link": {"grab", "punch"}}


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


def cheapest_specials():
    # The cheapest *special*, including tied prices. Henry's and Rudolf's
    # cheaper basic attacks can still fire short of MP and are not specials.
    profiles = json.loads((TRAINING.parent / "build/_profiles.json").read_text(encoding="utf8"))
    by_name = {p["name"]: p for p in profiles.values()}
    for fighter in TAUGHT:
        moves = [m for m in by_name[fighter]["moves"]
                 if m.get("kind") == "ranged" and m.get("category") == "special"
                 and m.get("mp", 0) > 0 and not any(m.get(k) for k in ("needsWeapon", "allowedWhenShort", "hpBelow"))]
        if moves:
            cost = min(m["mp"] for m in moves)
            for m in moves:
                if m["mp"] == cost:
                    yield fighter, "special_" + m["name"], cost


def check_contrast(r, where):
    fam = r["family"]
    a, b = r["A"], r["B"]
    names = set(r.get("shared_options") or a["options"])
    ruled = set(r["ruled_out"])
    if not ruled or not names - ruled or r.get("bad_side") not in ("A", "B"):
        bad("pair has no valid contrast", where)
    # Compare the text actually encoded. A stale diff receipt or an unused
    # movement option on one board must not hide a giveaway.
    changed = {n for n in names if a["options"].get(n) != b["options"].get(n)}
    # A warning, not a failure (12-19, data-t9's first build): the remaining cases are the lesson's own fact, in the
    # same words the live menu prints on that board (a falling enemy reached 14 vs 18 ticks after the keys; the flip
    # 11 vs 10 ticks; "The throw charges 30 base HP when you land" only when thrown), with the state differing too.
    # Only the two families where that was looked at may do it; any other fails the build (12-28).
    if changed and changed <= ruled:
        (warn if fam in ("thrown_fall", "flip_up_edge") else bad)(f"only ruled-out option text differs: {fam}", where)
    # The off-camera line on one board only taught "run away" (findings.md F46): only the pairs about it may do that, and
    # there it is the one thing that differs (12-26).
    line = [[t.get("on_screen", True) for t in s["state"].get("threats") or []] for s in (a, b)]
    if fam.startswith("offscreen_"):
        plain = [{**s["state"], "threats": [{k: v for k, v in t.items() if k != "on_screen"} for t in s["state"]["threats"]]} for s in (a, b)]
        if line[0] == line[1] or plain[0] != plain[1] or a["options"] != b["options"]:
            bad("off-camera pair differs in more than the line", where)
        if a["state"].get("danger") or b["state"].get("danger"):
            bad("off-camera pair with a danger in play", where)
    elif len(line[0]) == len(line[1]) and line[0] != line[1]:
        bad("off-camera line on one board only", where)
    if fam == "landing_dash_edge":
        edge = a if r["bad_side"] == "A" else b
        if not r.get("bad_only") or edge["state"]["me"]["room_behind"] > r["margin"]["line"] / 4:
            bad("landing edge pair raises the dash or leaves over a quarter of it", where)
        if not all(4 <= s["state"]["me"].get("lands_in_ticks", 0) <= 6 for s in (a, b)):
            bad("landing edge pair not 4-6 ticks before touchdown", where)
    if fam == "mp_unaffordable_special":
        if changed or a.get("instructions") != b.get("instructions"):
            bad("MP pair changes menu text", where)
        # Verify the builder's state.me.mp-only claim on the boards themselves.
        expected = {**a["state"], "me": {**a["state"]["me"], "mp": b["state"]["me"].get("mp")}}
        if expected != b["state"]:
            bad("MP pair changes state beyond MP", where)
    if fam == "invisible_filter_off":
        visible, hidden = (a, b) if r["bad_side"] == "B" else (b, a)
        def invisible(side):
            return any(t.get("invisible_ticks", 0) > 0 for t in side["state"].get("threats", []))
        if invisible(visible) or not invisible(hidden):
            bad("invisibility does not switch on for the failing board", where)
    if fam == "field_punishes_walk_in":
        if (r.get("walk_in_proof") not in ("swept_frame_live", "swept_union_live")
                or r.get("evidence", {}).get("field_left_at_arrival", 0) <= 0):
            bad("walk-in pair lacks a live field at arrival", where)
    if fam == "run_out_at_edge" or fam.startswith("landing_"):
        def matchup(side):
            st = side["state"]
            return st["me"].get("name"), [t.get("name") for t in st.get("threats", [])]
        if matchup(a) != matchup(b):
            bad("edge or landing pair changes matchup", where)


def check_mix(split_name, pairs):
    n = len(pairs)
    counts = Counter(r["family"] for r in pairs)
    missing = sorted(set(KEEP) - counts.keys())
    if missing:
        bad(f"{split_name} missing required pair families", ", ".join(missing))
    for fam in sorted(counts.keys() - set(KEEP)):
        bad(f"{split_name} retired or unknown pair family: {fam}", counts[fam])
    if not n:
        return
    blocks = sum(map(teaches_block, pairs))
    share = f"{blocks}/{n} ({blocks/n:.2%})"
    print(f"{split_name} block: {share}")
    print(f"{split_name} pairs that only lower the block:", dict(Counter(r["family"] for r in pairs if lowers_block_only(r))))
    if split_name == "dev" and 0 < counts["landing_dash_edge"] < 5:
        bad("dev landing_dash_edge under 5 checking pairs", counts["landing_dash_edge"])
    if 100 * blocks > BLOCK_PERCENT * n:
        bad(f"{split_name} block share over {BLOCK_PERCENT}%", share)
    edge, thrown = counts["flip_up_edge"], counts["thrown_fall"]
    if edge and thrown and not balanced_falls(edge, thrown):
        bad(f"{split_name} unbalanced edge and thrown falls", f"{edge} edge, {thrown} thrown")
    for r in pairs:
        if lower_only(r):
            bad(f"{split_name} pair raises a move it should only lower: {r['family']}", r["id"])
    # flip_good_loss raises each ruled-out name on the good board (not on a `bad_only` pair) and
    # flip_loss pushes that same group down on the bad board (not on a `good_only` pair). Count once
    # per pair per name, even for a group. Menus alone imply no push.
    pressure = Counter(m for r in pairs for m in raised(r))
    lowered = Counter(m for r in pairs if not r.get("good_only") for m in set(r["ruled_out"]))
    offered = {m for r in pairs for m in r.get("shared_options") or r["A"]["options"]}
    print(f"{split_name} option: raised on good / lowered on bad (of {n} pairs)")
    for move in sorted(offered | pressure.keys(), key=lambda m: (-pressure[m], m)):
        count = pressure[move]
        share = f"{count}/{n} ({count/n:.2%})"
        print(f"  {move}: {share} / {lowered[move]}/{n} ({lowered[move]/n:.2%})")
        if 100 * count > 15 * n:
            bad(f"{split_name} option raised over 15%: {move}", share)
    # Only a pair testing this price counts. A name swept into the list
    # while crossing a higher price did not test this move's own boundary.
    covered = Counter((r["A"]["state"]["me"].get("name"), m, (r.get("margin") or {}).get("line"))
                      for r in pairs if r["family"] == "mp_unaffordable_special" for m in set(r["ruled_out"]))
    needed = list(cheapest_specials())
    print(f"{split_name} cheapest ranged MP:", {f"{f}/{m}": covered[f, m, cost] for f, m, cost in needed})
    absent = [f"{f}/{m}" for f, m, cost in needed if not covered[f, m, cost]]
    # The check guards against the systematic drop (L1's text dropped 9 of 12 in train). One or two fighters short is
    # the saved games' MP spread, printed; three or more fails.
    if split_name == "train" and len(absent) >= 3:
        bad(f"{split_name} cheapest ranged special missing MP pairs", ", ".join(absent))
    elif absent:
        warn(f"{split_name} cheapest ranged special missing MP pairs", ", ".join(absent))
    if not any(r["family"] == "melee_out_of_reach" and "jump_attack" in r["ruled_out"] for r in pairs):
        bad(f"{split_name} missing jump attack reach pairs", "melee_out_of_reach")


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
    # Train files must not touch dev, val or sealed. Dev files must not
    # touch train or sealed; val references in dev are same-split donors
    # and base runs by construction (dev runs ARE val runs).
    forbidden = forbidden_train if is_train else flip_runs["train"] | train_nat_runs | sealed_runs
    kind = "train pair references held-out game" if is_train else "dev pair references train/sealed game"
    selected = [json.loads(l) for l in lines]
    check_mix("train" if is_train else "dev", selected)
    for l, r in zip(lines, selected):
        where = f"{name} {r['family']} {r['id']}"
        A, B = r["A"], r["B"]
        for side in (A, B):
            check_state(side["state"], where)
            # Rudolf against his own clones is the one allowed same-fighter board (the owner, 12-22: "he has both the
            # disease and the cure").
            if r["family"] != "fan_enemy_count":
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
            elif (set(A["options"]) ^ set(B["options"])) - SHARED_OPTION_NAMES - SHARED_OPTION_NAMES_OF.get(r["family"], set()):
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
        check_contrast(r, where)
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

# Probes. An ungraded wait earns no credit in the passive baseline.
for name, limit in (("clash-probes.jsonl", 25), ("multifact-probes.jsonl", 50)):
    probes = rows(name)
    waits = 0
    for r in probes:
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
        grades = [*r["fails"], *r.get("ungraded", []), *q["target"]]
        if Counter(grades) != Counter(q["options"].keys()) or not q["target"]:
            bad("probe grades do not partition the menu", where)
        waits += "wait" in q["target"]
    if probes:
        print(f"{name} wait passes: {waits}/{len(probes)} ({waits/len(probes):.2%})")
        if 100 * waits > limit * len(probes):
            bad(f"{name} wait passes over {limit}%", f"{waits}/{len(probes)}")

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

# A ball that ended stays in the game's memory at frame 0 while the tick log no longer lists its slot. A row's entry is
# matched to the balls of the moments it claims by distance, and only a ball matching no live one fails.
MOMENT = re.compile(r"(20\d\d-\d\d-\d\dT[\d-]+?)(?:[/:]|_t)(\d+)")


def boards_with_own_balls(node):
    if isinstance(node, dict):
        if node.get("own_projectiles"):
            yield node
        node = list(node.values())
    if isinstance(node, list):
        for v in node:
            yield from boards_with_own_balls(v)


def logged(run, name, ticks):
    path = RUNS_DIR / run / f"{name}.jsonl"
    if path.is_file():
        for line in open(path, encoding="utf8"):
            t = re.search(r'"tick":(\d+)', line[:200])
            if t and int(t[1]) in ticks:
                yield json.loads(line)


def check_gone_balls():
    claims, ticks = [], defaultdict(set)
    for name in ("train", "val", "flips-train-all", "flips-dev-all", "clash-probes", "multifact-probes", "scenarios",
                 "facts/train", "facts/test"):
        for line in raw_lines(f"{name}.jsonl"):
            if '"own_projectiles"' not in line:
                continue
            r = json.loads(line)
            at = {(run, int(t)) for run, t in MOMENT.findall(str(r.get("id")))} | moments.claimed_moments(r)
            claims.append((name, r, at))
            for run, t in at:
                ticks[run].add(t)
    gone, live = defaultdict(list), defaultdict(list)
    for run, wanted in ticks.items():
        listed = {r["tick"]: {e.get("slot") for e in r.get("energy") or []} for r in logged(run, "ticks", wanted)}
        for r in logged(run, "judgements", wanted):
            arena, t = r.get("arena") or {}, r["tick"]
            for ball in arena.get("ownEnergy") or []:
                ended = t in listed and ball.get("frame") == 0 and ball["slot"] not in listed[t]
                (gone if ended else live)[run, t].append(abs(ball["x"] - arena["me"]["x"]))
    for name, r, at in claims:
        for ball in (b for board in boards_with_own_balls(r) for b in board["own_projectiles"]):
            near = lambda balls: any(abs(ball["distance"] - d) <= 1 for m in at for d in balls[m])
            if near(gone) and not near(live):
                bad(f"{name}.jsonl tells the model about a ball that had ended", str(r.get("id")))
                break


check_gone_balls()


def words(text):
    return set(re.findall(r"[a-z0-9]+", text.lower()))


def shortcut_scores(q):
    """Uniform tie credit, independent of menu order. Chance varies by row."""
    prompt = words(q["instructions"])
    options = {k: f"{k}: {v}" if v else k for k, v in q["options"].items()}
    answer = next(iter(q["target"]))

    def credit(score):
        scores = {k: score(v) for k, v in options.items()}
        best = max(scores.values())
        return Fraction(scores[answer] == best, sum(s == best for s in scores.values()))

    # "Alike": the option sharing most words with the other options, which is the right one when every wrong option was
    # made by changing one thing in it. "Shortest" was right in all 384 falling-body questions of t9 (12-22).
    def alike(text):
        mine = words(text)
        return sum(Fraction(len(mine & words(o)), len(mine | words(o))) for o in options.values())

    return (Fraction(1, len(options)), credit(len), credit(lambda text: -len(text)),
            credit(lambda text: len(prompt & words(text))), credit(alike))


# Under 20 test rows, a 25-point gap is too few throws to tell a shortcut from chance.
SHORTCUT_MIN_ROWS = 20


def check_shortcuts(by_kind):
    labels = ("longest", "shortest", "word overlap", "most like the others")
    print(f"Fact School test: kind, rows, chance, {', '.join(labels)} (uniform tie credit)")
    failures = defaultdict(list)
    small = defaultdict(list)
    for kind, scores in sorted(by_kind.items()):
        chance, *cues = [sum(col) / len(scores) for col in zip(*scores)]
        print(f"  {kind} {len(scores)} {float(chance):.2%} " + " ".join(f"{float(c):.2%}" for c in cues))
        bucket = failures if len(scores) >= SHORTCUT_MIN_ROWS else small
        for label, acc in zip(labels, cues):
            if acc - chance >= Fraction(1, 4):
                bucket[label].append(kind)
    for label, kinds in failures.items():
        bad(f"Fact School {label} shortcut >= chance +25 points ({len(kinds)} kinds)", ", ".join(kinds))
    for label, kinds in small.items():
        warn(f"Fact School {label} shortcut >= chance +25 points on under 20 rows", ", ".join(kinds))
    failed = set().union(*failures.values()) if failures else set()
    print(f"Fact School shortcut failures: {len(failed)}/{len(by_kind)} kinds")


# Score the actual test file once, after filtering. The combined builder file
# also contains training variants and is not an independent test.
by_kind = defaultdict(list)
loop_quiz = Counter()
for name in ("factschool.jsonl", "facts/train.jsonl", "facts/test.jsonl"):
    for _l, r in ((l, json.loads(l)) for l in raw_lines(name)):
        st = r.get("state")
        if isinstance(st, dict) and st:
            check_state(st, f"{name} {r.get('id')}")
            # Grounded rows carry run "facts"; their game is in the id, so a transformed Rudolf's game-real mirror
            # passes like it does in pairs and fight rows.
            check_mirror(st, f"{name} {r.get('id')}", game_of_factschool(r) or r.get("run"))
        if name == "facts/train.jsonl" or (name == "factschool.jsonl" and r.get("split") == "train"):
            check_run_refs(_l, f"{name} {r.get('id')}", forbidden_train, "fact train row references held-out game")
        note_game("facts", r.get("split"), game_of_factschool(r), f"{name} {r.get('id')}")
        if name == "factschool.jsonl":
            continue
        q = r["questions"].get("fact", {})
        where = f"{name} {r.get('id')}"
        check_question(q, where)
        if (len(q.get("options", {})) < 2 or len(q.get("target", {})) != 1
                or not q["target"].keys() <= q["options"].keys()):
            bad("invalid Fact School choices or answer", where)
            continue
        if r["kind"] == "loop_hit_lying":
            loop_quiz[name] += 1
        # A move without hits can touch nothing, so any other "none" line is true as well (the owner, 12-22 #16; the
        # second wording is t9's, which this fails).
        nones = [o for o in q["options"] if re.search(r"body are: none\b", o)]
        if len(nones) > 1 and re.search(r"no hits at all|no fighter hitboxes", next(iter(q["target"]))):
            bad("Fact School question with two right answers", where)
        quiz_text = " ".join([q["instructions"], *q["options"]])
        if r["kind"] == "price" and re.search(r"\b\d+\b", quiz_text):
            bad("Fact School price question prints move prices", where)
        if r["kind"] == "melee_reach_check" and re.search(r"\b\d+\b", quiz_text):
            bad("Fact School reach question prints distances", where)
        if name == "facts/test.jsonl":
            by_kind[r["kind"]].append(shortcut_scores(q))
check_shortcuts(by_kind)
for name in ("facts/train.jsonl", "facts/test.jsonl"):
    if not loop_quiz[name]:
        bad("missing loop versus lying enemy quiz", name)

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

try:
    encoder = load_encoder()
except Exception as e:
    bad("encoder unavailable", f"{type(e).__name__}: {e}")
else:
    check_encoding()

# What the training leans on (printed, never a failure)
good = rows("train.jsonl")
kinds = Counter()
for r in good:
    a = r["outcome"]["action"]
    kinds["shot or special" if a == "shoot" or a.startswith("special_") else
          "grab" if a in ("grab", "throw") or "grab" in a else
          "defence or backing off" if a in ("defend", "roll_away", "jump_back", "jump_over", "jump_up", "run_out", "wait")
          else "other attack"] += 1
print(f"good-move rows {len(good)} by kind: {dict(kinds.most_common())}")
for k in ("grab", "defence or backing off"):
    if not kinds[k]:
        print(f"  note: no good-move row credits {k}; the model can only learn it from facts")
# run.sh uses a fixed 360-step schedule, 20 facts and 16 pairs per step.
# Match train.py's cycle and identity rules before upload.
planned = 360 if steps is None else steps
pairs = [{"id": f'{r["family"]}:{r["id"]}'} for r in rows("flips-train-all.jsonl")]
for label, data, draws in (("Fact School", rows("facts/train.jsonl"), planned * 20),
                           ("flip pair", pairs, planned * min(16, len(pairs)))):
    try:
        maximum = enforce_cycle(label, data, draws)
        print(f"{label} exposure: at most {maximum} showings in {draws} draws")
    except ValueError as e:
        bad(f"{label} exposure over 4", str(e))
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
