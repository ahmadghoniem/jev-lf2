"""Fine-tunes vela3-fast's decision encoder (UltraBERT-380M + its option-scoring head) on a teacher's answers.

Data (--data): train.jsonl, holdout.jsonl and the --select split (heldout_runs.jsonl for the Drex set), from relabel_drex.mjs
or export_train.mjs; --extra adds more training files from the same folder (mp_pairs). One encoder input per question,
rendered exactly as vela3-fast reads it (vela3_encoder.DecisionEncoder.encode). Per question:
  - options shuffled every time an ask is shown (the harness lists them in a fixed order, and the teacher's picks pile on slots);
  - off by default (the user, 2026-11-03: unaffordable specials stay a real choice, as in prompt v2): --mask adds -1e4 to
    blocked options (a special the bar cannot pay for), in training and at play, and renormalises the teacher over the rest;
  - loss = soft cross-entropy against the teacher (+ --hard x cross-entropy on the teacher's top pick), weighted per question
    (--weights).
The student's copy of an ask (2026-11-05): the teacher answered the ask as the harness writes it; the student reads it
  - without the sentence "You are N short, and a special does not start without its MP: picked now, ..." (--strip-short, on),
    so it compares the MP it has with the cost itself (the MP pairs: the same ask at MP 0 and at 500);
  - with both fighters' names in the state (--names, on, from the row's `names`);
  - with the enemy's move list left out, with chance --drop-list, for a fighter the fact school teaches (--taught), under the
    same teacher answer (context distillation: the student learns to act on the moves without being shown them).
Added for the round of 2026-11-07 (labels from relabel_drex.mjs, prompt v6, every judgement filter off):
  - always out (--strip-taught, on): the sentences the branch's ask no longer has (ball classes, "Damage is N"), the
    "this would miss now" sentence of a hit at an enemy that cannot be hit, and the teacher-only "You are well ahead" note;
  - with chance --drop-text, the text the student has learned is left out as well: what a melee move does, the knock-down
    sentences, the reach, and the hold's fixed facts (11 ticks a punch, the 5th ends it, the sums);
  - with chance --filtered-share, the action menu is cut to the options the judgement filters would have left (the row's
    `menuOn`), when the teacher's pick is among them, the teacher renormalised over the rest;
  - the best checkpoint is picked on the --select split as the branch plays it (--select-lean, on): no move list for the
    taught fighters and none of the learned text.
Fact school (--facts, data/facts/train.jsonl from factschool.py): --facts-per-step quiz rows are added to every step, on
top of the --batch fight asks. --recall-per-step adds rows built from the step's fight asks: the state without the enemy's
list, and "Which of these is one of the enemy's special moves?" over one line of its list and 3 lines of other fighters'.
Each eval reports the --select split with the list and without it, the fact test (data/facts/test.jsonl: each fact's
held-back wording), and recall rows built from the --select split.
Optimiser per the UltraBERT model card's classification recipe: AdamW b=(0.9, 0.98), eps 1e-6, weight decay 0.1, 5% warmup then
linear decay; lr 8e-6 was its best for the 380M. bf16 autocast. The best checkpoint on --select (action KL, with the list:
the form the harness plays) is saved as a drop-in vela3-fast folder; the 175 holdout asks are scored once, at the end.

  python -I train_vela.py --model /content/elephant-student --data /content/data --out /content/runA --select heldout_runs \
      --extra mp_pairs [--facts /content/data/facts --facts-per-step 8 --recall-per-step 4 --drop-list 0.5]
  python -I train_vela.py --model ... --data ... --out ... --eval-only      # a model as it is, on the eval splits
"""
import argparse, collections, json, math, os, random, re, shutil, sys, time
from pathlib import Path

import torch
import torch.nn.functional as F

p = argparse.ArgumentParser()
p.add_argument("--model", required=True)
p.add_argument("--data", required=True)
p.add_argument("--out", required=True)
p.add_argument("--epochs", type=float, default=3)
p.add_argument("--lr", type=float, default=8e-6)
p.add_argument("--batch", type=int, default=32, help="fight asks per optimiser step")
p.add_argument("--token-budget", type=int, default=32768, help="padded tokens per forward pass")
p.add_argument("--max-len", type=int, default=8192, help="longer inputs are skipped")
p.add_argument("--limit", type=int, default=0, help="use only the first N training asks")
p.add_argument("--eval-limit", type=int, default=0, help="smoke-test only: cap val/holdout/flips-dev/facts-test to first N rows (0 = all)")
p.add_argument("--eval-every", type=int, default=250, help="optimiser steps between eval checks")
p.add_argument("--weights", default="action=1,if_blocked=0.5,on_landing=0.5,fact=0.5,recall=0.5,price=0.5")
p.add_argument("--hard", type=float, default=0.0)
p.add_argument("--head-lr", type=float, default=2e-4, help="round 4: learning rate of the per-option lookup head")
p.add_argument("--shuffle-keys", type=float, default=0.5, help="chance of shuffling the state's JSON key order")
p.add_argument("--mask", action="store_true", help="never pick a special the bar cannot pay for")
p.add_argument("--eval-only", action="store_true")
p.add_argument("--tie-credit", action="store_true", help="top-1 counts a pick of any target tied at the highest weight (probe sets)")
p.add_argument("--dump-asks", default="", help="with --eval-only: write the --select split's asks as the branch plays them "
               "(no move list, lean text) to this JSON file, for scripts/trt_test.py")
p.add_argument("--checkpointing", action="store_true", help="gradient checkpointing, if the encoder supports it")
p.add_argument("--oversample", default="", help="repeat rows of a prompt version, e.g. v2=3,v3=3,v4=3 (play uses v4/v5)")
p.add_argument("--select", default="val", help="split that picks the best checkpoint (e.g. heldout_runs: the play format)")
p.add_argument("--extra", default="", help="more training files in --data, e.g. mp_pairs")
p.add_argument("--extra-evals", default="heldout_mp_pairs", help="more eval files in --data, scored with the list, if present")
p.add_argument("--select-with", default="", help="--extra-evals files whose action KL is averaged with the --select split's "
               "to pick the best checkpoint, e.g. heldout_combo (F0-combo: the combo test has a say in which step is kept)")
p.add_argument("--strip-short", action=argparse.BooleanOptionalAction, default=True)
p.add_argument("--names", action=argparse.BooleanOptionalAction, default=True)
p.add_argument("--drop-list", type=float, default=0.0, help="chance a training ask leaves out the enemy's move list")
p.add_argument("--drop-text", type=float, default=0.0, help="chance a training ask leaves out the text the student has learned")
p.add_argument("--strip-taught", action=argparse.BooleanOptionalAction, default=True)
p.add_argument("--filtered-share", type=float, default=0.0, help="chance a training ask shows the judgement filters' menu")
p.add_argument("--price-out", type=float, default=0.0, help="chance a training ask's options leave out the MP cost (run F: 0.5)")
p.add_argument("--price-per-step", type=int, default=0, help="price rows built from the step's fight asks")
p.add_argument("--select-lean", action=argparse.BooleanOptionalAction, default=True)
p.add_argument("--taught", default="Henry,Woody,Davis,Louis,Firen,Freeze,Dennis,Deep,John,Rudolf")
p.add_argument("--facts", default="", help="folder with the fact school's train.jsonl and test.jsonl")
p.add_argument("--facts-per-step", type=int, default=0)
p.add_argument("--recall-per-step", type=int, default=0)
p.add_argument("--seed", type=int, default=0)
p.add_argument("--flips", default="", help="round 4b: flipped-fact pairs, train file name in --data (flips-train)")
p.add_argument("--flips-dev", default="", help="round 4b: flipped-fact dev pairs in --data (flips-dev), used to pick the checkpoint")
p.add_argument("--flips-per-step", type=int, default=0)
p.add_argument("--flip-weight", type=float, default=0.5, help="weight of the mean flip loss next to the outcome loss")
p.add_argument("--flip-margin", type=float, default=1.0)
p.add_argument("--held-out", default="flute_lift,louis_armour_hp", help="flip families never trained, reported apart")
p.add_argument("--calc", action="store_true", help="round 6: switch the calc head on (vela3_encoder.py CALC_KEYS); rows and "
               "pairs carry each option's calc record from the harness (student.mjs calcFor)")
p.add_argument("--variant", default="", help="round 6: which student copy the data was built as (calc | said), saved in "
               "the model's config.json decision.variant so play uses the same copy (STUDENT_VARIANT)")
p.add_argument("--select-skip", default="mp_unaffordable_special",
               help="trained flip families left out of the selection score because the old student already passes them "
                    "(mp_unaffordable_special: FxC 36/40, r4/flips-dev-extra-baselines.txt)")
# Part 2 (council lf2-s10): agreed schedule, guarded pick, resumable saves, extension rule, numbers, looped add-on.
p.add_argument("--steps", type=int, default=0, help="optimizer steps, overriding --epochs when > 0")
p.add_argument("--warmup", type=int, default=0, help="warmup steps (0 = 5% of total)")
p.add_argument("--lr-schedule", choices=["", "linear", "cosine"], default="",
               help="LR decay schedule after warmup (default: cosine when --steps > 0, else linear)")
p.add_argument("--min-lr-ratio", type=float, default=0.1,
               help="LR floor ratio for cosine decay (0.1 -> 8e-7 backbone / 2e-5 heads)")
p.add_argument("--facts-schedule", default="",
               help="Fact School schedule 'step:per_step:weight,...', e.g. '0:20:0.75,700:10:0.35'")
p.add_argument("--save-dir", default="",
               help="optional persistent folder (e.g. Google Drive) for resumable state, best/last checkpoints, log and slice report")
p.add_argument("--save-every", type=int, default=300,
               help="optimizer steps between full resumable state saves (0 disables periodic saves)")
p.add_argument("--resume", nargs="?", const="auto", default="",
               help="resume from full state in --save-dir/--out ('auto', starts fresh if missing) or an explicit .pt path")
p.add_argument("--extend", choices=["auto", "never"], default="auto",
               help="one-time extension rule at --steps (default: auto)")
p.add_argument("--extend-steps", type=int, default=300,
               help="steps added at LR floor when the extension rule triggers")
p.add_argument("--numbers", choices=["", "learned", "shown", "legacy"], default="",
               help="student numbers copy saved in config.json decision.numbers (vela_server / play.mjs)")
p.add_argument("--loop", default="",
               help="looped add-on 'start,end' or 'start,end,k' (e.g. 9,17 -> train K in {1,2,3}, serve K=2)")
p.add_argument("--sealed", choices=["end", "off"], default="off",
               help="'end' opens and scores the sealed holdout.jsonl once; only with --eval-only and --lock (P0.3)")
p.add_argument("--lock", default="",
               help="with --sealed end: JSON {model_sha256, holdout_sha256} written when the candidate was locked; the "
                    "model's model.safetensors and the holdout must match it before the holdout is scored")
args = p.parse_args()


sys.path.insert(0, str(Path(__file__).resolve().parent))
from sealed_lock import model_digest, sha256_of, is_sealed  # noqa: E402

# P0.3 (housekeeping-1202.md): the sealed holdout is read once, by an eval of a locked model, never by a training run,
# and under no other name (read() refuses it by name, path or content; muse's review, 12-02, B1).
SEALED_LOCK = None
HOLDOUT = Path(args.data) / "holdout.jsonl"
if args.sealed == "end":
    if not args.eval_only:
        sys.exit("--sealed end is only for --eval-only on a locked model; training runs use --sealed off (P0.3)")
    if not args.lock:
        sys.exit("--sealed end needs --lock <lock.json> with model_sha256 and holdout_sha256 (P0.3)")
    if Path(args.lock + ".used").exists():
        sys.exit(f"{args.lock}.used exists: this lock's sealed read is done (P0.3)")
    SEALED_LOCK = json.loads(Path(args.lock).read_text(encoding="utf8"))
    for _k in ("model_sha256", "holdout_sha256"):
        if not SEALED_LOCK.get(_k):
            sys.exit(f"--lock has no {_k} (P0.3)")
    if not HOLDOUT.exists():
        sys.exit(f"{HOLDOUT} is missing (P0.3)")
    if model_digest(args.model) != SEALED_LOCK["model_sha256"]:
        sys.exit(f"{args.model} does not match the lock's model_sha256; the sealed read is refused (P0.3)")
    if sha256_of(HOLDOUT) != SEALED_LOCK["holdout_sha256"]:
        sys.exit(f"{HOLDOUT} does not match the lock's holdout_sha256; the sealed read is refused (P0.3)")
# Every other file the run names is checked before anything loads (read() checks again as it opens each).
for _name in [args.select, *filter(None, args.extra.split(",")), *filter(None, args.extra_evals.split(",")),
              args.flips, args.flips_dev]:
    if _name and is_sealed(Path(args.data) / f"{_name}.jsonl", HOLDOUT):
        sys.exit(f"{_name}.jsonl is the sealed holdout (by name, path or content); only --sealed end reads it (P0.3)")
if args.facts and is_sealed(Path(args.facts) / "test.jsonl", HOLDOUT):
    sys.exit(f"{args.facts}/test.jsonl is the sealed holdout; only --sealed end reads it (P0.3)")

# Import vela3_encoder from this trainer's folder first (so --loop works on older model dirs without touching them),
# while model-local files (ub_d3_common, modeling_ultrabert) still resolve from args.model.
TRAINER_DIR = Path(__file__).resolve().parent
sys.path.insert(0, args.model)
sys.path.insert(0, str(TRAINER_DIR))
from vela3_encoder import DecisionEncoder, Unsupported, CALC_HEAD  # noqa: E402

random.seed(args.seed); torch.manual_seed(args.seed)
if torch.cuda.is_available():
    torch.cuda.manual_seed_all(args.seed)
OUT = Path(args.out); OUT.mkdir(parents=True, exist_ok=True)
SAVE_DIR = Path(args.save_dir) if args.save_dir else None
if SAVE_DIR is not None:
    SAVE_DIR.mkdir(parents=True, exist_ok=True)
    if args.resume and SAVE_DIR.resolve() != OUT.resolve():
        if not (OUT / "log.jsonl").exists() and (SAVE_DIR / "log.jsonl").exists():
            shutil.copy2(SAVE_DIR / "log.jsonl", OUT / "log.jsonl")
        if not (OUT / "best").exists() and (SAVE_DIR / "best").exists():
            shutil.copytree(SAVE_DIR / "best", OUT / "best")
WEIGHTS = {k: float(v) for k, v in (kv.split("=") for kv in args.weights.split(","))}
TAUGHT = set(filter(None, args.taught.split(",")))
LOG = open(OUT / "log.jsonl", "a", encoding="utf8")
assert args.names or not args.drop_list, "--drop-list needs --names: without the list, the name is all that says who the enemy is"


def sync_to_save_dir(rel_path):
    """Mirror a file or folder from OUT to SAVE_DIR when --save-dir is set and distinct from --out."""
    if SAVE_DIR is None or SAVE_DIR.resolve() == OUT.resolve():
        return
    src, dst = OUT / rel_path, SAVE_DIR / rel_path
    if not src.exists():
        return
    if src.is_dir():
        tmp = SAVE_DIR / f".{dst.name}.tmp"
        if tmp.exists():
            shutil.rmtree(tmp)
        shutil.copytree(src, tmp)
        if dst.exists():
            shutil.rmtree(dst)
        os.replace(tmp, dst)
    else:
        tmp = dst.with_name(f".{dst.name}.tmp")
        shutil.copy2(src, tmp)
        os.replace(tmp, dst)


def log(**kw):
    kw["time"] = round(time.time()); line = json.dumps(kw)
    print(line, flush=True); LOG.write(line + "\n"); LOG.flush()


def parse_loop(spec):
    if not spec:
        return None
    parts = [int(x.strip()) for x in spec.split(",") if x.strip()]
    if len(parts) == 2:
        return {"start": parts[0], "end": parts[1], "k": 2}
    if len(parts) == 3:
        return {"start": parts[0], "end": parts[1], "k": parts[2]}
    raise ValueError(f"--loop expects 'start,end' or 'start,end,k', got {spec!r}")


def parse_facts_schedule(spec):
    if not spec:
        return []
    out = []
    for part in spec.split(","):
        part = part.strip()
        if not part:
            continue
        st, n, w = part.split(":")
        out.append((int(st), int(n), float(w)))
    out.sort(key=lambda x: x[0])
    return out


FACTS_SCHED = parse_facts_schedule(args.facts_schedule)


def facts_for_step(step_idx):
    """0-indexed optimizer step -> (facts_per_step, fact_weight). E.g. '0:20:0.75,700:10:0.35' gives 20@0.75 through step 700."""
    if not FACTS_SCHED:
        return args.facts_per_step, WEIGHTS.get("fact", 0.5)
    cur = (FACTS_SCHED[0][1], FACTS_SCHED[0][2])
    for st, n, w in FACTS_SCHED:
        if step_idx >= st:
            cur = (n, w)
    return cur


def read(name, limit=0, folder=None, sealed_ok=False):
    path = Path(folder or args.data) / f"{name}.jsonl"
    if not sealed_ok and is_sealed(path, HOLDOUT):
        sys.exit(f"{path} is the sealed holdout (by name, path or content); only --sealed end reads it (P0.3)")
    rows = []
    with open(path, encoding="utf8") as f:
        for line in f:
            rows.append(json.loads(line))
            if limit and len(rows) >= limit:
                break
    return rows


def shuffled_keys(x):
    if isinstance(x, dict):
        items = list(x.items()); random.shuffle(items)
        return {k: shuffled_keys(v) for k, v in items}
    if isinstance(x, list):
        return [shuffled_keys(v) for v in x]
    return x


# The harness's MP-short sentence (options.mjs mpLine and the hold's transform line), up to its full stop.
SHORT = re.compile(r" ?You are \d+ short, and a special does not start without its MP: picked now, [^.]*\.")


def strip_short(text):
    return SHORT.sub("", text) if args.strip_short and isinstance(text, str) else text


# Always out of the student's copy (--strip-taught): ball classes and "Damage is N" (gone from the branch's ask,
# 2f79fe6), the would-miss sentence of a hit at an enemy that cannot be hit (DOWN_TEXT in options.mjs), the teacher-only
# note when well ahead (policies.mjs), and v7's teacher-only ball notes: what the automatic block does, and which
# specials stop the coming ball ahead of it or cannot start for want of MP (policies.mjs stopNotes, run F).
ALWAYS = [re.compile(x) for x in (
    r" ?It is a ball-breaker: it wipes out any enemy ball it meets and carries on\.",
    r" ?It is a piercing ball: it goes through normal enemy balls, wiping them out, and no punch or kick sends it back; only a ball-breaker stops it\.",
    r" ?It is a normal ball: an enemy normal ball and it wipe each other out, and an enemy punch or kick (?:sends it back at you|makes it vanish)\.",
    r" ?Damage is \d+[^.]*\.",
    r" ?The enemy (?:is lying on the ground and cannot be hit until it stands up|is in the air close by and lands before this arrives|is falling and cannot be hit until it lands and stands up|cannot be hit right now), so this would miss(?: now)?\.",
    r" ?You are well ahead, \d+ HP to the enemy's \d+: [^.]*\.",
    r" ?Your block goes up by itself against what is coming at you on your line: [^.]*\.",
    r" ?It stops the coming ball before it reaches you, ahead of your automatic block, so it beats blocking the ball\.",
    r" ?Short of its MP it does not start: block the coming ball instead\.",
    # Louis's armour: the HP limit is read from the state, taught by the HP pairs (relabel_drex.mjs, run F).
    r" ?It only works below \d+ HP\.",
    # Run F's compact price line (the branch's v7 mpLine): the cost only, the MP and HP read from the state.
    r" MP you have \d+\.",
    r" HP you have \d+(?:; the enemy has \d+)?\.",
    # The flute fact on the teacher's fall pairs (relabel_drex.mjs): the student reads the flute from the state.
    r" ?Henry's flute has lifted you: [^.]*\.",
    # F-combo (v2): the fighter's combo note on the teacher's staggered and dizzy asks (relabel_drex.mjs).
    r" ?Combo for [A-Z][a-z]+: .*?That is the combo\.",
    # Round Fx: main's teleport-use sentence (options.mjs teleportUse), the teacher's only; the branch has none of it,
    # so the student learns the habit from the labels.
    r" ?(?:The enemy is past your ball special's reach|You have less than the \d+ MP your ball special needs), so it cannot hit the enemy from here\.",
    r" ?This takes you across the \d+ between you in \d+ ticks(?:; walking there takes about \d+)?\.",
    r" ?The enemy is drinking and cannot hit back until it stops \(drinks last about 30 to 80 ticks\)(?:, and [^.]*)?\.",
    r" ?You land \d+ from it: [^.]*\.",
)]
# Run F (--price-out): the MP cost leaves every option of the ask, so the student recalls it (the price quiz rows).
PRICE = re.compile(r"(^| )MP cost \d+\. ?")
# Learned, out with chance --drop-text (as scratch/text-drop-check.mjs takes them out): the knock-down sentences, the
# reach, what a melee move does (the description before "It hits N ticks after the keys"), the hold's fixed facts.
LEARNED = [(re.compile(a), b) for a, b in (
    (r" ?(?:Its hits add up to knock the enemy down|Knocks the enemy down in one hit), which stops its attack and buys time\.", ""),
    (r" ?Its hits stagger a fresh enemy but do not add up to knock it down\.", ""),
    (r" ?Only staggers a fresh enemy; it goes down after a second quick hit\.", ""),
    (r", reaching about \d+", ""),
    (r"^((?:MP cost \d+\. (?:MP you have \d+\. )?)?(?:HP cost [^.]*\. )?)[^.]+\. (?=It hits \d+ ticks after the keys)", r"\1"),
    (r", about 11 ticks each\. The 5th punch ends the hold: the enemy falls beside you and stands up about 38 ticks later\.", "."),
    (r" Four punches and then a throw deal \d+ in all; five punches deal \d+\.", ""),
)]
FIGHT = {"action", "if_blocked", "on_landing"}


def student_text(text, lean, price_out=False):
    """An option or instruction of a fight ask as the student reads it."""
    text = strip_short(text)
    if not isinstance(text, str):
        return text
    if args.strip_taught:
        for r in ALWAYS:
            text = r.sub("", text)
    if price_out:
        text = PRICE.sub(r"\1", text)
    if lean:
        for r, to in LEARNED:
            text = r.sub(to, text)
    return text


def student_state(row, list_on):
    """The state as the student reads it: the fighters' names in front, and the enemy's move list only when list_on."""
    state, names = row["state"], row.get("names")
    if not isinstance(state, dict) or not names or not (args.names or not list_on):
        return state
    out = dict(state)
    if args.names and isinstance(state.get("me"), dict):
        out["me"] = {"name": names["me"], **state["me"]}
    threats = []
    for i, t in enumerate(state.get("threats") or []):
        nm = names["threats"][i] if i < len(names["threats"]) else None
        t = {"name": nm, **t} if args.names and nm else dict(t)
        if not list_on and nm in TAUGHT:
            t.pop("special_moves", None)
        threats.append(t)
    if "threats" in state:
        out["threats"] = threats
    return out


LOOP_CFG = parse_loop(args.loop)
m = DecisionEncoder.load(args.model, device="cuda" if torch.cuda.is_available() else "cpu",
                         calc=True if args.calc else None, loop=LOOP_CFG)
m.max_len = args.max_len
DEV = m.device
LOOP_SERVE_K = int(m.loop.k) if m.loop is not None else None


def set_eval_loop():
    if m.loop is not None:
        m.loop.k = LOOP_SERVE_K


def items(row, train, list_on=True, lean=False, menu_on=False, price_out=False,
          fact_weight=None, reverse_opts=False, menu_only=False):
    """-> list of (rec, target, blocked, weight, qid) for one ask; options shuffled and state keys shuffled when training."""
    state = {} if menu_only else student_state(row, list_on)
    if train and not menu_only and random.random() < args.shuffle_keys:
        state = shuffled_keys(state)
    out = []
    for qid, q in row["questions"].items():
        if qid not in WEIGHTS:
            continue
        names = list(q["options"])
        fight = qid in FIGHT
        if menu_on and qid == "action" and row.get("menuOn"):
            kept = [n for n in names if n in row["menuOn"]]
            if kept and max(q["target"], key=q["target"].get) in kept:
                names = kept
        if train:
            random.shuffle(names)
        elif reverse_opts:
            names = list(reversed(names))
        try:
            rec = m.encode(state, {"type": "choice",
                                   "instructions": student_text(q["instructions"], lean) if fight else q["instructions"],
                                   "criteria": {n: student_text(q["options"][n], lean, price_out and qid == "action") if fight else strip_short(q["options"][n]) for n in names},
                                   "calc": None if menu_only else q.get("calc")})
        except Unsupported:
            continue
        t = torch.tensor([q["target"].get(n, 0.0) for n in rec["names"]], dtype=torch.float32)
        b = torch.tensor([n in q["blocked"] and args.mask for n in rec["names"]])
        if b.all() or t[~b].sum() <= 0:
            b = torch.zeros_like(b)  # nothing legal left, or the teacher put nothing on it: leave unmasked
        t = t.masked_fill(b, 0.0); t = t / t.sum()
        rec["short"] = [n in q["blocked"] for n in rec["names"]]  # a special the bar cannot pay for, reported by evaluate
        # round 4 row kinds (export-r4.mjs `rk`): pos/prior = weighted imitation of the executed move; unlike = push the
        # executed move down only (-log(1 - p)); pair = the better move should score above the worse one (-log sigmoid)
        rec["rk"] = row.get("rk") if fight else None
        if rec["rk"] == "pair":
            if not all(n in rec["names"] for n in row["pair"]):
                continue
            rec["pair"] = (rec["names"].index(row["pair"][0]), rec["names"].index(row["pair"][1]))
        # a hit at an enemy that cannot be hit (the teacher's text says it would miss; the student's copy does not)
        rec["miss"] = [isinstance(q["options"][n], str) and "so this would miss" in q["options"][n] for n in rec["names"]]
        qw = fact_weight if (qid == "fact" and fact_weight is not None) else WEIGHTS[qid]
        out.append((rec, t, b, qw * float(row.get("weight", 1.0)), qid))  # round 4: the row's outcome weight
    return out


# Recall rows: each taught fighter's own list lines (a line two fighters share, such as "Any punch or kick of its sends a
# normal ball of yours back at you.", is no fighter's own).
def list_lines(rows):
    by = {}
    for r in rows:
        tn = (r.get("names") or {}).get("threats") or []
        for i, t in enumerate((r["state"].get("threats") or []) if isinstance(r["state"], dict) else []):
            nm = tn[i] if i < len(tn) else None
            if nm in TAUGHT and t.get("special_moves"):
                by.setdefault(nm, set()).update(t["special_moves"])
    owners = {}
    for nm, ls in by.items():
        for l in ls:
            owners.setdefault(l, set()).add(nm)
    return {nm: sorted(l for l in ls if len(owners[l]) == 1) for nm, ls in by.items()}


def recall_row(row, lines, rng):
    """The ask's state without the enemy's list, and a choice over one of its lines and 3 of other fighters', or None."""
    names = (row.get("names") or {}).get("threats") or []
    if not names or names[0] not in TAUGHT or not lines.get(names[0]) or not args.names:
        return None
    others = [l for nm, ls in lines.items() if nm != names[0] for l in ls]
    if len(others) < 3:
        return None
    ans = rng.choice(lines[names[0]]); opts = [ans] + rng.sample(others, 3); rng.shuffle(opts)
    return {"id": row["id"] + "#recall", "names": row["names"], "state": student_state(row, list_on=False),
            "questions": {"recall": {"instructions": "Which of these is one of the enemy's special moves?",
                                     "options": {o: None for o in opts}, "target": {ans: 1.0}, "blocked": []}}}


# Price rows (run F, the user 2026-11-08: "we need to find a way to improve the model recall so we won't have to name the
# price of the move in the ask"): a fight ask's state, with its MP, and a choice over the specials on its menu by name, no
# text: one it can pay for among up to 3 it cannot, or the other way round. Specials that still work when MP runs out
# are left out.
MP_OF = re.compile(r"^(\d+) of ")
COST = re.compile(r"(?:^| )MP cost (\d+)\.")
PRICE_ASK = ("Which of these specials can you pay for with the MP you have now?",
             "With the MP you have now, which one of these can you use?")
PRICE_ASK_NOT = ("Which of these specials can you not pay for with the MP you have now?",
                 "With the MP you have now, which one of these is too dear?")


def price_row(row, rng):
    st, q = row.get("state"), (row.get("questions") or {}).get("action")
    mp = MP_OF.match(str(((st or {}).get("me") or {}).get("mp", ""))) if isinstance(st, dict) else None
    if not q or not mp:
        return None
    mp, costs = int(mp.group(1)), {}
    for n, t in q["options"].items():
        c = COST.search(str(t or ""))
        if c and "still works when MP runs out" not in str(t):
            costs[n] = int(c.group(1))
    pay = sorted(n for n, c in costs.items() if c <= mp); cant = sorted(n for n, c in costs.items() if c > mp)
    if not pay or not cant:
        return None
    flip = rng.random() < 0.5
    ans = rng.choice(cant if flip else pay); rest = pay if flip else cant
    opts = [ans] + rng.sample(rest, min(3, len(rest))); rng.shuffle(opts)
    return {"id": row["id"] + "#price", "names": row.get("names"), "state": st,
            "questions": {"price": {"instructions": rng.choice(PRICE_ASK_NOT if flip else PRICE_ASK),
                                    "options": {o: None for o in opts}, "target": {ans: 1.0}, "blocked": []}}}


def logits_of(recs):
    w = max(len(r["ids"]) for r in recs)
    x = torch.full((len(recs), w), m.tok.pad_token_id, dtype=torch.long); msk = torch.zeros_like(x)
    for i, r in enumerate(recs):
        x[i, :len(r["ids"])] = torch.tensor(r["ids"]); msk[i, :len(r["ids"])] = 1
    with torch.autocast("cuda", dtype=torch.bfloat16, enabled=DEV == "cuda"):
        H = m.hidden(x.to(DEV), msk.to(DEV), recs)
    return m._logits(H, recs)


def micro_batches(its):
    """Groups items by length so that rows x longest stays under the token budget."""
    its = sorted(its, key=lambda it: len(it[0]["ids"])); groups, cur = [], []
    for it in its:
        if cur and len(it[0]["ids"]) * (len(cur) + 1) > args.token_budget:
            groups.append(cur); cur = []
        cur.append(it)
    return groups + ([cur] if cur else [])


def question_loss(lg, t, b, rec=None):
    lg = lg.float().masked_fill(b.to(lg.device), -1e4)
    lp = F.log_softmax(lg, -1); t = t.to(lg.device)
    rk = rec.get("rk") if rec else None
    if rk == "unlike":
        return -torch.log1p(-lp[t.argmax()].exp().clamp(max=1 - 1e-4)), lp
    if rk == "pair":
        i, j = rec["pair"]
        return -F.logsigmoid(lg[i] - lg[j]), lp
    loss = -(t * lp).sum()
    if args.hard:
        loss = loss + args.hard * -lp[t.argmax()]
    return loss, lp


@torch.no_grad()
def evaluate(rows, name, list_on=True, by=None, lean=False, return_preds=False):
    """Top pick agreement and KL per question (non-unlike rows); unlike rows reported as avoidance; blunders over all rows."""
    set_eval_loop()
    m.eval(); stats = {}; groups = {}; preds = []
    for i in range(0, len(rows), 64):
        chunk = rows[i:i + 64]
        its = [(it, idx, r) for idx, r in enumerate(chunk, start=i) for it in items(r, train=False, list_on=list_on, lean=lean)]
        meta_by_rec = {id(it[0]): (idx, r) for it, idx, r in its}
        for grp in micro_batches([it for it, _, _ in its]):
            for (rec, t, b, w, qid), lg in zip(grp, logits_of([g[0] for g in grp])):
                _, lp = question_loss(lg, t, b)
                t = t.to(lp.device)
                s = stats.setdefault(qid, {"n": 0, "n_all": 0, "top1": 0, "kl": 0.0, "short": 0, "teacher_short": 0,
                                           "miss": 0, "teacher_miss": 0, "can_miss": 0, "pairs": 0, "conc": 0,
                                           "unlike_n": 0, "avoid": 0, "unlike_prob": 0.0})
                pred_i = int(lp.argmax().item()); gold_i = int(t.argmax().item())
                is_unlike = (rec.get("rk") == "unlike")
                short_hit = int(rec["short"][pred_i])
                s["n_all"] += 1
                s["short"] += short_hit
                pair_ok = None
                if is_unlike:
                    avoided = int(pred_i != gold_i)
                    discouraged_prob = float(lp[gold_i].exp().item())
                    s["unlike_n"] += 1
                    s["avoid"] += avoided
                    s["unlike_prob"] += discouraged_prob
                    kl = None
                    hit = None
                    rec["hit"] = None
                else:
                    kl = (t * (t.clamp_min(1e-12).log() - lp)).sum().item()
                    if rec.get("pair"):
                        pair_ok = int(lp[rec["pair"][0]].item() > lp[rec["pair"][1]].item())
                        s["pairs"] += 1; s["conc"] += pair_ok
                    s["miss"] += int(rec["miss"][pred_i]); s["teacher_miss"] += int(rec["miss"][gold_i])
                    s["can_miss"] += int(any(rec["miss"]))
                    # --tie-credit (probes, lf2-s10 round 7): any of several equally weighted targets counts as a hit.
                    hit = int(bool(t[pred_i] >= t.max() - 1e-6)) if args.tie_credit else int(pred_i == gold_i)
                    s["n"] += 1; s["top1"] += hit; s["kl"] += kl
                    s["teacher_short"] += int(rec["short"][gold_i])
                    rec["hit"] = hit
                    avoided = None
                    discouraged_prob = None
                if return_preds and qid == "action":
                    ridx, row_obj = meta_by_rec[id(rec)]
                    preds.append({
                        "row_idx": ridx, "row": row_obj,
                        "names": list(rec["names"]),
                        "blocked": [n for n, sh in zip(rec["names"], rec["short"]) if sh],
                        "gold": rec["names"][gold_i], "pred": rec["names"][pred_i],
                        "is_unlike": is_unlike,
                        "hit": hit, "blunder": short_hit,
                        "avoided": avoided, "discouraged_prob": discouraged_prob,
                        "conf": float(lp[pred_i].exp().item()), "kl": kl,
                        "miss": int(rec["miss"][pred_i]), "teacher_miss": int(rec["miss"][gold_i]),
                        "can_miss": int(any(rec["miss"])), "teacher_short": int(rec["short"][gold_i]),
                        "pair_ok": pair_ok,
                    })
        if by:
            for it, _, r in its:
                if it[0].get("hit") is not None:
                    g = groups.setdefault(by(r), [0, 0]); g[0] += 1; g[1] += it[0]["hit"]
    res = {q: {"n": s["n"], "n_all": s["n_all"],
               "top1": round(s["top1"] / max(1, s["n"]), 4), "kl": round(s["kl"] / max(1, s["n"]), 4),
               "short": round(s["short"] / max(1, s["n_all"]), 4), "teacher_short": round(s["teacher_short"] / max(1, s["n"]), 4),
               # over the asks that offered a hit that would miss
               "miss": round(s["miss"] / max(1, s["can_miss"]), 4), "teacher_miss": round(s["teacher_miss"] / max(1, s["can_miss"]), 4),
               "can_miss": s["can_miss"], "pairs": s["pairs"], "concordance": round(s["conc"] / max(1, s["pairs"]), 4),
               "unlike_n": s["unlike_n"],
               "avoidance": round(s["avoid"] / s["unlike_n"], 4) if s["unlike_n"] else None,
               "unlike_prob": round(s["unlike_prob"] / s["unlike_n"], 4) if s["unlike_n"] else None}
           for q, s in stats.items()}
    if by:
        res["by"] = {k: round(v[1] / v[0], 4) for k, v in sorted(groups.items())}
    log(event="eval", split=name, list=list_on, lean=lean, **res); m.train()
    if return_preds:
        preds.sort(key=lambda x: x["row_idx"])
        return res, preds
    return res


def save(path, meta=None):
    from safetensors.torch import save_file  # same format vela3_encoder loads (load_file, strict)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.tmp")
    old = path.with_name(f".{path.name}.old")
    if tmp.exists():
        shutil.rmtree(tmp)
    if old.exists():
        shutil.rmtree(old)
    tmp.mkdir(parents=True, exist_ok=True)
    try:
        for f in Path(args.model).iterdir():
            if f.is_file() and f.name != "model.safetensors" and f.suffix in (".py", ".json", ".txt", ".md") or f.name == "LICENSE":
                shutil.copy2(f, tmp / f.name)
        # Ship this trainer's updated vela3_encoder.py (with calc & loop support) in every saved checkpoint.
        if (TRAINER_DIR / "vela3_encoder.py").exists():
            shutil.copy2(TRAINER_DIR / "vela3_encoder.py", tmp / "vela3_encoder.py")
        save_file({k: v.detach().contiguous().cpu() for k, v in m.state_dict().items()}, str(tmp / "model.safetensors"))
        if m.calc or args.calc or args.variant or args.numbers or m.loop is not None:
            cfg = json.loads((tmp / "config.json").read_text(encoding="utf8"))
            dec = {**cfg.get("decision", {}), "calc": bool(m.calc)}
            if args.variant:
                dec["variant"] = args.variant
            if args.numbers:
                dec["numbers"] = args.numbers
            if m.loop is not None:
                dec["loop"] = {"start": int(m.loop.start), "end": int(m.loop.end), "k": int(LOOP_SERVE_K)}
            cfg["decision"] = dec
            (tmp / "config.json").write_text(json.dumps(cfg, indent=2), encoding="utf8")
        if meta is not None:
            (tmp / "best_meta.json").write_text(json.dumps(meta, indent=2), encoding="utf8")
        if path.exists():
            os.replace(path, old)
        os.replace(tmp, path)
        if old.exists():
            shutil.rmtree(old)
    except Exception:
        if tmp.exists():
            shutil.rmtree(tmp)
        raise
    if path.parent.resolve() == OUT.resolve():
        sync_to_save_dir(path.name)


# Sealed test (holdout.jsonl) is NEVER read before or during training; only once after training for the picked checkpoint.
val = read(args.select, args.eval_limit)
has_runs = (Path(args.data) / "heldout_runs.jsonl").exists()
extra_evals = {n: read(n, args.eval_limit) for n in filter(None, args.extra_evals.split(",")) if (Path(args.data) / f"{n}.jsonl").exists()}
SELECT_WITH = list(filter(None, args.select_with.split(",")))
assert all(n in extra_evals for n in SELECT_WITH), f"--select-with {SELECT_WITH}: each has to be a file of --extra-evals"
fact_test = read("test", args.eval_limit, folder=args.facts) if args.facts else []
train = read("train", args.limit)
for n in filter(None, args.extra.split(",")):
    train += read(n)
lines = list_lines(train + val)  # taught fighters' own lines from train+val only (holdout stays sealed)
recall_test = [x for i, r in enumerate(val) if (x := recall_row(r, lines, random.Random(i)))] if args.names else []
price_test = [x for i, r in enumerate(val) if (x := price_row(r, random.Random(i)))]


# ---- Round 4b: flipped-fact pairs (council-r4.md, converged plan item 4) ----------------------------------------------
# Each pair is one real moment twice, one fact changed (built by neon-plan/build-flips.mjs through the harness, the student's
# copy). Both halves are encoded in ONE forward pass with the SAME option order and no key shuffling, so the only
# difference the model sees is the fact. Loss, on the ruled-out options R (their log-sum-exp as one score):
#   rel(h) = score_R(h) - logsumexp of the other options in half h
#   margin: softplus(rel(bad) - rel(good) + flip_margin)   R must stand lower in the bad half than in the good half
#   below:  softplus(rel(bad) + flip_margin)               and below the best alternative in the bad half
#   keep:   0.1 * mean squared change of the other options' log-softmax between halves (weak invariance)
def flip_recs(pr, shuffle_opts):
    names = list(pr["A"]["options"])
    if shuffle_opts:
        random.shuffle(names)
    recs = []
    for h in ("A", "B"):
        half = pr[h]
        try:
            recs.append(m.encode(half["state"], {"type": "choice", "instructions": half["instructions"], "calc": half.get("calc"),
                                                 "criteria": {n: half["options"][n] for n in names}}))
        except Unsupported:
            return None
    if recs[0]["names"] != recs[1]["names"] or not all(r in recs[0]["names"] for r in pr["ruled_out"]):
        return None
    return recs


def flip_parts(pr, recs, lgs):
    idx = torch.tensor([recs[0]["names"].index(r) for r in pr["ruled_out"]], device=lgs[0].device)
    keep = torch.ones(len(recs[0]["names"]), dtype=torch.bool, device=lgs[0].device); keep[idx] = False
    out = {}
    for h, lg in zip(("A", "B"), lgs):
        lg = lg.float()
        # the best ruled-out option against the best alternative (Grok: a log-sum-exp over eight ruled-out attacks asked
        # them to fall log(8) further than a single defend)
        out[h] = (lg[idx].max() - lg[keep].max(), F.log_softmax(lg[keep], -1))
    bad, good = (out["B"], out["A"]) if pr["bad_side"] == "B" else (out["A"], out["B"])
    return bad, good


def flip_loss(pr, recs, lgs):
    (rb, ob), (rg, og) = flip_parts(pr, recs, lgs)
    mg = args.flip_margin
    return F.softplus(rb - rg + mg) + F.softplus(rb + mg) + 0.1 * ((ob - og) ** 2).mean()


@torch.no_grad()
def eval_flips(rows_, name):
    """Per family: pass = ruled-out probability lower in bad half by > 0.05; rel_pass = at most half its good-half
    probability and drop > 0; joint_pass = rel_pass AND bad half's top pick is not ruled out.
    Each family is also split by whether the flip changes only the state ("state_only") or option/instruction text too
    ("text_also"): a text_also pair can be passed by reading the menu, so the "reads facts" gate uses state_only pairs."""
    set_eval_loop()
    m.eval(); fam = {}; split = {}
    for pr in rows_:
        recs = flip_recs(pr, False)
        if not recs:
            continue
        lgs = logits_of(recs)
        ps = [F.softmax(lg.float(), -1) for lg in lgs]
        idx = [recs[0]["names"].index(r) for r in pr["ruled_out"]]
        pa, pb = ps[0][idx].sum().item(), ps[1][idx].sum().item()
        drop = (pa - pb) if pr["bad_side"] == "B" else (pb - pa)
        bad = ps[1] if pr["bad_side"] == "B" else ps[0]
        pg_, pb_ = (pa, pb) if pr["bad_side"] == "B" else (pb, pa)
        top_bad = int(bad.argmax().item() in idx)
        rel_ok = int(pb_ <= 0.5 * pg_ and drop > 0)
        joint_ok = int(bool(rel_ok) and not top_bad)
        f = fam.setdefault(pr["family"], [0, 0, 0.0, 0, 0, 0])
        f[0] += 1; f[1] += int(drop > 0.05); f[2] += drop; f[3] += top_bad; f[4] += rel_ok; f[5] += joint_ok
        kind = "text_also" if any(d.split(".")[0] in ("options", "instructions") for d in pr.get("diff", [])) else "state_only"
        s = split.setdefault(pr["family"], {}).setdefault(kind, [0, 0, 0]); s[0] += 1; s[1] += int(drop > 0.05)
        s[2] += top_bad
    res = {k: {"n": v[0], "pass": round(v[1] / v[0], 4), "rel_pass": round(v[4] / v[0], 4),
               "joint_pass": round(v[5] / v[0], 4), "mean_drop": round(v[2] / v[0], 4),
               "top_ruled_out": round(v[3] / v[0], 4),
               **{kind: f"pass {s[1]}/{s[0]}, top ruled out {s[2]}/{s[0]}" for kind, s in sorted(split.get(k, {}).items())}}
           for k, v in sorted(fam.items())}
    log(event="eval_flips", split=name, **res); m.train()
    return res


# ---- Part 2: slice stats, guarded checkpoint pick, extension rule, and slice report (council lf2-s10) ----------------
THIN_THRESHOLDS = {"core": 100, "rare": 40}


def wilson_ci(k, n, z=1.959963984540054):
    """95% Wilson score interval for k successes out of n."""
    if n <= 0:
        return [0.0, 0.0]
    p = k / n
    denom = 1.0 + (z * z) / n
    center = (p + (z * z) / (2.0 * n)) / denom
    half = (z * math.sqrt((p * (1.0 - p) + (z * z) / (4.0 * n)) / n)) / denom
    return [round(max(0.0, center - half), 4), round(min(1.0, center + half), 4)]


def compute_ece(confs, hits, n_bins=10):
    """Expected Calibration Error with n_bins equal-width bins over [0, 1]."""
    n = len(confs)
    if n == 0:
        return 0.0
    bins = [[0, 0.0, 0.0] for _ in range(n_bins)]
    for c, h in zip(confs, hits):
        bi = min(n_bins - 1, max(0, int(c * n_bins)))
        bins[bi][0] += 1; bins[bi][1] += c; bins[bi][2] += h
    ece = 0.0
    for cnt, csum, hsum in bins:
        if cnt:
            ece += (cnt / n) * abs((hsum / cnt) - (csum / cnt))
    return round(ece, 4)


def row_slices(row, gold):
    """-> list of (slice_key, group, kind) for one action row."""
    names = row.get("names") or {}
    me = names.get("me") or row.get("character") or "unknown"
    threats = names.get("threats") or []
    vs = threats[0] if threats else "unknown"
    cat = row.get("cat") or "unknown"
    rk = row.get("rk") or "unknown"
    tags = (row.get("outcome") or {}).get("tags") or []
    out = [
        (f"fighter:{me}", "fighter", "core"),
        (f"matchup:{me} vs {vs}", "matchup", "rare"),
        (f"cat:{cat}", "cat", "core"),
        (f"rk:{rk}", "rk", "core"),
        (f"option:{gold}", "option", "rare"),
    ]
    for tg in tags:
        out.append((f"tag:{tg}", "tag", "rare"))
    return out


def compute_weakest3_slices(preds):
    """Mean top-1 of the three weakest supported slices (fighter/matchup/tag/option, non-unlike rows)."""
    sub = [p for p in preds if p["row"].get("rk") != "unlike"] or preds
    buckets = {}
    for p in sub:
        for skey, grp, kind in row_slices(p["row"], p["gold"]):
            if grp not in ("fighter", "matchup", "tag", "option"):
                continue
            b = buckets.setdefault(skey, [0, 0, grp, kind])
            b[0] += 1; b[1] += p["hit"]
    supported = []
    all_slices = []
    for skey, (n, hits, grp, kind) in buckets.items():
        rec = {"slice": skey, "group": grp, "kind": kind, "n": n, "top1": round(hits / n, 4)}
        all_slices.append(rec)
        if n >= THIN_THRESHOLDS[kind]:
            supported.append(rec)
    pool = supported if len(supported) >= 3 else (supported + [x for x in all_slices if x not in supported])
    pool.sort(key=lambda x: (x["top1"], -x["n"], x["slice"]))
    weakest = pool[:3]
    if not weakest:
        overall = sum(p["hit"] for p in sub) / max(1, len(sub))
        return round(overall, 4), []
    return round(sum(x["top1"] for x in weakest) / len(weakest), 4), weakest


def pick_key(rec):
    """Guarded checkpoint comparison: any eligible checkpoint beats any ineligible one; higher score wins within tier."""
    return (bool(rec["eligible"]), float(rec["score"]))


def decide_extension(history, prev_step, cur_step, mode="auto"):
    """Council lf2-s10 extension rule at base_total (e.g. step 1200 vs 1050):
    extend once by --extend-steps at the LR floor iff the dev-leading checkpoint improved val top-1 by > 1 point
    (> 0.01) AND val KL by > 0.03 between prev_step and cur_step, with no gate regression.
    Prints its decision and returns (should_extend, reason, details)."""
    if mode != "auto":
        msg = f"[extension] step {cur_step}: NO (mode={mode})"
        print(msg, flush=True)
        return False, f"mode={mode}", {"prev_step": prev_step, "cur_step": cur_step}
    cands_prev = [h for h in history if 0 < h["step"] <= prev_step]
    cands_cur = [h for h in history if 0 < h["step"] <= cur_step]
    if not cands_prev or not cands_cur:
        reason = f"insufficient eval history (<= {prev_step}: {len(cands_prev)}, <= {cur_step}: {len(cands_cur)})"
        print(f"[extension] step {cur_step}: NO ({reason})", flush=True)
        return False, reason, {"prev_step": prev_step, "cur_step": cur_step}
    lead_prev = max(cands_prev, key=pick_key)
    lead_cur = max(cands_cur, key=pick_key)
    delta_top1 = round(lead_cur["val_top1"] - lead_prev["val_top1"], 4)
    delta_kl = round(lead_prev["val_kl"] - lead_cur["val_kl"], 4)  # positive = KL decreased (improved)
    gate_regressed = []
    for gk in ("eligible", "gate_blunder", "gate_flip_pass", "gate_family_ruled_out"):
        if lead_prev.get(gk) and not lead_cur.get(gk):
            gate_regressed.append(gk)
    improved_lead = lead_cur["step"] > lead_prev["step"]
    ok_top1 = delta_top1 > 0.01
    ok_kl = delta_kl > 0.03
    ok_gates = len(gate_regressed) == 0
    should_extend = bool(improved_lead and ok_top1 and ok_kl and ok_gates)
    details = {
        "prev_step": prev_step, "cur_step": cur_step,
        "lead_prev_step": lead_prev["step"], "lead_cur_step": lead_cur["step"],
        "lead_prev_val_top1": lead_prev["val_top1"], "lead_cur_val_top1": lead_cur["val_top1"],
        "lead_prev_val_kl": lead_prev["val_kl"], "lead_cur_val_kl": lead_cur["val_kl"],
        "delta_top1": delta_top1, "delta_kl": delta_kl,
        "gate_regressed": gate_regressed,
        "ok_top1": ok_top1, "ok_kl": ok_kl, "ok_gates": ok_gates,
    }
    if should_extend:
        reason = f"lead {lead_prev['step']}->{lead_cur['step']}: top1 +{delta_top1:.4f} (>0.01), kl -{delta_kl:.4f} (>0.03), no gate regression"
        print(f"[extension] step {cur_step}: EXTEND +{args.extend_steps} at LR floor ({reason})", flush=True)
    else:
        reasons = []
        if not improved_lead:
            reasons.append(f"dev leader unchanged (step {lead_cur['step']})")
        if not ok_top1:
            reasons.append(f"delta_top1={delta_top1:+.4f} (need >+0.01)")
        if not ok_kl:
            reasons.append(f"delta_kl={delta_kl:+.4f} (need >+0.03)")
        if not ok_gates:
            reasons.append(f"gate regression: {gate_regressed}")
        reason = "; ".join(reasons)
        print(f"[extension] step {cur_step}: STOP ({reason})", flush=True)
    return should_extend, reason, details


def compute_train_label_freq(train_rows):
    freq = collections.Counter()
    pos_prior = [r for r in train_rows if r.get("rk") in ("pos", "prior")]
    src = pos_prior or train_rows
    for r in src:
        q = (r.get("questions") or {}).get("action")
        if q and q.get("target"):
            freq[max(q["target"], key=q["target"].get)] += 1
    return freq


@torch.no_grad()
def predict_action_variant(rows, reverse_opts=False, menu_only=False):
    """Run action top-1 predictions on rows with reversed option order or empty state (menu-only). -> {row_idx: pred_name}."""
    set_eval_loop()
    m.eval(); out = {}
    for i in range(0, len(rows), 64):
        chunk = rows[i:i + 64]
        its = []
        for idx, r in enumerate(chunk, start=i):
            for it in items(r, train=False, list_on=True, lean=False, reverse_opts=reverse_opts, menu_only=menu_only):
                if it[4] == "action":
                    its.append((it, idx))
        idx_by_rec = {id(it[0]): idx for it, idx in its}
        for grp in micro_batches([it for it, _ in its]):
            for (rec, t, b, w, qid), lg in zip(grp, logits_of([g[0] for g in grp])):
                _, lp = question_loss(lg, t, b)
                out[idx_by_rec[id(rec)]] = rec["names"][int(lp.argmax().item())]
    m.train()
    return out


def summarize_slice(skey, grp, kind, recs):
    n = len(recs)
    blunders = sum(r["blunder"] for r in recs)
    holds = sum(r["order_holds"] for r in recs)
    im_recs = [r for r in recs if not r.get("is_unlike")]
    un_recs = [r for r in recs if r.get("is_unlike")]
    n_im = len(im_recs)
    n_un = len(un_recs)
    if n_im > 0:
        hits = sum(r["hit"] for r in im_recs)
        top1 = round(hits / n_im, 4)
        top1_ci95 = wilson_ci(hits, n_im)
        ece = compute_ece([r["conf"] for r in im_recs], [r["hit"] for r in im_recs], n_bins=10)
        conf_counts = collections.Counter((r["gold"], r["pred"]) for r in im_recs if r["pred"] != r["gold"])
        top3 = [{"gold": g, "pred": pr, "count": c, "share": round(c / n_im, 4)}
                for (g, pr), c in sorted(conf_counts.items(), key=lambda kv: (-kv[1], kv[0][0], kv[0][1]))[:3]]
        rand_top1 = round(sum(r["rand_hit"] for r in im_recs) / n_im, 4)
        mc_top1 = round(sum(r["mc_hit"] for r in im_recs) / n_im, 4)
        menu_top1 = round(sum(r["menu_only_hit"] for r in im_recs) / n_im, 4)
    else:
        top1 = None
        top1_ci95 = None
        ece = None
        top3 = []
        rand_top1 = mc_top1 = menu_top1 = None
    avoidance = round(sum(r["avoided"] for r in un_recs) / n_un, 4) if n_un > 0 else None
    unlike_prob = round(sum(r["discouraged_prob"] for r in un_recs) / n_un, 4) if n_un > 0 else None
    thr = THIN_THRESHOLDS.get(kind, 0)
    return {
        "slice": skey, "group": grp, "kind": kind,
        "thin_threshold": thr, "thin": bool(thr and n < thr),
        "n": n, "n_imitation": n_im, "n_unlike": n_un,
        "top1": top1,
        "top1_ci95": top1_ci95,
        "top3_confusions": top3,
        "blunder_rate": round(blunders / n, 4),
        "ece": ece,
        "order_invariance": round(holds / n, 4),
        "avoidance": avoidance,
        "unlike_prob": unlike_prob,
        "baselines": {
            "random": {
                "top1": rand_top1,
                "blunder_rate": round(sum(r["rand_blunder"] for r in recs) / n, 4),
            },
            "most_common": {
                "top1": mc_top1,
                "blunder_rate": round(sum(r["mc_blunder"] for r in recs) / n, 4),
            },
            "menu_only": {
                "top1": menu_top1,
                "blunder_rate": round(sum(r["menu_only_blunder"] for r in recs) / n, 4),
            },
        },
    }


@torch.no_grad()
def build_slice_report(rows, split_name, train_freq, normal_preds=None):
    """Per-slice report on one split (holdout or val): fighter, matchup, tags, cat, rk, labelled option, plus sanity baselines."""
    if normal_preds is None:
        _, normal_preds = evaluate(rows, split_name, list_on=True, return_preds=True)
    rev_preds = predict_action_variant(rows, reverse_opts=True, menu_only=False)
    menu_preds = predict_action_variant(rows, reverse_opts=False, menu_only=True)
    enriched = []
    for p in normal_preds:
        ridx = p["row_idx"]
        names = p["names"]; blocked = set(p["blocked"]); k = max(1, len(names))
        pred_rev = rev_preds.get(ridx, p["pred"])
        pred_menu = menu_preds.get(ridx, "")
        mc_pick = max(names, key=lambda nm: (train_freq.get(nm, 0), nm))
        enriched.append({
            **p,
            "order_holds": int(p["pred"] == pred_rev),
            "rand_hit": 1.0 / k,
            "rand_blunder": len(blocked) / k,
            "mc_hit": int(mc_pick == p["gold"]),
            "mc_blunder": int(mc_pick in blocked),
            "menu_only_hit": int(pred_menu == p["gold"]),
            "menu_only_blunder": int(pred_menu in blocked),
        })
    overall_all = summarize_slice("overall:all", "overall", "overall", enriched) if enriched else {}
    non_unlike = [e for e in enriched if e["row"].get("rk") != "unlike"]
    overall_nu = summarize_slice("overall:non_unlike", "overall", "overall", non_unlike) if non_unlike else {}
    buckets = {}
    for e in enriched:
        for skey, grp, kind in row_slices(e["row"], e["gold"]):
            buckets.setdefault((skey, grp, kind), []).append(e)
    slices = [summarize_slice(skey, grp, kind, recs) for (skey, grp, kind), recs in buckets.items()]
    # Weakest supported slices first, then weakest thin slices.
    slices.sort(key=lambda s: (s["thin"], s["top1"] if s["top1"] is not None else 1.0, -s["n"], s["slice"]))
    return {"split": split_name, "n": len(enriched), "overall": overall_all, "overall_non_unlike": overall_nu, "slices": slices}


def write_slice_report(report, out_dir):
    json_path = out_dir / "slice-report.json"
    md_path = out_dir / "slice-report.md"
    json_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf8")

    lines_md = [
        "# Slice Report",
        "",
        f"- Model out: `{report.get('out', '')}`",
        f"- Picked step: `{report.get('picked_step')}` (eligible: `{report.get('picked_eligible')}`, score: `{report.get('picked_score')}`)",
        f"- Config: variant=`{report.get('variant', '')}` numbers=`{report.get('numbers', '')}` calc=`{report.get('calc')}` loop=`{report.get('loop')}`",
        "- Thin thresholds: `< 40` rows (rare: matchup, tag, option), `< 100` rows (core: fighter, cat, rk).",
        "- Note: on `rk:unlike` rows the target is the penalized bad action, so low top-1 agreement indicates avoidance.",
        "",
    ]

    def fmt_conf(cs):
        return "; ".join(f"{c['gold']}->{c['pred']} ({c['count']})" for c in cs) if cs else "-"

    def fmt_row(s):
        ci = s["top1_ci95"]
        b = s["baselines"]
        thin_s = f"THIN (<{s['thin_threshold']})" if s["thin"] else "ok"
        if s["top1"] is not None and ci is not None:
            top1_s = f"{100 * s['top1']:.1f}% [{100 * ci[0]:.1f}, {100 * ci[1]:.1f}]"
            ece_s = f"{s['ece']:.4f}"
            base_s = f"{100 * b['random']['top1']:.1f}% / {100 * b['most_common']['top1']:.1f}% / {100 * b['menu_only']['top1']:.1f}%"
        elif s.get("avoidance") is not None:
            top1_s = f"avoid {100 * s['avoidance']:.1f}% (p={s['unlike_prob']:.3f})"
            ece_s = "-"
            base_s = "- / - / -"
        else:
            top1_s = "-"
            ece_s = "-"
            base_s = "- / - / -"
        return (f"| {s['slice']} | {s['n']} | {thin_s} | "
                f"{top1_s} | "
                f"{100 * s['blunder_rate']:.2f}% | {ece_s} | {100 * s['order_invariance']:.1f}% | "
                f"{base_s} | "
                f"{fmt_conf(s['top3_confusions'])} |")

    for split_key in ("holdout", "val"):
        sp = report.get("splits", {}).get(split_key)
        if not sp:
            continue
        lines_md.append(f"## Split: `{sp['split']}` (n={sp['n']})")
        lines_md.append("")
        ov = sp.get("overall") or {}
        if ov:
            b = ov["baselines"]
            ci = ov["top1_ci95"]
            if ov.get("top1") is not None and ci is not None:
                lines_md.append(
                    f"- Overall (imitation n={ov.get('n_imitation', ov['n'])}, all n={ov['n']}): top-1 **{100 * ov['top1']:.1f}%** "
                    f"(95% CI [{100 * ci[0]:.1f}%, {100 * ci[1]:.1f}%]), "
                    f"blunder **{100 * ov['blunder_rate']:.2f}%**, ECE **{ov['ece']:.4f}**, "
                    f"order-hold **{100 * ov['order_invariance']:.1f}%**."
                )
                lines_md.append(
                    f"- Baselines (top-1 / blunder): random `{100 * b['random']['top1']:.1f}% / {100 * b['random']['blunder_rate']:.2f}%`, "
                    f"most-common `{100 * b['most_common']['top1']:.1f}% / {100 * b['most_common']['blunder_rate']:.2f}%`, "
                    f"menu-only `{100 * b['menu_only']['top1']:.1f}% / {100 * b['menu_only']['blunder_rate']:.2f}%`."
                )
            if ov.get("avoidance") is not None:
                lines_md.append(
                    f"- Unlike avoidance (n={ov.get('n_unlike', 0)}): avoidance **{100 * ov['avoidance']:.1f}%**, "
                    f"mean discouraged prob **{ov['unlike_prob']:.4f}**."
                )
        ov_nu = sp.get("overall_non_unlike") or {}
        if ov_nu:
            ci = ov_nu["top1_ci95"]
            lines_md.append(
                f"- Overall non-unlike (n={ov_nu['n']}): top-1 **{100 * ov_nu['top1']:.1f}%** "
                f"(95% CI [{100 * ci[0]:.1f}%, {100 * ci[1]:.1f}%]), blunder **{100 * ov_nu['blunder_rate']:.2f}%**, "
                f"ECE **{ov_nu['ece']:.4f}**, order-hold **{100 * ov_nu['order_invariance']:.1f}%**."
            )
        lines_md.append("")
        sup = [s for s in sp["slices"] if not s["thin"]]
        thin = [s for s in sp["slices"] if s["thin"]]
        header = [
            "| Slice | n | Support | Top-1 (95% Wilson CI) | Blunder | ECE | Order Hold | Baselines (Rand / Freq / Menu) | Top-3 Confusions |",
            "|---|---:|---|---:|---:|---:|---:|---|---|",
        ]
        lines_md.append(f"### Supported slices — weakest first ({len(sup)})")
        lines_md.append("")
        lines_md.extend(header)
        for s in sup:
            lines_md.append(fmt_row(s))
        lines_md.append("")
        lines_md.append(f"### Thin slices — weakest first ({len(thin)})")
        lines_md.append("")
        lines_md.extend(header)
        for s in thin:
            lines_md.append(fmt_row(s))
        lines_md.append("")

    md_path.write_text("\n".join(lines_md), encoding="utf8")
    sync_to_save_dir("slice-report.json")
    sync_to_save_dir("slice-report.md")


flips_train = read(args.flips, args.limit) if args.flips else []
flips_dev = read(args.flips_dev, args.eval_limit) if args.flips_dev else []
HELD = set(filter(None, args.held_out.split(",")))
SKIP = set(filter(None, args.select_skip.split(",")))
flips_train = [x for x in flips_train if x["family"] not in HELD]
USE_GUARDED = bool(flips_dev or args.steps > 0)


def validate_guarded_startup():
    """Fail fast before training if any guarded score denominator on val/flips_dev is empty, or log vacuous gates."""
    val_actions = [r for r in val if "action" in (r.get("questions") or {})]
    assert len(val_actions) > 0, "guarded score requires >= 1 action row in val (blunder denominator)"
    val_non_unlike = [r for r in val_actions if r.get("rk") != "unlike"]
    assert len(val_non_unlike) > 0, "guarded score requires >= 1 non-unlike action row in val (imitation/weakest3 denominator)"
    val_pos = [r for r in val_actions if r.get("rk") == "pos"]
    assert len(val_pos) > 0, "guarded score requires >= 1 rk='pos' action row in val (val_pos_top1 denominator)"
    val_pairs = [r for r in val_actions if r.get("rk") == "pair"]
    concordance_dropped = (len(val_pairs) == 0)
    tr_dev = [x for x in flips_dev if x["family"] not in HELD and x["family"] not in SKIP]
    if flips_dev:
        assert len(tr_dev) > 0, "flips-dev has 0 non-held, non-skipped pairs"
    fam_counts = collections.Counter(x["family"] for x in tr_dev)
    checked_fams = sorted(f for f, c in fam_counts.items() if c >= 20)
    vacuous = []
    if not tr_dev:
        vacuous.append("gate_flip_pass (no non-held/non-skipped flips_dev pairs)")
    if not checked_fams:
        vacuous.append("gate_family_ruled_out (no non-held/non-skipped flips_dev family with n >= 20)")
    log(event="guarded_startup", val_all=len(val_actions), val_non_unlike=len(val_non_unlike),
        val_pos=len(val_pos), val_pairs=len(val_pairs), concordance_dropped=concordance_dropped,
        flips_dev_active=len(tr_dev), checked_families=len(checked_fams), vacuous_gates=vacuous)
    if concordance_dropped:
        print("[guarded] val has 0 ranking pairs: dropping 0.10 concordance term and renormalizing weights (0.25/0.20/0.20/0.25 over 0.90)", flush=True)
    if vacuous:
        print(f"[guarded] vacuous gates: {', '.join(vacuous)}", flush=True)


if USE_GUARDED and not args.eval_only:
    validate_guarded_startup()


def eval_all(step_num=0, final=False):
    """Evaluate dev splits and compute guarded checkpoint pick terms (or legacy select_kl when neither flips nor --steps)."""
    set_eval_loop()
    if USE_GUARDED:
        fl = eval_flips(flips_dev, "flips_dev") if flips_dev else {}
        res, val_preds = evaluate(val, args.select, list_on=True, return_preds=True)
        # Positive-row stats (same schema as legacy val_pos eval, computed without a redundant forward pass).
        pos_preds = [p for p in val_preds if p["row"].get("rk") == "pos"]
        if pos_preds:
            pn = len(pos_preds)
            cm = sum(p["can_miss"] for p in pos_preds)
            vp_act = {
                "n": pn,
                "top1": round(sum(p["hit"] for p in pos_preds) / pn, 4),
                "kl": round(sum(p["kl"] for p in pos_preds) / pn, 4),
                "short": round(sum(p["blunder"] for p in pos_preds) / pn, 4),
                "teacher_short": round(sum(p["teacher_short"] for p in pos_preds) / pn, 4),
                "miss": round(sum(p["miss"] for p in pos_preds) / max(1, cm), 4),
                "teacher_miss": round(sum(p["teacher_miss"] for p in pos_preds) / max(1, cm), 4),
                "can_miss": cm, "pairs": 0, "concordance": 0.0,
            }
            log(event="eval", split="val_pos", list=True, lean=False, action=vp_act)
            val_pos_top1 = vp_act["top1"]
        else:
            val_pos_top1 = res["action"]["top1"]
        mean = lambda xs: sum(xs) / max(1, len(xs))
        tr = [v for k, v in fl.items() if k not in HELD and k not in SKIP]
        flip_joint_pass = round(mean([v["joint_pass"] for v in tr]), 4) if tr else 0.0
        flip_rel_pass = round(mean([v["rel_pass"] for v in tr]), 4) if tr else 0.0
        checked_fams = {k: v["top_ruled_out"] for k, v in fl.items() if k not in HELD and k not in SKIP and v["n"] >= 20}
        max_fam_ruled_out = round(max(checked_fams.values(), default=0.0), 4)
        failing_families = {k: round(v, 4) for k, v in sorted(checked_fams.items()) if v > 0.08}
        blunder_rate = res["action"]["short"]
        val_top1 = res["action"]["top1"]
        val_kl = res["action"]["kl"]
        has_pairs = res["action"]["pairs"] > 0
        pair_concordance = res["action"]["concordance"] if has_pairs else 0.0
        weakest3_top1, weakest3_slices = compute_weakest3_slices(val_preds)

        vacuous_gates = []
        if not tr:
            vacuous_gates.append("gate_flip_pass")
        if not checked_fams:
            vacuous_gates.append("gate_family_ruled_out")

        gate_blunder = blunder_rate < 0.01
        gate_flip_pass = (flip_joint_pass >= 0.85) if tr else True
        gate_family_ruled_out = (len(failing_families) == 0) if checked_fams else True
        eligible = bool(gate_blunder and gate_flip_pass and gate_family_ruled_out)

        if has_pairs:
            w_blunder, w_flip, w_weakest3, w_pos_top1, w_conc = 0.25, 0.20, 0.20, 0.25, 0.10
        else:
            w_blunder, w_flip, w_weakest3, w_pos_top1, w_conc = 0.25 / 0.90, 0.20 / 0.90, 0.20 / 0.90, 0.25 / 0.90, 0.0

        term_blunder = round(w_blunder * (1.0 - blunder_rate), 4)
        term_flip = round(w_flip * flip_joint_pass, 4)
        term_weakest3 = round(w_weakest3 * weakest3_top1, 4)
        term_pos_top1 = round(w_pos_top1 * val_pos_top1, 4)
        term_concordance = round(w_conc * pair_concordance, 4)
        score = round(w_blunder * (1.0 - blunder_rate) + w_flip * flip_joint_pass + w_weakest3 * weakest3_top1
                      + w_pos_top1 * val_pos_top1 + w_conc * pair_concordance, 4)

        pick_rec = {
            "step": step_num,
            "eligible": eligible,
            "score": score,
            "blunder_rate": blunder_rate,
            "flip_joint_pass": flip_joint_pass,
            "flip_rel_pass": flip_rel_pass,
            "max_family_top_ruled_out": max_fam_ruled_out,
            "failing_families": failing_families,
            "gate_blunder": gate_blunder,
            "gate_flip_pass": gate_flip_pass,
            "gate_family_ruled_out": gate_family_ruled_out,
            "vacuous_gates": vacuous_gates,
            "concordance_dropped": not has_pairs,
            "weakest3_top1": weakest3_top1,
            "weakest3_slices": weakest3_slices,
            "val_pos_top1": val_pos_top1,
            "pair_concordance": pair_concordance,
            "val_top1": val_top1,
            "val_kl": val_kl,
            "val_avoidance": res["action"]["avoidance"],
            "val_unlike_prob": res["action"]["unlike_prob"],
            "term_blunder": term_blunder,
            "term_flip": term_flip,
            "term_weakest3": term_weakest3,
            "term_pos_top1": term_pos_top1,
            "term_concordance": term_concordance,
        }
        res["select_kl"] = round(1.0 - score, 4)
        res["pick"] = pick_rec
        res["val_preds"] = val_preds
        log(event="select_score", S=score, **pick_rec, held_out={k: v for k, v in fl.items() if k in HELD})
        if fact_test:
            evaluate(fact_test, "facts_test", by=lambda r: r["character"])
            if final:
                evaluate(fact_test, "facts_test_by_kind", by=lambda r: r["kind"])
        return res
    full, val_preds = evaluate(val, args.select, list_on=True, return_preds=True)
    if args.names:
        evaluate(val, args.select, list_on=False)
    res = evaluate(val, args.select, list_on=not args.names, lean=True) if args.select_lean else full
    extra = {n: evaluate(rows, n, list_on=not (args.select_lean and args.names), lean=args.select_lean) for n, rows in extra_evals.items()}
    kls = [res["action"]["kl"]] + [extra[n]["action"]["kl"] for n in SELECT_WITH]
    res["select_kl"] = round(sum(kls) / len(kls), 4)  # the --select split and each --select-with file count the same
    if res["action"].get("pairs"):  # round 4: pick by pair concordance on validation (lower is better here)
        res["select_kl"] = round(1 - res["action"]["concordance"], 4)
    res["val_preds"] = val_preds
    if fact_test:
        evaluate(fact_test, "facts_test", by=lambda r: r["character"])
        if final:
            evaluate(fact_test, "facts_test_by_kind", by=lambda r: r["kind"])
    if recall_test:
        evaluate(recall_test, "recall_test", by=lambda r: r["names"]["threats"][0])
    if price_test:
        evaluate(price_test, "price_test", by=lambda r: r["names"]["me"])
    return res


def run_sealed_eval_and_report(val_preds=None, best_ckpt=None):
    """Write slice-report.json/.md; read holdout.jsonl only when --sealed end."""
    set_eval_loop()
    train_freq = compute_train_label_freq(train)
    val_rep = build_slice_report(val, args.select, train_freq, normal_preds=val_preds)
    splits = {"val": val_rep}
    hold_rep = None
    if args.sealed == "end":
        if args.eval_limit:
            sys.exit("--eval-limit would score part of the sealed holdout; the sealed read is all of it, once (P0.3)")
        holdout = read("holdout", sealed_ok=True)
        Path(args.lock + ".used").write_text(json.dumps({**SEALED_LOCK, "read_at": time.strftime("%Y-%m-%dT%H:%M:%S"),
                                                         "out": str(OUT)}, indent=1), encoding="utf8")
        _, holdout_preds = evaluate(holdout, "holdout", list_on=True, return_preds=True)
        hold_rep = build_slice_report(holdout, "holdout", train_freq, normal_preds=holdout_preds)
        splits = {"holdout": hold_rep, "val": val_rep}
        if args.names:
            evaluate(holdout, "holdout", list_on=False)
            evaluate(holdout, "holdout", list_on=False, lean=True)
        if has_runs and args.select != "heldout_runs":
            evaluate(read("heldout_runs"), "heldout_runs")
    report = {
        "out": str(OUT),
        "model": str(args.model),
        "sealed": args.sealed,
        "lock": SEALED_LOCK,
        "variant": args.variant or (getattr(m, "decision_cfg", {}) or {}).get("variant", ""),
        "numbers": args.numbers or (getattr(m, "decision_cfg", {}) or {}).get("numbers", ""),
        "calc": bool(m.calc),
        "loop": {"start": int(m.loop.start), "end": int(m.loop.end), "k": int(LOOP_SERVE_K)} if m.loop is not None else None,
        "picked_step": best_ckpt["step"] if best_ckpt else None,
        "picked_eligible": best_ckpt["eligible"] if best_ckpt else None,
        "picked_score": best_ckpt["score"] if best_ckpt else None,
        "splits": splits,
    }
    write_slice_report(report, OUT)
    extra_sr = {}
    if hold_rep is not None:
        extra_sr.update(
            holdout_top1=hold_rep["overall"].get("top1"), holdout_blunder=hold_rep["overall"].get("blunder_rate"),
            holdout_ece=hold_rep["overall"].get("ece"), holdout_order_invariance=hold_rep["overall"].get("order_invariance"),
            holdout_avoidance=hold_rep["overall"].get("avoidance"),
        )
    log(event="slice_report", sealed=args.sealed, json=str(OUT / "slice-report.json"), md=str(OUT / "slice-report.md"),
        val_top1=val_rep["overall"].get("top1"), val_blunder=val_rep["overall"].get("blunder_rate"),
        val_avoidance=val_rep["overall"].get("avoidance"), **extra_sr)


if args.eval_only:
    er = eval_all(step_num=0, final=True)
    run_sealed_eval_and_report(val_preds=er.get("val_preds"), best_ckpt=er.get("pick"))
    if args.dump_asks:
        asks = [{"id": r["id"], "state": student_state(r, False), "teacher": max(q["target"], key=q["target"].get),
                 "action": {"type": "choice", "instructions": student_text(q["instructions"], True),
                            "criteria": {n: student_text(t, True) for n, t in q["options"].items()}}}
                for r in val for q in [r["questions"]["action"]]]
        Path(args.dump_asks).write_text(json.dumps(asks, ensure_ascii=False), encoding="utf8")
    sync_to_save_dir("log.jsonl")
    sys.exit()

if args.oversample:
    reps = {k: int(v) for k, v in (kv.split("=") for kv in args.oversample.split(","))}
    train = [r for r in train for _ in range(reps.get(r["version"], 1))]
facts = read("train", folder=args.facts) if args.facts and (args.facts_per_step or FACTS_SCHED) else []
steps_per_epoch = math.ceil(len(train) / args.batch)
base_total = max(1, args.steps) if args.steps > 0 else max(1, int(steps_per_epoch * args.epochs))
total = base_total
warm = max(1, args.warmup) if args.warmup > 0 else max(1, int(0.05 * base_total))
lr_schedule = args.lr_schedule or ("cosine" if args.steps > 0 else "linear")
min_lr_ratio = float(args.min_lr_ratio) if lr_schedule == "cosine" else 0.0

decay, no_decay = [], []
head = []  # round 4: the new lookup head learns at --head-lr (Neon's review: at 8e-6 it would barely move)
for n_, p_ in m.named_parameters():
    if n_.split(".")[0] in ("lq", "lk", "lv", "lo") + CALC_HEAD:
        head.append(p_)
    else:
        (no_decay if p_.ndim < 2 else decay).append(p_)
groups = [{"params": decay, "weight_decay": 0.1}, {"params": no_decay, "weight_decay": 0.0}]
if head:
    groups.append({"params": head, "weight_decay": 0.01, "lr": args.head_lr})
opt = torch.optim.AdamW(groups, lr=args.lr, betas=(0.9, 0.98), eps=1e-6, fused=DEV == "cuda")


def lr_factor(s):
    if s < warm:
        return (s + 1) / max(1, warm)
    if lr_schedule == "cosine":
        prog = min(1.0, (s - warm + 1) / max(1, base_total - warm))
        return min_lr_ratio + (1.0 - min_lr_ratio) * 0.5 * (1.0 + math.cos(math.pi * prog))
    return max(0.0, (base_total - s) / max(1, base_total - warm))


sched = torch.optim.lr_scheduler.LambdaLR(opt, lr_factor)
if args.checkpointing:
    try:
        m.encoder.gradient_checkpointing_enable(); log(event="checkpointing", on=True)
    except Exception as e:  # noqa: BLE001
        log(event="checkpointing", on=False, why=str(e)[:200])

RESUME_PATH = (SAVE_DIR or OUT) / "resume.pt"


def save_resume_state(step_, total_, extended_, train_order_, train_pos_, fact_order_, fact_next_,
                      flip_order_, flip_next_, flips_seen_, eval_history_, best_ckpt_, best_legacy_):
    if (OUT / "best").exists():
        sync_to_save_dir("best")
    state = {
        "step": step_, "total": total_, "base_total": base_total, "extended": extended_,
        "model": {k: v.detach().cpu() for k, v in m.state_dict().items()},
        "optimizer": opt.state_dict(),
        "scheduler": sched.state_dict(),
        "py_rng": random.getstate(),
        "loop_rng": loop_rng.getstate(),
        "torch_rng": torch.get_rng_state(),
        "cuda_rng": torch.cuda.get_rng_state_all() if torch.cuda.is_available() else None,
        "train_order": train_order_, "train_pos": train_pos_,
        "fact_order": fact_order_, "fact_next": fact_next_,
        "flip_order": flip_order_, "flip_next": flip_next_, "flips_seen": flips_seen_,
        "eval_history": eval_history_, "best_ckpt": best_ckpt_, "best_legacy": best_legacy_,
    }
    RESUME_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp = RESUME_PATH.with_name(f".{RESUME_PATH.name}.tmp")
    try:
        torch.save(state, str(tmp))
        os.replace(tmp, RESUME_PATH)
    except Exception:
        if tmp.exists():
            tmp.unlink()
        raise
    sync_to_save_dir("log.jsonl")
    log(event="saved_resume", step=step_, total=total_, path=str(RESUME_PATH),
        best_step=best_ckpt_["step"] if best_ckpt_ else None,
        best_score=best_ckpt_["score"] if best_ckpt_ else None)


def resolve_resume_path():
    if not args.resume:
        return None
    if args.resume == "auto":
        return RESUME_PATH if RESUME_PATH.exists() else None
    rp = Path(args.resume)
    if not rp.exists():
        raise FileNotFoundError(f"--resume path not found: {rp}")
    return rp


log(event="start", train=len(train), facts=len(facts), fact_test=len(fact_test), recall_test=len(recall_test), price_test=len(price_test),
    lists={k: len(v) for k, v in sorted(lines.items())}, val=len(val), steps=total, warmup=warm,
    lr_schedule=lr_schedule, min_lr_ratio=min_lr_ratio, facts_schedule=FACTS_SCHED,
    loop={"start": m.loop.start, "end": m.loop.end, "k": LOOP_SERVE_K} if m.loop is not None else None,
    save_dir=str(SAVE_DIR) if SAVE_DIR else "", args=vars(args))

fact_order, fact_next = list(range(len(facts))), 0
random.shuffle(fact_order)
# flips go through a shuffled order too, so every pair is seen once per pass (council final round: sampling with
# replacement left about half the pairs unseen)
flip_order, flip_next = list(range(len(flips_train))), 0
random.shuffle(flip_order)
train_order, train_pos = [], 0
loop_rng = random.Random(args.seed)
m.train(); best_legacy = None; best_ckpt = None; eval_history = []
step = 0; extended = False; t0 = time.time(); run_loss = run_n = 0.0; flips_seen = 0; steps_this_run = 0

resume_file = resolve_resume_path()
if resume_file is not None:
    ckpt = torch.load(str(resume_file), map_location="cpu", weights_only=False)
    m.load_state_dict(ckpt["model"], strict=True)
    opt.load_state_dict(ckpt["optimizer"])
    sched.load_state_dict(ckpt["scheduler"])
    random.setstate(ckpt["py_rng"])
    if ckpt.get("loop_rng") is not None:
        loop_rng.setstate(ckpt["loop_rng"])
    torch.set_rng_state(ckpt["torch_rng"])
    if ckpt.get("cuda_rng") is not None and torch.cuda.is_available() and len(ckpt["cuda_rng"]) == torch.cuda.device_count():
        torch.cuda.set_rng_state_all(ckpt["cuda_rng"])
    step = int(ckpt["step"])
    ckpt_base = int(ckpt.get("base_total", base_total))
    total = max(base_total, int(ckpt["total"]))
    extended = bool(ckpt.get("extended", False)) if ckpt_base == base_total else False
    train_order = list(ckpt.get("train_order") or []); train_pos = int(ckpt.get("train_pos", 0))
    fact_order = list(ckpt.get("fact_order") or fact_order); fact_next = int(ckpt.get("fact_next", 0))
    flip_order = list(ckpt.get("flip_order") or flip_order); flip_next = int(ckpt.get("flip_next", 0))
    flips_seen = int(ckpt.get("flips_seen", 0))
    eval_history = list(ckpt.get("eval_history") or [])
    best_ckpt = ckpt.get("best_ckpt"); best_legacy = ckpt.get("best_legacy")
    # Verify consistency between resume.pt's best_ckpt and best/ on disk.
    best_dir = OUT / "best"
    best_weights_disk = best_dir / "model.safetensors"
    best_meta_path = best_dir / "best_meta.json"
    disk_meta = json.loads(best_meta_path.read_text(encoding="utf8")) if best_meta_path.exists() else None
    if best_ckpt is not None:
        if not best_weights_disk.exists():
            log(event="resume_mismatch", reason="best_missing_on_disk",
                resume_best_step=best_ckpt.get("step"), resume_best_score=best_ckpt.get("score"))
        elif disk_meta is not None and (disk_meta.get("step") != best_ckpt.get("step") or disk_meta.get("score") != best_ckpt.get("score")):
            log(event="resume_mismatch", reason="best_meta_mismatch",
                resume_best_step=best_ckpt.get("step"), resume_best_score=best_ckpt.get("score"),
                disk_best_step=disk_meta.get("step"), disk_best_score=disk_meta.get("score"))
    elif best_weights_disk.exists() and best_legacy is None:
        log(event="resume_mismatch", reason="unexpected_best_on_disk",
            disk_best_step=disk_meta.get("step") if disk_meta else None)
    log(event="resumed", path=str(resume_file), step=step, total=total, extended=extended,
        best_step=best_ckpt["step"] if best_ckpt else None,
        best_score=best_ckpt["score"] if best_ckpt else None)

log(event="flips", train=len(flips_train), dev=len(flips_dev), held_out=sorted(HELD), select_skip=sorted(SKIP),
    per_step=args.flips_per_step)
_info = Path(args.data) / "rebuild-info.json"  # the harness commit the asks were built with
if not _info.exists():
    _info = Path(args.data) / "build-info.json"
log(event="data_version", **(json.loads(_info.read_text(encoding="utf8")) if _info.exists() else {"harness_commit": "unknown"}))

if step == 0:
    init_res = eval_all(step_num=0)
    if init_res.get("pick") is not None:
        eval_history.append(init_res["pick"])

while step < total:
    if train_pos >= len(train_order):
        train_order = list(range(len(train))); random.shuffle(train_order); train_pos = 0
    batch = [train[k] for k in train_order[train_pos:train_pos + args.batch]]
    train_pos += args.batch
    step_k = None
    if m.loop is not None:
        step_k = loop_rng.choice((1, 2, 3))
        m.loop.k = step_k
    n_facts, fact_w = facts_for_step(step)
    its = [it for r in batch for it in items(r, train=True, list_on=random.random() >= args.drop_list,
                                             lean=random.random() < args.drop_text, menu_on=random.random() < args.filtered_share,
                                             price_out=random.random() < args.price_out)]
    for r in random.sample(batch, min(args.price_per_step, len(batch))):
        x = price_row(r, random)
        if x:
            its += items(x, train=True)
    for _ in range(n_facts if facts else 0):
        if fact_next >= len(fact_order):
            random.shuffle(fact_order); fact_next = 0
        its += items(facts[fact_order[fact_next]], train=True, fact_weight=fact_w); fact_next += 1
    for r in random.sample(batch, min(args.recall_per_step, len(batch))):
        x = recall_row(r, lines, random)
        if x:
            its += items(x, train=True, list_on=False)
    if not its:
        continue
    wsum = sum(it[3] for it in its)
    for grp in micro_batches(its):
        lgs = logits_of([g[0] for g in grp])
        loss = sum(w * question_loss(lg, t, b, rec)[0] for (rec, t, b, w, qid), lg in zip(grp, lgs)) / wsum
        loss.backward(); run_loss += loss.item()
    if flips_train and args.flips_per_step:  # each pair's two halves in one forward pass (atomic)
        prs = []
        for _ in range(min(args.flips_per_step, len(flips_train))):
            if flip_next >= len(flip_order):
                random.shuffle(flip_order); flip_next = 0
            prs.append(flips_train[flip_order[flip_next]]); flip_next += 1
        got_ = 0
        for pr in prs:
            recs = flip_recs(pr, True)
            if not recs:
                continue
            fl = args.flip_weight * flip_loss(pr, recs, logits_of(recs)) / len(prs)
            fl.backward(); run_loss += fl.item(); got_ += 1
        flips_seen += got_
    run_n += 1
    torch.nn.utils.clip_grad_norm_(m.parameters(), 1.0)
    opt.step(); sched.step(); opt.zero_grad(set_to_none=True); step += 1; steps_this_run += 1
    if step % 25 == 0 or step % args.eval_every == 0 or step == total:
        lrs = sched.get_last_lr()
        extra_log = {"head_lr": lrs[-1]} if len(lrs) > 2 else {}
        if step_k is not None:
            extra_log["loop_k"] = step_k
        if FACTS_SCHED:
            extra_log["facts_per_step"] = n_facts; extra_log["fact_weight"] = fact_w
        log(event="train", step=step, of=total, loss=round(run_loss / max(1, run_n), 4), lr=lrs[0],
            flips_seen=flips_seen, s_per_step=round((time.time() - t0) / max(1, steps_this_run), 2),
            mem_gb=round(torch.cuda.max_memory_allocated() / 2**30, 1) if DEV == "cuda" else 0, **extra_log)
        run_loss = run_n = 0.0
    if step % args.eval_every == 0 or step == total:
        res = eval_all(step_num=step)
        if USE_GUARDED:
            pk = res["pick"]
            eval_history.append(pk)
            if best_ckpt is None or pick_key(pk) > pick_key(best_ckpt):
                best_ckpt = pk
                save(OUT / "best", meta={"step": step, "score": pk["score"], "eligible": pk["eligible"]})
                log(event="saved", step=step, eligible=pk["eligible"], score=pk["score"],
                    select_kl=res["select_kl"], action_kl=res["action"]["kl"], action_top1=res["action"]["top1"])
        else:
            kl = res["select_kl"]
            if best_legacy is None or kl < best_legacy:
                best_legacy = kl
                save(OUT / "best", meta={"step": step, "select_kl": kl})
                log(event="saved", step=step, select_kl=kl, action_kl=res["action"]["kl"], action_top1=res["action"]["top1"])
        sync_to_save_dir("log.jsonl")
    # One-time extension rule decided at base_total (e.g. step 1200) from the eval log.
    if args.steps > 0 and not extended and step == base_total:
        prev_eval_step = max(1, base_total - args.eval_every)
        should_ext, ext_reason, ext_details = decide_extension(eval_history, prev_eval_step, step, mode=args.extend)
        log(event="extension_decision", extend=should_ext, reason=ext_reason, **ext_details)
        extended = True
        if should_ext:
            total = base_total + args.extend_steps
    if args.save_every > 0 and step % args.save_every == 0 and step < total:
        save_resume_state(step, total, extended, train_order, train_pos, fact_order, fact_next,
                          flip_order, flip_next, flips_seen, eval_history, best_ckpt, best_legacy)

save(OUT / "last")  # fixed-step checkpoint, for comparing variants without checkpoint-picking noise
del opt, sched
if DEV == "cuda":
    torch.cuda.empty_cache()
if USE_GUARDED and best_ckpt is not None:
    if not best_ckpt["eligible"]:
        log(event="checkpoint_pick", step=best_ckpt["step"], eligible=False, score=best_ckpt["score"],
            note="no checkpoint met all gates; picked best score")
    else:
        log(event="checkpoint_pick", step=best_ckpt["step"], eligible=True, score=best_ckpt["score"],
            note="picked best eligible checkpoint")

from safetensors.torch import load_file  # noqa: E402
best_weights = OUT / "best" / "model.safetensors"
if not best_weights.exists():
    save(OUT / "best", meta={"step": best_ckpt["step"], "score": best_ckpt["score"], "eligible": best_ckpt["eligible"]} if best_ckpt else None)
m.load_state_dict(load_file(str(best_weights), device=str(DEV)), strict=True)
set_eval_loop()
log(event="final",
    note="the best checkpoint, scored once on the sealed holdout" if args.sealed == "end" else "the best checkpoint, scored on val (sealed holdout off)",
    picked_step=best_ckpt["step"] if best_ckpt else None)
final_res = eval_all(step_num=best_ckpt["step"] if best_ckpt else step, final=True)
run_sealed_eval_and_report(val_preds=final_res.get("val_preds"), best_ckpt=best_ckpt)
sync_to_save_dir("log.jsonl")
