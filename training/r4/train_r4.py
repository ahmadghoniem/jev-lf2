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
import argparse, json, math, random, re, shutil, sys, time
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
p.add_argument("--eval-every", type=int, default=250, help="optimiser steps between eval checks")
p.add_argument("--weights", default="action=1,if_blocked=0.5,on_landing=0.5,fact=0.5,recall=0.5,price=0.5")
p.add_argument("--hard", type=float, default=0.0)
p.add_argument("--head-lr", type=float, default=2e-4, help="round 4: learning rate of the per-option lookup head")
p.add_argument("--shuffle-keys", type=float, default=0.5, help="chance of shuffling the state's JSON key order")
p.add_argument("--mask", action="store_true", help="never pick a special the bar cannot pay for")
p.add_argument("--eval-only", action="store_true")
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
args = p.parse_args()

sys.path.insert(0, args.model)
from vela3_encoder import DecisionEncoder, Unsupported, CALC_HEAD  # noqa: E402

random.seed(args.seed); torch.manual_seed(args.seed)
OUT = Path(args.out); OUT.mkdir(parents=True, exist_ok=True)
WEIGHTS = {k: float(v) for k, v in (kv.split("=") for kv in args.weights.split(","))}
TAUGHT = set(filter(None, args.taught.split(",")))
LOG = open(OUT / "log.jsonl", "a", encoding="utf8")
assert args.names or not args.drop_list, "--drop-list needs --names: without the list, the name is all that says who the enemy is"


def log(**kw):
    kw["time"] = round(time.time()); print(json.dumps(kw), flush=True); LOG.write(json.dumps(kw) + "\n"); LOG.flush()


def read(name, limit=0, folder=None):
    rows = []
    with open(Path(folder or args.data) / f"{name}.jsonl", encoding="utf8") as f:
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


m = DecisionEncoder.load(args.model, device="cuda" if torch.cuda.is_available() else "cpu", calc=True if args.calc else None)
m.max_len = args.max_len
DEV = m.device


def items(row, train, list_on=True, lean=False, menu_on=False, price_out=False):
    """-> list of (rec, target, blocked, weight, qid) for one ask; options shuffled and state keys shuffled when training."""
    state = student_state(row, list_on)
    if train and random.random() < args.shuffle_keys:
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
        try:
            rec = m.encode(state, {"type": "choice",
                                   "instructions": student_text(q["instructions"], lean) if fight else q["instructions"],
                                   "criteria": {n: student_text(q["options"][n], lean, price_out and qid == "action") if fight else strip_short(q["options"][n]) for n in names},
                                   "calc": q.get("calc")})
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
        out.append((rec, t, b, WEIGHTS[qid] * float(row.get("weight", 1.0)), qid))  # round 4: the row's outcome weight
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
def evaluate(rows, name, list_on=True, by=None, lean=False):
    """Top pick agreement and KL per question; `by` (a row -> group name) adds top-1 per group."""
    m.eval(); stats = {}; groups = {}
    for i in range(0, len(rows), 64):
        its = [(it, r) for r in rows[i:i + 64] for it in items(r, train=False, list_on=list_on, lean=lean)]
        for grp in micro_batches([it for it, _ in its]):
            for (rec, t, b, w, qid), lg in zip(grp, logits_of([g[0] for g in grp])):
                _, lp = question_loss(lg, t, b)
                t = t.to(lp.device); kl = (t * (t.clamp_min(1e-12).log() - lp)).sum().item()
                s = stats.setdefault(qid, {"n": 0, "top1": 0, "kl": 0.0, "short": 0, "teacher_short": 0, "miss": 0, "teacher_miss": 0, "can_miss": 0,
                                           "pairs": 0, "conc": 0})
                if rec.get("pair"):
                    s["pairs"] += 1; s["conc"] += int(lp[rec["pair"][0]].item() > lp[rec["pair"][1]].item())
                s["miss"] += int(rec["miss"][lp.argmax().item()]); s["teacher_miss"] += int(rec["miss"][t.argmax().item()])
                s["can_miss"] += int(any(rec["miss"]))
                hit = int(lp.argmax().item() == t.argmax().item())
                s["n"] += 1; s["top1"] += hit; s["kl"] += kl
                s["short"] += int(rec["short"][lp.argmax().item()]); s["teacher_short"] += int(rec["short"][t.argmax().item()])
                rec["hit"] = hit
        if by:
            for it, r in its:
                g = groups.setdefault(by(r), [0, 0]); g[0] += 1; g[1] += it[0].get("hit", 0)
    res = {q: {"n": s["n"], "top1": round(s["top1"] / s["n"], 4), "kl": round(s["kl"] / s["n"], 4),
               "short": round(s["short"] / s["n"], 4), "teacher_short": round(s["teacher_short"] / s["n"], 4),
               # over the asks that offered a hit that would miss
               "miss": round(s["miss"] / max(1, s["can_miss"]), 4), "teacher_miss": round(s["teacher_miss"] / max(1, s["can_miss"]), 4),
               "can_miss": s["can_miss"], "pairs": s["pairs"], "concordance": round(s["conc"] / max(1, s["pairs"]), 4)} for q, s in stats.items()}
    if by:
        res["by"] = {k: round(v[1] / v[0], 4) for k, v in sorted(groups.items())}
    log(event="eval", split=name, list=list_on, lean=lean, **res); m.train()
    return res


def save(path):
    from safetensors.torch import save_file  # same format vela3_encoder loads (load_file, strict)
    path.mkdir(parents=True, exist_ok=True)
    for f in Path(args.model).iterdir():
        if f.is_file() and f.name != "model.safetensors" and f.suffix in (".py", ".json", ".txt", ".md") or f.name == "LICENSE":
            shutil.copy2(f, path / f.name)
    save_file({k: v.detach().contiguous().cpu() for k, v in m.state_dict().items()}, str(path / "model.safetensors"))
    if args.calc or args.variant:  # round 6: the head and the student copy this model reads, for loading and for play
        cfg = json.loads((path / "config.json").read_text())
        cfg["decision"] = {**cfg["decision"], "calc": bool(args.calc), **({"variant": args.variant} if args.variant else {})}
        (path / "config.json").write_text(json.dumps(cfg, indent=2))


val, holdout = read(args.select), read("holdout")
has_runs = (Path(args.data) / "heldout_runs.jsonl").exists()
extra_evals = {n: read(n) for n in filter(None, args.extra_evals.split(",")) if (Path(args.data) / f"{n}.jsonl").exists()}
SELECT_WITH = list(filter(None, args.select_with.split(",")))
assert all(n in extra_evals for n in SELECT_WITH), f"--select-with {SELECT_WITH}: each has to be a file of --extra-evals"
fact_test = read("test", folder=args.facts) if args.facts else []
train = read("train", args.limit)
for n in filter(None, args.extra.split(",")):
    train += read(n)
lines = list_lines(train + val + holdout)  # every taught fighter's own lines, for the recall rows' answers and distractors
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
    """Per family: pass = the ruled-out options' probability is lower in the bad half by more than 0.05; rel_pass (round 7,
    2026-11-25) = at most half its good-half probability. diag_calc.py showed r6C right on 40/40 ball-overlap pairs with the
    move near zero in both halves, which the 0.05 bar scored as 11/40; rel_pass is what the selection score now uses.
    Each family is also split by whether the flip changes only the state ("state_only") or option/instruction text too
    ("text_also"): a text_also pair can be passed by reading the menu, so the "reads facts" gate uses state_only pairs."""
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
        f = fam.setdefault(pr["family"], [0, 0, 0.0, 0, 0]); f[0] += 1; f[1] += int(drop > 0.05); f[2] += drop
        f[3] += int(bad.argmax().item() in idx); f[4] += int(pb_ <= 0.5 * pg_ and drop > 0)
        kind = "text_also" if any(d.split(".")[0] in ("options", "instructions") for d in pr.get("diff", [])) else "state_only"
        s = split.setdefault(pr["family"], {}).setdefault(kind, [0, 0, 0]); s[0] += 1; s[1] += int(drop > 0.05)
        s[2] += int(bad.argmax().item() in idx)
    res = {k: {"n": v[0], "pass": round(v[1] / v[0], 4), "rel_pass": round(v[4] / v[0], 4), "mean_drop": round(v[2] / v[0], 4),
               "top_ruled_out": round(v[3] / v[0], 4),
               **{kind: f"pass {s[1]}/{s[0]}, top ruled out {s[2]}/{s[0]}" for kind, s in sorted(split.get(k, {}).items())}}
           for k, v in sorted(fam.items())}
    log(event="eval_flips", split=name, **res); m.train()
    return res


flips_train = read(args.flips) if args.flips else []
flips_dev = read(args.flips_dev) if args.flips_dev else []
HELD = set(filter(None, args.held_out.split(",")))
SKIP = set(filter(None, args.select_skip.split(",")))
flips_train = [x for x in flips_train if x["family"] not in HELD]
val_pos = [r for r in read(args.select) if r.get("rk") == "pos"]


def eval_all(final=False):
    """The --select split with and without the list, then the fact school's tests; -> the play form's result."""
    if flips_dev:  # round 4b, written down before the run (revised after Grok's audit): over the trained families,
        # S = 0.4 x (1 - share of bad halves whose top pick is ruled out) + 0.3 x pass rate (ruled-out probability lower by
        # > 0.05) + 0.3 x top-1 on clearly good held-out moves; select_kl = 1 - S; held-out families reported, not scored
        fl = eval_flips(flips_dev, "flips_dev")
        tr = [v for k, v in fl.items() if k not in HELD and k not in SKIP]; mean = lambda xs: sum(xs) / max(1, len(xs))
        vp = evaluate(val_pos, "val_pos", list_on=True)
        s = 0.4 * (1 - mean([v["top_ruled_out"] for v in tr])) + 0.3 * mean([v["rel_pass"] for v in tr]) + 0.3 * vp["action"]["top1"]
        trained = [v["rel_pass"] for v in tr]
        res = evaluate(val, args.select, list_on=True)
        res["select_kl"] = round(1 - s, 4)
        log(event="select_score", S=round(s, 4), trained_pass=round(sum(trained) / max(1, len(trained)), 4),
            val_pos_top1=vp["action"]["top1"], held_out={k: v for k, v in fl.items() if k in HELD})
        if fact_test:
            evaluate(fact_test, "facts_test", by=lambda r: r["character"])
            if final:
                evaluate(fact_test, "facts_test_by_kind", by=lambda r: r["kind"])
        return res
    full = evaluate(val, args.select, list_on=True)
    if args.names:
        evaluate(val, args.select, list_on=False)
    res = evaluate(val, args.select, list_on=not args.names, lean=True) if args.select_lean else full
    extra = {n: evaluate(rows, n, list_on=not (args.select_lean and args.names), lean=args.select_lean) for n, rows in extra_evals.items()}
    kls = [res["action"]["kl"]] + [extra[n]["action"]["kl"] for n in SELECT_WITH]
    res["select_kl"] = round(sum(kls) / len(kls), 4)  # the --select split and each --select-with file count the same
    if res["action"].get("pairs"):  # round 4: pick by pair concordance on validation (lower is better here)
        res["select_kl"] = round(1 - res["action"]["concordance"], 4)
    if fact_test:
        evaluate(fact_test, "facts_test", by=lambda r: r["character"])
        if final:
            evaluate(fact_test, "facts_test_by_kind", by=lambda r: r["kind"])
    if recall_test:
        evaluate(recall_test, "recall_test", by=lambda r: r["names"]["threats"][0])
    if price_test:
        evaluate(price_test, "price_test", by=lambda r: r["names"]["me"])
    return res


if args.eval_only:
    eval_all(final=True)
    evaluate(holdout, "holdout")
    if args.names:
        evaluate(holdout, "holdout", list_on=False)
        evaluate(holdout, "holdout", list_on=False, lean=True)
    if has_runs and args.select != "heldout_runs":
        evaluate(read("heldout_runs"), "heldout_runs")
    if args.dump_asks:
        asks = [{"id": r["id"], "state": student_state(r, False), "teacher": max(q["target"], key=q["target"].get),
                 "action": {"type": "choice", "instructions": student_text(q["instructions"], True),
                            "criteria": {n: student_text(t, True) for n, t in q["options"].items()}}}
                for r in val for q in [r["questions"]["action"]]]
        Path(args.dump_asks).write_text(json.dumps(asks, ensure_ascii=False), encoding="utf8")
    sys.exit()

if args.oversample:
    reps = {k: int(v) for k, v in (kv.split("=") for kv in args.oversample.split(","))}
    train = [r for r in train for _ in range(reps.get(r["version"], 1))]
facts = read("train", folder=args.facts) if args.facts and args.facts_per_step else []
steps_per_epoch = math.ceil(len(train) / args.batch)
total = max(1, int(steps_per_epoch * args.epochs)); warm = max(1, int(0.05 * total))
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
sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: min((s + 1) / warm, max(0.0, (total - s) / max(1, total - warm))))
if args.checkpointing:
    try:
        m.encoder.gradient_checkpointing_enable(); log(event="checkpointing", on=True)
    except Exception as e:  # noqa: BLE001
        log(event="checkpointing", on=False, why=str(e)[:200])
log(event="start", train=len(train), facts=len(facts), fact_test=len(fact_test), recall_test=len(recall_test), price_test=len(price_test),
    lists={k: len(v) for k, v in sorted(lines.items())}, val=len(val), holdout=len(holdout), steps=total, warmup=warm, args=vars(args))

fact_order, fact_next = list(range(len(facts))), 0
random.shuffle(fact_order)
# flips go through a shuffled order too, so every pair is seen once per pass (council final round: sampling with
# replacement left about half the pairs unseen)
flip_order, flip_next = list(range(len(flips_train))), 0
random.shuffle(flip_order)
m.train(); best = None; step = 0; t0 = time.time(); run_loss = run_n = 0.0; flips_seen = 0
log(event="flips", train=len(flips_train), dev=len(flips_dev), held_out=sorted(HELD), select_skip=sorted(SKIP),
    per_step=args.flips_per_step)
_info = Path(args.data) / "rebuild-info.json"  # the harness commit the asks were built with
log(event="data_version", **(json.loads(_info.read_text()) if _info.exists() else {"harness_commit": "unknown"}))
eval_all()
while step < total:
    order = list(range(len(train))); random.shuffle(order)
    for i in range(0, len(order), args.batch):
        if step >= total:
            break
        batch = [train[k] for k in order[i:i + args.batch]]
        its = [it for r in batch for it in items(r, train=True, list_on=random.random() >= args.drop_list,
                                                 lean=random.random() < args.drop_text, menu_on=random.random() < args.filtered_share,
                                                 price_out=random.random() < args.price_out)]
        for r in random.sample(batch, min(args.price_per_step, len(batch))):
            x = price_row(r, random)
            if x:
                its += items(x, train=True)
        for _ in range(args.facts_per_step if facts else 0):
            if fact_next >= len(fact_order):
                random.shuffle(fact_order); fact_next = 0
            its += items(facts[fact_order[fact_next]], train=True); fact_next += 1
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
        opt.step(); sched.step(); opt.zero_grad(set_to_none=True); step += 1
        if step % 25 == 0:
            log(event="train", step=step, of=total, loss=round(run_loss / run_n, 4), lr=sched.get_last_lr()[0], flips_seen=flips_seen,
                s_per_step=round((time.time() - t0) / step, 2),
                mem_gb=round(torch.cuda.max_memory_allocated() / 2**30, 1) if DEV == "cuda" else 0)
            run_loss = run_n = 0.0
        if step % args.eval_every == 0 or step == total:
            res = eval_all(); kl = res["select_kl"]
            if best is None or kl < best:
                best = kl; save(OUT / "best")
                log(event="saved", step=step, select_kl=kl, action_kl=res["action"]["kl"], action_top1=res["action"]["top1"])

save(OUT / "last")  # round 4: the fixed-step checkpoint, for comparing variants without checkpoint-picking noise
from safetensors.torch import load_file  # noqa: E402
m.load_state_dict(load_file(str(OUT / "best" / "model.safetensors"), device=str(DEV)), strict=True)
log(event="final", note="the best checkpoint, scored once on the holdout")
eval_all(final=True)
evaluate(holdout, "holdout")
if args.names:
    evaluate(holdout, "holdout", list_on=False)
    evaluate(holdout, "holdout", list_on=False, lean=True)
if has_runs and args.select != "heldout_runs":
    evaluate(read("heldout_runs"), "heldout_runs")
