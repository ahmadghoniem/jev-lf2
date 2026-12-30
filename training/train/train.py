"""python -I train/train.py --model <dir> --data <dir> --out <dir> [--select val] [--extra ...] [--facts ...] [--eval-only]"""
import argparse, collections, contextlib, json, math, os, random, re, shutil, subprocess, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from exposure import enforce as enforce_exposure, enforce_cycle
from pick_reason import banded_pick_decision, block_top_groups, passes_blunders
import habit_exam
import price_sweep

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
p.add_argument("--skip-fight-rows", action="store_true",
               help="leave the train.jsonl fight rows out of the training batches entirely (they still load for "
                    "the evals that use them); each step then trains Fact School and the can't-work flip pairs only")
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
p.add_argument("--filtered-share", type=float, default=0.0, help="chance a training ask shows the judgement filters' menu")
p.add_argument("--taught", default="Henry,Woody,Davis,Louis,Firen,Freeze,Dennis,Deep,John,Rudolf")
p.add_argument("--facts", default="", help="folder with the fact school's train.jsonl and test.jsonl")
p.add_argument("--facts-per-step", type=int, default=0)
p.add_argument("--seed", type=int, default=0)
p.add_argument("--flips", default="", help="flipped-fact pairs, train file name in --data (flips-train)")
p.add_argument("--flips-dev", default="", help="flipped-fact dev pairs in --data (flips-dev), used to pick the checkpoint")
p.add_argument("--flips-per-step", type=int, default=0)
p.add_argument("--flip-weight", type=float, default=0.5, help="weight of the mean flip loss next to the outcome loss")
p.add_argument("--flip-margin", type=float, default=1.0)
p.add_argument("--held-out", default="", help="flip families never trained, reported apart; each must have dev pairs (E2)")
p.add_argument("--flip-loss", choices=["push_down", "legacy"], default="push_down",
               help="push_down (housekeeping E6 + lf2-reach D4): the ruled-out move falls on the bad half and the "
                    "two-board contrast runs on every pair family (no replacement move is raised); legacy: part 2's margin loss")
p.add_argument("--brier", type=float, default=0.0, help="touch-up (E3): weight of the Brier term on good moments' action probabilities")
p.add_argument("--fact-denominator", choices=["own", "pooled"], default="own",
               help="own (E7): Fact School's loss is its own mean times its weight; pooled: part 2's shared weight sum")
p.add_argument("--keep-evals", action="store_true",
               help="keep each eval's model as eval-<step> (and in --save-dir), so the pick can be redone later")
p.add_argument("--pick", choices=["part2", "probes"], default="part2",
               help="probes: rank trained steps passing the hard-blunder check by mean graded probe score")
p.add_argument("--tie-band", type=float, default=0.0,
               help="inside this probe score band prefer fewer block-top groups, then higher flip-family mean. "
                    "A positive band requires --keep-evals")
p.add_argument("--blunder-files", default="", help="more --data files whose picks count for the hard-blunder gate (val_prior)")
p.add_argument("--clash-probes", default="", help="clash asks with every option verified (checkpoint-pick probes): rows carry `fails`")
p.add_argument("--multifact-probes", default="", help="multi-fact probe asks (checkpoint-pick probes): rows carry `fails`")
p.add_argument("--loop-ks", default="", help="touch-up (E3): K values whose losses are averaged on the same rows each step, "
                                             "e.g. 1,2,3,4 (layers before the block run once); empty: part 2's one random K")
p.add_argument("--variant", default="", help="which student copy the data was built as (calc | said), saved in "
               "the model's config.json decision.variant so play uses the same copy (STUDENT_VARIANT)")
p.add_argument("--select-skip", default="mp_unaffordable_special",
               help="trained flip families left out of the selection score because the old student already passes them "
                    "(mp_unaffordable_special: FxC 36/40)")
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
p.add_argument("--stop-at", type=int, default=0, help="exit after this step's resume save, keeping the schedule (smoke resume test)")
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
from sealed_lock import model_digest, sha256_of, is_sealed as _is_sealed, sealed_ids
SEALED_IDS = sealed_ids(args.data)


def is_sealed(path, holdout):
    return _is_sealed(path, holdout, SEALED_IDS)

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
    if args.loop:
        sys.exit("--loop is refused with --sealed end: the locked model's config sets it (P0.3)")
    _enc = Path(__file__).resolve().parent / "vela3_encoder.py"
    if SEALED_LOCK.get("encoder_sha256") and _enc.exists() and sha256_of(_enc) != SEALED_LOCK["encoder_sha256"]:
        sys.exit(f"{_enc} does not match the lock's encoder_sha256; the sealed read is refused (P0.3)")
    try:
        with open(args.lock + ".used", "x", encoding="utf8") as _f:
            _f.write(json.dumps({**SEALED_LOCK, "started_at": time.strftime("%Y-%m-%dT%H:%M:%S"), "out": str(args.out)}, indent=1))
    except FileExistsError:
        sys.exit(f"{args.lock}.used exists: this lock's sealed read is done (P0.3)")
for _name in [args.select, *filter(None, args.extra.split(",")), *filter(None, args.extra_evals.split(",")),
              args.flips, args.flips_dev]:
    if _name and is_sealed(Path(args.data) / f"{_name}.jsonl", HOLDOUT):
        sys.exit(f"{_name}.jsonl is the sealed holdout (by name, path or content); only --sealed end reads it (P0.3)")
if args.facts and is_sealed(Path(args.facts) / "test.jsonl", HOLDOUT):
    sys.exit(f"{args.facts}/test.jsonl is the sealed holdout; only --sealed end reads it (P0.3)")

TRAINER_DIR = Path(__file__).resolve().parent
sys.path.insert(0, args.model)
sys.path.insert(0, str(TRAINER_DIR))
from vela3_encoder import DecisionEncoder, Unsupported

random.seed(args.seed); torch.manual_seed(args.seed)


class Streams:
    def __init__(self, seed):
        self.s = {n: random.Random(f"{seed}:{n}").getstate() for n in ("fight", "fact", "flip")}

    @contextlib.contextmanager
    def __call__(self, name):
        outer = random.getstate(); random.setstate(self.s[name])
        try:
            yield
        finally:
            self.s[name] = random.getstate(); random.setstate(outer)


STREAM = Streams(args.seed)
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


def sync_to_save_dir(rel_path):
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


FIGHT = {"action", "if_blocked", "on_landing"}


def student_state(row, list_on):
    state, names = row["state"], row.get("names")
    if list_on or not isinstance(state, dict) or not names:
        return state
    out = dict(state)
    threats = []
    for i, t in enumerate(state.get("threats") or []):
        nm = names["threats"][i] if i < len(names["threats"]) else None
        t = dict(t)
        if not list_on and nm in TAUGHT:
            t.pop("special_moves", None)
        threats.append(t)
    if "threats" in state:
        out["threats"] = threats
    return out


LOOP_CFG = parse_loop(args.loop)
m = DecisionEncoder.load(args.model, device="cuda" if torch.cuda.is_available() else "cpu",
                         loop=LOOP_CFG)
m.max_len = args.max_len
DEV = m.device
LOOP_SERVE_K = int(m.loop.k) if m.loop is not None else None
LOOP_KS = tuple(int(x) for x in args.loop_ks.split(",") if x.strip()) or None
assert LOOP_KS is None or m.loop is not None, "--loop-ks needs --loop"


def set_eval_loop():
    if m.loop is not None:
        m.loop.k = LOOP_SERVE_K
        m.loop.multi = None


def set_train_loop():
    if m.loop is None:
        return None
    if LOOP_KS:
        m.loop.multi = LOOP_KS
        return None
    m.loop.multi = None
    m.loop.k = loop_rng.choice((1, 2, 3))
    return m.loop.k


def n_k():
    return len(m.loop.multi) if m.loop is not None and m.loop.multi else 1


def items(row, train, list_on=True, menu_on=False, fact_weight=None, reverse_opts=False, menu_only=False):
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
                                   "instructions": q["instructions"],
                                   "criteria": {n: q["options"][n] for n in names}}, sort_options=not train)
        except Unsupported:
            continue
        t = torch.tensor([q["target"].get(n, 0.0) for n in rec["names"]], dtype=torch.float32)
        b = torch.tensor([n in q["blocked"] and args.mask for n in rec["names"]])
        if b.all() or t[~b].sum() <= 0:
            b = torch.zeros_like(b)
        t = t.masked_fill(b, 0.0); t = t / t.sum()
        rec["short"] = [n in q["blocked"] for n in rec["names"]]
        rec["rk"] = row.get("rk") if fight else None
        if rec["rk"] == "pair":
            if not all(n in rec["names"] for n in row["pair"]):
                continue
            rec["pair"] = (rec["names"].index(row["pair"][0]), rec["names"].index(row["pair"][1]))
        rec["miss"] = [isinstance(q["options"][n], str) and "so this would miss" in q["options"][n] for n in rec["names"]]
        qw = fact_weight if (qid == "fact" and fact_weight is not None) else WEIGHTS[qid]
        out.append((rec, t, b, qw * float(row.get("weight", 1.0)), qid))
    return out


def hidden_of(recs):
    w = max(len(r["ids"]) for r in recs)
    x = torch.full((len(recs), w), m.tok.pad_token_id, dtype=torch.long); msk = torch.zeros_like(x)
    for i, r in enumerate(recs):
        x[i, :len(r["ids"])] = torch.tensor(r["ids"]); msk[i, :len(r["ids"])] = 1
    with torch.autocast("cuda" if DEV == "cuda" else "cpu", dtype=torch.bfloat16, enabled=DEV == "cuda"):
        return m.hidden(x.to(DEV), msk.to(DEV), recs)


def logits_k(recs):
    H = hidden_of(recs); K = H.size(0) // len(recs)
    lg = m._logits(H, recs * K)
    return [lg[i * len(recs):(i + 1) * len(recs)] for i in range(K)], H


def logits_of(recs):
    lgk, _ = logits_k(recs)
    assert len(lgk) == 1, "logits_of is the one-K path (eval); training averages over logits_k"
    return lgk[0]


def batched_logits(units):
    """One logits tensor per rec, for a list of rec-lists (each unit encoded in its own order; a pair's two
    halves stay associated through the returned list). Uses micro_batches, so the padded tokens in one forward
    stay under --token-budget. Each rec's logits depend only on its own masked row, so the eval reads are the
    same as one-at-a-time; batching only merges the forwards. A unit whose recs differ in length may be split
    across forwards -- harmless, since the halves do not interact."""
    flat = [(r, ui, ri) for ui, rs in enumerate(units) for ri, r in enumerate(rs)]
    out = [None] * len(units)
    for grp in micro_batches(flat):
        for (_r, ui, ri), lg in zip(grp, logits_of([g[0] for g in grp])):
            if out[ui] is None:
                out[ui] = [None] * len(units[ui])
            out[ui][ri] = lg
    return out


def micro_batches(its):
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
def evaluate(rows, name, list_on=True, by=None, return_preds=False):
    set_eval_loop()
    m.eval(); stats = {}; groups = {}; preds = []
    for i in range(0, len(rows), 64):
        chunk = rows[i:i + 64]
        its = [(it, idx, r) for idx, r in enumerate(chunk, start=i) for it in items(r, train=False, list_on=list_on)]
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
               "miss": round(s["miss"] / max(1, s["can_miss"]), 4), "teacher_miss": round(s["teacher_miss"] / max(1, s["can_miss"]), 4),
               "can_miss": s["can_miss"], "pairs": s["pairs"], "concordance": round(s["conc"] / max(1, s["pairs"]), 4),
               "unlike_n": s["unlike_n"],
               "avoidance": round(s["avoid"] / s["unlike_n"], 4) if s["unlike_n"] else None,
               "unlike_prob": round(s["unlike_prob"] / s["unlike_n"], 4) if s["unlike_n"] else None}
           for q, s in stats.items()}
    if by:
        res["by"] = {k: round(v[1] / v[0], 4) for k, v in sorted(groups.items())}
    if name == args.select and return_preds:
        counts = collections.Counter(p["pred"] for p in preds)
        n = len(preds)
        # Match the executor's attack category and combine the two approach options.
        totals = {k: counts[k] for k in ("defend", "run_out", "wait")}
        totals["close_in"] = counts["close_in"] + counts["close_distance"]
        totals["attack"] = sum(c for k, c in counts.items()
                               if k in ("punch", "shoot", "jump_attack", "run_attack", "dash_attack")
                               or k.startswith("special_"))
        res["top_pick_share"] = {k: round(v / n, 4) if n else None for k, v in totals.items()}
    log(event="eval", split=name, list=list_on, lean=False, **res); m.train()
    if return_preds:
        preds.sort(key=lambda x: x["row_idx"])
        return res, preds
    return res


def save(path, meta=None):
    from safetensors.torch import save_file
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
        if (TRAINER_DIR / "vela3_encoder.py").exists():
            shutil.copy2(TRAINER_DIR / "vela3_encoder.py", tmp / "vela3_encoder.py")
        save_file({k: v.detach().contiguous().cpu() for k, v in m.state_dict().items()}, str(tmp / "model.safetensors"))
        if args.variant or args.numbers or m.loop is not None:
            cfg = json.loads((tmp / "config.json").read_text(encoding="utf8"))
            dec = {k: v for k, v in cfg.get("decision", {}).items() if k != "head"}
            dec.pop("calc", None)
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


val = read(args.select, args.eval_limit)
has_runs = (Path(args.data) / "heldout_runs.jsonl").exists()
extra_evals = {n: read(n, args.eval_limit) for n in filter(None, args.extra_evals.split(",")) if (Path(args.data) / f"{n}.jsonl").exists()}
SELECT_WITH = list(filter(None, args.select_with.split(",")))
assert all(n in extra_evals for n in SELECT_WITH), f"--select-with {SELECT_WITH}: each has to be a file of --extra-evals"
fact_test = read("test", args.eval_limit, folder=args.facts) if args.facts else []
train = read("train", args.limit)
for n in filter(None, args.extra.split(",")):
    train += read(n)
if args.skip_fight_rows:
    train = []


def flip_recs(pr, shuffle_opts):
    # Pairs whose menus differ across the two boards (the melee_out_of_reach family: the offer adds and drops the
    # movement options run_in/close_in/jump_back/line_up across the reach line) carry `shared_options`, the names
    # both boards share. Both sides are then encoded on those names only, each with its own option text, and the
    # loss terms use them (owner 12-12, council lf2-reach D3; check-data.py enforces the movement-only allowance).
    # Every other pair keeps the exact-set rule: both halves on side A's names.
    names = list(pr["shared_options"] if pr.get("shared_options") else pr["A"]["options"])
    if shuffle_opts:
        random.shuffle(names)
    # Every name must be offered on both boards (a shared list naming an option a side does not offer, or an
    # exact-set pair whose sides differ, is dropped here; check-data.py fails the build on it first).
    if not all(n in pr["A"]["options"] and n in pr["B"]["options"] for n in names):
        return None
    recs = []
    for h in ("A", "B"):
        half = pr[h]
        try:
            recs.append(m.encode(half["state"], {"type": "choice", "instructions": half["instructions"],
                                                 "criteria": {n: half["options"][n] for n in names}},
                                 sort_options=not shuffle_opts))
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
        out[h] = (lg[idx].max() - lg[keep].max(), F.log_softmax(lg[keep], -1))
    bad, good = (out["B"], out["A"]) if pr["bad_side"] == "B" else (out["A"], out["B"])
    return bad, good


def flip_margin_of(pr, recs, lg, as_block=False):
    """How far the ruled-out options sit above the rest on one board (log-sum-exp gap). `as_block`: the same value, but the
    rest moves as one block, every other move by the same amount. The rest used to be held still here, so lowering every
    score at once looked like progress: the scores slid from -2 to -115 and the menu went flat (12-30, F70)."""
    idx = torch.tensor([recs[0]["names"].index(r) for r in pr["ruled_out"]], device=lg.device)
    keep = torch.ones(len(recs[0]["names"]), dtype=torch.bool, device=lg.device); keep[idx] = False
    lg = lg.float()
    rest = torch.logsumexp(lg[keep], -1)
    if as_block:
        rest = rest.detach() + lg[keep].mean() - lg[keep].mean().detach()
    return torch.logsumexp(lg[idx], -1) - rest


def only_ours_differs(pr):
    """Only our own numbers (MP, HP, guard) differ between the boards, so every other move is worth the same on both. Another enemy,
    distance, pose or shot changes the other moves too (12-30; it used to run wherever a pair had no `boards`, two fights included).
    A pair that doesn't list what differs is two different fights (`strike_link` in data-t12)."""
    diff = pr.get("diff") or []
    return all(d.startswith(("state.me.", "options.")) for d in diff) and any(d.startswith("state.me.") for d in diff)


def flip_good_loss(pr, recs, good_lg, bad_margin):
    """Every pair family, the board where the move works: the contrast term's other half (the owner, 12-11, council
    lf2-final-review D20; every family since owner 12-12, council lf2-reach D4). The bad board's margin is fixed
    here; this side's margin rises until it clears it by --flip-margin, so the pair teaches "worse here than there"
    and not "never". A `good_only` pair looks at its own board only: its bad board isn't taught, so chasing it never ends (F70)."""
    if pr.get("good_only"):
        return F.softplus(-flip_margin_of(pr, recs, good_lg))
    return F.softplus(bad_margin.detach() - flip_margin_of(pr, recs, good_lg) + args.flip_margin)


HOLD_WEIGHT = 0.5


def hold_loss(pr, recs, lg, untrained):
    """The board a one-sided pair doesn't teach: the lesson may not leak there. A raised move may not rise above where the
    untrained model had it, a lowered one may not fall below. Without it "the enemy is off camera: close in" became
    "close in" on 35 of 90 other boards; with it 13 (the model that plays today: 5) (12-30, F70)."""
    sign = 1.0 if pr.get("good_only") else -1.0
    return HOLD_WEIGHT * F.relu(sign * (flip_margin_of(pr, recs, lg) - untrained))


def loop_counts():
    """The loop counts of the logits `logits_k` returns now, in its order."""
    if m.loop is None:
        return (1,)
    return tuple(m.loop.multi) if m.loop.multi else (int(m.loop.k),)


@torch.no_grad()
def untrained_margins(pairs):
    """{pair id(): {loop count: margin}} of each one-sided pair's untaught board, asked before the first training step."""
    boards = []
    for pr in pairs:
        recs = flip_recs(pr, False) if pr.get("bad_only") or pr.get("good_only") else None
        if recs:
            bad = 1 if pr["bad_side"] == "B" else 0
            boards.append((recs[bad if pr.get("good_only") else 1 - bad], (pr, recs)))
    out = {}
    for k in ((None,) if m.loop is None else LOOP_KS or (1, 2, 3)):
        if k is not None:
            m.loop.multi = None; m.loop.k = k
        for grp in micro_batches(boards):
            lgk, _ = logits_k([g[0] for g in grp])
            for (_, (pr, recs)), lg in zip(grp, lgk[0]):
                out.setdefault(id(pr), {})[k or 1] = float(flip_margin_of(pr, recs, lg))
    set_eval_loop()
    return out


def flip_loss(pr, recs, lgs):
    if args.flip_loss == "push_down":
        idx = torch.tensor([recs[0]["names"].index(r) for r in pr["ruled_out"]], device=lgs[0].device)
        keep = torch.ones(len(recs[0]["names"]), dtype=torch.bool, device=lgs[0].device); keep[idx] = False
        bad, good = (lgs[1], lgs[0]) if pr["bad_side"] == "B" else (lgs[0], lgs[1])
        bad = bad.float()
        push = F.softplus(flip_margin_of(pr, recs, bad, as_block=True))
        keep_bad = F.log_softmax(bad[keep], -1); keep_good = F.log_softmax(good.float()[keep], -1).detach()
        # "Rate the other moves alike on both boards": with the enemy on the floor it copied how much he wants to block a
        # standing one (F67, 12-28).
        out = push + 0.1 * ((keep_bad - keep_good) ** 2).mean() if only_ours_differs(pr) else push
        # A `bad_only` pair stops here: its good board isn't taught and sinks along, so the contrast would push forever (F70).
        if pr.get("bad_only"):
            return out
        # The bad board's half of the two-board contrast, for every two-sided pair (owner 12-12, council lf2-reach D4):
        # the ruled-out move must sit at least --flip-margin lower here than on the board where it works, so the
        # pair teaches "worse here than there", not "never". The good board's half is flip_good_loss.
        return out + F.softplus(flip_margin_of(pr, recs, bad) - flip_margin_of(pr, recs, good).detach() + args.flip_margin)
    (rb, ob), (rg, og) = flip_parts(pr, recs, lgs)
    mg = args.flip_margin
    return F.softplus(rb - rg + mg) + F.softplus(rb + mg) + 0.1 * ((ob - og) ** 2).mean()


@torch.no_grad()
def eval_flips(rows_, name):
    set_eval_loop()
    m.eval(); fam = {}; split = {}
    pairs = []
    for pr in rows_:
        recs = flip_recs(pr, False)
        if recs:
            pairs.append((pr, recs))
    # One forward per micro-batch of the pairs' recs (the same order the old one-at-a-time loop read them in),
    # so the per-pair numbers and family order are identical; only the batching differs.
    for (pr, recs), lgs in zip(pairs, batched_logits([recs for _pr, recs in pairs])):
        ps = [F.softmax(lg.float(), -1) for lg in lgs]
        idx = [recs[0]["names"].index(r) for r in pr["ruled_out"]]
        pa, pb = ps[0][idx].sum().item(), ps[1][idx].sum().item()
        drop = (pa - pb) if pr["bad_side"] == "B" else (pb - pa)
        bad = ps[1] if pr["bad_side"] == "B" else ps[0]
        pg_, pb_ = (pa, pb) if pr["bad_side"] == "B" else (pb, pa)
        # On a `good_only` pair the move is right on both boards: picking it on the other one is no mistake, and the
        # pair passes when it is rated higher where it is taught.
        good_only = bool(pr.get("good_only"))
        top_bad = 0 if good_only else int(bad.argmax().item() in idx)
        # A `bad_only` pair never trains its other board, so it passes when the lowered moves are not his pick here.
        rel_ok = int(drop > 0) if good_only else int(not top_bad) if pr.get("bad_only") else int(pb_ <= 0.5 * pg_ and drop > 0)
        joint_ok = int(bool(rel_ok) and not top_bad)
        f = fam.setdefault(pr["family"], [0, 0, 0.0, 0, 0, 0, 0.0, 0.0])
        f[0] += 1; f[1] += int(drop > 0.05); f[2] += drop; f[3] += top_bad; f[4] += rel_ok; f[5] += joint_ok
        f[6] += pb_; f[7] += pg_
        kind = "text_also" if any(d.split(".")[0] in ("options", "instructions") for d in pr.get("diff", [])) else "state_only"
        s = split.setdefault(pr["family"], {}).setdefault(kind, [0, 0, 0, 0]); s[0] += 1; s[1] += int(drop > 0.05)
        s[2] += top_bad; s[3] += joint_ok
    res = {k: {"n": v[0], "pass": round(v[1] / v[0], 4), "rel_pass": round(v[4] / v[0], 4),
               "joint_pass": round(v[5] / v[0], 4), "mean_drop": round(v[2] / v[0], 4),
               "top_ruled_out": round(v[3] / v[0], 4),
               "mean_p_ruled_out": round(v[6] / v[0], 4),
               "mean_p_good": round(v[7] / v[0], 4),
               **{kind: f"pass {s[1]}/{s[0]}, top ruled out {s[2]}/{s[0]}" for kind, s in sorted(split.get(k, {}).items())},
               "so_n": split.get(k, {}).get("state_only", [0])[0],
               "so_joint": round(split[k]["state_only"][3] / split[k]["state_only"][0], 4) if split.get(k, {}).get("state_only") else None,
               "so_top_ruled_out": round(split[k]["state_only"][2] / split[k]["state_only"][0], 4) if split.get(k, {}).get("state_only") else None}
           for k, v in sorted(fam.items())}
    log(event="eval_flips", split=name, **res); m.train()
    return res


THIN_THRESHOLDS = {"core": 100, "rare": 40}


def wilson_ci(k, n, z=1.959963984540054):
    if n <= 0:
        return [0.0, 0.0]
    p = k / n
    denom = 1.0 + (z * z) / n
    center = (p + (z * z) / (2.0 * n)) / denom
    half = (z * math.sqrt((p * (1.0 - p) + (z * z) / (4.0 * n)) / n)) / denom
    return [round(max(0.0, center - half), 4), round(min(1.0, center + half), 4)]


def compute_ece(confs, hits, n_bins=10):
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
    return (bool(rec["eligible"]), float(rec["score"]))


def banded_pick(history, band):
    win, tied_steps, _code, _text = banded_pick_decision(history, band)
    return win, tied_steps


def best_meta(rec):
    return {"step": rec["step"], "score": rec["score"], "eligible": rec["eligible"], "gates_passed": bool(rec["eligible"])}


def promote(rec, at_step):
    if rec["step"] == at_step:
        save(OUT / "best", meta=best_meta(rec))
        return
    src = OUT / f"eval-{rec['step']}"
    if not (src / "model.safetensors").exists() and SAVE_DIR is not None:
        src = SAVE_DIR / f"eval-{rec['step']}"
    if not (src / "model.safetensors").exists():
        raise RuntimeError(f"Cannot pick step {rec['step']}: its kept checkpoint is missing ({src})")
    dst, tmp = OUT / "best", OUT / ".best.tmp"
    if tmp.exists():
        shutil.rmtree(tmp)
    shutil.copytree(src, tmp)
    (tmp / "best_meta.json").write_text(json.dumps(best_meta(rec), indent=2), encoding="utf8")
    if dst.exists():
        shutil.rmtree(dst)
    os.replace(tmp, dst)
    sync_to_save_dir("best")


def decide_extension(history, prev_step, cur_step, mode="auto"):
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
    delta_kl = round(lead_prev["val_kl"] - lead_cur["val_kl"], 4)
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
    set_eval_loop()
    m.eval(); out = {}
    for i in range(0, len(rows), 64):
        chunk = rows[i:i + 64]
        its = []
        for idx, r in enumerate(chunk, start=i):
            for it in items(r, train=False, list_on=True, reverse_opts=reverse_opts, menu_only=menu_only):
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
        f"- Config: variant=`{report.get('variant', '')}` numbers=`{report.get('numbers', '')}` loop=`{report.get('loop')}`",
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
_dev_fams = {x["family"] for x in flips_dev}
if HELD - _dev_fams:
    sys.exit(f"--held-out {sorted(HELD - _dev_fams)}: no dev pairs of that family (families: {sorted(_dev_fams)})")
SKIP = set(filter(None, args.select_skip.split(",")))
BLUNDER_FILES = list(filter(None, args.blunder_files.split(",")))


def blunder_sample(rows, most=600):
    """The rows hard_blunders() can count: every one with a transform above its limit or a broken guard, and an even sample of those with
    a special he can't pay for. All 4,221 rows of val_prior took a quarter of the 12-19 run (769 of 3,012 s)."""
    rare, unpaid = [], []
    for r in rows:
        q, me = r["questions"].get("action"), (r.get("state") or {}).get("me") or {}
        if not q:
            continue
        if ("special_transform" in q["options"] and int(str(me.get("hp", "0")).split(" ")[0] or 0) >= 150) or me.get("guard_state") == "broken":
            rare.append(r)
        elif q["blocked"]:
            unpaid.append(r)
    room = max(0, most - len(rare))
    return rare + ([unpaid[i * len(unpaid) // room] for i in range(room)] if len(unpaid) > room else unpaid)


blunder_rows = {n_: blunder_sample(read(n_, args.eval_limit)) for n_ in BLUNDER_FILES}
# Every eval reads a third of val, always the same rows; the final one reads all of it.
val_step = val[::3] if len(val) >= 900 else val
clash_probes = read(args.clash_probes, args.eval_limit) if args.clash_probes else []
habit_rows, habit_base = habit_exam.load(args.data)
multifact_probes = read(args.multifact_probes, args.eval_limit) if args.multifact_probes else []
_ff = Path(args.data) / "flip-families.json"
PLANNED_FAMILIES = ({k for k, v in json.loads(_ff.read_text(encoding="utf8"))["dev"].items() if sum(v.values())}
                    if _ff.exists() else set(_dev_fams)) - HELD
flips_train = [x for x in flips_train if x["family"] not in HELD]
USE_GUARDED = bool(flips_dev or clash_probes or multifact_probes or args.steps > 0 or args.pick == "probes")
if args.pick == "probes" and args.steps > 0 and not (clash_probes and multifact_probes):
    sys.exit("--pick probes needs both --clash-probes and --multifact-probes (build-probes.mjs)")
if args.tie_band > 0 and args.steps > 0 and not (args.keep_evals and args.pick == "probes"):
    sys.exit("--tie-band needs --pick probes and --keep-evals: an earlier checkpoint can become the pick, so each must be kept")


def file_digest(name):
    path = Path(args.data) / name
    return sha256_of(path) if path.exists() else None


RUN_SETTINGS = {k: getattr(args, k) for k in ("steps", "warmup", "batch", "lr", "head_lr", "facts_schedule", "flips_per_step", "flip_weight", "brier",
                                              "seed", "loop", "loop_ks", "blunder_files", "lr_schedule", "min_lr_ratio",
                                              "tie_band", "skip_fight_rows")}
RUN_SETTINGS.update({"clash_probes": file_digest(f"{args.clash_probes}.jsonl") if args.clash_probes else None,
                     "multifact_probes": file_digest(f"{args.multifact_probes}.jsonl") if args.multifact_probes else None,
                     "manifest": file_digest("manifest.json")})


def validate_guarded_startup():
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


def hard_blunders(preds):
    out = {"unpaid_special": [0, 0], "transform_150": [0, 0], "block_broken_guard": [0, 0]}
    for p in preds:
        st = (p["row"].get("state") or {}).get("me") or {}
        hp = int(str(st.get("hp", "0")).split(" ")[0] or 0)
        if p["blocked"]:
            out["unpaid_special"][0] += 1; out["unpaid_special"][1] += int(p["pred"] in p["blocked"])
        if "special_transform" in p["names"] and st.get("name") == "Louis" and hp >= 150:   # Rudolf's has no HP limit
            out["transform_150"][0] += 1; out["transform_150"][1] += int(p["pred"] == "special_transform")
        if "defend" in p["names"] and st.get("guard_state") == "broken":
            out["block_broken_guard"][0] += 1; out["block_broken_guard"][1] += int(p["pred"] == "defend")
    return out


# A paid cancel that works is full credit (the owner, 12-11: paid-cancel dropped; its "wasteful" label rested on our
# own reflex, not the game, training/AGENTS.md "Rules from past misses" 4). A "wasteful" key in old probe files is ignored.
def probe_credit(pred, row):
    # A sampling target can lose its last pass on regrading. Never infer
    # credit from that target or award credit for a missing verdict.
    if "verdicts" in row:
        grade = row["verdicts"].get(pred, {})
        # A pass only because no listed fact touches the move is untested, as in the scenarios (12-15): jumping up in place
        # scored 0.71 on the multi-fact probes that way (12-30).
        if grade.get("reason") == "unaffected_by_facts":
            return None
        return {"pass": 1.0, "fail": 0.0}.get(grade.get("value"))
    if pred in (row.get("fails") or ()):
        return 0.0
    if pred in (row.get("ungraded") or ()):
        return None
    return 1.0


def probe_score(rows_, name):
    if not rows_:
        return None
    _, preds = evaluate(rows_, name, list_on=True, return_preds=True)
    n = len(preds)
    credits = [c for p in preds if (c := probe_credit(p["pred"], p["row"])) is not None]
    bad = credits.count(0.0)
    ungraded = n - len(credits)
    graded_n = len(credits)
    wait_credits = [c for p in preds if (c := probe_credit("wait", p["row"])) is not None]
    res = {"n": n, "graded_n": graded_n, "passed": graded_n - bad, "failed": bad, "ungraded": ungraded,
           "score": round(sum(credits) / graded_n, 4) if graded_n else None,
           "wait_only": round(sum(wait_credits) / len(wait_credits), 4) if wait_credits else None,
           "wait_graded_n": len(wait_credits),
           "fail_rate": round(bad / max(1, n), 4),
           "ungraded_rate": round(ungraded / max(1, n), 4)}
    for tag, key, want in (("held_val", "clash_split", "val"), ("reflex_none", "reflex_kind", "none")):
        sub = [p for p in preds if p["row"].get(key) == want]
        sub_credits = [c for p in sub if (c := probe_credit(p["pred"], p["row"])) is not None]
        res[f"{tag}_score"] = round(sum(sub_credits) / len(sub_credits), 4) if sub_credits else None
        res[f"{tag}_n"] = len(sub)
        res[f"{tag}_graded_n"] = len(sub_credits)
    log(event="probe_score", split=name, **res)
    return res


def probe_pick(step_num, fl, res, val_preds, scenarios=None, habits=None):
    preds = list(val_preds)
    for n_ in BLUNDER_FILES:
        preds += evaluate(blunder_rows[n_], n_, list_on=True, return_preds=True)[1]
    hb = hard_blunders(preds)
    gate_blunder = passes_blunders(hb)
    blunder_support = {t: k for t, (k, _) in hb.items()}
    fams = {k: v for k, v in fl.items() if k not in HELD}
    missing = sorted(PLANNED_FAMILIES - set(fams))
    # Tie-break mean over every planned family with at least 20 dev pairs, text-only
    # families included (Neon, 12-11): joint_pass/top_ruled_out are defined for all
    # pairs, while so_joint covers state-only pairs only.
    supported = {k: v for k, v in fams.items() if k in PLANNED_FAMILIES and (v.get("n") or 0) >= 20}
    failing = {k: {"joint_pass": v["joint_pass"], "top_ruled_out": v["top_ruled_out"]} for k, v in supported.items()
               if v["joint_pass"] < 0.70 or v["top_ruled_out"] > 0.08}
    # The exact family sets the pick reads: the planned families with a supported dev family count (the tie-break
    # mean) and the planned families left out of it (too few dev pairs, or missing a dev face entirely).
    supported_families = sorted(supported)
    excluded_families = sorted(PLANNED_FAMILIES - set(supported))
    fam_mean = round(sum(v["joint_pass"] for v in supported.values()) / max(1, len(supported)), 4) if supported else None
    gate_flips = not missing and not failing and (fam_mean is None or fam_mean >= 0.85)
    clash = probe_score(clash_probes, "clash_probes"); multi = probe_score(multifact_probes, "multifact_probes")
    pos = [p for p in val_preds if p["row"].get("rk") == "pos"]
    val_pos_top1 = round(sum(p["hit"] for p in pos) / max(1, len(pos)), 4)
    probe_suites = [(nm, s) for nm, s in (("clash", clash), ("multifact", multi)) if s is not None]
    failing_probes = {nm: {"graded_n": s.get("graded_n"), "ungraded_rate": s.get("ungraded_rate")}
                      for nm, s in probe_suites
                      if s.get("score") is None or s.get("graded_n") == 0}
    gate_probes = len(failing_probes) == 0
    scores = [s["score"] for _, s in probe_suites if s.get("score") is not None]
    score = round(sum(scores) / len(probe_suites), 4) if probe_suites else val_pos_top1
    eligible = step_num > 0 and gate_probes and gate_blunder
    rec = {"step": step_num, "eligible": eligible, "score": score, "probe_mean": score if gate_probes else None,
           "block_top_groups": block_top_groups((scenarios or {}).get("groups")),
           "habit_score": habit_exam.score(habits) if habits else None,
           "val_pos_top1": val_pos_top1,
           "clash": clash, "multifact": multi,
           "score_from": "probes" if probe_suites else "val_pos (no probe files: vacuous)",
           "hard_blunders": {t: f"{b}/{k}" for t, (k, b) in hb.items()}, "blunder_support": blunder_support,
           "blunder_support_short": [t for t, k in blunder_support.items() if k < 300],
           "gate_blunder": gate_blunder, "gate_flips": gate_flips, "gate_probes": gate_probes,
           "failing_probes": failing_probes, "missing_families": missing, "failing_families": failing,
           "unsupported_families": sorted(set(fams) - set(supported)),
           "supported_families": supported_families, "excluded_families": excluded_families,
           "family_mean": fam_mean,
           "val_top1": res["action"]["top1"], "val_kl": res["action"]["kl"]}
    log(event="select_score", S=rec["score"], **rec)
    return rec


def report_scenarios(step_num):
    """Scenario eval suite report (owner 12-11): at every eval and at the end, per group, the boards,
    the pick rate of options that work, fail and are ungraded, the top picks, and the same for step 0.
    The number of groups led by defend breaks ties in the probe pick."""
    from safetensors.torch import load_file as _load_file
    scen_path = Path(args.data) / "scenarios.jsonl"
    if not scen_path.exists():
        log(event="scenarios", step=step_num, error="scenarios.jsonl missing")
        print(f"[scenarios] step {step_num}: scenarios.jsonl missing in {args.data}", flush=True)
        return None
    rows = [json.loads(l) for l in scen_path.read_text(encoding="utf8").splitlines() if l.strip()]

    def score_with_current_weights():
        set_eval_loop()
        m.eval()
        out = {}
        try:
            with torch.no_grad():
                # One rec per board (the board is the unit), encoded together but each read on its own logits.
                # Skipped boards (no action item) stay None; the order is file order, so the top-pick counts and
                # the reported per-board prediction are the same as the old one-at-a-time loop.
                board_rows, board_recs = [], []
                for r in rows:
                    its = [it for it in items(r, train=False, list_on=True) if it[4] == "action"]
                    if not its:
                        out[r["id"]] = None
                        continue
                    board_rows.append(r); board_recs.append(its[0][0])
                for r, rec, lgs in zip(board_rows, board_recs, batched_logits([[rec] for rec in board_recs])):
                    pred = rec["names"][int(lgs[0].float().argmax().item())]
                    grade = (r.get("grades") or {}).get(pred, {})
                    # A pick the group's facts never touch is "untested", not "works" (the owner, 12-15: "yes i'd want
                    # that", on scoring each group only on the moves it tests; F16: always picking wait scored 60%).
                    value = "untested" if grade.get("reason") == "unaffected_by_facts" else grade.get("value")
                    out[r["id"]] = (pred, value)
        finally:
            m.train()
        return out

    def summarize(preds):
        by_group, skipped = {}, 0
        for r in rows:
            got = preds.get(r["id"])
            if got is None:
                skipped += 1
                continue
            pred, grade = got
            g = by_group.setdefault(r["group"], {"boards": 0, "works": 0, "fails": 0, "untested": 0, "ungraded": 0,
                                                   "top": collections.Counter()})
            g["boards"] += 1
            g["top"][pred] += 1
            g[grade if grade in ("works", "fails", "untested") else "ungraded"] += 1
        summary = {}
        for group, g in sorted(by_group.items()):
            n = g["boards"]
            summary[group] = {"boards": n,
                              "works_rate": round(g["works"] / n, 4) if n else None,
                              "fails_rate": round(g["fails"] / n, 4) if n else None,
                              "untested_rate": round(g["untested"] / n, 4) if n else None,
                              "ungraded_rate": round(g["ungraded"] / n, 4) if n else None,
                              "top_picks": [[p, c] for p, c in g["top"].most_common(3)]}
        return summary, skipped

    current = score_with_current_weights()
    groups, skipped = summarize(current)
    # Step 0 is computed once and kept on the function (chair 12-11): no disk reload or re-eval
    # on later steps. The per-row logits_of protocol stays single-item (the frozen test pins it).
    cache = getattr(report_scenarios, "_step0", None)
    if step_num == 0:
        step0, step0_note = groups, "current weights are step 0"
        report_scenarios._step0 = {"groups": groups, "note": step0_note}
    elif isinstance(cache, dict) and cache.get("groups") is not None:
        step0, step0_note = cache["groups"], cache.get("note", "kept step-0 summary")
    else:
        eval0 = OUT / "eval-0" / "model.safetensors"
        if not eval0.exists() and SAVE_DIR is not None:
            eval0 = SAVE_DIR / "eval-0" / "model.safetensors"
        if eval0.exists():
            saved = {k: v.detach().cpu() for k, v in m.state_dict().items()}
            m.load_state_dict(_load_file(str(eval0), device=str(DEV)), strict=False)
            step0, _ = summarize(score_with_current_weights())
            m.load_state_dict(saved, strict=False)
            step0_note = "eval-0 weights"
            report_scenarios._step0 = {"groups": step0, "note": step0_note}
        else:
            step0, step0_note = None, "no eval-0 checkpoint kept"
    log(event="scenarios", step=step_num, groups=groups, step0=step0, step0_note=step0_note, skipped=skipped)
    for group, g in sorted(groups.items()):
        s0 = (step0 or {}).get(group, {})
        print(f"[scenarios] step {step_num} {group} n={g['boards']} "
              f"works={g['works_rate']} fails={g['fails_rate']} untested={g['untested_rate']} ungraded={g['ungraded_rate']} "
              f"top={g['top_picks']} | step0 n={s0.get('boards')} works={s0.get('works_rate')} "
              f"top={s0.get('top_picks')}", flush=True)
    return {"groups": groups, "step0": step0}


@torch.no_grad()
def report_habits(step_num):
    """Asks the habit exam (habit_exam.py) and logs every habit's mistakes. None without the file."""
    if not habit_rows:
        return None
    set_eval_loop()
    was = m.training; m.eval()
    picks = []
    for i in range(0, len(habit_rows), 16):
        recs = []
        for r in habit_rows[i:i + 16]:
            q = r["questions"]["action"]
            recs.append(m.encode(r["state"], {"type": "choice", "instructions": q["instructions"], "criteria": q["options"]}))
        picks += [rec["names"][int(lg.float().argmax().item())] for rec, lg in zip(recs, logits_of(recs))]
    m.train(was)
    cells = habit_exam.tally(habit_rows, picks)
    log(event="habit_exam", step=step_num, score=habit_exam.score(cells), base=habit_exam.score(habit_base) if habit_base else None,
        cells=cells, worse=habit_exam.worse(cells, habit_base), picks=dict(collections.Counter(picks).most_common(15)))   # one move everywhere: a new habit
    print(f"[habits] step {step_num} score {habit_exam.score(cells)}: " + ", ".join(
        f"{h} " + "/".join(f"{100 * b / n:.0f}%" if n else "-" for b, n in (c[s] for s in habit_exam.SIDES)) for h, c in sorted(cells.items())), flush=True)
    return cells


@torch.no_grad()
def report_prices(step_num):
    """Logs the price graph of this step (price_sweep.py) and says whether the run should stop here."""
    points = {}
    set_eval_loop()
    was = m.training; m.eval()
    recs = [(move, v, m.encode(state, {"type": "choice", "instructions": q["instructions"], "criteria": q["options"]}))
            for move, v, state, q in price_sweep.questions(val)]
    for i in range(0, len(recs), 16):
        part = recs[i:i + 16]
        for (move, v, rec), lg in zip(part, logits_of([r for _, _, r in part])):
            points.setdefault(move, []).append((v, F.softmax(lg.float(), -1)[rec["names"].index(move)].item()))
    m.train(was)
    curves = {move: price_sweep.curve(p) for move, p in points.items()}
    faults = {move: price_sweep.wrong(move, c) for move, c in curves.items()}
    log(event="price_graph", step=step_num, curves=curves, faults=faults)
    print(f"[prices] step {step_num} " + ", ".join(f"{k[8:]}: {v or 'ok'}" for k, v in faults.items()), flush=True)
    return price_sweep.stop(step_num, faults)


def eval_all(step_num=0, final=False, recorded_pick=None):
    # Reports that pick nothing: at the start, at step 200 and at the end. They took 272 s of the 12-19 run at every eval.
    full = step_num == 0 or final or step_num == price_sweep.STOP_STEP
    scenarios = report_scenarios(step_num) if full else None
    set_eval_loop()
    if recorded_pick is not None:
        if flips_dev:
            eval_flips(flips_dev, "flips_dev")
        pick = dict(recorded_pick)
        log(event="select_score", S=pick["score"], **pick)
        res, val_preds = evaluate(val, args.select, list_on=True, return_preds=True)
        res["pick"] = pick; res["val_preds"] = val_preds
        if fact_test:
            evaluate(fact_test, "facts_test", by=lambda r: r["character"])
            if final:
                evaluate(fact_test, "facts_test_by_kind", by=lambda r: r["kind"])
        return res
    if USE_GUARDED and args.pick == "probes":
        fl = eval_flips(flips_dev, "flips_dev") if flips_dev else {}
        res, val_preds = evaluate(val_step, args.select, list_on=True, return_preds=True)
        habits = report_habits(step_num)
        rec = probe_pick(step_num, fl, res, val_preds, scenarios, habits)
        res["habits"] = habits
        res["select_kl"] = round(1.0 - rec["score"], 4); res["pick"] = rec; res["val_preds"] = val_preds
        if fact_test and full:
            evaluate(fact_test, "facts_test", by=lambda r: r["character"])
            if final:
                evaluate(fact_test, "facts_test_by_kind", by=lambda r: r["kind"])
        return res
    if USE_GUARDED:
        fl = eval_flips(flips_dev, "flips_dev") if flips_dev else {}
        res, val_preds = evaluate(val, args.select, list_on=True, return_preds=True)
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
    res, val_preds = evaluate(val, args.select, list_on=True, return_preds=True)
    extra = {n: evaluate(rows, n, list_on=True) for n, rows in extra_evals.items()}
    kls = [res["action"]["kl"]] + [extra[n]["action"]["kl"] for n in SELECT_WITH]
    res["select_kl"] = round(sum(kls) / len(kls), 4)
    if res["action"].get("pairs"):
        res["select_kl"] = round(1 - res["action"]["concordance"], 4)
    res["val_preds"] = val_preds
    if fact_test:
        evaluate(fact_test, "facts_test", by=lambda r: r["character"])
        if final:
            evaluate(fact_test, "facts_test_by_kind", by=lambda r: r["kind"])
    return res


def run_sealed_eval_and_report(val_preds=None, best_ckpt=None):
    set_eval_loop()
    train_freq = compute_train_label_freq(train)
    val_rep = build_slice_report(val, args.select, train_freq, normal_preds=val_preds)
    splits = {"val": val_rep}
    hold_rep = None
    if args.sealed == "end":
        if args.eval_limit:
            sys.exit("--eval-limit would score part of the sealed holdout; the sealed read is all of it, once (P0.3)")
        holdout = read("holdout", sealed_ok=True)
        _, holdout_preds = evaluate(holdout, "holdout", list_on=True, return_preds=True)
        hold_rep = build_slice_report(holdout, "holdout", train_freq, normal_preds=holdout_preds)
        splits = {"holdout": hold_rep, "val": val_rep}
        if has_runs and args.select != "heldout_runs":
            evaluate(read("heldout_runs"), "heldout_runs")
    report = {
        "out": str(OUT),
        "model": str(args.model),
        "sealed": args.sealed,
        "lock": SEALED_LOCK,
        "variant": args.variant or (getattr(m, "decision_cfg", {}) or {}).get("variant", ""),
        "numbers": args.numbers or (getattr(m, "decision_cfg", {}) or {}).get("numbers", ""),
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
                 "action": {"type": "choice", "instructions": q["instructions"], "criteria": dict(q["options"])}}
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
head = []
for n_, p_ in m.named_parameters():
    if n_.split(".")[0] in ("lq", "lk", "lv", "lo"):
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
    except Exception as e:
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
        "py_rng": random.getstate(), "streams": STREAM.s,
        "loop_rng": loop_rng.getstate(),
        "torch_rng": torch.get_rng_state(),
        "cuda_rng": torch.cuda.get_rng_state_all() if torch.cuda.is_available() else None,
        "train_order": train_order_, "train_pos": train_pos_,
        "fact_order": fact_order_, "fact_next": fact_next_,
        "flip_order": flip_order_, "flip_next": flip_next_, "flips_seen": flips_seen_,
        "eval_history": eval_history_, "best_ckpt": best_ckpt_, "best_legacy": best_legacy_,
        "best_sha256": sha256_of(OUT / "best" / "model.safetensors") if best_ckpt_ else None,
        "selection_settings": {"pick": args.pick, "guarded": USE_GUARDED},
        "run_settings": RUN_SETTINGS,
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


def validate_resume_selection(ckpt, log_path):
    current = {"pick": args.pick, "guarded": USE_GUARDED}
    saved = ckpt.get("selection_settings")
    if isinstance(saved, dict) and saved.get("pick") == "touchup":
        saved = {**saved, "pick": "probes"}  # renamed 12-10; old resume dirs still use the old name
    if (not isinstance(saved, dict) or saved.get("pick") not in ("probes", "part2")
            or type(saved.get("guarded")) is not bool):
        raise RuntimeError("Cannot resume: invalid or incomplete saved selection settings; start a fresh run")
    if saved.get("head_gate_required"):
        raise RuntimeError("Cannot resume a head run: the head was removed on 2026-12-05; start a fresh run")
    mismatches = [f"{key}: saved={saved[key]!r}, current={current[key]!r}" for key in current if saved[key] != current[key]]
    if mismatches:
        raise RuntimeError("Cannot resume: selection settings differ (" + "; ".join(mismatches) + ")")


def resolve_resume_path():
    if not args.resume:
        return None
    if args.resume == "auto":
        return RESUME_PATH if RESUME_PATH.exists() else None
    rp = Path(args.resume)
    if not rp.exists():
        raise FileNotFoundError(f"--resume path not found: {rp}")
    return rp


log(event="start", train=len(train), facts=len(facts), fact_test=len(fact_test),
    val=len(val), steps=total, warmup=warm,
    lr_schedule=lr_schedule, min_lr_ratio=min_lr_ratio, facts_schedule=FACTS_SCHED,
    loop={"start": m.loop.start, "end": m.loop.end, "k": LOOP_SERVE_K} if m.loop is not None else None,
    save_dir=str(SAVE_DIR) if SAVE_DIR else "", args=vars(args))

fact_order, fact_next = list(range(len(facts))), 0
with STREAM("fact"):
    random.shuffle(fact_order)
flip_order, flip_next = list(range(len(flips_train))), 0
with STREAM("flip"):
    random.shuffle(flip_order)
train_order, train_pos = [], 0
loop_rng = random.Random(args.seed)
m.train(); best_legacy = None; best_ckpt = None; eval_history = []
step = 0; extended = False; t0 = time.time(); run_loss = run_n = 0.0; flips_seen = 0; steps_this_run = 0; menu_seen = [0.0, 0.0, 0]
parts = {"action": 0.0, "brier": 0.0, "fact": 0.0, "flip": 0.0}

# Before a resume loads the trained weights: the held boards keep the untrained model's level.
m.eval(); t_held = time.time()
HELD_AT = untrained_margins(flips_train) if flips_train and args.flips_per_step and args.flip_loss == "push_down" else {}
m.train(); log(event="held_boards", n=len(HELD_AT), s=round(time.time() - t_held))

resume_file = resolve_resume_path()
if resume_file is not None:
    ckpt = torch.load(str(resume_file), map_location="cpu", weights_only=False)
    validate_resume_selection(ckpt, OUT / "log.jsonl")
    saved_run = ckpt.get("run_settings")
    if saved_run is not None and saved_run != RUN_SETTINGS:
        diff = {k: (saved_run.get(k), RUN_SETTINGS.get(k)) for k in set(saved_run) | set(RUN_SETTINGS) if saved_run.get(k) != RUN_SETTINGS.get(k)}
        sys.exit(f"Cannot resume: run settings or data differ from the saved run (saved, current): {diff}")
    m.load_state_dict(ckpt["model"], strict=True)
    opt.load_state_dict(ckpt["optimizer"])
    sched.load_state_dict(ckpt["scheduler"])
    random.setstate(ckpt["py_rng"])
    if ckpt.get("streams"):
        STREAM.s = {k: v for k, v in ckpt["streams"].items() if k in STREAM.s}
    if ckpt.get("loop_rng") is not None:
        loop_rng.setstate(ckpt["loop_rng"])
    torch.set_rng_state(ckpt["torch_rng"])
    if ckpt.get("cuda_rng") is not None and torch.cuda.is_available() and len(ckpt["cuda_rng"]) == torch.cuda.device_count():
        torch.cuda.set_rng_state_all(ckpt["cuda_rng"])
    step = int(ckpt["step"])
    ckpt_base = int(ckpt.get("base_total", base_total))
    total = int(ckpt["total"])
    extended = bool(ckpt.get("extended", False)) if ckpt_base == base_total else False
    train_order = list(ckpt.get("train_order") or []); train_pos = int(ckpt.get("train_pos", 0))
    fact_order = list(ckpt.get("fact_order") or fact_order); fact_next = int(ckpt.get("fact_next", 0))
    flip_order = list(ckpt.get("flip_order") or flip_order); flip_next = int(ckpt.get("flip_next", 0))
    flips_seen = int(ckpt.get("flips_seen", 0))
    eval_history = list(ckpt.get("eval_history") or [])
    best_ckpt = ckpt.get("best_ckpt"); best_legacy = ckpt.get("best_legacy")
    best_dir = OUT / "best"
    best_weights_disk = best_dir / "model.safetensors"
    best_meta_path = best_dir / "best_meta.json"
    disk_meta = json.loads(best_meta_path.read_text(encoding="utf8")) if best_meta_path.exists() else None
    if best_ckpt is not None:
        if not best_weights_disk.exists():
            raise RuntimeError(f"Cannot resume: selected best checkpoint weights are missing: {best_weights_disk}")
        if disk_meta is None:
            raise RuntimeError(f"Cannot resume: selected best checkpoint metadata is missing: {best_meta_path}")
        if (disk_meta.get("step") != best_ckpt.get("step") or disk_meta.get("score") != best_ckpt.get("score")
                or disk_meta.get("eligible") != best_ckpt.get("eligible")):
            raise RuntimeError(f"Cannot resume: best checkpoint metadata does not match resume pick: {best_meta_path}")
        if ckpt.get("best_sha256") and sha256_of(best_weights_disk) != ckpt["best_sha256"]:
            raise RuntimeError(f"Cannot resume: best checkpoint weights do not match resume pick: {best_weights_disk}")
    elif best_weights_disk.exists() and best_legacy is None:
        log(event="resume_mismatch", reason="unexpected_best_on_disk",
            disk_best_step=disk_meta.get("step") if disk_meta else None)
    log(event="resumed", path=str(resume_file), step=step, total=total, extended=extended,
        best_step=best_ckpt["step"] if best_ckpt else None,
        best_score=best_ckpt["score"] if best_ckpt else None)

try:
    planned_total = total
    if args.steps > 0 and args.extend == "auto" and not extended:
        planned_total = max(planned_total, base_total + args.extend_steps)
    if train:
        enforce_exposure(train, planned_total, args.batch)
    # Facts and pairs count too, over every planned step including a possible extension (D12).
    fact_draws = sum(facts_for_step(s)[0] for s in range(planned_total)) if facts else 0
    flip_draws = planned_total * min(args.flips_per_step, len(flips_train)) if flips_train else 0
    log(event="exposure", fight_rows=len(train), fact_rows=len(facts), flip_rows=len(flips_train),
        steps=planned_total, fact_draws=fact_draws, flip_draws=flip_draws,
        fact_max=enforce_cycle("Fact School", facts, fact_draws),
        # A pair is its family plus its moment: one game moment can carry different lessons in different families
        # (lf2-worker-review, Seat A: the bare id counted three families' pairs as one row shown 9 times).
        flip_max=enforce_cycle("flip pair", [{"id": f'{p.get("family")}:{p["id"]}'} for p in flips_train], flip_draws))
except ValueError as error:
    sys.exit(str(error))

log(event="flips", train=len(flips_train), dev=len(flips_dev), held_out=sorted(HELD), select_skip=sorted(SKIP),
    per_step=args.flips_per_step, planned_families=sorted(PLANNED_FAMILIES),
    planned_without_dev=sorted(PLANNED_FAMILIES - set(_dev_fams)),
    dev_families=sorted(_dev_fams))
_manifest = Path(args.data) / "manifest.json"
_info = dict(json.loads(_manifest.read_text(encoding="utf8"))) if _manifest.exists() else {}
try:
    _head = subprocess.run(["git", "-C", str(Path(__file__).resolve().parents[2]), "rev-parse", "HEAD"],
                           capture_output=True, text=True, timeout=30).stdout.strip()
except Exception:
    _head = ""
if _head:
    _info.setdefault("harness_head", _head)
log(event="data_version", **(_info if _info else {"harness_commit": "unknown"}))

if step == 0:
    init_res = eval_all(step_num=0)
    report_prices(0)
    if init_res.get("pick") is not None:
        eval_history.append(init_res["pick"])
    if args.keep_evals:
        # Keep the reference for scenario comparisons after resume.
        save(OUT / "eval-0", meta={"step": 0})

while step < total:
    if train_pos >= len(train_order):
        train_order = list(range(len(train))); train_pos = 0
        with STREAM("fight"):
            random.shuffle(train_order)
    batch = [train[k] for k in train_order[train_pos:train_pos + args.batch]]
    train_pos += args.batch
    step_k = set_train_loop()
    n_facts, fact_w = facts_for_step(step)
    with STREAM("fight"):
        its = [it for r in batch for it in items(r, train=True, menu_on=random.random() < args.filtered_share)]
    with STREAM("fact"):
        for _ in range(n_facts if facts else 0):
            if fact_next >= len(fact_order):
                random.shuffle(fact_order); fact_next = 0
            its += items(facts[fact_order[fact_next]], train=True, fact_weight=fact_w); fact_next += 1
    if not its:
        continue
    own = args.fact_denominator == "own"
    w_fight = sum(it[3] for it in its if not (own and it[4] == "fact")) or 1.0
    n_fact = sum(1 for it in its if it[4] == "fact") or 1
    # parts and the loss are logged over the same interval: both accumulate over the steps since the last log and
    # are averaged by run_n at the log (line ~1809), so the parts no longer describe only the last step.
    step_parts = {"action": 0.0, "brier": 0.0, "fact": 0.0, "flip": 0.0}
    for grp in micro_batches(its):
        lgk, _ = logits_k([g[0] for g in grp])
        loss = 0.0
        for lgs in lgk:
            for (rec, t, b, w, qid), lg in zip(grp, lgs):
                ql, lp = question_loss(lg, t, b, rec)
                if own and qid == "fact":
                    loss = loss + w * ql / n_fact; step_parts["fact"] += (w * ql / n_fact).item() / len(lgk)
                    continue
                loss = loss + w * ql / w_fight; step_parts["action"] += (w * ql / w_fight).item() / len(lgk)
                if args.brier and rec.get("rk") == "pos":
                    br = args.brier * w * ((lp.exp() - t.to(lp.device)) ** 2).sum() / w_fight
                    loss = loss + br; step_parts["brier"] += br.item() / len(lgk)
        loss = loss / len(lgk)
        loss.backward(); run_loss += loss.item()
    if flips_train and args.flips_per_step:
        prs = []
        with STREAM("flip"):
            for _ in range(min(args.flips_per_step, len(flips_train))):
                if flip_next >= len(flip_order):
                    random.shuffle(flip_order); flip_next = 0
                prs.append(flips_train[flip_order[flip_next]]); flip_next += 1
            pr_recs = [flip_recs(pr, True) for pr in prs]
        got_ = 0
        live = [(pr, recs) for pr, recs in zip(prs, pr_recs) if recs]
        if args.flip_loss == "push_down":
            bad_i = [1 if pr["bad_side"] == "B" else 0 for pr, _ in live]
            target_lg = {}
            with torch.no_grad():
                for grp in micro_batches([(recs[1 - b], j) for j, ((_, recs), b) in enumerate(zip(live, bad_i))]):
                    lgk, _ = logits_k([g[0] for g in grp])
                    for n_, (_, j) in enumerate(grp):
                        target_lg[j] = [lgs[n_] for lgs in lgk]
            bad_m = {}
            for grp in micro_batches([(recs[b], j) for j, ((_, recs), b) in enumerate(zip(live, bad_i))]):
                lgk, _ = logits_k([g[0] for g in grp])
                fl = 0.0
                for n_, (_, j) in enumerate(grp):
                    pr, recs = live[j]
                    # A `good_only` pair (five arrows against several enemies, owner 12-25): the move works on both
                    # boards, so nothing is pushed down on the other one; it is only kept from rising there too.
                    if pr.get("good_only"):
                        terms = [hold_loss(pr, recs, lgs[n_], HELD_AT[id(pr)][k]) for k, lgs in zip(loop_counts(), lgk, strict=True)]
                    else:
                        terms = [flip_loss(pr, recs, [target_lg[j][i], lgs[n_]] if bad_i[j] else [lgs[n_], target_lg[j][i]])
                                 for i, lgs in enumerate(lgk)]
                        seen = lgk[0][n_].detach().float(); menu_seen[0] += float(seen.mean()); menu_seen[1] += float(seen.std()); menu_seen[2] += 1
                    fl = fl + args.flip_weight * sum(terms) / len(terms) / max(1, len(live))
                    bad_m[j] = [flip_margin_of(pr, recs, lgs[n_]).detach() for lgs in lgk]
                fl.backward(); run_loss += fl.item(); step_parts["flip"] += fl.item()
            # The good board gets its half of the contrast (flip_good_loss); a `bad_only` pair's (wall pairs, owner 12-22) is
            # only kept from falling along.
            for grp in micro_batches([(live[j][1][1 - bad_i[j]], j) for j in sorted(bad_m)]):
                lgk, _ = logits_k([g[0] for g in grp])
                fl = 0.0
                for n_, (_, j) in enumerate(grp):
                    pr, recs = live[j]
                    if pr.get("bad_only"):
                        terms = [hold_loss(pr, recs, lgs[n_], HELD_AT[id(pr)][k]) for k, lgs in zip(loop_counts(), lgk, strict=True)]
                    else:
                        terms = [flip_good_loss(pr, recs, lgs[n_], bad_m[j][i]) for i, lgs in enumerate(lgk)]
                    fl = fl + args.flip_weight * sum(terms) / len(terms) / max(1, len(live))
                fl.backward(); run_loss += fl.item(); step_parts["flip"] += fl.item()
            got_ = len(live)
        else:
            for pr, recs in live:
                lgk, _ = logits_k(recs)
                fl = args.flip_weight * sum(flip_loss(pr, recs, lgs) for lgs in lgk) / len(lgk) / max(1, len(live))
                fl.backward(); run_loss += fl.item(); step_parts["flip"] += fl.item(); got_ += 1
        flips_seen += got_
    for _k in parts:
        parts[_k] += step_parts[_k]
    run_n += 1
    torch.nn.utils.clip_grad_norm_(m.parameters(), 1.0)
    opt.step(); sched.step(); opt.zero_grad(set_to_none=True); step += 1; steps_this_run += 1
    if step % 25 == 0 or step % args.eval_every == 0 or step == total:
        lrs = sched.get_last_lr()
        extra_log = {"head_lr": lrs[-1]} if len(lrs) > 2 else {}
        if step_k is not None:
            extra_log["loop_k"] = step_k
        elif LOOP_KS:
            extra_log["loop_ks"] = list(LOOP_KS)
        extra_log["parts"] = {k: round(v / max(1, run_n), 4) for k, v in parts.items()}
        if menu_seen[2]:   # the bad boards' mean score and spread: a slide or a flat menu shows here first (F70)
            extra_log["menu_mean"] = round(menu_seen[0] / menu_seen[2], 2); extra_log["menu_std"] = round(menu_seen[1] / menu_seen[2], 2)
            menu_seen = [0.0, 0.0, 0]
        if FACTS_SCHED:
            extra_log["facts_per_step"] = n_facts; extra_log["fact_weight"] = fact_w
        log(event="train", step=step, of=total, loss=round(run_loss / max(1, run_n), 4), lr=lrs[0],
            flips_seen=flips_seen, s_per_step=round((time.time() - t0) / max(1, steps_this_run), 2),
            mem_gb=round(torch.cuda.max_memory_allocated() / 2**30, 1) if DEV == "cuda" else 0, **extra_log)
        run_loss = run_n = 0.0
        parts = {k: 0.0 for k in parts}
    if step % args.eval_every == 0 or step == total:
        res = eval_all(step_num=step)
        price_stop = report_prices(step)
        habit_stop = habit_exam.stop(step, res.get("habits") or {}, habit_base)
        if args.keep_evals:
            save(OUT / f"eval-{step}", meta={"step": step})
        if USE_GUARDED:
            pk = res["pick"]
            eval_history.append(pk)
            # The best model is first written halfway through, picked among every step so far: each change of mind copies 1.5 GB
            # (263 s for five on 12-19).
            if args.pick == "probes" and step * 2 >= total:
                win, tied_steps = banded_pick(eval_history, args.tie_band)
                if win is not None and (best_ckpt is None or win["step"] != best_ckpt["step"]):
                    best_ckpt = win
                    promote(win, step)
                    log(event="saved", step=win["step"], at_step=step, eligible=win["eligible"], score=win["score"],
                        probe_mean=win["probe_mean"], val_pos_top1=win["val_pos_top1"], tied_steps=tied_steps,
                        tie_band=args.tie_band, select_kl=round(1.0 - win["score"], 4), action_kl=win["val_kl"],
                        action_top1=win["val_top1"])
            elif args.pick != "probes" and (best_ckpt is None or pick_key(pk) > pick_key(best_ckpt)):
                best_ckpt = pk
                save(OUT / "best", meta=best_meta(pk))
                log(event="saved", step=step, eligible=pk["eligible"], score=pk["score"],
                    select_kl=res["select_kl"], action_kl=res["action"]["kl"], action_top1=res["action"]["top1"])
        else:
            kl = res["select_kl"]
            if best_legacy is None or kl < best_legacy:
                best_legacy = kl
                save(OUT / "best", meta={"step": step, "select_kl": kl})
                log(event="saved", step=step, select_kl=kl, action_kl=res["action"]["kl"], action_top1=res["action"]["top1"])
        sync_to_save_dir("log.jsonl")
    if args.steps > 0 and not extended and step == base_total:
        prev_eval_step = max(1, base_total - args.eval_every)
        should_ext, ext_reason, ext_details = decide_extension(eval_history, prev_eval_step, step, mode=args.extend)
        log(event="extension_decision", extend=should_ext, reason=ext_reason, **ext_details)
        extended = True
        if should_ext:
            proposed_total = base_total + args.extend_steps
            try:
                # (facts and pairs were checked at the start against this same total)
                if train:
                    enforce_exposure(train, proposed_total, args.batch)
            except ValueError as error:
                sys.exit(str(error))
            total = proposed_total
    if args.save_every > 0 and step % args.save_every == 0 and step < total:
        save_resume_state(step, total, extended, train_order, train_pos, fact_order, fact_next,
                          flip_order, flip_next, flips_seen, eval_history, best_ckpt, best_legacy)
    if step % args.eval_every == 0 and (price_stop or habit_stop) and step < total:
        # The price graph (the owner's "do all", 12-28) or the habit exam (12-30) looks wrong at step 200. The resume state is saved
        # above: starting the same command again goes on from here, since only step 200 can stop.
        why = " and ".join(w for w, s in (("price_graph", price_stop), ("habit_exam", habit_stop)) if s)
        log(event="early_stop", step=step, why=why)
        for d in filter(None, (str(OUT), args.save_dir)):
            (Path(d) / "EARLY_STOP").write_text(f"stopped at step {step}: see the {why} lines of log.jsonl\n", encoding="utf8")
        sync_to_save_dir("log.jsonl")
        sys.exit(0)
    if args.stop_at and step >= args.stop_at and step < total:
        log(event="stop_at", step=step); sys.exit(0)

save(OUT / "last")
del opt, sched
if DEV == "cuda":
    torch.cuda.empty_cache()
from safetensors.torch import load_file
if USE_GUARDED and args.pick == "probes":
    winner, tied, code, note = banded_pick_decision(eval_history, args.tie_band)
    if winner is None or best_ckpt is None or winner["step"] != best_ckpt["step"]:
        raise RuntimeError(f"Cannot export a trained best checkpoint. {note}")
    marker = OUT / "BELOW_STEP_0"
    marker.unlink(missing_ok=True)
    log(event="checkpoint_pick", step=winner["step"], eligible=True, score=winner["score"],
        reason=code, note=note, tied_steps=tied)
    if code != "trained_won":
        print(note, flush=True)
        marker.write_text(note + "\n", encoding="utf8")
elif USE_GUARDED and best_ckpt is not None:
    log(event="checkpoint_pick", step=best_ckpt["step"], eligible=best_ckpt["eligible"], score=best_ckpt["score"],
        reason="trained_won" if best_ckpt["eligible"] else "no_checkpoint_eligible")

best_weights = OUT / "best" / "model.safetensors"
if not best_weights.exists() and best_ckpt is not None:
    raise RuntimeError(f"Cannot evaluate: selected best checkpoint weights are missing: {best_weights}")
if not best_weights.exists():
    save(OUT / "best", meta=best_meta(best_ckpt) if best_ckpt else None)
_res = m.load_state_dict(load_file(str(best_weights), device=str(DEV)), strict=False)
assert not _res.unexpected_keys and not _res.missing_keys, _res
set_eval_loop()
log(event="final",
    note="the best checkpoint, scored once on the sealed holdout" if args.sealed == "end" else "the best checkpoint, scored on val (sealed holdout off)",
    picked_step=best_ckpt["step"] if best_ckpt else None)
final_res = eval_all(step_num=best_ckpt["step"] if best_ckpt else step, final=True, recorded_pick=best_ckpt if USE_GUARDED else None)
run_sealed_eval_and_report(val_preds=final_res.get("val_preds"), best_ckpt=best_ckpt)
sync_to_save_dir("log.jsonl")
